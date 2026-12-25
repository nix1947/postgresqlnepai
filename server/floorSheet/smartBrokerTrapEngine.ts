import { getAppDb } from '../db/bootstrap.ts';
import type {
  BrokerAlphaTier,
  BrokerFlowDivergenceLabel,
  BrokerTierProfile,
  CircularRingDetail,
  SmartBrokerLeaderboardResponse,
  SmartBrokerScoringMode,
  SmartBrokerSymbolGuard,
  SupportCostBasisMode,
  SymbolBrokerGuardRow,
  WashRiskLevel,
} from '../../src/types/smartBrokerGuard.ts';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

interface RawContractRow {
  trading_date: string;
  symbol: string;
  buyer_broker_id: string;
  seller_broker_id: string;
  quantity: number;
  rate: number;
  amount: number;
}

interface RawBrokerSummaryRow {
  trading_date: string;
  broker_id: string;
  buy_qty: number;
  buy_value: number;
  sell_qty: number;
  sell_value: number;
  net_qty: number;
  net_value: number;
  total_turnover: number;
  tx_count: number;
  securities_traded_count: number;
  self_match_value: number;
  matched_turnover_pct: number;
  top_bought_json: string | null;
}

interface RawPriceCloseRow {
  trading_date: string;
  symbol: string;
  close: number;
}

interface RawPriceLowRow {
  trading_date: string;
  symbol: string;
  low: number | null;
  close: number | null;
}

interface CachedGuardBundle {
  key: string;
  leaderboard: SmartBrokerLeaderboardResponse;
  bySymbol: Map<string, SmartBrokerSymbolGuard>;
}

const cacheByDataDir = new Map<string, CachedGuardBundle>();

function parseTopBoughtSymbol(json: string | null): string | null {
  if (!json) return null;
  try {
    const arr = JSON.parse(json) as Array<{ symbol?: string }>;
    const first = Array.isArray(arr) ? arr[0] : null;
    return first && typeof first.symbol === 'string' ? first.symbol.toUpperCase() : null;
  } catch {
    return null;
  }
}

function computeWashRiskLevel(totalCircularPct: number, selfCrossPct: number, totalTurnoverCr: number): WashRiskLevel {
  if (totalTurnoverCr < 0.05) {
    // Very thin turnover can look circular by chance; avoid screaming false High
    return totalCircularPct >= 45 ? 'Elevated' : 'Low';
  }
  if (totalCircularPct >= 28 || selfCrossPct >= 18) return 'High';
  if (totalCircularPct >= 14 || selfCrossPct >= 9) return 'Elevated';
  return 'Low';
}

function buildEmptyGuard(symbol: string): SmartBrokerSymbolGuard {
  return {
    symbol: symbol.toUpperCase(),
    asOfDate: null,
    latestPriceDate: null,
    ltp: null,
    sessionsAnalyzed: 0,
    scoringMode: 'single_session_proxy',
    totalTurnoverCr: 0,
    totalContracts: 0,
    activeBuyBrokers: 0,
    activeSellBrokers: 0,
    selfCrossPct: 0,
    pairPingPongPct: 0,
    triadCyclePct: 0,
    totalCircularPct: 0,
    washRiskLevel: 'Low',
    washRiskFlag: false,
    rings: [],
    top5BuyerAvgCost: null,
    top5UnrealizedPnlPct: null,
    smartAlphaAvgCost: null,
    smartAlphaUnrealizedPnlPct: null,
    costZoneLabel: 'No Data',
    supportLowDate: null,
    supportLowPrice: null,
    supportToLtpFromDate: null,
    supportToLtpSessions: 0,
    supportToLtpBasis: 'no_data',
    supportToLtpTop5AvgCost: null,
    supportToLtpTop5PnlPct: null,
    supportToLtpSmartAvgCost: null,
    supportToLtpSmartPnlPct: null,
    supportToLtpAllAvgCost: null,
    supportToLtpAllPnlPct: null,
    smartNetValueCr: 0,
    neutralNetValueCr: 0,
    herdNetValueCr: 0,
    smartBuySharePct: 50,
    divergenceLabel: 'Thin Data',
    topAccumulators: [],
    topDistributors: [],
    notes: ['No archived floor sheet contracts found for this symbol yet.'],
  };
}

/**
 * Loads up to the last 20 archived floorsheet sessions and computes:
 * 1) Real broker tier profiles (multi-session forward ROI when >=2 sessions exist, else transparent single-session execution proxy)
 * 2) Per-symbol circular/syndicate wash-trade rings (self-cross, A<->B ping-pong, A->B->C->A triads)
 * 3) Live Top-5 & Smart-Alpha VWAP cost-basis + unrealized PnL vs latest LTP
 * 4) Smart vs Herd net Rupee flow divergence
 */
function getOrBuildBundle(dataDir: string): CachedGuardBundle {
  const db = getAppDb(dataDir);

  const sessionDates = db
    .prepare('SELECT DISTINCT trading_date FROM floorsheet_sessions ORDER BY trading_date DESC LIMIT 20')
    .all<{ trading_date: string }>()
    .map((r) => r.trading_date)
    .reverse();

  const allFsDatesDesc = db
    .prepare('SELECT DISTINCT trading_date FROM floorsheet_sessions ORDER BY trading_date DESC LIMIT 60')
    .all<{ trading_date: string }>()
    .map((r) => r.trading_date);
  const allFsDatesAsc = [...allFsDatesDesc].reverse();

  const priceMeta = db
    .prepare('SELECT MAX(trading_date) AS mx FROM daily_prices')
    .get<{ mx: string | null }>();
  const latestPriceDate = priceMeta?.mx ?? '';
  const latestFsDate = sessionDates[sessionDates.length - 1] ?? '';
  const earliestFsDate = allFsDatesAsc[0] ?? '';
  const cacheKey = `v2-sup-ltp|${latestFsDate}|${sessionDates.length}|${earliestFsDate}|${allFsDatesAsc.length}|${latestPriceDate}`;

  const existing = cacheByDataDir.get(dataDir);
  if (existing && existing.key === cacheKey) return existing;

  if (sessionDates.length === 0) {
    const empty: CachedGuardBundle = {
      key: cacheKey,
      leaderboard: {
        asOfDate: null,
        sessionsAnalyzed: 0,
        scoringMode: 'single_session_proxy',
        totalSymbolsAnalyzed: 0,
        totalContractsAnalyzed: 0,
        tierCounts: { smartAlpha: 0, neutral: 0, retailHerd: 0 },
        brokers: [],
        topWashRiskSymbols: [],
        topSmartAccumSymbols: [],
        caveat: 'No archived floor sheet sessions exist in the database yet.',
      },
      bySymbol: new Map(),
    };
    cacheByDataDir.set(dataDir, empty);
    return empty;
  }

  const placeholders = sessionDates.map(() => '?').join(',');
  const contracts = db
    .prepare(
      `SELECT trading_date, symbol, buyer_broker_id, seller_broker_id, quantity, rate, amount
       FROM floorsheet_contracts
       WHERE trading_date IN (${placeholders})`
    )
    .all<RawContractRow>(...sessionDates);

  const brokerSummaries = db
    .prepare(
      `SELECT trading_date, broker_id, buy_qty, buy_value, sell_qty, sell_value, net_qty, net_value,
              total_turnover, tx_count, securities_traded_count, self_match_value, matched_turnover_pct,
              top_bought_json
       FROM floorsheet_broker_summaries
       WHERE trading_date IN (${placeholders})`
    )
    .all<RawBrokerSummaryRow>(...sessionDates);

  // Latest close prices + per-date closes for forward ROI evaluation
  const latestCloses = new Map<string, number>();
  const closeByDateSymbol = new Map<string, number>();
  const supportLowBySymbol = new Map<string, { date: string; price: number }>();
  if (latestPriceDate) {
    const priceDates = Array.from(new Set([...sessionDates, latestPriceDate]));
    const pPlaceholders = priceDates.map(() => '?').join(',');
    const priceRows = db
      .prepare(
        `SELECT trading_date, symbol, close
         FROM daily_prices
         WHERE trading_date IN (${pPlaceholders}) AND close > 0`
      )
      .all<RawPriceCloseRow>(...priceDates);
    for (const r of priceRows) {
      const sym = r.symbol.toUpperCase();
      closeByDateSymbol.set(`${r.trading_date}|${sym}`, Number(r.close));
      if (r.trading_date === latestPriceDate) {
        latestCloses.set(sym, Number(r.close));
      }
    }

    // Recent 60-trading-date swing/support low per symbol (tie-break: most recent date)
    const lookbackDates = db
      .prepare('SELECT DISTINCT trading_date FROM daily_prices ORDER BY trading_date DESC LIMIT 60')
      .all<{ trading_date: string }>()
      .map((r) => r.trading_date);
    if (lookbackDates.length > 0) {
      const lbPlaceholders = lookbackDates.map(() => '?').join(',');
      const lowRows = db
        .prepare(
          `SELECT trading_date, symbol, low, close
           FROM daily_prices
           WHERE trading_date IN (${lbPlaceholders}) AND (low > 0 OR close > 0)`
        )
        .all<RawPriceLowRow>(...lookbackDates);
      for (const r of lowRows) {
        const sym = r.symbol.toUpperCase();
        const lowVal = r.low && Number(r.low) > 0 ? Number(r.low) : r.close && Number(r.close) > 0 ? Number(r.close) : 0;
        if (!(lowVal > 0)) continue;
        const cur = supportLowBySymbol.get(sym);
        if (!cur || lowVal < cur.price || (lowVal === cur.price && r.trading_date > cur.date)) {
          supportLowBySymbol.set(sym, { date: r.trading_date, price: round2(lowVal) });
        }
      }
    }
  }

  const scoringMode: SmartBrokerScoringMode =
    sessionDates.length >= 2 ? 'multi_session_realized' : 'single_session_proxy';

  // Aggregate broker stats across sessions
  interface BrokerAgg {
    brokerId: string;
    sessions: Set<string>;
    buyVal: number;
    sellVal: number;
    netVal: number;
    turnover: number;
    txCount: number;
    selfMatchVal: number;
    symbols: Set<string>;
    topNetBuySymbol: string | null;
    topNetBuyVal: number;
    // For multi-session forward outcome evaluation
    posWins: number;
    posTotal: number;
    roiSum: number;
    roiWeight: number;
    // For single-session close-quality proxy (did broker buy stocks closing strong / net green?)
    proxyQualityWeightedSum: number;
    proxyWeight: number;
  }

  const brokerAggMap = new Map<string, BrokerAgg>();
  const getBrokerAgg = (id: string): BrokerAgg => {
    let a = brokerAggMap.get(id);
    if (!a) {
      a = {
        brokerId: id,
        sessions: new Set(),
        buyVal: 0,
        sellVal: 0,
        netVal: 0,
        turnover: 0,
        txCount: 0,
        selfMatchVal: 0,
        symbols: new Set(),
        topNetBuySymbol: null,
        topNetBuyVal: 0,
        posWins: 0,
        posTotal: 0,
        roiSum: 0,
        roiWeight: 0,
        proxyQualityWeightedSum: 0,
        proxyWeight: 0,
      };
      brokerAggMap.set(id, a);
    }
    return a;
  };

  for (const bs of brokerSummaries) {
    const id = String(bs.broker_id || '').trim();
    if (!id) continue;
    const a = getBrokerAgg(id);
    a.sessions.add(bs.trading_date);
    a.buyVal += Number(bs.buy_value) || 0;
    a.sellVal += Number(bs.sell_value) || 0;
    a.netVal += Number(bs.net_value) || 0;
    a.turnover += Number(bs.total_turnover) || 0;
    a.txCount += Number(bs.tx_count) || 0;
    a.selfMatchVal += Number(bs.self_match_value) || 0;
    const symTop = parseTopBoughtSymbol(bs.top_bought_json);
    if (symTop && !a.topNetBuySymbol) a.topNetBuySymbol = symTop;
  }

  // Group contracts by symbol & accumulate directed broker edges + broker buy/sell cost basis
  interface SymBrokerFlow {
    buyQty: number;
    buyVal: number;
    sellQty: number;
    sellVal: number;
    txCount: number;
  }

  interface SymbolWork {
    symbol: string;
    totalTurnover: number;
    totalContracts: number;
    selfCrossVal: number;
    selfCrossByBroker: Map<string, { val: number; cnt: number }>;
    directedVal: Map<string, number>; // "buyer|seller" -> value
    directedCnt: Map<string, number>; // "buyer|seller" -> count
    brokers: Map<string, SymBrokerFlow>;
    buyBrokers: Set<string>;
    sellBrokers: Set<string>;
    // Per-date net buy value per broker for forward ROI scoring & Support→LTP window
    dateBrokerBuy: Map<string, { qty: number; val: number; sellQty: number; sellVal: number }>;
    dateTotals: Map<string, { qty: number; val: number }>;
  }

  const symbolWorkMap = new Map<string, SymbolWork>();
  const getSymWork = (sym: string): SymbolWork => {
    let w = symbolWorkMap.get(sym);
    if (!w) {
      w = {
        symbol: sym,
        totalTurnover: 0,
        totalContracts: 0,
        selfCrossVal: 0,
        selfCrossByBroker: new Map(),
        directedVal: new Map(),
        directedCnt: new Map(),
        brokers: new Map(),
        buyBrokers: new Set(),
        sellBrokers: new Set(),
        dateBrokerBuy: new Map(),
        dateTotals: new Map(),
      };
      symbolWorkMap.set(sym, w);
    }
    return w;
  };

  for (const c of contracts) {
    const sym = String(c.symbol || '').toUpperCase().trim();
    const buyer = String(c.buyer_broker_id || '').trim();
    const seller = String(c.seller_broker_id || '').trim();
    const qty = Number(c.quantity) || 0;
    const rate = Number(c.rate) || 0;
    const amt = Number(c.amount) || qty * rate;
    if (!sym || !buyer || !seller || amt <= 0) continue;

    const w = getSymWork(sym);
    w.totalTurnover += amt;
    w.totalContracts += 1;
    w.buyBrokers.add(buyer);
    w.sellBrokers.add(seller);

    // Update symbol-level broker aggregates
    let bf = w.brokers.get(buyer);
    if (!bf) {
      bf = { buyQty: 0, buyVal: 0, sellQty: 0, sellVal: 0, txCount: 0 };
      w.brokers.set(buyer, bf);
    }
    bf.buyQty += qty;
    bf.buyVal += amt;
    bf.txCount += 1;

    let sf = w.brokers.get(seller);
    if (!sf) {
      sf = { buyQty: 0, buyVal: 0, sellQty: 0, sellVal: 0, txCount: 0 };
      w.brokers.set(seller, sf);
    }
    sf.sellQty += qty;
    sf.sellVal += amt;
    sf.txCount += 1;

    // Ensure global broker agg knows this symbol
    const bAgg = getBrokerAgg(buyer);
    const sAgg = getBrokerAgg(seller);
    bAgg.symbols.add(sym);
    sAgg.symbols.add(sym);

    if (buyer === seller) {
      w.selfCrossVal += amt;
      const sc = w.selfCrossByBroker.get(buyer) ?? { val: 0, cnt: 0 };
      sc.val += amt;
      sc.cnt += 1;
      w.selfCrossByBroker.set(buyer, sc);
    } else {
      const edgeKey = `${buyer}|${seller}`;
      w.directedVal.set(edgeKey, (w.directedVal.get(edgeKey) ?? 0) + amt);
      w.directedCnt.set(edgeKey, (w.directedCnt.get(edgeKey) ?? 0) + 1);
    }

    const dbKey = `${c.trading_date}|${buyer}`;
    const dbb = w.dateBrokerBuy.get(dbKey) ?? { qty: 0, val: 0, sellQty: 0, sellVal: 0 };
    dbb.qty += qty;
    dbb.val += amt;
    w.dateBrokerBuy.set(dbKey, dbb);

    const dsKey = `${c.trading_date}|${seller}`;
    const dss = w.dateBrokerBuy.get(dsKey) ?? { qty: 0, val: 0, sellQty: 0, sellVal: 0 };
    dss.sellQty += qty;
    dss.sellVal += amt;
    w.dateBrokerBuy.set(dsKey, dss);

    const dt = w.dateTotals.get(c.trading_date) ?? { qty: 0, val: 0 };
    dt.qty += qty;
    dt.val += amt;
    w.dateTotals.set(c.trading_date, dt);
  }

  // If >20 floorsheet sessions are archived, also pull older contract slices (days 21..60)
  // solely for Support-Low-to-LTP cost basis so longer swing lows stay exact without slowing ring analysis.
  const loadedDateSet = new Set(sessionDates);
  const olderFsDates = allFsDatesAsc.filter((d) => !loadedDateSet.has(d));
  const extraSupportBrokerBySym = new Map<
    string,
    Map<string, { qty: number; val: number; sellQty: number; sellVal: number }>
  >();
  const extraSupportTotalsBySym = new Map<string, Map<string, { qty: number; val: number }>>();
  if (olderFsDates.length > 0 && supportLowBySymbol.size > 0) {
    let minNeededDate = '9999-99-99';
    for (const sLow of supportLowBySymbol.values()) {
      if (sLow.date < minNeededDate) minNeededDate = sLow.date;
    }
    const neededOlderDates = olderFsDates.filter((d) => d >= minNeededDate);
    if (neededOlderDates.length > 0) {
      const oPh = neededOlderDates.map(() => '?').join(',');
      const olderRows = db
        .prepare(
          `SELECT trading_date, symbol, buyer_broker_id, seller_broker_id, quantity, rate, amount
           FROM floorsheet_contracts
           WHERE trading_date IN (${oPh})`
        )
        .all<RawContractRow>(...neededOlderDates);
      for (const c of olderRows) {
        const sym = String(c.symbol || '').toUpperCase().trim();
        const sLow = supportLowBySymbol.get(sym);
        if (!sLow || c.trading_date < sLow.date) continue;
        const buyer = String(c.buyer_broker_id || '').trim();
        const seller = String(c.seller_broker_id || '').trim();
        const qty = Number(c.quantity) || 0;
        const amt = Number(c.amount) || qty * (Number(c.rate) || 0);
        if (!sym || !buyer || !seller || amt <= 0) continue;

        let bm = extraSupportBrokerBySym.get(sym);
        if (!bm) {
          bm = new Map();
          extraSupportBrokerBySym.set(sym, bm);
        }
        const bk = `${c.trading_date}|${buyer}`;
        const bv = bm.get(bk) ?? { qty: 0, val: 0, sellQty: 0, sellVal: 0 };
        bv.qty += qty;
        bv.val += amt;
        bm.set(bk, bv);

        const sk = `${c.trading_date}|${seller}`;
        const sv = bm.get(sk) ?? { qty: 0, val: 0, sellQty: 0, sellVal: 0 };
        sv.sellQty += qty;
        sv.sellVal += amt;
        bm.set(sk, sv);

        let tm = extraSupportTotalsBySym.get(sym);
        if (!tm) {
          tm = new Map();
          extraSupportTotalsBySym.set(sym, tm);
        }
        const tv = tm.get(c.trading_date) ?? { qty: 0, val: 0 };
        tv.qty += qty;
        tv.val += amt;
        tm.set(c.trading_date, tv);
      }
    }
  }

  // Evaluate broker forward ROI (multi-session) & single-session execution quality proxy
  for (const w of symbolWorkMap.values()) {
    const ltp = latestCloses.get(w.symbol) ?? null;

    // Track biggest net-buy symbol per broker
    for (const [bId, flow] of w.brokers.entries()) {
      const netV = flow.buyVal - flow.sellVal;
      const agg = getBrokerAgg(bId);
      if (netV > agg.topNetBuyVal) {
        agg.topNetBuyVal = netV;
        agg.topNetBuySymbol = w.symbol;
      }
      // Single-session proxy: did net-buying happen at favorable price vs LTP close?
      if (netV > 100_000 && flow.buyQty > 0 && ltp && ltp > 0) {
        const avgBuy = flow.buyVal / flow.buyQty;
        const intradayMarkPct = ((ltp - avgBuy) / avgBuy) * 100;
        agg.proxyQualityWeightedSum += intradayMarkPct * netV;
        agg.proxyWeight += netV;
      }
    }

    // Multi-session forward outcomes: compare earlier session broker net-buy VWAP vs latest close
    if (scoringMode === 'multi_session_realized' && ltp && ltp > 0) {
      for (const [key, dFlow] of w.dateBrokerBuy.entries()) {
        const sep = key.indexOf('|');
        const tDate = key.slice(0, sep);
        const bId = key.slice(sep + 1);
        if (tDate === latestPriceDate) continue;
        const netV = dFlow.val - dFlow.sellVal;
        if (netV < 150_000 || dFlow.qty <= 0) continue;
        const entryAvg = dFlow.val / dFlow.qty;
        if (!(entryAvg > 0)) continue;
        const roiPct = ((ltp - entryAvg) / entryAvg) * 100;
        const agg = getBrokerAgg(bId);
        agg.posTotal += 1;
        if (roiPct > 0.85) agg.posWins += 1; // net of ~0.85% fee
        agg.roiSum += roiPct * netV;
        agg.roiWeight += netV;
      }
    }
  }

  // Fallback if broker_summaries wasn't populated for some broker
  for (const w of symbolWorkMap.values()) {
    for (const [bId, flow] of w.brokers.entries()) {
      const agg = getBrokerAgg(bId);
      if (agg.turnover === 0) {
        agg.buyVal += flow.buyVal;
        agg.sellVal += flow.sellVal;
        agg.netVal += flow.buyVal - flow.sellVal;
        agg.turnover += flow.buyVal + flow.sellVal;
        agg.txCount += flow.txCount;
      }
    }
  }

  // Score all active brokers and assign unbiased percentile tiers
  const rawProfiles = Array.from(brokerAggMap.values())
    .filter((a) => a.turnover > 0)
    .map((a) => {
      const selfMatchPct = a.turnover > 0 ? clamp((a.selfMatchVal * 2 / a.turnover) * 100, 0, 100) : 0;
      const avgTicketRs = a.txCount > 0 ? (a.buyVal + a.sellVal) / Math.max(1, a.txCount) : 0;
      const winRatePct =
        scoringMode === 'multi_session_realized' && a.posTotal >= 3
          ? round1((a.posWins / a.posTotal) * 100)
          : null;
      const avgForwardRoiPct =
        scoringMode === 'multi_session_realized' && a.roiWeight > 0
          ? round2(a.roiSum / a.roiWeight)
          : null;
      const proxyMarkPct = a.proxyWeight > 0 ? a.proxyQualityWeightedSum / a.proxyWeight : 0;
      const netConvictionRatio = a.turnover > 0 ? a.netVal / a.turnover : 0;

      // Composite alpha score (0..100)
      let score = 50;
      if (scoringMode === 'multi_session_realized' && winRatePct !== null && avgForwardRoiPct !== null) {
        score += (winRatePct - 50) * 0.7;
        score += clamp(avgForwardRoiPct * 3.0, -18, 22);
      } else {
        // Honest single-session execution quality proxy:
        // Institutional ticket size + positive intraday mark-to-close + disciplined net tilt + low self-cross
        score += clamp(proxyMarkPct * 6.5, -14, 16);
        score += clamp(Math.log10(Math.max(10_000, avgTicketRs)) - 4.7, -1.0, 1.2) * 12;
        score += clamp(netConvictionRatio * 45, -10, 12);
      }
      // Penalize excessive self-matching
      score -= clamp(selfMatchPct * 1.4, 0, 22);
      // Slight bonus for active liquidity presence
      score += clamp(Math.log10(Math.max(1e5, a.turnover)) - 6.8, -0.8, 1.0) * 5;
      const alphaScore = Math.round(clamp(score, 5, 98));

      return {
        agg: a,
        selfMatchPct: round1(selfMatchPct),
        avgTicketRs: Math.round(avgTicketRs),
        winRatePct,
        avgForwardRoiPct,
        proxyMarkPct: round2(proxyMarkPct),
        alphaScore,
      };
    })
    .sort((a, b) => b.alphaScore - a.alphaScore || b.agg.turnover - a.agg.turnover);

  const nBrokers = rawProfiles.length;
  const smartCutoffIdx = Math.max(5, Math.floor(nBrokers * 0.24)); // top ~24%
  const herdCutoffIdx = Math.min(nBrokers - 1, Math.floor(nBrokers * 0.72)); // bottom ~28%

  const tierByBroker = new Map<string, { tier: BrokerAlphaTier; alphaScore: number }>();
  const brokerProfiles: BrokerTierProfile[] = rawProfiles.map((p, idx) => {
    let tier: BrokerAlphaTier = 'Neutral';
    if (idx < smartCutoffIdx && p.selfMatchPct < 15 && p.alphaScore >= 56) {
      tier = 'Smart Alpha';
    } else if (idx >= herdCutoffIdx || p.alphaScore <= 42) {
      tier = 'Retail Herd';
    }
    tierByBroker.set(p.agg.brokerId, { tier, alphaScore: p.alphaScore });

    const reason =
      scoringMode === 'multi_session_realized' && p.winRatePct !== null
        ? `${p.winRatePct.toFixed(0)}% hit rate, ${p.avgForwardRoiPct !== null && p.avgForwardRoiPct >= 0 ? '+' : ''}${p.avgForwardRoiPct?.toFixed(1) ?? '0.0'}% avg ROI across ${p.agg.posTotal} positions`
        : `Proxy: avg ticket Rs ${(p.avgTicketRs / 1000).toFixed(0)}k, intraday mark ${p.proxyMarkPct >= 0 ? '+' : ''}${p.proxyMarkPct.toFixed(2)}%, self-cross ${p.selfMatchPct.toFixed(1)}%`;

    return {
      brokerId: p.agg.brokerId,
      tier,
      alphaScore: p.alphaScore,
      scoringMode,
      sessionsActive: Math.max(1, p.agg.sessions.size || sessionDates.length),
      totalTurnoverCr: round2(p.agg.turnover / 1e7),
      netValueCr: round2(p.agg.netVal / 1e7),
      selfMatchPct: p.selfMatchPct,
      avgTicketRs: p.avgTicketRs,
      uniqueStocksTraded: p.agg.symbols.size,
      winRatePct: p.winRatePct,
      avgForwardRoiPct: p.avgForwardRoiPct,
      topNetBuySymbol: p.agg.topNetBuySymbol,
      reason,
    };
  });

  // Now compute per-symbol Smart Broker Guard + Circular Ring Detector (A->A, A<->B, A->B->C->A)
  const bySymbol = new Map<string, SmartBrokerSymbolGuard>();
  const washRiskList: SmartBrokerLeaderboardResponse['topWashRiskSymbols'] = [];
  const smartAccumList: SmartBrokerLeaderboardResponse['topSmartAccumSymbols'] = [];

  for (const w of symbolWorkMap.values()) {
    const ltp = latestCloses.get(w.symbol) ?? null;
    const totalTurn = w.totalTurnover;
    const totalTurnCr = totalTurn / 1e7;
    const rings: CircularRingDetail[] = [];

    // A) Self-crosses (A -> A)
    for (const [bId, sc] of w.selfCrossByBroker.entries()) {
      const sharePct = totalTurn > 0 ? (sc.val / totalTurn) * 100 : 0;
      if (sharePct >= 2.0) {
        rings.push({
          kind: 'self',
          brokers: [bId],
          label: `#${bId} ↺ #${bId}`,
          matchedValueCr: round2(sc.val / 1e7),
          shareOfTurnoverPct: round1(sharePct),
          contractCount: sc.cnt,
        });
      }
    }

    // B) Bilateral 2-broker ping-pong (A <-> B)
    let pairPingPongVal = 0;
    const visitedPairs = new Set<string>();
    const residualDirected = new Map<string, number>();

    for (const [edgeKey, abVal] of w.directedVal.entries()) {
      const sep = edgeKey.indexOf('|');
      const a = edgeKey.slice(0, sep);
      const b = edgeKey.slice(sep + 1);
      const revKey = `${b}|${a}`;
      const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (visitedPairs.has(pairKey)) continue;
      visitedPairs.add(pairKey);

      const baVal = w.directedVal.get(revKey) ?? 0;
      if (baVal > 0) {
        const matchedMin = Math.min(abVal, baVal);
        const pingPongFlow = matchedMin * 2;
        pairPingPongVal += pingPongFlow;
        const sharePct = totalTurn > 0 ? (pingPongFlow / totalTurn) * 100 : 0;
        if (sharePct >= 3.0) {
          const cnt = (w.directedCnt.get(edgeKey) ?? 0) + (w.directedCnt.get(revKey) ?? 0);
          rings.push({
            kind: 'pair',
            brokers: [a, b],
            label: `#${a} ↔ #${b}`,
            matchedValueCr: round2(pingPongFlow / 1e7),
            shareOfTurnoverPct: round1(sharePct),
            contractCount: cnt,
          });
        }
        // Leave net directional residual for triad detection so we NEVER double count
        if (abVal > baVal) residualDirected.set(edgeKey, abVal - baVal);
        else if (baVal > abVal) residualDirected.set(revKey, baVal - abVal);
      } else {
        residualDirected.set(edgeKey, abVal);
      }
    }

    // C) 3-broker circular triad rings (A -> B -> C -> A) on residual directed edges
    // Prune to top 18 active nodes / edges for guaranteed O(1) speed across 350+ stocks
    const outAdj = new Map<string, Array<{ to: string; val: number }>>();
    for (const [edgeKey, val] of residualDirected.entries()) {
      if (totalTurn > 0 && val / totalTurn < 0.015) continue; // ignore noise < 1.5%
      const sep = edgeKey.indexOf('|');
      const from = edgeKey.slice(0, sep);
      const to = edgeKey.slice(sep + 1);
      const list = outAdj.get(from) ?? [];
      list.push({ to, val });
      outAdj.set(from, list);
    }
    for (const list of outAdj.values()) {
      list.sort((x, y) => y.val - x.val);
      if (list.length > 8) list.length = 8;
    }

    let triadCycleVal = 0;
    const usedEdgeFlow = new Map<string, number>();
    const avail = (from: string, to: string, orig: number) =>
      Math.max(0, orig - (usedEdgeFlow.get(`${from}|${to}`) ?? 0));

    const nodes = Array.from(outAdj.keys()).sort();
    const seenTriads = new Set<string>();
    for (const a of nodes) {
      const aOuts = outAdj.get(a);
      if (!aOuts) continue;
      for (const e1 of aOuts) {
        const b = e1.to;
        if (b <= a) continue;
        const bOuts = outAdj.get(b);
        if (!bOuts) continue;
        for (const e2 of bOuts) {
          const c = e2.to;
          if (c <= a || c === b) continue;
          const cOuts = outAdj.get(c);
          if (!cOuts) continue;
          const e3 = cOuts.find((x) => x.to === a);
          if (!e3) continue;
          const triadKey = `${a}|${b}|${c}`;
          if (seenTriads.has(triadKey)) continue;
          seenTriads.add(triadKey);

          const flow = Math.min(avail(a, b, e1.val), avail(b, c, e2.val), avail(c, a, e3.val));
          if (flow <= 0) continue;
          const cycleTurnover = flow * 3;
          const sharePct = totalTurn > 0 ? (cycleTurnover / totalTurn) * 100 : 0;
          if (sharePct < 3.5) continue;

          usedEdgeFlow.set(`${a}|${b}`, (usedEdgeFlow.get(`${a}|${b}`) ?? 0) + flow);
          usedEdgeFlow.set(`${b}|${c}`, (usedEdgeFlow.get(`${b}|${c}`) ?? 0) + flow);
          usedEdgeFlow.set(`${c}|${a}`, (usedEdgeFlow.get(`${c}|${a}`) ?? 0) + flow);
          triadCycleVal += cycleTurnover;

          rings.push({
            kind: 'triad',
            brokers: [a, b, c],
            label: `#${a} → #${b} → #${c} → #${a}`,
            matchedValueCr: round2(cycleTurnover / 1e7),
            shareOfTurnoverPct: round1(sharePct),
            contractCount:
              (w.directedCnt.get(`${a}|${b}`) ?? 0) +
              (w.directedCnt.get(`${b}|${c}`) ?? 0) +
              (w.directedCnt.get(`${c}|${a}`) ?? 0),
          });
        }
      }
    }

    rings.sort((a, b) => b.shareOfTurnoverPct - a.shareOfTurnoverPct);
    const selfCrossPct = totalTurn > 0 ? round1(clamp((w.selfCrossVal / totalTurn) * 100, 0, 100)) : 0;
    const pairPingPongPct = totalTurn > 0 ? round1(clamp((pairPingPongVal / totalTurn) * 100, 0, 100)) : 0;
    const triadCyclePct = totalTurn > 0 ? round1(clamp((triadCycleVal / totalTurn) * 100, 0, 100)) : 0;
    const totalCircularPct = round1(clamp(selfCrossPct + pairPingPongPct + triadCyclePct, 0, 100));
    const washRiskLevel = computeWashRiskLevel(totalCircularPct, selfCrossPct, totalTurnCr);

    // Per-broker rows + Smart vs Herd net flow + Cost basis
    let smartNetVal = 0;
    let neutralNetVal = 0;
    let herdNetVal = 0;
    let smartPosBuyVal = 0;
    let smartPosBuyQty = 0;
    let allPosBuyVal = 0;

    const brokerRows: SymbolBrokerGuardRow[] = [];
    for (const [bId, flow] of w.brokers.entries()) {
      const info = tierByBroker.get(bId) ?? { tier: 'Neutral' as BrokerAlphaTier, alphaScore: 50 };
      const netQty = flow.buyQty - flow.sellQty;
      const netVal = flow.buyVal - flow.sellVal;
      const avgBuyRate = flow.buyQty > 0 ? flow.buyVal / flow.buyQty : null;
      const avgSellRate = flow.sellQty > 0 ? flow.sellVal / flow.sellQty : null;
      const unrealizedPnlPct =
        avgBuyRate && avgBuyRate > 0 && ltp && ltp > 0 ? ((ltp - avgBuyRate) / avgBuyRate) * 100 : null;
      const shareOfTurnoverPct = totalTurn > 0 ? ((flow.buyVal + flow.sellVal) / (totalTurn * 2)) * 100 : 0;

      if (info.tier === 'Smart Alpha') {
        smartNetVal += netVal;
        if (netVal > 0 && flow.buyQty > 0) {
          smartPosBuyVal += flow.buyVal;
          smartPosBuyQty += flow.buyQty;
          allPosBuyVal += netVal;
        }
      } else if (info.tier === 'Retail Herd') {
        herdNetVal += netVal;
        if (netVal > 0) allPosBuyVal += netVal;
      } else {
        neutralNetVal += netVal;
        if (netVal > 0) allPosBuyVal += netVal;
      }

      brokerRows.push({
        brokerId: bId,
        tier: info.tier,
        alphaScore: info.alphaScore,
        buyQty: Math.round(flow.buyQty),
        sellQty: Math.round(flow.sellQty),
        netQty: Math.round(netQty),
        netValueCr: round2(netVal / 1e7),
        avgBuyRate: avgBuyRate !== null ? round2(avgBuyRate) : null,
        avgSellRate: avgSellRate !== null ? round2(avgSellRate) : null,
        unrealizedPnlPct: unrealizedPnlPct !== null ? round2(unrealizedPnlPct) : null,
        shareOfTurnoverPct: round1(shareOfTurnoverPct),
      });
    }

    const topAccumulators = [...brokerRows]
      .filter((r) => r.netQty > 0)
      .sort((a, b) => b.netValueCr - a.netValueCr)
      .slice(0, 6);
    const topDistributors = [...brokerRows]
      .filter((r) => r.netQty < 0)
      .sort((a, b) => a.netValueCr - b.netValueCr)
      .slice(0, 6);

    // Top-5 net buyers VWAP cost basis
    let t5BuyVal = 0;
    let t5BuyQty = 0;
    for (const row of topAccumulators.slice(0, 5)) {
      const f = w.brokers.get(row.brokerId);
      if (f && f.buyQty > 0) {
        t5BuyVal += f.buyVal;
        t5BuyQty += f.buyQty;
      }
    }
    const top5BuyerAvgCost = t5BuyQty > 0 ? round2(t5BuyVal / t5BuyQty) : null;
    const top5UnrealizedPnlPct =
      top5BuyerAvgCost && top5BuyerAvgCost > 0 && ltp && ltp > 0
        ? round2(((ltp - top5BuyerAvgCost) / top5BuyerAvgCost) * 100)
        : null;

    const smartAlphaAvgCost = smartPosBuyQty > 0 ? round2(smartPosBuyVal / smartPosBuyQty) : null;
    const smartAlphaUnrealizedPnlPct =
      smartAlphaAvgCost && smartAlphaAvgCost > 0 && ltp && ltp > 0
        ? round2(((ltp - smartAlphaAvgCost) / smartAlphaAvgCost) * 100)
        : null;

    let costZoneLabel: SmartBrokerSymbolGuard['costZoneLabel'] = 'No Data';
    if (top5UnrealizedPnlPct !== null) {
      if (top5UnrealizedPnlPct >= 2.0) costZoneLabel = 'Profit Cushion';
      else if (top5UnrealizedPnlPct <= -2.0) costZoneLabel = 'Trapped Underwater';
      else costZoneLabel = 'Near Cost Basis';
    }

    // Support-Low-to-LTP Anchored Broker Cost Basis (lowest daily low in last 60 trading dates -> LTP)
    const supportLow = supportLowBySymbol.get(w.symbol) ?? null;
    const supportLowDate = supportLow?.date ?? null;
    const supportLowPrice = supportLow?.price ?? null;
    let supportToLtpFromDate: string | null = null;
    let supportToLtpSessions = 0;
    let supportToLtpBasis: SupportCostBasisMode = 'no_data';
    let supportToLtpTop5AvgCost: number | null = null;
    let supportToLtpTop5PnlPct: number | null = null;
    let supportToLtpSmartAvgCost: number | null = null;
    let supportToLtpSmartPnlPct: number | null = null;
    let supportToLtpAllAvgCost: number | null = null;
    let supportToLtpAllPnlPct: number | null = null;

    if (supportLowDate) {
      const winDates = new Set<string>();
      let winAllQty = 0;
      let winAllVal = 0;
      const winBrokerMap = new Map<string, { buyQty: number; buyVal: number; sellQty: number; sellVal: number }>();

      const ingestDateTotals = (tm: Map<string, { qty: number; val: number }>) => {
        for (const [tDate, tVal] of tm.entries()) {
          if (tDate < supportLowDate) continue;
          winDates.add(tDate);
          winAllQty += tVal.qty;
          winAllVal += tVal.val;
        }
      };

      const ingestBrokerMap = (
        bm: Map<string, { qty: number; val: number; sellQty: number; sellVal: number }>
      ) => {
        for (const [key, dFlow] of bm.entries()) {
          const sep = key.indexOf('|');
          const tDate = key.slice(0, sep);
          if (tDate < supportLowDate) continue;
          const bId = key.slice(sep + 1);
          const cur = winBrokerMap.get(bId) ?? { buyQty: 0, buyVal: 0, sellQty: 0, sellVal: 0 };
          cur.buyQty += dFlow.qty;
          cur.buyVal += dFlow.val;
          cur.sellQty += dFlow.sellQty;
          cur.sellVal += dFlow.sellVal;
          winBrokerMap.set(bId, cur);
        }
      };

      ingestDateTotals(w.dateTotals);
      ingestBrokerMap(w.dateBrokerBuy);
      const extraTotals = extraSupportTotalsBySym.get(w.symbol);
      if (extraTotals) ingestDateTotals(extraTotals);
      const extraBrokers = extraSupportBrokerBySym.get(w.symbol);
      if (extraBrokers) ingestBrokerMap(extraBrokers);

      if (winDates.size > 0 && winAllQty > 0) {
        const sortedWinDates = Array.from(winDates).sort();
        supportToLtpFromDate = sortedWinDates[0];
        supportToLtpSessions = sortedWinDates.length;
        supportToLtpBasis = earliestFsDate && earliestFsDate > supportLowDate ? 'partial_window' : 'exact_swing_low';

        supportToLtpAllAvgCost = round2(winAllVal / winAllQty);
        supportToLtpAllPnlPct =
          supportToLtpAllAvgCost > 0 && ltp && ltp > 0
            ? round2(((ltp - supportToLtpAllAvgCost) / supportToLtpAllAvgCost) * 100)
            : null;

        const netBuyers = Array.from(winBrokerMap.entries())
          .map(([bId, f]) => ({ bId, f, netVal: f.buyVal - f.sellVal, netQty: f.buyQty - f.sellQty }))
          .filter((x) => x.netQty > 0 && x.f.buyQty > 0)
          .sort((a, b) => b.netVal - a.netVal);

        let supT5Val = 0;
        let supT5Qty = 0;
        for (const nb of netBuyers.slice(0, 5)) {
          supT5Val += nb.f.buyVal;
          supT5Qty += nb.f.buyQty;
        }
        if (supT5Qty > 0) {
          supportToLtpTop5AvgCost = round2(supT5Val / supT5Qty);
          supportToLtpTop5PnlPct =
            supportToLtpTop5AvgCost > 0 && ltp && ltp > 0
              ? round2(((ltp - supportToLtpTop5AvgCost) / supportToLtpTop5AvgCost) * 100)
              : null;
        }

        let supSmVal = 0;
        let supSmQty = 0;
        for (const nb of netBuyers) {
          const info = tierByBroker.get(nb.bId);
          if (info?.tier === 'Smart Alpha') {
            supSmVal += nb.f.buyVal;
            supSmQty += nb.f.buyQty;
          }
        }
        if (supSmQty > 0) {
          supportToLtpSmartAvgCost = round2(supSmVal / supSmQty);
          supportToLtpSmartPnlPct =
            supportToLtpSmartAvgCost > 0 && ltp && ltp > 0
              ? round2(((ltp - supportToLtpSmartAvgCost) / supportToLtpSmartAvgCost) * 100)
              : null;
        }
      }
    }

    const smartNetValueCr = round2(smartNetVal / 1e7);
    const neutralNetValueCr = round2(neutralNetVal / 1e7);
    const herdNetValueCr = round2(herdNetVal / 1e7);
    const smartPosNetCr = topAccumulators
      .filter((r) => r.tier === 'Smart Alpha')
      .reduce((s, r) => s + Math.max(0, r.netValueCr), 0);
    const herdPosNetCr = topAccumulators
      .filter((r) => r.tier === 'Retail Herd')
      .reduce((s, r) => s + Math.max(0, r.netValueCr), 0);
    const smartBuySharePct =
      allPosBuyVal > 0 && smartPosNetCr + herdPosNetCr > 0
        ? Math.round((smartPosNetCr / (smartPosNetCr + herdPosNetCr)) * 100)
        : 50;

    let divergenceLabel: BrokerFlowDivergenceLabel = 'Mixed Flow';
    if (totalTurnCr < 0.05) {
      divergenceLabel = 'Thin Data';
    } else if (smartNetValueCr > 0.03 && herdNetValueCr <= 0) {
      divergenceLabel = 'Smart Accumulation';
    } else if (smartNetValueCr < -0.03 && herdNetValueCr >= 0) {
      divergenceLabel = 'Smart Distribution';
    } else if (herdNetValueCr > 0.03 && smartNetValueCr <= 0) {
      divergenceLabel = 'Herd Chasing';
    }

    const notes: string[] = [];
    if (washRiskLevel === 'High') {
      notes.push(
        `High wash-risk alert: ${totalCircularPct.toFixed(1)}% circular volume (self ${selfCrossPct.toFixed(1)}%, pair ${pairPingPongPct.toFixed(1)}%, triad ${triadCyclePct.toFixed(1)}%).`
      );
    } else if (washRiskLevel === 'Elevated') {
      notes.push(
        `Elevated circular activity: ${totalCircularPct.toFixed(1)}% matched across broker loops — verify real external demand.`
      );
    }
    if (divergenceLabel === 'Smart Accumulation') {
      notes.push(
        `Smart Alpha brokers net-bought +Rs ${smartNetValueCr.toFixed(2)} Cr while Retail Herd sold ${herdNetValueCr.toFixed(2)} Cr.`
      );
    } else if (divergenceLabel === 'Smart Distribution') {
      notes.push(
        `Caution: Smart Alpha brokers distributed ${smartNetValueCr.toFixed(2)} Cr into Retail Herd buying (+Rs ${herdNetValueCr.toFixed(2)} Cr).`
      );
    }
    if (scoringMode === 'single_session_proxy') {
      notes.push('Tier badges use 1-session execution proxy; multi-session forward win rate unlocks automatically as more floorsheet dates sync.');
    }
    if (supportToLtpBasis === 'partial_window' && supportLowDate && supportToLtpFromDate) {
      notes.push(
        `Support→LTP cost is partial: swing low was Rs ${supportLowPrice?.toFixed(1) ?? '—'} on ${supportLowDate}, while archived floorsheet starts at ${supportToLtpFromDate} (${supportToLtpSessions}d).`
      );
    }

    const guard: SmartBrokerSymbolGuard = {
      symbol: w.symbol,
      asOfDate: latestFsDate || null,
      latestPriceDate: latestPriceDate || null,
      ltp,
      sessionsAnalyzed: sessionDates.length,
      scoringMode,
      totalTurnoverCr: round2(totalTurnCr),
      totalContracts: w.totalContracts,
      activeBuyBrokers: w.buyBrokers.size,
      activeSellBrokers: w.sellBrokers.size,
      selfCrossPct,
      pairPingPongPct,
      triadCyclePct,
      totalCircularPct,
      washRiskLevel,
      washRiskFlag: washRiskLevel === 'High' || washRiskLevel === 'Elevated',
      rings: rings.slice(0, 6),
      top5BuyerAvgCost,
      top5UnrealizedPnlPct,
      smartAlphaAvgCost,
      smartAlphaUnrealizedPnlPct,
      costZoneLabel,
      supportLowDate,
      supportLowPrice,
      supportToLtpFromDate,
      supportToLtpSessions,
      supportToLtpBasis,
      supportToLtpTop5AvgCost,
      supportToLtpTop5PnlPct,
      supportToLtpSmartAvgCost,
      supportToLtpSmartPnlPct,
      supportToLtpAllAvgCost,
      supportToLtpAllPnlPct,
      smartNetValueCr,
      neutralNetValueCr,
      herdNetValueCr,
      smartBuySharePct,
      divergenceLabel,
      topAccumulators,
      topDistributors,
      notes,
    };

    bySymbol.set(w.symbol, guard);

    if (totalTurnCr >= 0.1) {
      washRiskList.push({
        symbol: w.symbol,
        totalTurnoverCr: guard.totalTurnoverCr,
        totalContracts: guard.totalContracts,
        selfCrossPct,
        pairPingPongPct,
        triadCyclePct,
        totalCircularPct,
        washRiskLevel,
        topRingLabel: guard.rings[0]?.label ?? null,
      });
    }
    if (totalTurnCr >= 0.2 && smartNetValueCr > 0) {
      smartAccumList.push({
        symbol: w.symbol,
        ltp,
        totalTurnoverCr: guard.totalTurnoverCr,
        smartNetValueCr,
        herdNetValueCr,
        top5BuyerAvgCost,
        top5UnrealizedPnlPct,
        supportLowPrice,
        supportLowDate,
        supportToLtpTop5AvgCost,
        supportToLtpTop5PnlPct,
        supportToLtpBasis,
        divergenceLabel,
        washRiskLevel,
      });
    }
  }

  washRiskList.sort((a, b) => b.totalCircularPct - a.totalCircularPct || b.totalTurnoverCr - a.totalTurnoverCr);
  smartAccumList.sort(
    (a, b) =>
      (a.washRiskLevel === 'High' ? 0 : 1) - (b.washRiskLevel === 'High' ? 0 : 1) ||
      b.smartNetValueCr - a.smartNetValueCr
  );

  const tierCounts = {
    smartAlpha: brokerProfiles.filter((b) => b.tier === 'Smart Alpha').length,
    neutral: brokerProfiles.filter((b) => b.tier === 'Neutral').length,
    retailHerd: brokerProfiles.filter((b) => b.tier === 'Retail Herd').length,
  };

  const bundle: CachedGuardBundle = {
    key: cacheKey,
    leaderboard: {
      asOfDate: latestFsDate || null,
      sessionsAnalyzed: sessionDates.length,
      scoringMode,
      totalSymbolsAnalyzed: bySymbol.size,
      totalContractsAnalyzed: contracts.length,
      tierCounts,
      brokers: brokerProfiles,
      topWashRiskSymbols: washRiskList.slice(0, 15),
      topSmartAccumSymbols: smartAccumList.slice(0, 15),
      caveat:
        scoringMode === 'multi_session_realized'
          ? `Computed from ${sessionDates.length} archived floorsheet sessions using forward mark-to-market broker outcomes net of ~0.85% fees.`
          : `Only ${sessionDates.length} floorsheet session archived locally (${latestFsDate}) — broker tiers use transparent execution-quality proxy (ticket size, intraday mark-to-close, self-cross penalty). Sync more dates to unlock multi-session realized win rates.`,
    },
    bySymbol,
  };

  cacheByDataDir.set(dataDir, bundle);
  return bundle;
}

export interface SmartBrokerLiveOptions {
  sessionMode?: 'LIVE' | 'EOD';
  liveTradingDate?: string | null;
  liveLtpBySymbol?: Map<string, number> | null;
}

function pctVsCost(ltp: number | null, cost: number | null): number | null {
  if (!ltp || !(ltp > 0) || !cost || !(cost > 0)) return null;
  return round2(((ltp - cost) / cost) * 100);
}

function deriveCostZone(pnlPct: number | null): SmartBrokerSymbolGuard['costZoneLabel'] {
  if (pnlPct === null) return 'No Data';
  if (pnlPct >= 2.0) return 'Profit Cushion';
  if (pnlPct <= -2.0) return 'Trapped Underwater';
  return 'Near Cost Basis';
}

export function applyLiveLtpToGuard(
  base: SmartBrokerSymbolGuard,
  liveLtp: number | null,
  opts?: { sessionMode?: 'LIVE' | 'EOD'; liveTradingDate?: string | null }
): SmartBrokerSymbolGuard {
  const mode: 'LIVE' | 'EOD' = opts?.sessionMode === 'LIVE' ? 'LIVE' : 'EOD';
  if (mode !== 'LIVE' || !liveLtp || !(liveLtp > 0)) {
    return { ...base, sessionMode: mode, isLiveLtp: false };
  }

  const top5UnrealizedPnlPct = pctVsCost(liveLtp, base.top5BuyerAvgCost);
  const smartAlphaUnrealizedPnlPct = pctVsCost(liveLtp, base.smartAlphaAvgCost);
  const supportToLtpTop5PnlPct = pctVsCost(liveLtp, base.supportToLtpTop5AvgCost);
  const supportToLtpSmartPnlPct = pctVsCost(liveLtp, base.supportToLtpSmartAvgCost);
  const supportToLtpAllPnlPct = pctVsCost(liveLtp, base.supportToLtpAllAvgCost);

  const remapRow = (r: SymbolBrokerGuardRow): SymbolBrokerGuardRow => ({
    ...r,
    unrealizedPnlPct: pctVsCost(liveLtp, r.avgBuyRate),
  });

  return {
    ...base,
    ltp: round2(liveLtp),
    latestPriceDate: opts?.liveTradingDate ?? base.latestPriceDate,
    sessionMode: 'LIVE',
    isLiveLtp: true,
    top5UnrealizedPnlPct,
    smartAlphaUnrealizedPnlPct,
    costZoneLabel: deriveCostZone(top5UnrealizedPnlPct),
    supportToLtpTop5PnlPct,
    supportToLtpSmartPnlPct,
    supportToLtpAllPnlPct,
    topAccumulators: base.topAccumulators.map(remapRow),
    topDistributors: base.topDistributors.map(remapRow),
    notes: [
      `LIVE mode: unrealized PnL% marked to live LTP Rs ${liveLtp.toFixed(1)} (${opts?.liveTradingDate ?? 'today'}).`,
      ...base.notes,
    ],
  };
}

export function getSmartBrokerLeaderboard(
  dataDir: string,
  opts?: SmartBrokerLiveOptions
): SmartBrokerLeaderboardResponse {
  const base = getOrBuildBundle(dataDir).leaderboard;
  const mode: 'LIVE' | 'EOD' = opts?.sessionMode === 'LIVE' ? 'LIVE' : 'EOD';
  const liveMap = mode === 'LIVE' ? opts?.liveLtpBySymbol : null;
  if (!liveMap || liveMap.size === 0) {
    return { ...base, sessionMode: mode, isLiveLtp: false };
  }

  let anyLive = false;
  const topSmartAccumSymbols = base.topSmartAccumSymbols.map((row) => {
    const liveLtp = liveMap.get(row.symbol.toUpperCase());
    if (!liveLtp || !(liveLtp > 0)) return row;
    anyLive = true;
    return {
      ...row,
      ltp: round2(liveLtp),
      top5UnrealizedPnlPct: pctVsCost(liveLtp, row.top5BuyerAvgCost),
      supportToLtpTop5PnlPct: pctVsCost(liveLtp, row.supportToLtpTop5AvgCost),
    };
  });

  return {
    ...base,
    sessionMode: mode,
    isLiveLtp: anyLive,
    topSmartAccumSymbols,
  };
}

export function getSmartBrokerSymbolGuard(
  dataDir: string,
  symbol: string,
  opts?: SmartBrokerLiveOptions
): SmartBrokerSymbolGuard {
  const sym = symbol.toUpperCase().trim();
  const base = getOrBuildBundle(dataDir).bySymbol.get(sym) ?? buildEmptyGuard(sym);
  const liveLtp =
    opts?.sessionMode === 'LIVE' ? (opts.liveLtpBySymbol?.get(sym) ?? null) : null;
  return applyLiveLtpToGuard(base, liveLtp, opts);
}
