import { getAppDb } from '../db/bootstrap.ts';
import { getSmartBrokerSymbolGuard } from '../floorSheet/smartBrokerTrapEngine.ts';
import type { SmartBrokerSymbolGuard } from '../../src/types/smartBrokerGuard.ts';
import type {
  UnifiedDecisionVerdict,
  UnifiedEventCountdown,
  UnifiedMarginSummary,
  UnifiedMutualFundSummary,
  UnifiedVerdictAction,
  UnifiedVote,
} from '../../src/types/tradeDesk.ts';
import { calcNepseBuyCost, calcNepseSellProceeds } from '../../src/utils/nepseFees.ts';
import type { MarketPulseResponse, SectorRotationRow } from '../../src/types/marketPulse.ts';

export interface UnifiedDecisionDataBundle {
  referenceDate: string;
  hasFloorsheetData: boolean;
  mfBySymbol: Map<string, UnifiedMutualFundSummary>;
  marginBySymbol: Map<string, UnifiedMarginSummary>;
  eventsBySymbol: Map<string, UnifiedEventCountdown[]>;
  marketPulse?: MarketPulseResponse | null;
}

interface MfAggRow {
  stock_symbol: string;
  month_key: string;
  month_label: string | null;
  bs_ordinal: number | null;
  scheme_count: number;
  total_shares: number;
}

interface MarginEligibleRow {
  symbol: string;
}

interface MarginSnapRow {
  symbol: string;
  business_date: string;
  quantity: number | null;
  amount_invested: number | null;
  avg_margin_price: number | null;
}

interface CorpActionRow {
  symbol: string;
  action_type: string | null;
  book_closure_date: string | null;
  headline: string | null;
  payload_json: string | null;
}

interface LockInRow {
  symbol: string;
  unlock_date: string | null;
  category: string | null;
  headline: string | null;
  payload_json: string | null;
}

function diffDaysIso(targetDate: string | null | undefined, refDate: string): number | null {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}/.test(targetDate) || !/^\d{4}-\d{2}-\d{2}/.test(refDate)) {
    return null;
  }
  const t = Date.parse(`${targetDate.slice(0, 10)}T00:00:00Z`);
  const r = Date.parse(`${refDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(r)) return null;
  return Math.round((t - r) / 86_400_000);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function shortDate(d: string | null | undefined): string {
  if (!d) return 'N/A';
  return d.slice(0, 10);
}

export function loadUnifiedDecisionDataBundle(
  dataDir: string,
  referenceDate: string
): UnifiedDecisionDataBundle {
  const mfBySymbol = new Map<string, UnifiedMutualFundSummary>();
  const marginBySymbol = new Map<string, UnifiedMarginSummary>();
  const eventsBySymbol = new Map<string, UnifiedEventCountdown[]>();
  let hasFloorsheetData = false;

  try {
    const db = getAppDb(dataDir);

    // 0. Fast check whether floorsheet tables hold any contracts/sessions
    try {
      const fsRow = db
        .prepare('SELECT COUNT(*) AS c FROM floorsheet_sessions')
        .get<{ c: number }>();
      hasFloorsheetData = Number(fsRow?.c ?? 0) > 0;
    } catch {
      hasFloorsheetData = false;
    }

    // 1. Mutual Fund monthly holdings aggregated per symbol & month
    try {
      const mfRows = db
        .prepare(
          `SELECT UPPER(stock_symbol) AS stock_symbol,
                  month_key,
                  MAX(month_label) AS month_label,
                  MAX(bs_ordinal) AS bs_ordinal,
                  COUNT(DISTINCT scheme_symbol) AS scheme_count,
                  SUM(COALESCE(shares, 0)) AS total_shares
           FROM mutual_fund_monthly_holdings
           WHERE stock_symbol IS NOT NULL AND TRIM(stock_symbol) != ''
           GROUP BY UPPER(stock_symbol), month_key
           ORDER BY UPPER(stock_symbol) ASC, COALESCE(MAX(bs_ordinal), 0) DESC, month_key DESC`
        )
        .all<MfAggRow>();

      const grouped = new Map<string, MfAggRow[]>();
      for (const row of mfRows) {
        const sym = row.stock_symbol.trim();
        if (!sym) continue;
        const arr = grouped.get(sym) ?? [];
        if (arr.length < 2) arr.push(row);
        grouped.set(sym, arr);
      }

      for (const [sym, arr] of grouped.entries()) {
        const latest = arr[0];
        const prev = arr[1] ?? null;
        const momSharesDeltaPct =
          prev && prev.total_shares > 0
            ? round2(((latest.total_shares - prev.total_shares) / prev.total_shares) * 100)
            : null;
        const momSchemesDelta = prev ? latest.scheme_count - prev.scheme_count : null;
        mfBySymbol.set(sym, {
          schemeCount: Number(latest.scheme_count ?? 0),
          totalShares: Math.round(Number(latest.total_shares ?? 0)),
          latestMonthKey: latest.month_key ?? null,
          latestMonthLabel: latest.month_label ?? null,
          prevMonthKey: prev?.month_key ?? null,
          momSharesDeltaPct,
          momSchemesDelta,
        });
      }
    } catch {
      // Table absent or empty — leave empty map honestly
    }

    // 2. Margin eligibility + latest 2 margin trade snapshots per symbol
    try {
      const eligRows = db
        .prepare(`SELECT UPPER(symbol) AS symbol FROM margin_eligible_securities WHERE symbol IS NOT NULL`)
        .all<MarginEligibleRow>();
      const eligibleSet = new Set(eligRows.map((r) => r.symbol.trim()).filter(Boolean));

      const snapRows = db
        .prepare(
          `SELECT UPPER(symbol) AS symbol,
                  business_date,
                  SUM(COALESCE(quantity, 0)) AS quantity,
                  SUM(COALESCE(amount_invested, 0)) AS amount_invested,
                  AVG(avg_margin_price) AS avg_margin_price
           FROM margin_trade_snapshots
           WHERE symbol IS NOT NULL AND TRIM(symbol) != ''
           GROUP BY UPPER(symbol), business_date
           ORDER BY UPPER(symbol) ASC, business_date DESC`
        )
        .all<MarginSnapRow>();

      const grouped = new Map<string, MarginSnapRow[]>();
      for (const row of snapRows) {
        const sym = row.symbol.trim();
        if (!sym) continue;
        const arr = grouped.get(sym) ?? [];
        if (arr.length < 2) arr.push(row);
        grouped.set(sym, arr);
      }

      const allSyms = new Set([...eligibleSet, ...grouped.keys()]);
      for (const sym of allSyms) {
        const arr = grouped.get(sym) ?? [];
        const latest = arr[0] ?? null;
        const prev = arr[1] ?? null;
        const latestQty = Math.round(Number(latest?.quantity ?? 0));
        const prevQty = Math.round(Number(prev?.quantity ?? 0));
        const qtyChangePct =
          latest && prev && prevQty > 0
            ? round2(((latestQty - prevQty) / prevQty) * 100)
            : null;
        marginBySymbol.set(sym, {
          isEligible: eligibleSet.has(sym),
          latestDate: latest?.business_date ?? null,
          prevDate: prev?.business_date ?? null,
          latestQuantity: latestQty,
          latestAmountCr: round2(Number(latest?.amount_invested ?? 0) / 1e7),
          avgMarginPrice:
            latest?.avg_margin_price !== null && latest?.avg_margin_price !== undefined
              ? round2(Number(latest.avg_margin_price))
              : null,
          qtyChangePct,
        });
      }
    } catch {
      // Table absent or empty
    }

    const pushEvent = (sym: string, ev: UnifiedEventCountdown) => {
      const list = eventsBySymbol.get(sym) ?? [];
      list.push(ev);
      eventsBySymbol.set(sym, list);
    };

    // 3. Upcoming Book Close & AGM countdowns ([-3, +45] days)
    try {
      const corpRows = db
        .prepare(
          `SELECT UPPER(symbol) AS symbol, action_type, book_closure_date, headline, payload_json
           FROM corporate_actions
           WHERE symbol IS NOT NULL AND book_closure_date IS NOT NULL
           ORDER BY book_closure_date DESC
           LIMIT 400`
        )
        .all<CorpActionRow>();

      for (const row of corpRows) {
        const sym = row.symbol.trim();
        const bcDate = row.book_closure_date?.slice(0, 10) ?? null;
        const bcDays = diffDaysIso(bcDate, referenceDate);
        if (bcDate && bcDays !== null && bcDays >= -2 && bcDays <= 45) {
          pushEvent(sym, {
            kind: 'BOOK_CLOSE',
            label: bcDays === 0 ? 'Book Close TODAY' : bcDays < 0 ? `Book Close ${Math.abs(bcDays)}d ago` : `Book Close in ${bcDays}d`,
            date: bcDate,
            daysUntil: bcDays,
            severity: bcDays >= 0 && bcDays <= 7 ? 'warn' : 'info',
            detail: `${row.action_type || 'Corporate Action'} · ${bcDate}${row.headline ? ` — ${row.headline.slice(0, 90)}` : ''}`,
          });
        }
        if (row.payload_json) {
          try {
            const parsed = JSON.parse(row.payload_json) as { agmDate?: string | null };
            const agmDate = parsed.agmDate?.slice(0, 10) ?? null;
            const agmDays = diffDaysIso(agmDate, referenceDate);
            if (agmDate && agmDays !== null && agmDays >= 0 && agmDays <= 45) {
              pushEvent(sym, {
                kind: 'AGM',
                label: agmDays === 0 ? 'AGM TODAY' : `AGM in ${agmDays}d`,
                date: agmDate,
                daysUntil: agmDays,
                severity: 'info',
                detail: `AGM scheduled on ${agmDate}`,
              });
            }
          } catch {
            // ignore bad JSON
          }
        }
      }
    } catch {
      // Table absent
    }

    // 4. Upcoming Lock-In Unlock countdowns ([-3, +90] days)
    try {
      const lockRows = db
        .prepare(
          `SELECT UPPER(symbol) AS symbol, unlock_date, category, headline, payload_json
           FROM lock_in_events
           WHERE symbol IS NOT NULL AND unlock_date IS NOT NULL
           ORDER BY unlock_date DESC
           LIMIT 300`
        )
        .all<LockInRow>();

      for (const row of lockRows) {
        const sym = row.symbol.trim();
        const uDate = row.unlock_date?.slice(0, 10) ?? null;
        const uDays = diffDaysIso(uDate, referenceDate);
        if (uDate && uDays !== null && uDays >= -3 && uDays <= 90) {
          let pctNote = '';
          if (row.payload_json) {
            try {
              const parsed = JSON.parse(row.payload_json) as { pctOfTotalShares?: number };
              if (typeof parsed.pctOfTotalShares === 'number' && parsed.pctOfTotalShares > 0) {
                pctNote = ` (${parsed.pctOfTotalShares.toFixed(1)}% supply)`;
              }
            } catch {
              // ignore
            }
          }
          pushEvent(sym, {
            kind: 'LOCK_IN',
            label:
              uDays === 0
                ? 'Lock-in Unlocks TODAY'
                : uDays < 0
                  ? `Lock-in Unlocked ${Math.abs(uDays)}d ago`
                  : `Lock-in in ${uDays}d`,
            date: uDate,
            daysUntil: uDays,
            severity: uDays <= 30 ? 'danger' : 'warn',
            detail: `${row.category || 'Promoter/Lock-in'} unlock on ${uDate}${pctNote}`,
          });
        }
      }
    } catch {
      // Table absent
    }

    // Sort events per symbol by soonest date and dedupe identical kind+date
    for (const [sym, list] of eventsBySymbol.entries()) {
      const seen = new Set<string>();
      const unique = list
        .sort((a, b) => a.daysUntil - b.daysUntil)
        .filter((ev) => {
          const k = `${ev.kind}:${ev.date}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 4);
      eventsBySymbol.set(sym, unique);
    }
  } catch {
    // Graceful empty fallback if DB cannot be opened
  }

  return {
    referenceDate,
    hasFloorsheetData,
    mfBySymbol,
    marginBySymbol,
    eventsBySymbol,
  };
}

export function computeNepseNetRrAfterCosts(params: {
  entry: number;
  stopLoss: number;
  target1: number;
  shares: number;
  cgtRate?: number;
}): {
  netRrAfterCosts: number | null;
  netRewardPct: number | null;
  netRiskPct: number | null;
  cgtRatePct: number;
} {
  const cgtRate = params.cgtRate ?? 0.075;
  const cgtRatePct = round2(cgtRate * 100);
  const shares = Math.max(10, Math.round(params.shares || 100));
  if (
    !Number.isFinite(params.entry) ||
    !Number.isFinite(params.stopLoss) ||
    !Number.isFinite(params.target1) ||
    params.entry <= 0 ||
    params.stopLoss <= 0 ||
    params.target1 <= params.entry ||
    params.stopLoss >= params.entry
  ) {
    return { netRrAfterCosts: null, netRewardPct: null, netRiskPct: null, cgtRatePct };
  }

  const buy = calcNepseBuyCost(shares, params.entry, 0);
  if (buy.total <= 0) {
    return { netRrAfterCosts: null, netRewardPct: null, netRiskPct: null, cgtRatePct };
  }
  const sellWin = calcNepseSellProceeds(shares, params.target1, buy.total, 0, cgtRate);
  const sellStop = calcNepseSellProceeds(shares, params.stopLoss, buy.total, 0, cgtRate);

  const netReward = Math.max(0, sellWin.netProfit);
  const netRisk = Math.abs(Math.min(0, sellStop.netProfit));
  if (netRisk <= 0) {
    return { netRrAfterCosts: null, netRewardPct: null, netRiskPct: null, cgtRatePct };
  }

  return {
    netRrAfterCosts: round2(netReward / netRisk),
    netRewardPct: round2((netReward / buy.total) * 100),
    netRiskPct: round2((netRisk / buy.total) * 100),
    cgtRatePct,
  };
}

export interface IntradaySpikeGuardResult {
  level: 'NONE' | 'CAUTION' | 'HIGH';
  flags: string[];
  summary: string;
}

export function evaluateIntradaySpikeGuard(params: {
  changePct: number;
  rvolN: number;
  rsi14: number | null;
  ltp?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  vwap?: number | null;
  turnoverCr?: number | null;
}): IntradaySpikeGuardResult {
  const flags: string[] = [];
  const chg = Number(params.changePct ?? 0);
  const rvol = Number(params.rvolN ?? 0);
  const rsi = params.rsi14;
  const ltp = Number(params.ltp ?? 0);
  const high = Number(params.dayHigh ?? 0);
  const low = Number(params.dayLow ?? 0);
  const vwap = Number(params.vwap ?? 0);
  const turnCr = Number(params.turnoverCr ?? 0);

  let hasSevereSignal = false;

  // 1) Thin-volume green spike (price jumped on weak participation)
  if (chg >= 3.5 && rvol > 0 && rvol < 0.85) {
    flags.push(`Thin-vol spike (+${chg.toFixed(1)}% on ${rvol.toFixed(2)}x RVOL)`);
    if (chg >= 5.0 && rvol < 0.7) hasSevereSignal = true;
  }

  // 2) Upper-wick rejection (buyers absorbed/dumped intraday)
  if (high > low && ltp > 0 && ltp <= high) {
    const range = high - low;
    const rangePct = (range / low) * 100;
    const upperWickRatio = (high - ltp) / range;
    if (rangePct >= 3.0 && upperWickRatio >= 0.45) {
      flags.push(`Upper-wick rejection (${Math.round(upperWickRatio * 100)}% off high)`);
      if (upperWickRatio >= 0.65 && rangePct >= 4.0) hasSevereSignal = true;
    }
  }

  // 3) Below-VWAP fade (green vs prev close, red vs today's average buyer)
  if (vwap > 0 && ltp > 0 && chg >= 2.0 && ltp < vwap * 0.988) {
    const vwapDiffPct = ((ltp - vwap) / vwap) * 100;
    flags.push(`Below VWAP fade (${vwapDiffPct.toFixed(1)}%)`);
  }

  // 4) Low-liquidity manipulation trap
  if (turnCr > 0 && turnCr < 0.25 && chg >= 3.0) {
    flags.push(`Thin turnover (Rs ${(turnCr * 100).toFixed(0)}L)`);
  }

  // 5) Circuit/overextension chase
  if (chg >= 8.5 || (rsi !== null && rsi >= 78 && chg >= 3.0)) {
    flags.push(chg >= 8.5 ? `Near-circuit chase (+${chg.toFixed(1)}%)` : `Overbought chase (RSI ${Math.round(rsi!)})`);
  }

  const level: IntradaySpikeGuardResult['level'] =
    flags.length >= 2 || hasSevereSignal ? 'HIGH' : flags.length === 1 ? 'CAUTION' : 'NONE';

  return {
    level,
    flags,
    summary: flags.length > 0 ? flags.join(' · ') : 'Clean price/volume action',
  };
}

function findMatchingSectorRow(
  pulse: MarketPulseResponse | null | undefined,
  sectorName: string | null | undefined
): SectorRotationRow | null {
  if (!pulse || !sectorName || !pulse.sectors?.length) return null;
  const target = sectorName.trim().toLowerCase();
  if (!target) return null;
  return (
    pulse.sectors.find((s) => s.sector.trim().toLowerCase() === target) ??
    pulse.sectors.find(
      (s) =>
        s.sector.trim().toLowerCase().includes(target) ||
        target.includes(s.sector.trim().toLowerCase())
    ) ??
    null
  );
}

export interface ComputeUnifiedVerdictInput {
  symbol: string;
  sector?: string | null;
  tradingDate: string | null;
  isLiveActive: boolean;
  confluenceScore: number;
  changePct: number;
  rvolN: number;
  aboveEma20: boolean;
  emaAligned: boolean;
  rsi14: number | null;
  entry: number;
  stopLoss: number;
  target1: number;
  suggestedShares: number;
  nearestResistance: number | null;
  fundamentalHasData: boolean;
  fundamentalVerdict: string;
  marginOfSafetyPct: number | null;
  roePct: number | null;
  regulatoryStanding: string;
  lockInOverhangFlag: boolean;
  phase5HeadlineNote?: string | null;
  phase5PositiveCount?: number;
  phase5NegativeCount?: number;
  smartBrokerGuard?: SmartBrokerSymbolGuard | null;
  mutualFund?: UnifiedMutualFundSummary | null;
  margin?: UnifiedMarginSummary | null;
  events?: UnifiedEventCountdown[];
  cgtRate?: number;
  ltp?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  vwap?: number | null;
  turnoverCr?: number | null;
  marketPulse?: MarketPulseResponse | null;
}

export function computeUnifiedDecisionVerdict(
  input: ComputeUnifiedVerdictInput
): UnifiedDecisionVerdict {
  const votes: UnifiedVote[] = [];
  const priceFreshness = input.isLiveActive
    ? `Live LTP · ${shortDate(input.tradingDate)}`
    : `EOD · ${shortDate(input.tradingDate)}`;

  // 1) Technical Vote
  let techScore = 0;
  if (input.aboveEma20) techScore += 1;
  else techScore -= 1;
  if (input.emaAligned) techScore += 1;
  if (input.rvolN >= 1.25 && input.changePct > 0) techScore += 1;
  else if (input.rvolN >= 1.25 && input.changePct < -1.5) techScore -= 1;
  if (input.rsi14 !== null && input.rsi14 >= 76) techScore -= 1;
  if (input.confluenceScore >= 68) techScore += 1;

  const techStatus: UnifiedVote['status'] =
    techScore >= 2 ? 'BULL' : techScore <= -1 ? 'BEAR' : 'NEUTRAL';
  const techParts: string[] = [];
  techParts.push(input.emaAligned ? 'EMA aligned' : input.aboveEma20 ? '>EMA20' : '<EMA20');
  techParts.push(`RVOL ${input.rvolN.toFixed(1)}x`);
  if (input.rsi14 !== null) techParts.push(`RSI ${Math.round(input.rsi14)}`);

  votes.push({
    id: 'technical',
    label: 'Technical',
    status: techStatus,
    summary: techParts.join(' · '),
    freshness: priceFreshness,
  });

  // 2) Smart Broker & Trap Vote
  const sb = input.smartBrokerGuard ?? null;
  const hasSb = Boolean(sb && (sb.totalContracts > 0 || sb.sessionsAnalyzed > 0));
  let sbStatus: UnifiedVote['status'] = 'NO_DATA';
  let sbSummary = 'No floorsheet archived yet';
  let sbFreshness = 'No Floorsheet';
  let smartBrokerTrapHit = false;
  let smartBrokerTrapReason: string | null = null;

  if (hasSb && sb) {
    sbFreshness = `${sb.sessionsAnalyzed}D FS · ${shortDate(sb.asOfDate)}`;
    if (sb.washRiskLevel === 'High' && sb.totalCircularPct >= 18) {
      sbStatus = 'BEAR';
      sbSummary = `High circular wash risk (${sb.totalCircularPct.toFixed(1)}%)`;
      smartBrokerTrapHit = true;
      smartBrokerTrapReason = `High circular/wash broker activity (${sb.totalCircularPct.toFixed(1)}%) — wait for clean volume.`;
    } else if (sb.divergenceLabel === 'Smart Distribution') {
      sbStatus = 'BEAR';
      sbSummary = `Smart distribution (Smart ${sb.smartNetValueCr >= 0 ? '+' : ''}${sb.smartNetValueCr.toFixed(2)} Cr)`;
      smartBrokerTrapHit = true;
      smartBrokerTrapReason = `Smart-money brokers are distributing into retail buying — avoid chasing.`;
    } else if (sb.divergenceLabel === 'Herd Chasing') {
      sbStatus = 'BEAR';
      sbSummary = `Retail herd chasing (Herd +${sb.herdNetValueCr.toFixed(2)} Cr)`;
    } else if (sb.divergenceLabel === 'Smart Accumulation') {
      sbStatus = 'BULL';
      sbSummary = `Smart accum (+${sb.smartNetValueCr.toFixed(2)} Cr · ${sb.costZoneLabel})`;
    } else {
      sbStatus = 'NEUTRAL';
      sbSummary = `${sb.divergenceLabel} · ${sb.costZoneLabel}`;
    }
  }

  votes.push({
    id: 'smart_broker',
    label: 'Smart Broker',
    status: sbStatus,
    summary: sbSummary,
    freshness: sbFreshness,
  });

  // 3) Valuation (MoS) Vote
  let valStatus: UnifiedVote['status'] = 'NO_DATA';
  let valSummary = 'No financial snapshot';
  let valFreshness = 'No Fundamentals';

  if (input.fundamentalHasData) {
    valFreshness = 'Latest Filing';
    const mos = input.marginOfSafetyPct;
    const vLower = (input.fundamentalVerdict || '').toLowerCase();
    if ((mos !== null && mos >= 10) || vLower.includes('strong buy') || vLower.includes('undervalued')) {
      valStatus = 'BULL';
      valSummary =
        mos !== null
          ? `MoS +${mos.toFixed(1)}%${input.roePct !== null ? ` · ROE ${input.roePct.toFixed(1)}%` : ''}`
          : `${input.fundamentalVerdict}`;
    } else if ((mos !== null && mos <= -12) || vLower.includes('avoid') || vLower.includes('overvalued')) {
      valStatus = 'BEAR';
      valSummary =
        mos !== null
          ? `Overvalued (MoS ${mos.toFixed(1)}%)`
          : `${input.fundamentalVerdict}`;
    } else {
      valStatus = 'NEUTRAL';
      valSummary =
        mos !== null
          ? `Fair (MoS ${mos >= 0 ? '+' : ''}${mos.toFixed(1)}%)`
          : input.fundamentalVerdict || 'Fairly valued';
    }
  }

  votes.push({
    id: 'valuation',
    label: 'Valuation',
    status: valStatus,
    summary: valSummary,
    freshness: valFreshness,
  });

  // 4) Institutional (Mutual Fund + Margin) Vote
  const mf = input.mutualFund ?? null;
  const mg = input.margin ?? null;
  const hasInst = Boolean((mf && mf.schemeCount > 0) || (mg && (mg.isEligible || mg.latestQuantity > 0)));
  let instStatus: UnifiedVote['status'] = 'NO_DATA';
  const instParts: string[] = [];
  const instFreshParts: string[] = [];
  let instScore = 0;

  if (mf && mf.schemeCount > 0) {
    instFreshParts.push(`MF ${mf.latestMonthKey ?? ''}`.trim());
    if (mf.momSharesDeltaPct !== null) {
      if (mf.momSharesDeltaPct >= 5) {
        instScore += 1;
        instParts.push(`MF +${mf.momSharesDeltaPct.toFixed(1)}% MoM (${mf.schemeCount} schemes)`);
      } else if (mf.momSharesDeltaPct <= -5) {
        instScore -= 1;
        instParts.push(`MF ${mf.momSharesDeltaPct.toFixed(1)}% MoM (${mf.schemeCount} schemes)`);
      } else {
        instParts.push(`${mf.schemeCount} MF (${mf.momSharesDeltaPct >= 0 ? '+' : ''}${mf.momSharesDeltaPct.toFixed(1)}% MoM)`);
      }
    } else {
      instParts.push(`${mf.schemeCount} MF hold (1-mo snapshot)`);
    }
  }

  if (mg && (mg.isEligible || mg.latestQuantity > 0)) {
    if (mg.latestDate) instFreshParts.push(`Margin ${shortDate(mg.latestDate)}`);
    else instFreshParts.push('Margin eligible');

    const nearResistance =
      input.nearestResistance !== null &&
      input.nearestResistance > 0 &&
      input.entry >= input.nearestResistance * 0.96;

    if (mg.qtyChangePct !== null && mg.qtyChangePct >= 25 && nearResistance) {
      instScore -= 1;
      instParts.push(`Margin +${mg.qtyChangePct.toFixed(0)}% near resistance`);
    } else if (mg.latestAmountCr > 0) {
      instParts.push(`Margin Rs ${mg.latestAmountCr.toFixed(1)} Cr`);
    } else if (mg.isEligible) {
      instParts.push('Margin-eligible');
    }
  }

  if (hasInst) {
    instStatus = instScore > 0 ? 'BULL' : instScore < 0 ? 'BEAR' : 'NEUTRAL';
  }

  votes.push({
    id: 'institutional',
    label: 'MF & Margin',
    status: instStatus,
    summary: hasInst ? instParts.join(' · ') : 'No MF or margin data',
    freshness: hasInst ? instFreshParts.join(' · ') : 'No Data',
  });

  // 5) Risk & Events Vote (Regulatory, Lock-In Countdown, Book-Close, Phase 5 News)
  const events = input.events ?? [];
  const imminentLockIn = events.find((e) => e.kind === 'LOCK_IN' && e.daysUntil <= 30 && e.daysUntil >= -3);
  const soonBookClose = events.find((e) => e.kind === 'BOOK_CLOSE' && e.daysUntil >= 0 && e.daysUntil <= 7);
  const regAlert = input.regulatoryStanding === 'Alert';
  const p5Pos = input.phase5PositiveCount ?? 0;
  const p5Neg = input.phase5NegativeCount ?? 0;

  let riskStatus: UnifiedVote['status'] = 'NEUTRAL';
  const riskParts: string[] = [];
  if (regAlert) {
    riskStatus = 'BEAR';
    riskParts.push('Regulatory alert');
  }
  if (imminentLockIn) {
    riskStatus = 'BEAR';
    riskParts.push(imminentLockIn.label);
  } else if (input.lockInOverhangFlag) {
    riskStatus = 'BEAR';
    riskParts.push('Lock-in overhang');
  }
  if (soonBookClose) {
    riskParts.push(`${soonBookClose.label} (ex-date drop)`);
  }
  if (p5Neg > p5Pos && p5Neg > 0) {
    if (riskStatus !== 'BEAR') riskStatus = 'BEAR';
    riskParts.push(`${p5Neg} bearish news`);
  } else if (p5Pos > p5Neg && p5Pos > 0 && riskStatus !== 'BEAR') {
    riskStatus = 'BULL';
    riskParts.push(`${p5Pos} bullish news`);
  }
  if (riskParts.length === 0) {
    riskParts.push('Clean standing · no imminent unlock');
  }

  votes.push({
    id: 'risk_events',
    label: 'Risk & Events',
    status: riskStatus,
    summary: riskParts.join(' · '),
    freshness: events.length > 0 ? `${events.length} active event(s)` : 'Clear',
  });

  // 6) Market Regime & Sector Rotation Vote
  const pulse = input.marketPulse ?? null;
  const matchedSector = findMatchingSectorRow(pulse, input.sector);
  const distHigh = pulse?.turnSignals?.distributionAlertLevel === 'HIGH';
  let marketStatus: UnifiedVote['status'] = 'NO_DATA';
  let marketSummary = 'Market tape not attached';
  let marketFreshness = 'No Pulse';
  let marketRegimeBadge: UnifiedDecisionVerdict['marketRegimeBadge'] = null;
  let marketSizeMultiplier: number | null = null;

  if (pulse) {
    const light = pulse.trafficLight;
    const quad = matchedSector?.quadrant ?? null;
    marketFreshness = `${pulse.activeSessionMode} · ${shortDate(pulse.tradingDate)}`;
    marketRegimeBadge = {
      trafficLight: light,
      sectorQuadrant: quad,
      sectorName: matchedSector?.sector ?? input.sector ?? null,
      distributionAlertLevel: pulse.turnSignals?.distributionAlertLevel ?? null,
    };

    if (light === 'DEFENSIVE' || distHigh) {
      marketStatus = 'BEAR';
      marketSizeMultiplier = 0.25;
      marketSummary = distHigh
        ? `${light} · Dist HIGH (${pulse.turnSignals.distributionDays25d}d)`
        : `${light} tape · ${quad ? `${quad} sector` : 'protect cash'}`;
    } else if (light === 'RISK_ON' && (quad === 'Leading' || quad === 'Improving' || !quad)) {
      marketStatus = 'BULL';
      marketSizeMultiplier = quad === 'Leading' ? 1.0 : 0.9;
      marketSummary = quad
        ? `RISK_ON · ${quad} sector (${matchedSector?.sector ?? ''})`.trim()
        : `RISK_ON · Deploy ${pulse.recommendedDeployPctRange}`;
    } else if (light === 'SELECTIVE' && (quad === 'Leading' || quad === 'Improving')) {
      marketStatus = 'BULL';
      marketSizeMultiplier = 0.75;
      marketSummary = `SELECTIVE · ${quad} sector`;
    } else if (quad === 'Lagging' && light !== 'RISK_ON') {
      marketStatus = 'BEAR';
      marketSizeMultiplier = light === 'CHOP' ? 0.35 : 0.5;
      marketSummary = `${light} · Lagging sector (${matchedSector?.sector ?? ''})`.trim();
    } else {
      marketStatus = 'NEUTRAL';
      marketSizeMultiplier = light === 'RISK_ON' ? 0.75 : light === 'SELECTIVE' ? 0.65 : 0.5;
      marketSummary = quad ? `${light} · ${quad} sector` : `${light} · ${pulse.recommendedDeployPctRange}`;
    }
  }

  votes.push({
    id: 'market_sector',
    label: 'Market & Sector',
    status: marketStatus,
    summary: marketSummary,
    freshness: marketFreshness,
  });

  // Intraday Fake-Spike / Exhaustion Guard
  const spikeRisk = evaluateIntradaySpikeGuard({
    changePct: input.changePct,
    rvolN: input.rvolN,
    rsi14: input.rsi14,
    ltp: input.ltp ?? input.entry,
    dayHigh: input.dayHigh,
    dayLow: input.dayLow,
    vwap: input.vwap,
    turnoverCr: input.turnoverCr,
  });

  // NEPSE-Real Net R:R after broker commission, SEBON fee, DP Rs 25x2, and CGT
  const rr = computeNepseNetRrAfterCosts({
    entry: input.entry,
    stopLoss: input.stopLoss,
    target1: input.target1,
    shares: input.suggestedShares,
    cgtRate: input.cgtRate ?? 0.075,
  });

  const bullVotes = votes.filter((v) => v.status === 'BULL').length;
  const bearVotes = votes.filter((v) => v.status === 'BEAR').length;
  const neutralVotes = votes.filter((v) => v.status === 'NEUTRAL').length;
  const dataVotes = votes.filter((v) => v.status !== 'NO_DATA');
  const dataVotesCount = dataVotes.length;

  // Conviction strictly over votes backed by real data (honest coverage X/6)
  const rawPoints = dataVotes.reduce(
    (sum, v) => sum + (v.status === 'BULL' ? 1 : v.status === 'NEUTRAL' ? 0.5 : 0),
    0
  );
  const convictionScore =
    dataVotesCount > 0 ? Math.round((rawPoints / dataVotesCount) * 100) : 50;

  let rawAction: UnifiedVerdictAction;
  if (regAlert) {
    rawAction = 'AVOID';
  } else if (bearVotes >= 2 && bullVotes <= 1) {
    rawAction = 'AVOID';
  } else if (bullVotes >= 2 && bearVotes === 0 && (rr.netRrAfterCosts === null || rr.netRrAfterCosts >= 1.4)) {
    rawAction = 'BUY';
  } else if (bullVotes >= 1 && bearVotes <= 1 && convictionScore >= 60) {
    rawAction = 'BUY';
  } else if (bearVotes >= 1 && bullVotes === 0) {
    rawAction = 'WAIT';
  } else {
    rawAction = 'HOLD';
  }

  let action: UnifiedVerdictAction = rawAction;
  let trapDowngraded = false;
  let trapReason: string | null = null;

  if (action === 'BUY' && regAlert) {
    action = 'AVOID';
    trapDowngraded = true;
    trapReason = 'Regulatory alert active — downgraded BUY to AVOID.';
  } else if (action === 'BUY' && smartBrokerTrapHit && smartBrokerTrapReason) {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = smartBrokerTrapReason;
  } else if (action === 'BUY' && imminentLockIn) {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = `${imminentLockIn.label} — potential supply pressure; wait until absorbed.`;
  } else if (action === 'BUY' && pulse && (pulse.trafficLight === 'DEFENSIVE' || distHigh)) {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = distHigh
      ? `Market Distribution alert HIGH (${pulse.turnSignals.distributionDays25d}d) — protect capital & wait for FTD.`
      : `Market tape is DEFENSIVE (deploy ${pulse.recommendedDeployPctRange}) — avoid fresh breakouts.`;
  } else if (
    action === 'BUY' &&
    pulse &&
    matchedSector?.quadrant === 'Lagging' &&
    pulse.trafficLight !== 'RISK_ON'
  ) {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = `${matchedSector.sector} sector is Lagging in a ${pulse.trafficLight} market — prefer Leading/Improving sectors.`;
  } else if (action === 'BUY' && spikeRisk.level === 'HIGH') {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = `Fake-spike / exhaustion risk: ${spikeRisk.summary}`;
  } else if (action === 'BUY' && rr.netRrAfterCosts !== null && rr.netRrAfterCosts < 1.2) {
    action = 'WAIT';
    trapDowngraded = true;
    trapReason = `Net R:R ${rr.netRrAfterCosts.toFixed(2)}x after NEPSE fees & ${rr.cgtRatePct}% CGT is too thin (<1.2x).`;
  }

  if (trapDowngraded && marketSizeMultiplier !== null) {
    marketSizeMultiplier = Math.min(marketSizeMultiplier, 0.25);
  }

  const bullReasons = votes.filter((v) => v.status === 'BULL').map((v) => `${v.label}: ${v.summary}`);
  const bearReasons = votes.filter((v) => v.status === 'BEAR').map((v) => `${v.label}: ${v.summary}`);

  const whyBuy =
    bullReasons.length > 0
      ? bullReasons[0]
      : `${votes[0].summary} (waiting for stronger confirmation)`;
  const keyRisk =
    trapReason ??
    (spikeRisk.level === 'CAUTION'
      ? `Spike caution: ${spikeRisk.summary}`
      : bearReasons.length > 0
        ? bearReasons[0]
        : soonBookClose
          ? `${soonBookClose.label} — expect price adjustment on ex-date`
          : dataVotesCount < 4
            ? `Only ${dataVotesCount}/6 data sources available — size conservatively`
            : 'Respect stop-loss strictly if volume dries up');

  return {
    action,
    rawAction,
    convictionScore,
    bullVotes,
    bearVotes,
    neutralVotes,
    dataVotesCount,
    totalVotes: 6,
    trapDowngraded,
    trapReason,
    netRrAfterCosts: rr.netRrAfterCosts,
    netRewardPct: rr.netRewardPct,
    netRiskPct: rr.netRiskPct,
    cgtRatePct: rr.cgtRatePct,
    whyBuy,
    keyRisk,
    votes,
    events,
    mutualFund: mf,
    margin: mg,
    smartBrokerSummary:
      hasSb && sb
        ? {
            divergenceLabel: sb.divergenceLabel,
            washRiskLevel: sb.washRiskLevel,
            totalCircularPct: sb.totalCircularPct,
            smartNetValueCr: sb.smartNetValueCr,
            herdNetValueCr: sb.herdNetValueCr,
            costZoneLabel: sb.costZoneLabel,
            asOfDate: sb.asOfDate,
            sessionsAnalyzed: sb.sessionsAnalyzed,
          }
        : null,
    spikeRisk,
    marketSizeMultiplier,
    marketRegimeBadge,
  };
}

export function attachUnifiedVerdictForSymbol(
  bundle: UnifiedDecisionDataBundle,
  dataDir: string,
  params: Omit<
    ComputeUnifiedVerdictInput,
    'smartBrokerGuard' | 'mutualFund' | 'margin' | 'events'
  >
): UnifiedDecisionVerdict {
  const sym = params.symbol.toUpperCase().trim();
  let sbGuard: SmartBrokerSymbolGuard | null = null;
  if (bundle.hasFloorsheetData) {
    try {
      sbGuard = getSmartBrokerSymbolGuard(dataDir, sym);
    } catch {
      sbGuard = null;
    }
  }
  return computeUnifiedDecisionVerdict({
    ...params,
    smartBrokerGuard: sbGuard,
    mutualFund: bundle.mfBySymbol.get(sym) ?? null,
    margin: bundle.marginBySymbol.get(sym) ?? null,
    events: bundle.eventsBySymbol.get(sym) ?? [],
    marketPulse: params.marketPulse ?? bundle.marketPulse ?? null,
  });
}
