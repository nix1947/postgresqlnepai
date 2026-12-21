// Backend analytics engine for the Edge & Risk Lab view.
// Computes:
// 1. Market Regime Gate (breadth, trend participation, turnover momentum, max exposure)
// 2. R-Multiple Trade Journal & Expectancy Analytics (from strategy_auto_trades + paper trades)
// 3. Liquid NEPSE Symbols snapshot for volatility-adjusted Position Sizing (ATR14, avgVol20, SMA20/50)

type SqlParam = string | number | bigint | Uint8Array | null;

export interface QueryableDb {
  prepare: (sql: string) => {
    all: (...params: SqlParam[]) => unknown[];
    get: (...params: SqlParam[]) => unknown;
  };
}

export type RegimeVerdict =
  | 'Confirmed Uptrend'
  | 'Early Recovery / Selective'
  | 'Sideways / Chop'
  | 'Downtrend / Cash Protection';

export interface MarketRegimeReport {
  asOfDate: string | null;
  verdict: RegimeVerdict;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
  score: number; // 0-100
  maxRecommendedExposurePct: number;
  recommendedExposureRange: string;
  recommendedCashRange: string;
  pctAboveSma20: number;
  pctAboveSma50: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  advanceDeclineRatio: number;
  advancingTurnoverPct: number;
  latestTurnoverNpr: number;
  avgTurnover20Npr: number;
  avgTurnover60Npr: number;
  turnoverRatio20vs60: number;
  breadthDelta5dPct: number;
  equityCount: number;
  plainEnglishHeadline: string;
  plainEnglishAction: string;
  recentBreadth: Array<{
    date: string;
    advancers: number;
    decliners: number;
    turnoverNpr: number;
    pctAboveSma20: number;
  }>;
}

export interface NormalizedTradeRow {
  id: string;
  source: 'auto_lab' | 'paper_live';
  planLabel: string;
  symbol: string;
  status: 'OPEN' | 'CLOSED';
  entryDate: string;
  exitDate: string | null;
  entryPrice: number;
  stopLoss: number | null;
  exitPrice: number | null;
  riskPerShare: number | null;
  riskPct: number | null;
  netReturnPct: number | null;
  netPnlNpr: number | null;
  rMultiple: number | null;
  exitReason: string | null;
  holdSessions: number | null;
}

export interface StrategyExpectancyRow {
  planLabel: string;
  source: 'auto_lab' | 'paper_live';
  closedCount: number;
  openCount: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  profitFactor: number | null;
  totalR: number;
}

export interface RCurvePoint {
  index: number;
  date: string;
  symbol: string;
  tradeR: number;
  cumulativeR: number;
}

export interface RHistogramBucket {
  label: string;
  min: number;
  max: number;
  count: number;
  tone: 'rose' | 'amber' | 'slate' | 'emerald';
}

export interface TradeJournalReport {
  totalClosed: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number; // positive magnitude, e.g., 1.0 means -1.0R average loss
  expectancyR: number;
  profitFactor: number | null;
  maxConsecutiveLosses: number;
  maxDrawdownR: number;
  totalR: number;
  bestTradeR: number | null;
  worstTradeR: number | null;
  openPositionsCount: number;
  openAutoTradesCount: number;
  openPaperPositionsCount: number;
  openEstimatedRiskNote: string;
  rCurve: RCurvePoint[];
  histogram: RHistogramBucket[];
  byStrategy: StrategyExpectancyRow[];
  recentTrades: NormalizedTradeRow[];
  coachTakeaways: string[];
  dataSourceSummary: {
    autoLabClosed: number;
    autoLabOpen: number;
    paperClosed: number;
    paperOpen: number;
  };
}

export interface SizerSymbolOption {
  symbol: string;
  name: string;
  sector: string;
  close: number;
  atr14: number;
  avgVol20: number;
  avgTurn20: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  ret20d: number | null;
  aboveSma20: boolean;
  aboveSma50: boolean;
}

export interface EdgeRiskLabReport {
  generatedAt: string;
  marketRegime: MarketRegimeReport;
  journal: TradeJournalReport;
  liquidSymbols: SizerSymbolOption[];
}

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round(v: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function safeJsonParse(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function computeMarketRegime(db: QueryableDb): MarketRegimeReport {
  const latestRow = db
    .prepare('SELECT MAX(trading_date) AS d FROM daily_symbol_indicators')
    .get() as { d?: string | null } | undefined;

  const fallbackDateRow = db
    .prepare('SELECT MAX(trading_date) AS d FROM daily_prices')
    .get() as { d?: string | null } | undefined;

  const asOfDate = latestRow?.d || fallbackDateRow?.d || null;

  if (!asOfDate) {
    return {
      asOfDate: null,
      verdict: 'Sideways / Chop',
      tone: 'amber',
      score: 50,
      maxRecommendedExposurePct: 30,
      recommendedExposureRange: '20% – 40%',
      recommendedCashRange: '60% – 80%',
      pctAboveSma20: 0,
      pctAboveSma50: 0,
      advancers: 0,
      decliners: 0,
      unchanged: 0,
      advanceDeclineRatio: 1,
      advancingTurnoverPct: 50,
      latestTurnoverNpr: 0,
      avgTurnover20Npr: 0,
      avgTurnover60Npr: 0,
      turnoverRatio20vs60: 1,
      breadthDelta5dPct: 0,
      equityCount: 0,
      plainEnglishHeadline: 'No market price history is available yet.',
      plainEnglishAction: 'Sync daily NEPSE data first so the regime gate can measure market health.',
      recentBreadth: [],
    };
  }

  // Breadth snapshot from daily_prices + daily_symbol_indicators for latest date
  const breadthSnap = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN i.sma20 IS NOT NULL AND p.close > i.sma20 THEN 1 ELSE 0 END) AS above_sma20,
        SUM(CASE WHEN i.sma20 IS NOT NULL THEN 1 ELSE 0 END) AS with_sma20,
        SUM(CASE WHEN i.sma50 IS NOT NULL AND p.close > i.sma50 THEN 1 ELSE 0 END) AS above_sma50,
        SUM(CASE WHEN i.sma50 IS NOT NULL THEN 1 ELSE 0 END) AS with_sma50,
        SUM(CASE WHEN COALESCE(p.diff, p.close - p.prev_close, 0) > 0 THEN 1 ELSE 0 END) AS advancers,
        SUM(CASE WHEN COALESCE(p.diff, p.close - p.prev_close, 0) < 0 THEN 1 ELSE 0 END) AS decliners,
        SUM(CASE WHEN COALESCE(p.diff, p.close - p.prev_close, 0) = 0 THEN 1 ELSE 0 END) AS unchanged,
        SUM(CASE WHEN COALESCE(p.diff, p.close - p.prev_close, 0) > 0 THEN COALESCE(p.turnover, 0) ELSE 0 END) AS adv_turn,
        SUM(COALESCE(p.turnover, 0)) AS total_turn
      FROM daily_prices p
      LEFT JOIN symbols s ON s.symbol = p.symbol
      LEFT JOIN daily_symbol_indicators i
        ON i.trading_date = p.trading_date AND i.symbol = p.symbol
      WHERE p.trading_date = ?
        AND COALESCE(s.is_equity, 1) = 1
        AND p.close > 0
    `
    )
    .get(asOfDate) as Record<string, unknown> | undefined;

  const equityCount = toNum(breadthSnap?.total);
  const withSma20 = Math.max(1, toNum(breadthSnap?.with_sma20, 1));
  const withSma50 = Math.max(1, toNum(breadthSnap?.with_sma50, 1));
  const pctAboveSma20 = round((toNum(breadthSnap?.above_sma20) / withSma20) * 100, 1);
  const pctAboveSma50 = round((toNum(breadthSnap?.above_sma50) / withSma50) * 100, 1);
  const advancers = toNum(breadthSnap?.advancers);
  const decliners = toNum(breadthSnap?.decliners);
  const unchanged = toNum(breadthSnap?.unchanged);
  const totalTurnFromPrices = toNum(breadthSnap?.total_turn);
  const advTurn = toNum(breadthSnap?.adv_turn);
  const advancingTurnoverPct =
    totalTurnFromPrices > 0 ? round((advTurn / totalTurnFromPrices) * 100, 1) : 50;
  const advanceDeclineRatio = decliners > 0 ? round(advancers / decliners, 2) : advancers > 0 ? 3 : 1;

  // Turnover trend from daily_market_aggregates (up to 60 latest sessions)
  const aggRows = db
    .prepare(
      `
      SELECT trading_date, turnover, advancers, decliners, unchanged
      FROM daily_market_aggregates
      ORDER BY trading_date DESC
      LIMIT 60
    `
    )
    .all() as Array<{
    trading_date: string;
    turnover: number;
    advancers: number;
    decliners: number;
    unchanged: number;
  }>;

  const latestTurnoverNpr = aggRows.length > 0 ? toNum(aggRows[0].turnover) : totalTurnFromPrices;
  const slice20 = aggRows.slice(0, 20);
  const avgTurnover20Npr =
    slice20.length > 0
      ? slice20.reduce((sum, r) => sum + toNum(r.turnover), 0) / slice20.length
      : latestTurnoverNpr;
  const avgTurnover60Npr =
    aggRows.length > 0
      ? aggRows.reduce((sum, r) => sum + toNum(r.turnover), 0) / aggRows.length
      : avgTurnover20Npr;
  const turnoverRatio20vs60 =
    avgTurnover60Npr > 0 ? round(avgTurnover20Npr / avgTurnover60Npr, 2) : 1;

  // Recent 10 sessions % above SMA20 for breadth momentum trend
  const recentDates = aggRows
    .slice(0, 10)
    .map((r) => r.trading_date)
    .reverse();

  let recentBreadth: MarketRegimeReport['recentBreadth'] = [];
  if (recentDates.length > 0) {
    const placeholders = recentDates.map(() => '?').join(',');
    const rows = db
      .prepare(
        `
        SELECT
          p.trading_date,
          SUM(CASE WHEN i.sma20 IS NOT NULL AND p.close > i.sma20 THEN 1 ELSE 0 END) AS above20,
          SUM(CASE WHEN i.sma20 IS NOT NULL THEN 1 ELSE 0 END) AS total20
        FROM daily_prices p
        LEFT JOIN symbols s ON s.symbol = p.symbol
        LEFT JOIN daily_symbol_indicators i
          ON i.trading_date = p.trading_date AND i.symbol = p.symbol
        WHERE p.trading_date IN (${placeholders})
          AND COALESCE(s.is_equity, 1) = 1
        GROUP BY p.trading_date
        ORDER BY p.trading_date ASC
      `
      )
      .all(...recentDates) as Array<{ trading_date: string; above20: number; total20: number }>;

    const byDate = new Map(rows.map((r) => [r.trading_date, r]));
    const aggByDate = new Map(aggRows.map((r) => [r.trading_date, r]));

    recentBreadth = recentDates.map((d) => {
      const b = byDate.get(d);
      const a = aggByDate.get(d);
      const pct = b && toNum(b.total20) > 0 ? round((toNum(b.above20) / toNum(b.total20)) * 100, 1) : 0;
      return {
        date: d,
        advancers: toNum(a?.advancers),
        decliners: toNum(a?.decliners),
        turnoverNpr: toNum(a?.turnover),
        pctAboveSma20: pct,
      };
    });
  }

  const breadthDelta5dPct =
    recentBreadth.length >= 6
      ? round(
          recentBreadth[recentBreadth.length - 1].pctAboveSma20 -
            recentBreadth[recentBreadth.length - 6].pctAboveSma20,
          1
        )
      : recentBreadth.length >= 2
      ? round(
          recentBreadth[recentBreadth.length - 1].pctAboveSma20 - recentBreadth[0].pctAboveSma20,
          1
        )
      : 0;

  // Composite 0-100 Regime Score (plain, transparent weighting)
  const sma20Component = Math.min(35, Math.max(0, (pctAboveSma20 / 70) * 35));
  const sma50Component = Math.min(25, Math.max(0, (pctAboveSma50 / 65) * 25));
  const advTurnComponent = Math.min(20, Math.max(0, (advancingTurnoverPct / 75) * 20));
  const liquidityTrendComponent = Math.min(10, Math.max(0, ((turnoverRatio20vs60 - 0.6) / 0.8) * 10));
  const momentumComponent = Math.min(10, Math.max(0, ((breadthDelta5dPct + 15) / 30) * 10));
  const score = Math.round(
    Math.min(
      100,
      Math.max(0, sma20Component + sma50Component + advTurnComponent + liquidityTrendComponent + momentumComponent)
    )
  );

  let verdict: RegimeVerdict;
  let tone: MarketRegimeReport['tone'];
  let maxRecommendedExposurePct: number;
  let recommendedExposureRange: string;
  let recommendedCashRange: string;
  let plainEnglishHeadline: string;
  let plainEnglishAction: string;

  if (score >= 68 && pctAboveSma20 >= 50) {
    verdict = 'Confirmed Uptrend';
    tone = 'emerald';
    maxRecommendedExposurePct = 90;
    recommendedExposureRange = '75% – 100%';
    recommendedCashRange = '0% – 25%';
    plainEnglishHeadline = 'Green light — broad buying strength is lifting most stocks together.';
    plainEnglishAction =
      'You can deploy up to 75%–100% of your capital across strong setups above SMA20/SMA50. Still cap total Portfolio Heat near 6%–8% and avoid chasing extended prices.';
  } else if (score >= 50 || (pctAboveSma20 >= 38 && breadthDelta5dPct >= 5)) {
    verdict = 'Early Recovery / Selective';
    tone = 'blue';
    maxRecommendedExposurePct = 55;
    recommendedExposureRange = '40% – 65%';
    recommendedCashRange = '35% – 60%';
    plainEnglishHeadline = 'Yellow-green light — buyers are waking up, so be selective with leaders.';
    plainEnglishAction =
      'Start with smaller pilot positions (half-size or 0.75% risk per trade) in the strongest sectors. Only scale up if breakouts hold and breadth climbs above 50%.';
  } else if (score >= 34) {
    verdict = 'Sideways / Chop';
    tone = 'amber';
    maxRecommendedExposurePct = 30;
    recommendedExposureRange = '20% – 40%';
    recommendedCashRange = '60% – 80%';
    plainEnglishHeadline = 'Yellow light — mixed market where many breakouts fail quickly.';
    plainEnglishAction =
      'Keep most money in cash, take profits faster (around +2R), and limit risk to 0.5%–1% per trade. Focus on protecting capital rather than swinging big.';
  } else {
    verdict = 'Downtrend / Cash Protection';
    tone = 'rose';
    maxRecommendedExposurePct = 15;
    recommendedExposureRange = '0% – 25%';
    recommendedCashRange = '75% – 100%';
    plainEnglishHeadline = 'Red light — most stocks are below their trend lines. Cash is your shield.';
    plainEnglishAction =
      'Avoid aggressive new buys. Even great companies struggle when overall NEPSE breadth is weak. Study charts, paper-trade, and wait for breadth to climb back above 40%.';
  }

  return {
    asOfDate,
    verdict,
    tone,
    score,
    maxRecommendedExposurePct,
    recommendedExposureRange,
    recommendedCashRange,
    pctAboveSma20,
    pctAboveSma50,
    advancers,
    decliners,
    unchanged,
    advanceDeclineRatio,
    advancingTurnoverPct,
    latestTurnoverNpr,
    avgTurnover20Npr,
    avgTurnover60Npr,
    turnoverRatio20vs60,
    breadthDelta5dPct,
    equityCount,
    plainEnglishHeadline,
    plainEnglishAction,
    recentBreadth,
  };
}

function computeTradeJournal(db: QueryableDb): TradeJournalReport {
  const autoRows = db
    .prepare(
      `
      SELECT
        id, plan_label, symbol, status, entry_date, exit_date,
        entry_price, stop_loss, active_stop_loss, exit_price,
        net_return_pct, exit_reason, hold_sessions
      FROM strategy_auto_trades
      ORDER BY COALESCE(exit_date, entry_date) ASC, created_at ASC
    `
    )
    .all() as Array<Record<string, unknown>>;

  const paperClosedRows = db
    .prepare(
      `
      SELECT id, symbol, shares, entry_price, exit_price, net_pnl_npr, closed_at, payload_json
      FROM paper_closed_trades
      ORDER BY closed_at ASC
    `
    )
    .all() as Array<Record<string, unknown>>;

  const paperOpenRows = db
    .prepare(
      `
      SELECT id, symbol, shares, entry_price, opened_at, payload_json
      FROM paper_open_positions
      ORDER BY opened_at ASC
    `
    )
    .all() as Array<Record<string, unknown>>;

  const normalized: NormalizedTradeRow[] = [];
  let autoLabClosed = 0;
  let autoLabOpen = 0;
  let paperClosed = 0;
  let paperOpen = 0;

  for (const r of autoRows) {
    const entry = toNum(r.entry_price);
    const stop = r.stop_loss != null ? toNum(r.stop_loss) : null;
    const exit = r.exit_price != null ? toNum(r.exit_price) : null;
    const isClosed = String(r.status || '').toUpperCase() === 'CLOSED';
    if (isClosed) autoLabClosed += 1;
    else autoLabOpen += 1;

    const riskPerShare =
      stop != null && entry > 0 && entry > stop ? round(entry - stop, 2) : null;
    const riskPct =
      riskPerShare != null && entry > 0 ? round((riskPerShare / entry) * 100, 2) : null;

    let rMultiple: number | null = null;
    const netRetPct = r.net_return_pct != null ? round(toNum(r.net_return_pct), 2) : null;

    if (isClosed) {
      if (riskPct != null && riskPct > 0 && netRetPct != null) {
        rMultiple = round(netRetPct / riskPct, 2);
      } else if (riskPerShare != null && riskPerShare > 0 && exit != null) {
        rMultiple = round((exit - entry) / riskPerShare, 2);
      }
    }

    normalized.push({
      id: `auto-${String(r.id)}`,
      source: 'auto_lab',
      planLabel: String(r.plan_label || 'Auto-Lab Plan'),
      symbol: String(r.symbol || ''),
      status: isClosed ? 'CLOSED' : 'OPEN',
      entryDate: String(r.entry_date || ''),
      exitDate: r.exit_date ? String(r.exit_date) : null,
      entryPrice: entry,
      stopLoss: stop,
      exitPrice: exit,
      riskPerShare,
      riskPct,
      netReturnPct: netRetPct,
      netPnlNpr: null,
      rMultiple,
      exitReason: r.exit_reason ? String(r.exit_reason) : null,
      holdSessions: r.hold_sessions != null ? toNum(r.hold_sessions) : null,
    });
  }

  for (const r of paperClosedRows) {
    paperClosed += 1;
    const payload = safeJsonParse(r.payload_json);
    const entry = toNum(r.entry_price);
    const exit = toNum(r.exit_price);
    const shares = toNum(r.shares);
    const netPnl = r.net_pnl_npr != null ? toNum(r.net_pnl_npr) : null;
    const rawStop = payload.stopLoss ?? payload.stop_loss ?? payload.initialStopLoss;
    const stop = rawStop != null && Number.isFinite(Number(rawStop)) ? Number(rawStop) : null;
    const riskPerShare =
      stop != null && entry > 0 && entry > stop ? round(entry - stop, 2) : null;
    const riskPct =
      riskPerShare != null && entry > 0 ? round((riskPerShare / entry) * 100, 2) : null;

    let netRetPct: number | null = null;
    if (netPnl != null && shares > 0 && entry > 0) {
      netRetPct = round((netPnl / (shares * entry)) * 100, 2);
    } else if (entry > 0) {
      netRetPct = round(((exit - entry) / entry) * 100, 2);
    }

    let rMultiple: number | null = null;
    if (netPnl != null && riskPerShare != null && riskPerShare > 0 && shares > 0) {
      rMultiple = round(netPnl / (riskPerShare * shares), 2);
    } else if (riskPerShare != null && riskPerShare > 0 && exit > 0) {
      rMultiple = round((exit - entry) / riskPerShare, 2);
    }

    normalized.push({
      id: `paper-closed-${String(r.id)}`,
      source: 'paper_live',
      planLabel: String(payload.strategy || payload.planLabel || 'Paper Desk'),
      symbol: String(r.symbol || ''),
      status: 'CLOSED',
      entryDate: String(payload.entryDate || payload.openedAt || '').slice(0, 10),
      exitDate: String(r.closed_at || '').slice(0, 10) || null,
      entryPrice: entry,
      stopLoss: stop,
      exitPrice: exit,
      riskPerShare,
      riskPct,
      netReturnPct: netRetPct,
      netPnlNpr: netPnl != null ? round(netPnl, 0) : null,
      rMultiple,
      exitReason: payload.exitReason ? String(payload.exitReason) : null,
      holdSessions: payload.holdSessions != null ? toNum(payload.holdSessions) : null,
    });
  }

  for (const r of paperOpenRows) {
    paperOpen += 1;
    const payload = safeJsonParse(r.payload_json);
    const entry = toNum(r.entry_price);
    const rawStop = payload.stopLoss ?? payload.stop_loss ?? payload.initialStopLoss;
    const stop = rawStop != null && Number.isFinite(Number(rawStop)) ? Number(rawStop) : null;
    const riskPerShare =
      stop != null && entry > 0 && entry > stop ? round(entry - stop, 2) : null;
    const riskPct =
      riskPerShare != null && entry > 0 ? round((riskPerShare / entry) * 100, 2) : null;

    normalized.push({
      id: `paper-open-${String(r.id)}`,
      source: 'paper_live',
      planLabel: String(payload.strategy || payload.planLabel || 'Paper Desk'),
      symbol: String(r.symbol || ''),
      status: 'OPEN',
      entryDate: String(r.opened_at || '').slice(0, 10),
      exitDate: null,
      entryPrice: entry,
      stopLoss: stop,
      exitPrice: null,
      riskPerShare,
      riskPct,
      netReturnPct: null,
      netPnlNpr: null,
      rMultiple: null,
      exitReason: null,
      holdSessions: null,
    });
  }

  const closedWithR = normalized
    .filter((t) => t.status === 'CLOSED' && t.rMultiple != null && Number.isFinite(t.rMultiple))
    .sort((a, b) => (a.exitDate || a.entryDate).localeCompare(b.exitDate || b.entryDate));

  const wins = closedWithR.filter((t) => (t.rMultiple ?? 0) > 0);
  const losses = closedWithR.filter((t) => (t.rMultiple ?? 0) < 0);
  const breakevenCount = closedWithR.length - wins.length - losses.length;
  const totalClosed = closedWithR.length;
  const winRatePct = totalClosed > 0 ? round((wins.length / totalClosed) * 100, 1) : 0;

  const grossWinR = wins.reduce((s, t) => s + (t.rMultiple ?? 0), 0);
  const grossLossAbsR = losses.reduce((s, t) => s + Math.abs(t.rMultiple ?? 0), 0);
  const avgWinR = wins.length > 0 ? round(grossWinR / wins.length, 2) : 0;
  const avgLossR = losses.length > 0 ? round(grossLossAbsR / losses.length, 2) : 0;

  const winProb = totalClosed > 0 ? wins.length / totalClosed : 0;
  const lossProb = totalClosed > 0 ? losses.length / totalClosed : 0;
  const expectancyR = totalClosed > 0 ? round(winProb * avgWinR - lossProb * avgLossR, 2) : 0;
  const profitFactor =
    grossLossAbsR > 0 ? round(grossWinR / grossLossAbsR, 2) : grossWinR > 0 ? null : 0;

  let cumulativeR = 0;
  let peakR = 0;
  let maxDrawdownR = 0;
  let currentStreak = 0;
  let maxConsecutiveLosses = 0;
  let bestTradeR: number | null = null;
  let worstTradeR: number | null = null;

  const rCurve: RCurvePoint[] = [];
  closedWithR.forEach((t, idx) => {
    const r = t.rMultiple ?? 0;
    cumulativeR = round(cumulativeR + r, 2);
    if (cumulativeR > peakR) peakR = cumulativeR;
    const dd = round(peakR - cumulativeR, 2);
    if (dd > maxDrawdownR) maxDrawdownR = dd;

    if (r < 0) {
      currentStreak += 1;
      if (currentStreak > maxConsecutiveLosses) maxConsecutiveLosses = currentStreak;
    } else if (r > 0) {
      currentStreak = 0;
    }

    if (bestTradeR === null || r > bestTradeR) bestTradeR = r;
    if (worstTradeR === null || r < worstTradeR) worstTradeR = r;

    rCurve.push({
      index: idx + 1,
      date: t.exitDate || t.entryDate,
      symbol: t.symbol,
      tradeR: r,
      cumulativeR,
    });
  });

  // Histogram buckets
  const bucketDefs: Array<{ label: string; min: number; max: number; tone: RHistogramBucket['tone'] }> = [
    { label: '≤ -1.5R', min: -Infinity, max: -1.5, tone: 'rose' },
    { label: '-1.5R to -0.5R', min: -1.5, max: -0.5, tone: 'rose' },
    { label: '-0.5R to 0R', min: -0.5, max: 0, tone: 'amber' },
    { label: '0R to +1R', min: 0, max: 1, tone: 'slate' },
    { label: '+1R to +2R', min: 1, max: 2, tone: 'emerald' },
    { label: '+2R to +3R', min: 2, max: 3, tone: 'emerald' },
    { label: '> +3R', min: 3, max: Infinity, tone: 'emerald' },
  ];

  const histogram: RHistogramBucket[] = bucketDefs.map((b) => ({
    label: b.label,
    min: Number.isFinite(b.min) ? b.min : -99,
    max: Number.isFinite(b.max) ? b.max : 99,
    tone: b.tone,
    count: closedWithR.filter((t) => {
      const r = t.rMultiple ?? 0;
      if (b.min === -Infinity) return r <= b.max;
      if (b.max === Infinity) return r > b.min;
      return r > b.min && r <= b.max;
    }).length,
  }));

  // Group by strategy / plan
  const groupMap = new Map<string, { label: string; source: 'auto_lab' | 'paper_live'; closed: NormalizedTradeRow[]; openCount: number }>();
  for (const t of normalized) {
    const key = `${t.source}::${t.planLabel}`;
    const existing = groupMap.get(key) || {
      label: t.planLabel,
      source: t.source,
      closed: [],
      openCount: 0,
    };
    if (t.status === 'CLOSED' && t.rMultiple != null) existing.closed.push(t);
    else if (t.status === 'OPEN') existing.openCount += 1;
    groupMap.set(key, existing);
  }

  const byStrategy: StrategyExpectancyRow[] = Array.from(groupMap.values())
    .map((g) => {
      const gw = g.closed.filter((t) => (t.rMultiple ?? 0) > 0);
      const gl = g.closed.filter((t) => (t.rMultiple ?? 0) < 0);
      const wSum = gw.reduce((s, t) => s + (t.rMultiple ?? 0), 0);
      const lSumAbs = gl.reduce((s, t) => s + Math.abs(t.rMultiple ?? 0), 0);
      const n = g.closed.length;
      const aw = gw.length > 0 ? round(wSum / gw.length, 2) : 0;
      const al = gl.length > 0 ? round(lSumAbs / gl.length, 2) : 0;
      const exp = n > 0 ? round((gw.length / n) * aw - (gl.length / n) * al, 2) : 0;
      const pf = lSumAbs > 0 ? round(wSum / lSumAbs, 2) : wSum > 0 ? null : 0;
      return {
        planLabel: g.label,
        source: g.source,
        closedCount: n,
        openCount: g.openCount,
        winRatePct: n > 0 ? round((gw.length / n) * 100, 1) : 0,
        avgWinR: aw,
        avgLossR: al,
        expectancyR: exp,
        profitFactor: pf,
        totalR: round(wSum - lSumAbs, 2),
      };
    })
    .sort((a, b) => b.totalR - a.totalR);

  // Plain-English coach takeaways
  const coachTakeaways: string[] = [];
  if (totalClosed === 0) {
    coachTakeaways.push(
      'No closed trades with stop-loss data yet. As Auto-Lab or Paper Desk trades close, your win rate, R-multiples, and expectancy appear here automatically.'
    );
  } else {
    if (expectancyR > 0.25) {
      coachTakeaways.push(
        `Your recorded trades show a positive edge of +${expectancyR}R per trade — on average, each planned risk unit has grown.`
      );
    } else if (expectancyR > 0) {
      coachTakeaways.push(
        `Expectancy is slightly positive (+${expectancyR}R). Let winners run a bit farther or skip setups under 2:1 Reward-to-Risk to boost your cushion.`
      );
    } else {
      coachTakeaways.push(
        `Expectancy is currently ${expectancyR}R. Pause before increasing trade size — check whether losses are bigger than -1R or trades are taken in weak market regimes.`
      );
    }
    if (avgLossR > 1.2) {
      coachTakeaways.push(
        `Average losing trade is -${avgLossR}R (larger than your planned -1R). Cutting losses promptly at your stop protects your account.`
      );
    }
    if (maxConsecutiveLosses >= 3) {
      coachTakeaways.push(
        `Longest losing streak so far is ${maxConsecutiveLosses} trades in a row. Risking 1% per trade keeps that streak easily survivable.`
      );
    }
    if (totalClosed < 20) {
      coachTakeaways.push(
        `Sample size is small (${totalClosed} closed trades). Aim for 20–30 closed trades before judging a strategy as proven.`
      );
    }
  }

  const openPositionsCount = autoLabOpen + paperOpen;
  const openEstimatedRiskNote =
    paperOpen > 0
      ? `${paperOpen} live paper position${paperOpen > 1 ? 's' : ''} open — verify combined Portfolio Heat in the Position Sizer (keep ≤ 6%–8%).`
      : autoLabOpen > 0
      ? `${autoLabOpen} Auto-Lab simulated trade${autoLabOpen > 1 ? 's' : ''} currently open; 0 live paper positions open.`
      : 'No open positions right now — Portfolio Heat is 0%.';

  const recentTrades = [...normalized]
    .sort((a, b) => (b.exitDate || b.entryDate).localeCompare(a.exitDate || a.entryDate))
    .slice(0, 60);

  return {
    totalClosed,
    winCount: wins.length,
    lossCount: losses.length,
    breakevenCount,
    winRatePct,
    avgWinR,
    avgLossR,
    expectancyR,
    profitFactor,
    maxConsecutiveLosses,
    maxDrawdownR,
    totalR: round(cumulativeR, 2),
    bestTradeR,
    worstTradeR,
    openPositionsCount,
    openAutoTradesCount: autoLabOpen,
    openPaperPositionsCount: paperOpen,
    openEstimatedRiskNote,
    rCurve,
    histogram,
    byStrategy,
    recentTrades,
    coachTakeaways,
    dataSourceSummary: {
      autoLabClosed,
      autoLabOpen,
      paperClosed,
      paperOpen,
    },
  };
}

function loadLiquidSymbols(db: QueryableDb, asOfDate: string | null): SizerSymbolOption[] {
  if (!asOfDate) return [];
  const rows = db
    .prepare(
      `
      SELECT
        p.symbol,
        COALESCE(s.name, p.name, p.symbol) AS name,
        COALESCE(s.sector, 'Other') AS sector,
        p.close,
        i.atr14,
        i.avg_vol_20,
        i.avg_turn_20,
        i.sma20,
        i.sma50,
        i.rsi14,
        i.ret_20d
      FROM daily_prices p
      LEFT JOIN symbols s ON s.symbol = p.symbol
      LEFT JOIN daily_symbol_indicators i
        ON i.trading_date = p.trading_date AND i.symbol = p.symbol
      WHERE p.trading_date = ?
        AND COALESCE(s.is_equity, 1) = 1
        AND p.close > 0
      ORDER BY COALESCE(i.avg_turn_20, p.turnover, 0) DESC
      LIMIT 120
    `
    )
    .all(asOfDate) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const close = toNum(r.close);
    const sma20 = r.sma20 != null ? round(toNum(r.sma20), 2) : null;
    const sma50 = r.sma50 != null ? round(toNum(r.sma50), 2) : null;
    const rawAtr = r.atr14 != null ? toNum(r.atr14) : 0;
    const fallbackAtr = close > 0 ? round(close * 0.03, 2) : 0;
    return {
      symbol: String(r.symbol || ''),
      name: String(r.name || r.symbol || ''),
      sector: String(r.sector || 'Other'),
      close: round(close, 2),
      atr14: rawAtr > 0 ? round(rawAtr, 2) : fallbackAtr,
      avgVol20: Math.round(toNum(r.avg_vol_20)),
      avgTurn20: Math.round(toNum(r.avg_turn_20)),
      sma20,
      sma50,
      rsi14: r.rsi14 != null ? round(toNum(r.rsi14), 1) : null,
      ret20d: r.ret_20d != null ? round(toNum(r.ret_20d), 2) : null,
      aboveSma20: sma20 != null ? close > sma20 : false,
      aboveSma50: sma50 != null ? close > sma50 : false,
    };
  });
}

export function buildEdgeRiskLabReport(db: QueryableDb): EdgeRiskLabReport {
  const marketRegime = computeMarketRegime(db);
  const journal = computeTradeJournal(db);
  const liquidSymbols = loadLiquidSymbols(db, marketRegime.asOfDate);

  return {
    generatedAt: new Date().toISOString(),
    marketRegime,
    journal,
    liquidSymbols,
  };
}
