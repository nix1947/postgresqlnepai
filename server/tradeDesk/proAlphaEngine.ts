import type { MasterScreenerResponse, MasterScreenerRow } from '../../src/types/fundamental';
import type { LiveStockQuantum, PaperTradePosition } from '../../src/types/liveMarket';
import type {
  BrokerSkillStat,
  ConcentratedCorePick,
  ConcentrationPlanSummary,
  ConcentrationStyle,
  HeldPositionActionAdvice,
  LivePositionProximityRow,
  MarketRegimeGovernor,
  MarketRegimeId,
  ProAlphaOverviewResponse,
  ProAlphaSetup,
  PyramidTranche,
  SectorRegimeRow,
  StealthMicrostructureSignal,
  WashRiskAlert,
} from '../../src/types/proAlpha';
import type { FloorSheetStore } from '../floorSheet/floorSheetStore';
import type { MarketStore } from '../marketStore';
import { getNepseSector } from '../sectors.ts';
import { runConcentrationWalkForward } from './concentrationBacktester.ts';

const NEPSE_ROUND_TRIP_FEE = 0.0085; // ~0.85% round-trip commission + SEBON + DP

interface PriceIndRow {
  symbol: string;
  name: string;
  close: number;
  prev_close: number;
  diff_pct: number;
  turnover: number;
  volume: number;
  w52_high: number;
  w52_low: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  atr14: number | null;
  ret_5d: number | null;
  ret_20d: number | null;
  up_down_vol_ratio_20: number | null;
  close_pos_pct: number | null;
  avg_turn_20: number | null;
}

interface ContractScanRow {
  trading_date: string;
  symbol: string;
  buyer_broker_id: string;
  seller_broker_id: string;
  quantity: number;
  rate: number;
  amount: number;
  traded_at: string | null;
}

interface BrokerEvalAgg {
  brokerId: string;
  bets: number;
  wins: number;
  sumFwdPct: number;
  totalAmt: number;
  bestSymbol: string | null;
  bestRetPct: number | null;
}

interface MicroSymbolAgg {
  symbol: string;
  totalAmt: number;
  selfCrossAmt: number;
  lateAmt: number;
  lateWeightedSum: number;
  lateQty: number;
  lateBuyers: Set<string>;
  stealthBursts: number;
  stealthAmt: number;
  stealthBrokers: Set<string>;
  brokerNet: Map<string, number>;
  pairFlows: Map<string, number>;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function parseHHMMSSSeconds(tradedAt: string | null): number | null {
  if (!tradedAt) return null;
  // Formats like "2026-12-16T14:42:11.123" or "2026-12-16 14:42:11"
  const m = tradedAt.match(/(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  return h * 3600 + min * 60 + sec;
}

export function buildProAlphaOverview(params: {
  marketStore: MarketStore;
  floorSheetStore: FloorSheetStore;
  masterScreener?: MasterScreenerResponse | null;
  equityOnly?: boolean;
  capitalNpr?: number;
  riskPerTradePct?: number;
  concentrationSlots?: number;
  allocationStyle?: ConcentrationStyle;
  openPositions?: PaperTradePosition[];
  liveStocks?: LiveStockQuantum[];
  skipBacktest?: boolean;
}): ProAlphaOverviewResponse {
  const { marketStore, floorSheetStore, masterScreener } = params;
  const equityOnly = params.equityOnly !== false;
  const capitalNpr =
    typeof params.capitalNpr === 'number' && Number.isFinite(params.capitalNpr) && params.capitalNpr >= 10_000
      ? Math.round(params.capitalNpr)
      : 1_000_000;
  const concentrationSlots =
    typeof params.concentrationSlots === 'number' && Number.isFinite(params.concentrationSlots)
      ? Math.max(3, Math.min(8, Math.round(params.concentrationSlots)))
      : 5;
  const allocationStyle: ConcentrationStyle =
    params.allocationStyle === 'regime_capped' ? 'regime_capped' : 'concentrated';
  const openPositions = Array.isArray(params.openPositions) ? params.openPositions : [];
  const liveStocksMap = new Map(
    (Array.isArray(params.liveStocks) ? params.liveStocks : []).map((s) => [
      s.symbol.toUpperCase(),
      s,
    ])
  );

  const db = floorSheetStore.db;
  const dates = marketStore.getDates();
  const latestDate = dates[dates.length - 1] || '';
  const firstDate = dates[0] || latestDate;

  // Build allowed equity symbol set using MarketStore's canonical filter
  const dayPricesForFilter = latestDate ? marketStore.getDayPrices(latestDate, equityOnly) : [];
  const equitySet = new Set<string>(dayPricesForFilter.map((r) => r.symbol.toUpperCase()));

  // Master Screener lookup for fundamental enrichment
  const masterMap = new Map<string, MasterScreenerRow>();
  if (masterScreener?.rows) {
    for (const r of masterScreener.rows) {
      masterMap.set(r.symbol.toUpperCase(), r);
    }
  }

  // 1. Query latest price + indicator snapshot
  const priceIndRows = latestDate
    ? db.query<PriceIndRow>(
        `SELECT p.symbol, p.name, p.close, p.prev_close, p.diff_pct, p.turnover, p.volume,
                p.w52_high, p.w52_low,
                i.sma20, i.sma50, i.rsi14, i.atr14, i.ret_5d, i.ret_20d,
                i.up_down_vol_ratio_20, i.close_pos_pct, i.avg_turn_20
         FROM daily_prices p
         LEFT JOIN daily_symbol_indicators i
           ON p.trading_date = i.trading_date AND p.symbol = i.symbol
         WHERE p.trading_date = ? AND p.turnover > 0`,
        [latestDate]
      )
    : [];

  const activeRows = priceIndRows.filter((r) =>
    equitySet.size === 0 ? true : equitySet.has(r.symbol.toUpperCase())
  );
  const priceMap = new Map<string, PriceIndRow>();
  for (const r of activeRows) {
    priceMap.set(r.symbol.toUpperCase(), r);
  }

  // 2. Market aggregate turnover & breadth
  const recentAggs = db.query<{
    trading_date: string;
    turnover: number;
    advancers: number;
    decliners: number;
  }>(
    `SELECT trading_date, turnover, advancers, decliners
     FROM daily_market_aggregates
     ORDER BY trading_date DESC
     LIMIT 21`
  );
  const latestAgg = recentAggs[0] ?? {
    trading_date: latestDate,
    turnover: 0,
    advancers: 0,
    decliners: 0,
  };
  const prior20Aggs = recentAggs.slice(1);
  const avg20Turnover =
    prior20Aggs.length > 0
      ? prior20Aggs.reduce((s, a) => s + Number(a.turnover || 0), 0) / prior20Aggs.length
      : Number(latestAgg.turnover || 0);
  const latestTurnoverCr = round2(Number(latestAgg.turnover || 0) / 1e7);
  const avg20dTurnoverCr = round2(avg20Turnover / 1e7);
  const turnoverVs20dPct =
    avg20Turnover > 0 ? round1(((Number(latestAgg.turnover || 0) - avg20Turnover) / avg20Turnover) * 100) : 0;

  let aboveSma20Count = 0;
  let aboveSma50Count = 0;
  let oversoldRsi35Count = 0;
  let momentumRsi60Count = 0;
  let near52wHighCount = 0;

  for (const r of activeRows) {
    if (r.sma20 !== null && r.close > r.sma20) aboveSma20Count++;
    if (r.sma50 !== null && r.close > r.sma50) aboveSma50Count++;
    if (r.rsi14 !== null && r.rsi14 <= 35) oversoldRsi35Count++;
    if (r.rsi14 !== null && r.rsi14 >= 60) momentumRsi60Count++;
    if (r.w52_high > 0 && r.close >= r.w52_high * 0.95) near52wHighCount++;
  }

  const totalActiveStocks = activeRows.length;
  const aboveSma20Pct = totalActiveStocks > 0 ? round1((aboveSma20Count / totalActiveStocks) * 100) : 0;
  const aboveSma50Pct = totalActiveStocks > 0 ? round1((aboveSma50Count / totalActiveStocks) * 100) : 0;
  const oversoldRsi35Pct = totalActiveStocks > 0 ? round1((oversoldRsi35Count / totalActiveStocks) * 100) : 0;

  let regimeId: MarketRegimeId = 'SELECTIVE_ROTATION';
  let regimeLabel = 'Selective Sector Rotation';
  let recommendedMaxExposurePct = 65;
  let defaultRegimeRiskPct = 1.0;
  let maxOpenPositions = 6;
  const tacticalDirectives: string[] = [];

  if (aboveSma20Pct < 35) {
    regimeId = 'PRESERVATION';
    regimeLabel = 'Compression / Preservation Regime';
    recommendedMaxExposurePct = aboveSma20Pct < 25 ? 30 : 40;
    defaultRegimeRiskPct = 0.75;
    maxOpenPositions = 4;
    tacticalDirectives.push(
      `Only ${aboveSma20Pct}% of active equities sit above 20-DMA (${oversoldRsi35Pct}% oversold RSI <= 35). Keep cash reserves at ${100 - recommendedMaxExposurePct}%+.`,
      'Reject broad breakout chasing; trade only Relative Strength leaders (positive 20D return + U/D Vol >= 1.25x) or confirmed stealth accumulation.',
      'Require Net R:R >= 2.2x after 0.85% NEPSE friction and enforce 1.5x ATR volatility stops.'
    );
  } else if (aboveSma20Pct >= 58 && turnoverVs20dPct >= 5) {
    regimeId = 'EXPANSION';
    regimeLabel = 'Broad Risk-On Expansion';
    recommendedMaxExposurePct = 90;
    defaultRegimeRiskPct = 1.5;
    maxOpenPositions = 8;
    tacticalDirectives.push(
      `Broad participation with ${aboveSma20Pct}% above 20-DMA and turnover ${turnoverVs20dPct >= 0 ? '+' : ''}${turnoverVs20dPct}% vs 20D avg.`,
      'Scale into confirmed multi-timeframe leaders and sector rotation breakouts using volatility-parity sizing.',
      'Trail stops on winning legs to lock alpha rather than capping upside early.'
    );
  } else {
    tacticalDirectives.push(
      `Mixed breadth (${aboveSma20Pct}% > 20-DMA, ${aboveSma50Pct}% > 50-DMA). Concentrate capital inside top 2–3 rotating sectors.`,
      'Verify closing-hour (14:30–15:00) VWAP absorption and screen out >12% self-crossed churn before entry.',
      'Cap single-sector allocation under 35% of active equity exposure.'
    );
  }

  const effectiveRiskPct =
    typeof params.riskPerTradePct === 'number' &&
    Number.isFinite(params.riskPerTradePct) &&
    params.riskPerTradePct >= 0.25 &&
    params.riskPerTradePct <= 5
      ? round2(params.riskPerTradePct)
      : defaultRegimeRiskPct;

  // 3. Footprint stats + Floorsheet sessions
  const priceCounts = db.get<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM daily_prices'
  ) ?? { cnt: 0 };
  const fsSessions = db.query<{ trading_date: string }>(
    'SELECT trading_date FROM floorsheet_sessions ORDER BY trading_date DESC'
  );
  const floorsheetDates = fsSessions.map((s) => s.trading_date);
  const latestFsDate = floorsheetDates[0] || null;
  const earliestFsDate = floorsheetDates[floorsheetDates.length - 1] || latestFsDate || '';
  const fsCountObj = db.get<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM floorsheet_contracts'
  ) ?? { cnt: 0 };

  const regime: MarketRegimeGovernor = {
    asOfDate: latestDate,
    floorsheetDate: latestFsDate,
    floorsheetSessionsCount: floorsheetDates.length,
    priceSessionsCount: dates.length,
    regimeId,
    regimeLabel,
    recommendedMaxExposurePct,
    recommendedRiskPerTradePct: effectiveRiskPct,
    maxOpenPositions,
    totalActiveStocks,
    aboveSma20Count,
    aboveSma20Pct,
    aboveSma50Count,
    aboveSma50Pct,
    oversoldRsi35Count,
    oversoldRsi35Pct,
    momentumRsi60Count,
    near52wHighCount,
    latestTurnoverCr,
    avg20dTurnoverCr,
    turnoverVs20dPct,
    advancers: Number(latestAgg.advancers || 0),
    decliners: Number(latestAgg.decliners || 0),
    tacticalDirectives,
  };

  // 4. Broker Empirical Skill Attribution across prior floorsheet sessions vs latest price
  const brokerEvalMap = new Map<string, BrokerEvalAgg>();
  const latestDayBrokerSymNet = new Map<string, Map<string, number>>(); // brokerId -> symbol -> netAmt

  if (latestFsDate && floorsheetDates.length > 0) {
    // Prior sessions broker net accumulation positions evaluated at latest close
    const brokerPositions = db.query<{
      trading_date: string;
      broker_id: string;
      symbol: string;
      net_amt: number;
      buy_amt: number;
      buy_qty: number;
    }>(
      `SELECT trading_date,
              broker_id,
              symbol,
              SUM(net_amt) as net_amt,
              SUM(buy_amt) as buy_amt,
              SUM(buy_qty) as buy_qty
       FROM (
         SELECT trading_date, buyer_broker_id as broker_id, symbol,
                amount as net_amt, amount as buy_amt, quantity as buy_qty
         FROM floorsheet_contracts
         WHERE trading_date < ? AND buyer_broker_id != seller_broker_id
         UNION ALL
         SELECT trading_date, seller_broker_id as broker_id, symbol,
                -amount as net_amt, 0 as buy_amt, 0 as buy_qty
         FROM floorsheet_contracts
         WHERE trading_date < ? AND buyer_broker_id != seller_broker_id
       )
       GROUP BY trading_date, broker_id, symbol
       HAVING net_amt >= 1500000 AND buy_qty > 0`,
      [latestFsDate, latestFsDate]
    );

    for (const pos of brokerPositions) {
      const sym = pos.symbol.toUpperCase();
      if (equitySet.size > 0 && !equitySet.has(sym)) continue;
      const latestPx = priceMap.get(sym)?.close;
      if (!latestPx || latestPx <= 0) continue;
      const entryVwap = pos.buy_amt / pos.buy_qty;
      if (!Number.isFinite(entryVwap) || entryVwap <= 0) continue;

      const fwdRetPct = ((latestPx - entryVwap) / entryVwap) * 100;
      const isNetWin = latestPx > entryVwap * (1 + NEPSE_ROUND_TRIP_FEE);

      const cur = brokerEvalMap.get(pos.broker_id) ?? {
        brokerId: pos.broker_id,
        bets: 0,
        wins: 0,
        sumFwdPct: 0,
        totalAmt: 0,
        bestSymbol: null,
        bestRetPct: null,
      };
      cur.bets += 1;
      if (isNetWin) cur.wins += 1;
      cur.sumFwdPct += fwdRetPct;
      cur.totalAmt += pos.net_amt;
      if (cur.bestRetPct === null || fwdRetPct > cur.bestRetPct) {
        cur.bestRetPct = round2(fwdRetPct);
        cur.bestSymbol = sym;
      }
      brokerEvalMap.set(pos.broker_id, cur);
    }
  }

  // Classify brokers into Alpha Leaders vs Crowd / Lagging
  const qualifiedBrokers: BrokerSkillStat[] = [];
  for (const b of brokerEvalMap.values()) {
    if (b.bets < 6) continue;
    const netWinRatePct = round1((b.wins / b.bets) * 100);
    const avgForwardReturnPct = round2(b.sumFwdPct / b.bets);
    let tier: BrokerSkillStat['tier'] = 'Neutral';
    if (avgForwardReturnPct >= -0.1 && netWinRatePct >= 30) {
      tier = 'Alpha Leader';
    } else if (avgForwardReturnPct <= -1.2 || (b.bets >= 10 && netWinRatePct < 18)) {
      tier = 'Crowd / Lagging';
    }
    qualifiedBrokers.push({
      brokerId: b.brokerId,
      tier,
      evaluatedPositions: b.bets,
      netWinRatePct,
      avgForwardReturnPct,
      totalDeployedCr: round2(b.totalAmt / 1e7),
      bestSymbol: b.bestSymbol,
      bestReturnPct: b.bestRetPct,
      latestDayNetCr: 0,
      latestTopAccumSymbols: [],
    });
  }

  qualifiedBrokers.sort(
    (a, b) =>
      b.avgForwardReturnPct - a.avgForwardReturnPct ||
      b.netWinRatePct - a.netWinRatePct ||
      b.totalDeployedCr - a.totalDeployedCr
  );

  // If few qualified brokers passed strict threshold (e.g. severe market drawdown), label top 10 as Alpha and bottom 10 as Crowd among >= 6 bets
  const alphaIdSet = new Set<string>();
  const crowdIdSet = new Set<string>();
  if (qualifiedBrokers.length >= 6) {
    const topSlice = qualifiedBrokers.slice(0, Math.min(10, Math.floor(qualifiedBrokers.length / 3) || 5));
    const botSlice = qualifiedBrokers.slice(-Math.min(10, Math.floor(qualifiedBrokers.length / 3) || 5));
    for (const b of topSlice) {
      b.tier = 'Alpha Leader';
      alphaIdSet.add(b.brokerId);
    }
    for (const b of botSlice) {
      if (!alphaIdSet.has(b.brokerId)) {
        b.tier = 'Crowd / Lagging';
        crowdIdSet.add(b.brokerId);
      }
    }
  }

  // 5. Microstructure scan on the latest floorsheet session (33k-41k contracts)
  const microMap = new Map<string, MicroSymbolAgg>();
  if (latestFsDate) {
    const contracts = db.query<ContractScanRow>(
      `SELECT trading_date, symbol, buyer_broker_id, seller_broker_id, quantity, rate, amount, traded_at
       FROM floorsheet_contracts
       WHERE trading_date = ?
       ORDER BY symbol ASC, traded_at ASC`,
      [latestFsDate]
    );

    // Track per-(symbol, buyer) burst timestamps for stealth iceberg slicing
    // Sliding window of timestamps & rates per buyer within 60 seconds
    const buyerWindow = new Map<string, Array<{ sec: number; rate: number; amt: number }>>();

    for (const c of contracts) {
      const sym = c.symbol.toUpperCase();
      if (equitySet.size > 0 && !equitySet.has(sym)) continue;

      let agg = microMap.get(sym);
      if (!agg) {
        agg = {
          symbol: sym,
          totalAmt: 0,
          selfCrossAmt: 0,
          lateAmt: 0,
          lateWeightedSum: 0,
          lateQty: 0,
          lateBuyers: new Set<string>(),
          stealthBursts: 0,
          stealthAmt: 0,
          stealthBrokers: new Set<string>(),
          brokerNet: new Map<string, number>(),
          pairFlows: new Map<string, number>(),
        };
        microMap.set(sym, agg);
      }

      const amt = Number(c.amount || 0);
      agg.totalAmt += amt;

      if (c.buyer_broker_id === c.seller_broker_id) {
        agg.selfCrossAmt += amt;
        continue;
      }

      // Track pair churn (ordered pair to inspect reciprocal matching)
      const pairKey =
        c.buyer_broker_id < c.seller_broker_id
          ? `${c.buyer_broker_id}<->${c.seller_broker_id}`
          : `${c.seller_broker_id}<->${c.buyer_broker_id}`;
      agg.pairFlows.set(pairKey, (agg.pairFlows.get(pairKey) ?? 0) + amt);

      // Net broker flow for this symbol on latest session
      agg.brokerNet.set(c.buyer_broker_id, (agg.brokerNet.get(c.buyer_broker_id) ?? 0) + amt);
      agg.brokerNet.set(c.seller_broker_id, (agg.brokerNet.get(c.seller_broker_id) ?? 0) - amt);

      // Global broker net tracking for latest session
      let bMap = latestDayBrokerSymNet.get(c.buyer_broker_id);
      if (!bMap) {
        bMap = new Map();
        latestDayBrokerSymNet.set(c.buyer_broker_id, bMap);
      }
      bMap.set(sym, (bMap.get(sym) ?? 0) + amt);

      let sMap = latestDayBrokerSymNet.get(c.seller_broker_id);
      if (!sMap) {
        sMap = new Map();
        latestDayBrokerSymNet.set(c.seller_broker_id, sMap);
      }
      sMap.set(sym, (sMap.get(sym) ?? 0) - amt);

      const sec = parseHHMMSSSeconds(c.traded_at);
      if (sec !== null) {
        // Closing hour: 14:30:00 (52200) onward
        if (sec >= 52200) {
          agg.lateAmt += amt;
          agg.lateWeightedSum += amt;
          agg.lateQty += Number(c.quantity || 0);
          agg.lateBuyers.add(c.buyer_broker_id);
        }

        // Stealth iceberg burst detector: >= 4 fills by same buyer within 60s across narrow price band (<= 1.2%)
        const key = `${sym}|${c.buyer_broker_id}`;
        let win = buyerWindow.get(key);
        if (!win) {
          win = [];
          buyerWindow.set(key, win);
        }
        win.push({ sec, rate: Number(c.rate || 0), amt });
        while (win.length > 0 && sec - win[0].sec > 60) {
          win.shift();
        }
        if (win.length === 4) {
          let minR = Infinity;
          let maxR = -Infinity;
          let sumA = 0;
          for (const w of win) {
            if (w.rate < minR) minR = w.rate;
            if (w.rate > maxR) maxR = w.rate;
            sumA += w.amt;
          }
          const bandPct = minR > 0 ? ((maxR - minR) / minR) * 100 : 99;
          if (bandPct <= 1.25 && sumA >= 150_000) {
            agg.stealthBursts += 1;
            agg.stealthAmt += sumA;
            agg.stealthBrokers.add(c.buyer_broker_id);
          }
        }
      }
    }
  }

  // Enrich broker leaderboards with latest day activity
  for (const b of qualifiedBrokers) {
    const symMap = latestDayBrokerSymNet.get(b.brokerId);
    if (symMap) {
      let totalNet = 0;
      const topSyms: Array<{ sym: string; net: number }> = [];
      for (const [sym, net] of symMap.entries()) {
        totalNet += net;
        if (net >= 1_000_000) topSyms.push({ sym, net });
      }
      topSyms.sort((a, x) => x.net - a.net);
      b.latestDayNetCr = round2(totalNet / 1e7);
      b.latestTopAccumSymbols = topSyms.slice(0, 3).map((s) => s.sym);
    }
  }

  const alphaBrokers = qualifiedBrokers.filter((b) => b.tier === 'Alpha Leader').slice(0, 10);
  const crowdBrokers = [...qualifiedBrokers]
    .filter((b) => b.tier === 'Crowd / Lagging')
    .sort((a, b) => a.avgForwardReturnPct - b.avgForwardReturnPct)
    .slice(0, 10);

  // 6. Wash-Risk Alerts & Stealth Microstructure Signals
  const washAlerts: WashRiskAlert[] = [];
  const stealthSignals: StealthMicrostructureSignal[] = [];

  for (const agg of microMap.values()) {
    const px = priceMap.get(agg.symbol);
    if (!px || agg.totalAmt < 2_500_000) continue; // Minimum Rs 25L turnover filter

    const sector = getNepseSector(agg.symbol, px.name);
    const totalCr = round2(agg.totalAmt / 1e7);
    const selfCrossPct = round1((agg.selfCrossAmt / agg.totalAmt) * 100);
    const selfCrossTurnoverCr = round2(agg.selfCrossAmt / 1e7);

    // Top broker pair share
    let maxPairKey: string | null = null;
    let maxPairAmt = 0;
    for (const [k, v] of agg.pairFlows.entries()) {
      if (v > maxPairAmt) {
        maxPairAmt = v;
        maxPairKey = k;
      }
    }
    const reciprocalPairPct = round1((maxPairAmt / agg.totalAmt) * 100);

    if (selfCrossPct >= 10 || (reciprocalPairPct >= 22 && agg.totalAmt >= 5_000_000)) {
      const riskVerdict: WashRiskAlert['riskVerdict'] =
        selfCrossPct >= 25
          ? 'Severe Artificial Churn'
          : selfCrossPct >= 14 || reciprocalPairPct >= 30
            ? 'Elevated Crossing'
            : 'Watch';
      washAlerts.push({
        symbol: agg.symbol,
        name: px.name,
        sector,
        tradingDate: latestFsDate || latestDate,
        close: px.close,
        changePct: round2(px.diff_pct),
        totalTurnoverCr: totalCr,
        selfCrossPct,
        selfCrossTurnoverCr,
        reciprocalPairPct,
        topPairLabel: maxPairKey ? `Brokers ${maxPairKey}` : null,
        riskVerdict,
        explanation:
          selfCrossPct >= 10
            ? `${selfCrossPct}% of session turnover (${selfCrossTurnoverCr} Cr) printed with identical buyer & seller broker ID.`
            : `${reciprocalPairPct}% of turnover concentrated between a single broker pair (${maxPairKey}).`,
      });
    }

    // Alpha vs Crowd Net Flow
    let alphaNet = 0;
    let crowdNet = 0;
    for (const [bId, net] of agg.brokerNet.entries()) {
      if (alphaIdSet.has(bId)) alphaNet += net;
      if (crowdIdSet.has(bId)) crowdNet += net;
    }
    const alphaNetFlowCr = round2(alphaNet / 1e7);
    const crowdNetFlowCr = round2(crowdNet / 1e7);
    const smartVsCrowdSpreadCr = round2((alphaNet - crowdNet) / 1e7);

    const lateSweepTurnoverCr = round2(agg.lateAmt / 1e7);
    const cleanAmt = Math.max(1, agg.totalAmt - agg.selfCrossAmt);
    const lateSweepSharePct = round1((agg.lateAmt / cleanAmt) * 100);
    const lateSweepVwap = agg.lateQty > 0 ? round2(agg.lateWeightedSum / agg.lateQty) : null;
    const closedAboveLateVwap = lateSweepVwap !== null ? px.close >= lateSweepVwap * 0.997 : false;
    const lateBuyersCount = agg.lateBuyers.size;
    const avgCrPerLateBuyer = lateBuyersCount > 0 ? round2(lateSweepTurnoverCr / lateBuyersCount) : 0;

    // Score institutional tape quality
    const rawMicroScore =
      clamp(agg.stealthBursts * 4.5, 0, 32) +
      clamp(lateSweepSharePct * 0.7, 0, 26) +
      (closedAboveLateVwap ? 12 : 0) +
      clamp(smartVsCrowdSpreadCr * 10, 0, 25) +
      (avgCrPerLateBuyer >= 0.08 ? 8 : 0) -
      clamp(selfCrossPct * 1.4, 0, 40);
    const microstructureScore = Math.round(clamp(rawMicroScore, 0, 100));

    if (
      agg.totalAmt >= 10_000_000 &&
      selfCrossPct < 20 &&
      (agg.stealthBursts >= 2 || lateSweepSharePct >= 28 || smartVsCrowdSpreadCr >= 0.35)
    ) {
      let tapeSignature = 'Balanced Late Sweep';
      if (agg.stealthBursts >= 4 && closedAboveLateVwap) {
        tapeSignature = 'Stealth Iceberg + Closing Absorption';
      } else if (smartVsCrowdSpreadCr >= 0.4 && alphaNetFlowCr > 0) {
        tapeSignature = 'Alpha Brokers Absorbing Crowd Supply';
      } else if (lateSweepSharePct >= 35 && lateBuyersCount <= 15) {
        tapeSignature = 'Concentrated Final-Hour Institutional Print';
      } else if (agg.stealthBursts >= 3) {
        tapeSignature = 'Algorithmic Lot Slicing (60s Bursts)';
      }

      stealthSignals.push({
        symbol: agg.symbol,
        name: px.name,
        sector,
        close: px.close,
        changePct: round2(px.diff_pct),
        totalTurnoverCr: totalCr,
        stealthBurstCount: agg.stealthBursts,
        stealthBrokers: [...agg.stealthBrokers].slice(0, 5),
        stealthVolumeCr: round2(agg.stealthAmt / 1e7),
        lateSweepTurnoverCr,
        lateSweepSharePct,
        lateSweepVwap,
        closedAboveLateVwap,
        lateBuyersCount,
        avgCrPerLateBuyer,
        selfCrossPct,
        alphaNetFlowCr,
        crowdNetFlowCr,
        smartVsCrowdSpreadCr,
        microstructureScore,
        tapeSignature,
      });
    }
  }

  washAlerts.sort((a, b) => b.selfCrossPct - a.selfCrossPct || b.totalTurnoverCr - a.totalTurnoverCr);
  stealthSignals.sort(
    (a, b) => b.microstructureScore - a.microstructureScore || b.totalTurnoverCr - a.totalTurnoverCr
  );

  const microSignalMap = new Map<string, StealthMicrostructureSignal>();
  for (const s of stealthSignals) microSignalMap.set(s.symbol, s);

  const washMap = new Map<string, WashRiskAlert>();
  for (const w of washAlerts) washMap.set(w.symbol, w);

  // 7. Build Volatility-Parity Asymmetric Setups across active equities
  const setups: ProAlphaSetup[] = [];
  for (const px of activeRows) {
    const sym = px.symbol.toUpperCase();
    // Minimum institutional liquidity screen: >= Rs 75 Lakh session turnover (or 20D avg >= 75L)
    if (px.turnover < 7_500_000 && (px.avg_turn_20 ?? 0) < 7_500_000) continue;
    if (px.close <= 0) continue;

    const agg = microMap.get(sym);
    const selfCrossPct = agg && agg.totalAmt > 0 ? round1((agg.selfCrossAmt / agg.totalAmt) * 100) : 0;
    // Disqualify heavily wash-printed stocks from top asymmetric picks
    if (selfCrossPct >= 22) continue;

    const sector = getNepseSector(sym, px.name);
    const ret5dPct = round2(px.ret_5d ?? 0);
    const ret20dPct = round2(px.ret_20d ?? 0);
    const pctOf52wHigh = px.w52_high > 0 ? round1((px.close / px.w52_high) * 100) : 0;
    const rsi14 = round1(px.rsi14 ?? 50);
    const atr14 = round2(px.atr14 && px.atr14 > 0 ? px.atr14 : px.close * 0.025);
    const atrPct = round2((atr14 / px.close) * 100);
    const upDownVol20 = round2(px.up_down_vol_ratio_20 ?? 1);
    const aboveSma20 = px.sma20 !== null ? px.close > px.sma20 : false;
    const aboveSma50 = px.sma50 !== null ? px.close > px.sma50 : false;

    const micro = microSignalMap.get(sym);
    const stealthBurstCount = micro?.stealthBurstCount ?? (agg?.stealthBursts ?? 0);
    const lateSweepSharePct =
      micro?.lateSweepSharePct ??
      (agg && agg.totalAmt > agg.selfCrossAmt
        ? round1((agg.lateAmt / (agg.totalAmt - agg.selfCrossAmt)) * 100)
        : 0);
    const closedAboveLateVwap = micro?.closedAboveLateVwap ?? false;

    // Alpha broker buyers on latest day
    const alphaBrokerBuyers: string[] = [];
    let alphaNet = 0;
    let crowdNet = 0;
    if (agg) {
      for (const [bId, net] of agg.brokerNet.entries()) {
        if (alphaIdSet.has(bId)) {
          alphaNet += net;
          if (net >= 1_000_000) alphaBrokerBuyers.push(`#${bId}`);
        }
        if (crowdIdSet.has(bId)) {
          crowdNet += net;
        }
      }
    }
    const smartVsCrowdSpreadCr = round2((alphaNet - crowdNet) / 1e7);

    const mRow = masterMap.get(sym);
    const masterScore = mRow ? round1(mRow.masterScore) : null;
    const marginOfSafetyPct = mRow?.valuation.marginOfSafetyPct ?? null;
    const roePct = mRow?.fundamentals.roePct ?? null;
    const pe = mRow?.valuation.pe ?? null;
    const fdSpreadPct = mRow?.valuation.fdSpreadPct ?? null;
    const lockInOverhangFlag = mRow?.fundamentals.lockInOverhangFlag ?? false;
    const eps = mRow?.earnings.eps ?? null;

    const turnoverThrustMult =
      px.avg_turn_20 && px.avg_turn_20 > 0 ? round2(px.turnover / px.avg_turn_20) : 1;
    const closePosPct = round1(px.close_pos_pct ?? 50);

    // Pure Volume & Institutional Tape Conviction (0-100)
    const volumeConvictionScore = Math.round(
      clamp(
        clamp((turnoverThrustMult - 0.8) * 18, 0, 24) +
          clamp((upDownVol20 - 1.0) * 14, -4, 24) +
          (closePosPct >= 65 ? 16 : closePosPct >= 48 ? 9 : closePosPct <= 25 ? -6 : 2) +
          clamp(stealthBurstCount * 3.0, 0, 15) +
          (closedAboveLateVwap ? 8 : 0) +
          clamp(smartVsCrowdSpreadCr * 11, -6, 15) -
          clamp(selfCrossPct * 1.4, 0, 35),
        0,
        100
      )
    );
    const volumeGatePassed =
      turnoverThrustMult >= 1.15 ||
      (volumeConvictionScore >= 46 && turnoverThrustMult >= 0.75) ||
      (stealthBurstCount >= 2 && turnoverThrustMult >= 0.75) ||
      (upDownVol20 >= 1.65 && turnoverThrustMult >= 0.85);

    // Real Fundamental & Regulatory Catalyst Note
    const catParts: string[] = [];
    const qtrDir = mRow?.comingQuarterOutlook?.direction;
    if (qtrDir && qtrDir !== 'Balanced' && qtrDir !== 'Insufficient Data') {
      catParts.push(`Qtr: ${qtrDir}`);
    }
    if (lockInOverhangFlag) {
      catParts.push('Lock-in overhang flagged');
    } else if (mRow?.regulatoryProfile?.upcomingComplianceDeadline) {
      catParts.push(`Reg deadline: ${mRow.regulatoryProfile.upcomingComplianceDeadline}`);
    }
    const lockAlert = mRow?.regulatoryProfile?.topAlerts?.find((a) =>
      a.title.toLowerCase().includes('lock')
    );
    if (lockAlert) {
      catParts.push(lockAlert.title.slice(0, 48));
    }
    if (Array.isArray(mRow?.actionTags) && mRow.actionTags.length > 0) {
      const interesting = mRow.actionTags.filter((t) => !t.startsWith('Next Qtr')).slice(0, 2);
      if (interesting.length > 0) catParts.push(interesting.join(', '));
    }
    const catalystNote = catParts.length > 0 ? catParts.join(' · ') : null;

    // Compute Pro Asymmetry Score (0-100) weighted for Trend, Volume Thrust, Tight Structure & Fundamental Quality
    const trendScore =
      (aboveSma20 ? 12 : 0) +
      (aboveSma50 ? 9 : 0) +
      (px.sma20 !== null && px.sma50 !== null && px.sma20 > px.sma50 ? 5 : 0) +
      clamp(ret20dPct * 1.2, -8, 15);
    const volumeFlowScore = round1(volumeConvictionScore * 0.36);
    const structureScore =
      (pctOf52wHigh >= 88 && pctOf52wHigh <= 99.5 ? 9 : pctOf52wHigh >= 75 ? 5 : 0) +
      (atrPct <= 2.8 ? 7 : atrPct <= 3.6 ? 4 : 0) +
      (rsi14 >= 44 && rsi14 <= 68 ? 6 : rsi14 <= 36 && aboveSma50 ? 7 : 0);

    let fundamentalBoost = 0;
    let trapPenalty = 0;
    const isValuationTrap =
      Boolean(mRow?.hasFundamentalData) &&
      ((eps !== null && eps <= 0) ||
        (pe !== null && pe > 75) ||
        (roePct !== null && roePct < 7 && pe !== null && pe > 30));

    if (mRow?.hasFundamentalData) {
      if (roePct !== null && roePct >= 15 && pe !== null && pe > 0 && pe <= 28) {
        fundamentalBoost += 14;
      } else if (masterScore !== null && masterScore >= 65) {
        fundamentalBoost += 9;
      } else if (masterScore !== null && masterScore >= 55) {
        fundamentalBoost += 4;
      }
      if (marginOfSafetyPct !== null && marginOfSafetyPct >= 8) {
        fundamentalBoost += 6;
      }
      if (fdSpreadPct !== null && fdSpreadPct > 0) {
        fundamentalBoost += 5;
      }
      if (
        mRow.comingQuarterOutlook.direction === 'Blow Up' ||
        mRow.comingQuarterOutlook.direction === 'Moderate Upside'
      ) {
        fundamentalBoost += 5;
      }
      if (isValuationTrap) {
        trapPenalty += pe !== null && pe > 95 ? 24 : 18;
      } else if (roePct !== null && roePct < 8 && fdSpreadPct !== null && fdSpreadPct < -1.5) {
        trapPenalty += 8;
      }
    }

    const penalties =
      clamp(selfCrossPct * 1.2, 0, 22) +
      (lockInOverhangFlag ? 8 : 0) +
      trapPenalty +
      (px.diff_pct >= 8.5 ? 12 : 0); // avoid chasing near +10% circuit

    const proScore = Math.round(
      clamp(trendScore + volumeFlowScore + structureScore + fundamentalBoost - penalties, 0, 100)
    );
    if (proScore < 42) continue;

    // Archetype tag
    let archetype: ProAlphaSetup['archetype'] = 'RS Institutional Leader';
    if (marginOfSafetyPct !== null && marginOfSafetyPct >= 8 && roePct !== null && roePct >= 12 && proScore >= 55) {
      archetype = 'Value + Flow Confluence';
    } else if (rsi14 <= 43 && aboveSma50 && upDownVol20 >= 1.5) {
      archetype = 'Stealth Pullback Absorption';
    } else if (smartVsCrowdSpreadCr >= 0.45 && alphaBrokerBuyers.length >= 1) {
      archetype = 'Alpha Broker Divergence';
    }

    // ATR Volatility-Parity Position Sizing
    const entryPrice = round1(px.close);
    const stopDistance = Math.max(atr14 * 1.5, entryPrice * 0.032);
    const stopLoss = round1(Math.max(entryPrice * 0.85, entryPrice - stopDistance));
    const breakevenFeePrice = round1(entryPrice * (1 + NEPSE_ROUND_TRIP_FEE));

    const netLoss = Math.max(1, entryPrice * (1 + 0.0043) - stopLoss * (1 - 0.0042));
    const target1 = round1((entryPrice * (1 + 0.0043) + netLoss * 2.2) / (1 - 0.0042));
    const target2 = round1((entryPrice * (1 + 0.0043) + netLoss * 3.5) / (1 - 0.0042));

    const netReward1 = Math.max(0, target1 * (1 - 0.0042) - entryPrice * (1 + 0.0043));
    const netReward2 = Math.max(0, target2 * (1 - 0.0042) - entryPrice * (1 + 0.0043));
    const netRrT1 = round2(netReward1 / netLoss);
    const netRrT2 = round2(netReward2 / netLoss);

    const maxRiskNpr = (capitalNpr * effectiveRiskPct) / 100;
    const rawShares = Math.floor(maxRiskNpr / netLoss);
    const maxPositionCapNpr = capitalNpr * (regimeId === 'PRESERVATION' ? 0.15 : 0.2);
    const capLimitedShares = Math.floor(maxPositionCapNpr / (entryPrice * (1 + 0.0043)));
    const recommendedShares = Math.max(10, Math.floor(Math.min(rawShares, capLimitedShares) / 10) * 10);
    const recommendedCostNpr = Math.round(recommendedShares * entryPrice * (1 + 0.0043));
    const riskAmountNpr = Math.round(recommendedShares * netLoss);
    const allocationPctOfCapital = round1((recommendedCostNpr / capitalNpr) * 100);

    const reasons: string[] = [];
    if (turnoverThrustMult >= 1.35 || upDownVol20 >= 1.35) {
      reasons.push(
        `Volume conviction: ${turnoverThrustMult}x 20D turnover thrust · U/D Vol ${upDownVol20}x · Close in top ${closePosPct}% of range`
      );
    }
    if (aboveSma20 && aboveSma50) {
      reasons.push(
        `Leading tape: above 20/50-DMA with ${ret20dPct >= 0 ? '+' : ''}${ret20dPct}% 20D return (${pctOf52wHigh}% of 52W high)`
      );
    }
    if (stealthBurstCount >= 2 || closedAboveLateVwap) {
      reasons.push(
        `${stealthBurstCount} stealth 60s iceberg bursts · ${lateSweepSharePct}% clean closing-hour sweeps`
      );
    }
    if (alphaBrokerBuyers.length > 0 && smartVsCrowdSpreadCr > 0) {
      reasons.push(
        `Alpha brokers ${alphaBrokerBuyers.slice(0, 3).join(', ')} net buying (+${smartVsCrowdSpreadCr} Cr vs crowd)`
      );
    }
    if (roePct !== null && roePct >= 14 && pe !== null && pe > 0 && pe <= 28) {
      reasons.push(`Fundamental backing: ROE ${round1(roePct)}% at ${round1(pe)}x P/E`);
    } else if (marginOfSafetyPct !== null && marginOfSafetyPct >= 8) {
      reasons.push(`Valuation cushion: +${round1(marginOfSafetyPct)}% Margin of Safety`);
    }

    const cautions: string[] = [];
    if (isValuationTrap) {
      cautions.push(
        `Valuation trap guard: ${pe !== null ? `P/E ${round1(pe)}x` : ''}${roePct !== null ? ` · ROE ${round1(roePct)}%` : ''} — penalized for concentrated deployment`
      );
    }
    if (selfCrossPct >= 8) {
      cautions.push(`${selfCrossPct}% self-crossed turnover on latest session`);
    }
    if (lockInOverhangFlag) {
      cautions.push('Lock-in overhang flagged in company filings');
    }
    if (px.diff_pct >= 5) {
      cautions.push(
        `Extended intraday move (+${round1(px.diff_pct)}%); prefer pullback toward Rs ${round1(entryPrice - atr14 * 0.4)}`
      );
    }
    if (!mRow?.hasFundamentalData) {
      cautions.push('Quarterly/annual fundamental records pending sync — size strictly as technical trade');
    }

    setups.push({
      symbol: sym,
      name: px.name,
      sector,
      archetype,
      proScore,
      volumeConvictionScore,
      close: px.close,
      changePct: round2(px.diff_pct),
      turnoverCr: round2(px.turnover / 1e7),
      turnoverThrustMult,
      closePosPct,
      ret5dPct,
      ret20dPct,
      pctOf52wHigh,
      rsi14,
      atr14,
      atrPct,
      upDownVol20,
      aboveSma20,
      aboveSma50,
      stealthBurstCount,
      lateSweepSharePct,
      closedAboveLateVwap,
      selfCrossPct,
      alphaBrokerBuyers,
      smartVsCrowdSpreadCr,
      masterScore,
      marginOfSafetyPct,
      roePct,
      pe,
      lockInOverhangFlag,
      volumeGatePassed,
      catalystNote,
      entryPrice,
      stopLoss,
      breakevenFeePrice,
      target1,
      target2,
      netRrT1,
      netRrT2,
      recommendedShares,
      recommendedCostNpr,
      riskAmountNpr,
      allocationPctOfCapital,
      reasons,
      cautions,
    });
  }

  setups.sort(
    (a, b) =>
      b.proScore - a.proScore ||
      b.volumeConvictionScore - a.volumeConvictionScore ||
      b.turnoverCr - a.turnoverCr
  );

  // 7b. Concentration Deploy Engine (Volume-Catalyst Gate + Sector Correlation Cap + 3-Tranche Winner Pyramiding)
  const targetTotalEquityPct =
    allocationStyle === 'concentrated'
      ? regimeId === 'EXPANSION'
        ? 92
        : regimeId === 'SELECTIVE_ROTATION'
          ? 85
          : 65
      : recommendedMaxExposurePct;

  const nonTrapCandidates = setups.filter((s) => {
    const severeTrap =
      (s.pe !== null && s.pe > 75) ||
      (s.roePct !== null && s.roePct < 6 && s.pe !== null && s.pe > 25);
    return !severeTrap;
  });

  // Prioritize active volume-backed setups before quiet-volume setups
  const volumeBackedNonTraps = nonTrapCandidates.filter((s) => s.volumeGatePassed);
  const quietNonTraps = nonTrapCandidates.filter((s) => !s.volumeGatePassed);
  const orderedCandidatePool = [
    ...volumeBackedNonTraps,
    ...quietNonTraps,
    ...setups.filter((s) => !nonTrapCandidates.includes(s)),
  ];

  // Enforce Sector Concentration Cap (max 2 picks per sector in Sniper/Core, max 3 in Wide/Expansion)
  const maxPerSectorCount =
    regimeId === 'EXPANSION' || concentrationSlots >= 8 ? 3 : 2;
  const sectorPickCounts = new Map<string, number>();
  const topCoreSetups: ProAlphaSetup[] = [];
  const deferredForSectorCap: ProAlphaSetup[] = [];
  let sectorCapApplied = false;

  for (const s of orderedCandidatePool) {
    if (topCoreSetups.length >= concentrationSlots) break;
    const curSec = sectorPickCounts.get(s.sector) ?? 0;
    if (curSec >= maxPerSectorCount) {
      sectorCapApplied = true;
      deferredForSectorCap.push(s);
      continue;
    }
    topCoreSetups.push(s);
    sectorPickCounts.set(s.sector, curSec + 1);
  }
  // Fill any remaining slots only if universe doesn't have enough distinct sectors
  if (topCoreSetups.length < concentrationSlots) {
    for (const s of deferredForSectorCap) {
      if (topCoreSetups.length >= concentrationSlots) break;
      topCoreSetups.push(s);
    }
  }

  const minSelectedRankIdx = topCoreSetups.reduce(
    (maxIdx, s) => Math.max(maxIdx, nonTrapCandidates.indexOf(s)),
    -1
  );
  const quietLeadersDeferredCount =
    minSelectedRankIdx > 0
      ? quietNonTraps.filter((q) => nonTrapCandidates.indexOf(q) < minSelectedRankIdx).length
      : 0;

  const rawConvWeights = topCoreSetups.map((s, idx) => {
    const compositeEdge = s.proScore * 0.56 + s.volumeConvictionScore * 0.44;
    const rankDecay = Math.max(0.45, 1 - idx * 0.08);
    return Math.pow(Math.max(10, compositeEdge - 30), 1.45) * rankDecay;
  });
  const sumRawW = rawConvWeights.reduce((a, b) => a + b, 0) || 1;
  const maxSingleCapPct = concentrationSlots <= 3 ? 35 : concentrationSlots <= 5 ? 28 : 20;

  let cappedWeights = rawConvWeights.map((w) =>
    Math.min(maxSingleCapPct, (w / sumRawW) * targetTotalEquityPct)
  );
  // Redistribute any clipped weight smoothly to remaining uncapped slots once
  const clippedSum = cappedWeights.reduce((a, b) => a + b, 0);
  if (clippedSum > 0 && clippedSum < targetTotalEquityPct - 0.5) {
    const deficit = targetTotalEquityPct - clippedSum;
    const uncappedIndices = cappedWeights
      .map((w, idx) => ({ w, idx }))
      .filter((x) => x.w < maxSingleCapPct - 0.2);
    const uncappedSum = uncappedIndices.reduce((a, x) => a + x.w, 0);
    if (uncappedSum > 0) {
      for (const x of uncappedIndices) {
        cappedWeights[x.idx] = Math.min(
          maxSingleCapPct,
          cappedWeights[x.idx] + (x.w / uncappedSum) * deficit
        );
      }
    }
  }
  cappedWeights = cappedWeights.map((w) => round1(w));

  const corePicks: ConcentratedCorePick[] = [];
  let pilotTotalDeployedNpr = 0;
  let fullPyramidedCostNpr = 0;
  let pilotCombinedRiskNpr = 0;
  let projectedT2ProfitNpr = 0;
  const sectorWeightMap = new Map<string, { weightPct: number; picksCount: number }>();

  topCoreSetups.forEach((setup, idx) => {
    const weightPct = cappedWeights[idx] ?? 0;
    const budgetNpr = (capitalNpr * weightPct) / 100;
    const unitBuyCost = setup.entryPrice * (1 + 0.0043);
    const rawTargetShares = Math.floor(budgetNpr / Math.max(1, unitBuyCost));
    const fullTargetShares = Math.max(10, Math.floor(rawTargetShares / 10) * 10);

    // 3-Tranche Pyramid Split: 40% Pilot -> 35% Confirm Add -> 25% Press Winner
    const pilotShares = Math.max(10, Math.floor((fullTargetShares * 0.4) / 10) * 10);
    const remAfterPilot = Math.max(0, fullTargetShares - pilotShares);
    const add1Shares =
      remAfterPilot >= 20
        ? Math.max(10, Math.floor((fullTargetShares * 0.35) / 10) * 10)
        : remAfterPilot;
    const add2Shares = Math.max(0, fullTargetShares - pilotShares - add1Shares);

    const actualFullShares = pilotShares + add1Shares + add2Shares;
    const add1Trigger = round1(
      setup.entryPrice + Math.max(setup.atr14 * 0.75, setup.entryPrice * 0.022)
    );
    const add2Trigger = round1(
      add1Trigger + Math.max(setup.atr14 * 0.85, setup.entryPrice * 0.028)
    );

    const pilotStop = setup.stopLoss;
    const confirmStop = round1(setup.entryPrice * 1.011); // Fee-breakeven on initial pilot + cushion
    const pressStop = round1(
      setup.entryPrice + Math.max(setup.atr14 * 0.65, setup.entryPrice * 0.022)
    );

    const pilotCostNpr = Math.round(pilotShares * setup.entryPrice * (1 + 0.0043));
    const add1CostNpr = Math.round(add1Shares * add1Trigger * (1 + 0.0043));
    const add2CostNpr = Math.round(add2Shares * add2Trigger * (1 + 0.0043));
    const thisFullCostNpr = pilotCostNpr + add1CostNpr + add2CostNpr;

    const perPilotNetLoss = Math.max(
      1,
      setup.entryPrice * (1 + 0.0043) - pilotStop * (1 - 0.0042)
    );
    const pilotRiskNpr = Math.round(pilotShares * perPilotNetLoss);
    const pilotRiskPctOfCapital = round2((pilotRiskNpr / capitalNpr) * 100);

    // Ensure targets stay above Tranche 3 trigger so full pyramid makes real profit
    const effectiveT1 = round1(Math.max(setup.target1, add2Trigger * 1.04));
    const effectiveT2 = round1(Math.max(setup.target2, add2Trigger * 1.11));

    const sellAtT1Proceeds = actualFullShares * effectiveT1 * (1 - 0.0042);
    const sellAtT2Proceeds = actualFullShares * effectiveT2 * (1 - 0.0042);
    const fullProfitAtT1Npr = Math.round(sellAtT1Proceeds - thisFullCostNpr);
    const fullProfitAtT2Npr = Math.round(sellAtT2Proceeds - thisFullCostNpr);
    const rewardToPilotRiskRatio = round1(
      Math.max(0, fullProfitAtT2Npr) / Math.max(1, pilotRiskNpr)
    );

    const tranches: PyramidTranche[] = [
      {
        trancheNumber: 1,
        label: 'Pilot Entry',
        portionPct: actualFullShares > 0 ? round1((pilotShares / actualFullShares) * 100) : 40,
        shares: pilotShares,
        triggerPrice: setup.entryPrice,
        stopAfterFill: pilotStop,
        stopNote: `Initial 1.5x ATR stop (only ${pilotRiskPctOfCapital}% acct risk)`,
        trancheCostNpr: pilotCostNpr,
        cumulativeAllocationPct: round1((pilotCostNpr / capitalNpr) * 100),
      },
      {
        trancheNumber: 2,
        label: 'Volume Confirm Add',
        portionPct: actualFullShares > 0 ? round1((add1Shares / actualFullShares) * 100) : 35,
        shares: add1Shares,
        triggerPrice: add1Trigger,
        stopAfterFill: confirmStop,
        stopNote: 'Ratchet Stop to Fee-BE (+1.1%) — risk-free scale-up',
        trancheCostNpr: add1CostNpr,
        cumulativeAllocationPct: round1(((pilotCostNpr + add1CostNpr) / capitalNpr) * 100),
      },
      {
        trancheNumber: 3,
        label: 'Press Winner Add',
        portionPct: actualFullShares > 0 ? round1((add2Shares / actualFullShares) * 100) : 25,
        shares: add2Shares,
        triggerPrice: add2Trigger,
        stopAfterFill: pressStop,
        stopNote: 'Trail Stop +0.65x ATR above Pilot — profit locked',
        trancheCostNpr: add2CostNpr,
        cumulativeAllocationPct: round1((thisFullCostNpr / capitalNpr) * 100),
      },
    ];

    pilotTotalDeployedNpr += pilotCostNpr;
    fullPyramidedCostNpr += thisFullCostNpr;
    pilotCombinedRiskNpr += pilotRiskNpr;
    projectedT2ProfitNpr += Math.max(0, fullProfitAtT2Npr);

    const secEntry = sectorWeightMap.get(setup.sector) ?? { weightPct: 0, picksCount: 0 };
    secEntry.weightPct = round1(secEntry.weightPct + weightPct);
    secEntry.picksCount += 1;
    sectorWeightMap.set(setup.sector, secEntry);

    const edgeParts: string[] = [];
    edgeParts.push(`${setup.turnoverThrustMult}x 20D turnover thrust`);
    if (setup.stealthBurstCount >= 2) edgeParts.push(`${setup.stealthBurstCount} stealth bursts`);
    if (setup.roePct !== null && setup.pe !== null) {
      edgeParts.push(`ROE ${round1(setup.roePct)}% @ ${round1(setup.pe)}x P/E`);
    }
    edgeParts.push(`Asymmetry ${rewardToPilotRiskRatio}:1 vs Pilot Risk`);

    corePicks.push({
      rank: idx + 1,
      setup,
      convictionWeightPct: weightPct,
      fullTargetShares: actualFullShares,
      fullTargetCostNpr: thisFullCostNpr,
      pilotShares,
      pilotCostNpr,
      pilotRiskNpr,
      pilotRiskPctOfCapital,
      fullProfitAtT1Npr,
      fullProfitAtT2Npr,
      rewardToPilotRiskRatio,
      tranches,
      concentrationEdgeSummary: edgeParts.join(' · '),
    });
  });

  const topSectorFocus = [...sectorWeightMap.entries()]
    .map(([sector, info]) => ({ sector, ...info }))
    .sort((a, b) => b.weightPct - a.weightPct);

  const concentrationPlan: ConcentrationPlanSummary = {
    slotsRequested: concentrationSlots,
    allocationStyle,
    targetTotalEquityPct,
    cashBufferPct: round1(Math.max(0, 100 - targetTotalEquityPct)),
    pilotTotalDeployedNpr,
    pilotTotalDeployedPct: round1((pilotTotalDeployedNpr / capitalNpr) * 100),
    fullPyramidedCostNpr,
    fullPyramidedPct: round1((fullPyramidedCostNpr / capitalNpr) * 100),
    pilotCombinedRiskNpr,
    pilotCombinedRiskPct: round2((pilotCombinedRiskNpr / capitalNpr) * 100),
    projectedT2ProfitNpr,
    topSectorFocus,
    volumeGateActive: volumeBackedNonTraps.length > 0,
    quietLeadersDeferredCount,
    sectorCapApplied,
    maxPerSectorCount,
    picks: corePicks,
  };

  // 7c. Held Position Press-or-Cut Advisor
  const topLeaderSymbol = corePicks[0]?.setup.symbol ?? setups[0]?.symbol ?? null;
  const positionActions: HeldPositionActionAdvice[] = openPositions.map((pos) => {
    const sym = pos.symbol.toUpperCase();
    const px = priceMap.get(sym);
    const agg = microMap.get(sym);
    const currentPrice = round1(pos.liveLtp || px?.close || pos.entryPrice);
    const atr = round2(px?.atr14 && px.atr14 > 0 ? px.atr14 : currentPrice * 0.025);
    const thrust = px && px.avg_turn_20 && px.avg_turn_20 > 0 ? round2(px.turnover / px.avg_turn_20) : 1;
    const udVol = round2(px?.up_down_vol_ratio_20 ?? 1);
    const selfCrossPct = agg && agg.totalAmt > 0 ? round1((agg.selfCrossAmt / agg.totalAmt) * 100) : 0;
    const above20 = px?.sma20 !== null && px?.sma20 !== undefined ? currentPrice > px.sma20 : true;

    let smartNet = 0;
    let crowdNet = 0;
    if (agg) {
      for (const [bId, net] of agg.brokerNet.entries()) {
        if (alphaIdSet.has(bId)) smartNet += net;
        if (crowdIdSet.has(bId)) crowdNet += net;
      }
    }
    const spreadCr = round2((smartNet - crowdNet) / 1e7);

    const pnlPct = round2(
      pos.unrealizedNetPnlPct ?? ((currentPrice - pos.entryPrice) / Math.max(1, pos.entryPrice)) * 100
    );
    const pnlNpr = Math.round(
      pos.unrealizedNetPnlNpr ?? (currentPrice - pos.entryPrice) * pos.shares
    );

    let verdict: HeldPositionActionAdvice['verdict'] = 'HOLD & TRAIL';
    let suggestedAddShares = 0;
    let suggestedAddCostNpr = 0;
    let recommendedNewStopLoss = round1(Math.max(pos.stopLoss, currentPrice - atr * 1.4));
    let rationale = '';

    if (pnlPct >= 2.0 && above20 && (thrust >= 1.15 || udVol >= 1.25) && selfCrossPct < 14 && spreadCr >= -0.25) {
      verdict = 'PYRAMID ADD';
      const targetAdd = Math.max(10, Math.floor((pos.shares * 0.5) / 10) * 10);
      suggestedAddShares = targetAdd;
      suggestedAddCostNpr = Math.round(targetAdd * currentPrice * (1 + 0.0043));
      recommendedNewStopLoss = round1(Math.max(pos.stopLoss, pos.entryPrice * 1.012, currentPrice - atr * 1.3));
      rationale = `Winner (${pnlPct >= 0 ? '+' : ''}${pnlPct}%) with ${thrust}x volume thrust & ${udVol}x U/D Vol. Press +${targetAdd} sh & raise stop to ${recommendedNewStopLoss}.`;
    } else if (
      pnlPct <= -3.5 ||
      selfCrossPct >= 16 ||
      (!above20 && udVol < 0.95) ||
      spreadCr < -0.6
    ) {
      verdict = 'CUT / ROTATE TO LEADER';
      recommendedNewStopLoss = round1(Math.max(pos.stopLoss, currentPrice - atr * 0.8));
      rationale =
        selfCrossPct >= 16
          ? `Elevated ${selfCrossPct}% self-cross churn — trim/exit and rotate capital into ${topLeaderSymbol || 'top leader'}.`
          : `Weak tape (${pnlPct}%, U/D ${udVol}x, Smart Spread ${spreadCr} Cr) — free dead capital to concentrate in ${topLeaderSymbol || 'top setup'}.`;
    } else {
      recommendedNewStopLoss = round1(
        Math.max(pos.stopLoss, pnlPct >= 1.5 ? pos.entryPrice * 1.009 : currentPrice - atr * 1.5)
      );
      rationale = `Intact trend (${pnlPct >= 0 ? '+' : ''}${pnlPct}%). Hold core size and trail stop at ${recommendedNewStopLoss}.`;
    }

    return {
      posId: pos.id,
      symbol: sym,
      sector: pos.sector,
      shares: pos.shares,
      entryPrice: pos.entryPrice,
      currentPrice,
      unrealizedPnlNpr: pnlNpr,
      unrealizedPnlPct: pnlPct,
      currentStopLoss: pos.stopLoss,
      recommendedNewStopLoss,
      verdict,
      suggestedAddShares,
      suggestedAddCostNpr,
      turnoverThrustMult: thrust,
      upDownVol20: udVol,
      selfCrossPct,
      rationale,
      rotateCandidateSymbol: verdict === 'CUT / ROTATE TO LEADER' && topLeaderSymbol !== sym ? topLeaderSymbol : null,
    };
  });

  // 8. Sector Regime & Capital Rotation Matrix
  const secAcc = new Map<
    string,
    {
      count: number;
      above20: number;
      sumRet5: number;
      sumRet20: number;
      turnAmt: number;
      smartNetAmt: number;
      selfCrossWeighted: number;
      totalFsAmt: number;
      leaderSym: string | null;
      leaderRet20: number | null;
    }
  >();

  for (const px of activeRows) {
    const sector = getNepseSector(px.symbol, px.name);
    const cur = secAcc.get(sector) ?? {
      count: 0,
      above20: 0,
      sumRet5: 0,
      sumRet20: 0,
      turnAmt: 0,
      smartNetAmt: 0,
      selfCrossWeighted: 0,
      totalFsAmt: 0,
      leaderSym: null,
      leaderRet20: null,
    };
    cur.count += 1;
    if (px.sma20 !== null && px.close > px.sma20) cur.above20 += 1;
    cur.sumRet5 += px.ret_5d ?? 0;
    cur.sumRet20 += px.ret_20d ?? 0;
    cur.turnAmt += px.turnover;

    const r20 = px.ret_20d ?? -999;
    if (px.turnover >= 5_000_000 && (cur.leaderRet20 === null || r20 > cur.leaderRet20)) {
      cur.leaderRet20 = round1(r20);
      cur.leaderSym = px.symbol.toUpperCase();
    }

    const agg = microMap.get(px.symbol.toUpperCase());
    if (agg) {
      cur.selfCrossWeighted += agg.selfCrossAmt;
      cur.totalFsAmt += agg.totalAmt;
      for (const [bId, net] of agg.brokerNet.entries()) {
        if (alphaIdSet.has(bId)) cur.smartNetAmt += net;
      }
    }
    secAcc.set(sector, cur);
  }

  const sectorMatrix: SectorRegimeRow[] = [];
  for (const [sector, s] of secAcc.entries()) {
    if (s.count === 0) continue;
    const abovePct = round1((s.above20 / s.count) * 100);
    const avgRet5dPct = round2(s.sumRet5 / s.count);
    const avgRet20dPct = round2(s.sumRet20 / s.count);
    const avgSelfCrossPct = s.totalFsAmt > 0 ? round1((s.selfCrossWeighted / s.totalFsAmt) * 100) : 0;

    let posture: SectorRegimeRow['posture'] = 'Defensive';
    if (abovePct >= 45 && avgRet20dPct >= 0) posture = 'Leading';
    else if (avgRet5dPct > 0.3 && abovePct >= 25) posture = 'Rotating In';
    else if (abovePct < 18 && avgRet20dPct < -3) posture = 'Weak / Avoid';

    sectorMatrix.push({
      sector,
      stockCount: s.count,
      aboveSma20Pct: abovePct,
      avgRet5dPct,
      avgRet20dPct,
      turnoverCr: round2(s.turnAmt / 1e7),
      cleanNetSmartCr: round2(s.smartNetAmt / 1e7),
      avgSelfCrossPct,
      topLeaderSymbol: s.leaderSym,
      topLeaderRet20dPct: s.leaderRet20,
      posture,
    });
  }

  sectorMatrix.sort((a, b) => b.aboveSma20Pct - a.aboveSma20Pct || b.avgRet20dPct - a.avgRet20dPct);

  const livePositionProximity: LivePositionProximityRow[] = openPositions.map((pos) => {
    const sym = pos.symbol.toUpperCase();
    const px = priceMap.get(sym);
    const live = liveStocksMap.get(sym);
    const currentPrice = round1(live?.ltp || pos.liveLtp || px?.close || pos.entryPrice);
    const distanceToStopPct = round2(
      ((currentPrice - pos.stopLoss) / Math.max(1, currentPrice)) * 100
    );
    const plan = Array.isArray(pos.pyramidPlan) ? pos.pyramidPlan : [];
    const armed = plan
      .filter((t) => t.status === 'armed')
      .sort((a, b) => a.trancheNumber - b.trancheNumber);
    const filled = plan.filter((t) => t.status === 'filled');
    const nextArmed = armed[0] ?? null;
    const distanceToTriggerPct = nextArmed
      ? round2(((nextArmed.triggerPrice - currentPrice) / Math.max(1, currentPrice)) * 100)
      : null;
    const liveRto = live ? round2(Math.max(live.rto ?? 0, live.turnoverSpikeRatio1d ?? 0)) : null;

    let statusLabel = 'Core Hold';
    if (distanceToStopPct <= 0.5) statusLabel = 'Near Stop Risk';
    else if (nextArmed && distanceToTriggerPct !== null && distanceToTriggerPct <= 0.8) {
      statusLabel = `T${nextArmed.trancheNumber} Trigger Imminent`;
    } else if (filled.length > 0) {
      statusLabel = `T${filled[filled.length - 1].trancheNumber} Pyramided`;
    } else if (nextArmed) {
      statusLabel = `T${nextArmed.trancheNumber} Armed`;
    }

    return {
      posId: pos.id,
      symbol: sym,
      currentPrice,
      stopLoss: pos.stopLoss,
      distanceToStopPct,
      nextTrancheNumber: nextArmed ? nextArmed.trancheNumber : null,
      nextTriggerPrice: nextArmed ? nextArmed.triggerPrice : null,
      distanceToTriggerPct,
      armedTranchesCount: armed.length,
      filledTranchesCount: filled.length,
      liveRto,
      statusLabel,
    };
  });

  const walkForwardBacktest = params.skipBacktest
    ? null
    : runConcentrationWalkForward({
        marketStore,
        equitySet,
        capitalNpr,
        concentrationSlots,
        maxSessions: 110,
      });

  return {
    generatedAt: new Date().toISOString(),
    capitalNpr,
    riskPerTradePct: effectiveRiskPct,
    concentrationSlots,
    allocationStyle,
    regime,
    concentrationPlan,
    positionActions,
    livePositionProximity,
    walkForwardBacktest,
    setups: setups.slice(0, 25),
    stealthSignals: stealthSignals.slice(0, 20),
    alphaBrokers,
    crowdBrokers,
    washAlerts: washAlerts.slice(0, 20),
    sectorMatrix,
    dataFootprint: {
      priceRowsCount: priceCounts.cnt,
      floorsheetContractsCount: fsCountObj.cnt,
      floorsheetDateRange: latestFsDate ? `${earliestFsDate} -> ${latestFsDate}` : 'No sessions',
      priceDateRange: latestDate ? `${firstDate} -> ${latestDate}` : 'No sessions',
    },
  };
}
