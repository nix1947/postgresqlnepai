import type { MarketStore } from '../marketStore.ts';
import type { PriceRow } from '../../src/types/market.ts';

export type ProvenAlgoId =
  | 'connors_rsi2'
  | 'avwap_pullback'
  | 'bb_squeeze_bounce'
  | 'wyckoff_spring'
  | 'downtrend_vol_reversal'
  | 'steady_staircase_vol'
  | 'support_shelf_ignition'
  | 'avwap_swing_reclaim'
  | 'breakout_quiet_retest'
  | 'stage2_tier2_breakout';

export interface ProvenAlgoSignal {
  algoId: ProvenAlgoId;
  score: number; // 0..100
  triggerReason: string;
  targetPctGross: number;
  stopPctGross: number;
  maxHoldSessions: number;
  rsi2: number | null;
  bbWidthPct: number | null;
  bbPctB: number | null;
  ema20DistPct: number | null;
  springLow: number | null;
  anchoredVwap?: number | null;
  supportShelfPrice?: number | null;
  baseStage?: number | null;
  baseStageLabel?: string | null;
  rsLineNewHigh?: boolean;
  smartTrailPlan?: string | null;
}

export interface AlgoVariantStat {
  trades: number;
  winRatePct: number | null;
  avgNetReturnPct: number | null;
  profitFactor: number | null;
  avgHoldSessions: number | null;
}

export interface ProvenAlgoBacktestStat {
  algoId: ProvenAlgoId;
  name: string;
  author: string;
  edgeType:
    | 'Mean Reversion'
    | 'Trend Pullback'
    | 'Volatility Squeeze'
    | 'Liquidity Sweep'
    | 'Reversal Breakout'
    | 'Steady Climb'
    | 'Support Breakout'
    | 'AVWAP Reclaim'
    | 'Retest Continuation'
    | 'Stage-2 Trend';
  ruleSummary: string;
  sessionsAnalyzed: number;
  trades: number;
  winRatePct: number | null;
  avgNetReturnPct: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  profitFactor: number | null;
  avgHoldSessions: number | null;
  targetNote: string;
  /** 50% exit @ +4.5% gross T1, ratchet remaining 50% SL to +1.5% gross */
  ratchetStats?: AlgoVariantStat;
  /** Same +4.5% ratchet, taken only when >=35% of active equities > 20-DMA */
  regimeRatchetStats?: AlgoVariantStat;
  /** Tighter -3.2% SL + +4.5% partial ratchet + positive 20D RS/momentum filter */
  tightStopRsStats?: AlgoVariantStat;
}

export interface RecentBreakoutRetestItem {
  symbol: string;
  algoId: ProvenAlgoId;
  algoName: string;
  triggerDate: string;
  sessionsAgo: number;
  triggerClose: number;
  triggerLow: number;
  triggerChangePct: number;
  triggerRvol: number;
  currentClose: number;
  distFromTriggerClosePct: number;
  distFromHighPct: number;
  todayChangePct: number;
  todayRvol: number;
  closePosPct: number;
  holdStatus: 'Tight Hold' | 'Healthy Retest' | 'Holding Gains';
}

export interface OhlcBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
}

const ROUND_TRIP_FEE_PCT = 0.85; // SEBON broker + SEBON fee + DP friction
const ROUND_TRIP_SLIPPAGE_PCT = 0.30; // Realistic bid-ask + next-open slippage
const TOTAL_FRICTION_PCT = ROUND_TRIP_FEE_PCT + ROUND_TRIP_SLIPPAGE_PCT;

const ALGO_META: Record<
  ProvenAlgoId,
  {
    name: string;
    author: string;
    edgeType: ProvenAlgoBacktestStat['edgeType'];
    ruleSummary: string;
    targetNote: string;
  }
> = {
  connors_rsi2: {
    name: 'Connors RSI-2 Dip',
    author: 'Larry Connors',
    edgeType: 'Mean Reversion',
    ruleSummary: 'Close > SMA50 rising uptrend, deep panic RSI(2) <= 10 (Wilder) with stabilizing >=45% close location.',
    targetNote: '+7% to +12% swing / EMA10 revert',
  },
  avwap_pullback: {
    name: 'EMA20 / VWAP Pullback',
    author: 'Brian Shannon / Minervini',
    edgeType: 'Trend Pullback',
    ruleSummary: 'Strict EMA20 >= SMA50 uptrend, tight hold within -2.0% to +2.5% of EMA20, U/D Vol >=1.15x, no falling red knife.',
    targetNote: '+10% to +18% continuation leg',
  },
  bb_squeeze_bounce: {
    name: 'Bollinger Squeeze',
    author: 'John Bollinger',
    edgeType: 'Volatility Squeeze',
    ruleSummary: 'True 20D BB compression (<=25th pctile of 60D) releasing above EMA20 with U/D Vol >=1.10x.',
    targetNote: '+10% to +20% expansion wave',
  },
  wyckoff_spring: {
    name: 'Wyckoff Spring / Turtle Soup',
    author: 'Wyckoff / Linda Raschke',
    edgeType: 'Liquidity Sweep',
    ruleSummary: 'Undercut below 20D low reclaimed strongly (+0.5%+, >=65% close, >=1.30x RVOL, U/D >=1.05x).',
    targetNote: '+10% to +18% short-trap rebound',
  },
  downtrend_vol_reversal: {
    name: 'Downtrend Reversal + Vol',
    author: 'Stan Weinstein / Stage-2 Base',
    edgeType: 'Reversal Breakout',
    ruleSummary: '10%+ pullback holds higher low, reclaims 5D high/EMA20 on >=1.80x RVOL, U/D >=1.20x, capped <=+6% chase.',
    targetNote: '+12% to +20% bottom-reversal wave',
  },
  steady_staircase_vol: {
    name: 'Steady Climb + Vol (3–5D)',
    author: 'Minervini Drift / Accumulation',
    edgeType: 'Steady Climb',
    ruleSummary: '3–5 consecutive controlled +0.4% to +3.3% green days (<=8.5% total) above rising EMA20 with volume.',
    targetNote: '+10.5% to +18% continuation climb',
  },
  support_shelf_ignition: {
    name: 'Support Shelf + Vol Ignition',
    author: 'Institutional Demand Zone',
    edgeType: 'Support Breakout',
    ruleSummary: '2+ prior swing-low touches (±1.8%) over 25–55D, volume dry-up at shelf, then >=1.55x RVOL launch closing top 38%.',
    targetNote: '50% @ +12%–14%, trail 50% below EMA20 / shelf',
  },
  avwap_swing_reclaim: {
    name: '60D Peak AVWAP Reclaim',
    author: 'Brian Shannon (Anchored VWAP)',
    edgeType: 'AVWAP Reclaim',
    ruleSummary: 'Reclaims real volume-weighted average price anchored from 20–60D peak on >=1.45x RVOL (trapped sellers cleared).',
    targetNote: '50% @ +13%, trail 50% below AVWAP / EMA20',
  },
  breakout_quiet_retest: {
    name: 'Support-Flip Quiet Retest',
    author: 'Stage-2 Throwback Entry',
    edgeType: 'Retest Continuation',
    ruleSummary: 'Broke 20D resistance on >=1.4x vol (3–12D ago), pulled back quietly (<0.8x vol) into flipped support, green reclaim.',
    targetNote: 'Tight 2.8–5.2% SL · 50% @ +12%, trail runner',
  },
  stage2_tier2_breakout: {
    name: 'Stage-2 / Tier-2 Base Breakout',
    author: 'Weinstein / Minervini VCP',
    edgeType: 'Stage-2 Trend',
    ruleSummary: 'Base 1–3 tight coil (<=16% range) above rising SMA50 on >=1.45x RVOL + RS-Line lead (penalizes late Base 4+).',
    targetNote: '50% @ +15%, trail 50% below EMA20 (+25–40% runners)',
  },
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function computeRsiAt(closes: number[], endIdx: number, period: number): number | null {
  if (endIdx < period) return null;
  // Use Wilder's smoothed RSI over a bounded warm-up window for accurate short-period RSI(2)
  const warmupStart = Math.max(1, endIdx - period * 10 + 1);
  const seedEnd = Math.min(endIdx, warmupStart + period - 1);
  let gains = 0;
  let losses = 0;
  let count = 0;
  for (let i = warmupStart; i <= seedEnd; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gains += delta;
    else losses -= delta;
    count += 1;
  }
  let avgGain = count > 0 ? gains / count : 0;
  let avgLoss = count > 0 ? losses / count : 0;
  for (let i = seedEnd + 1; i <= endIdx; i++) {
    const delta = closes[i] - closes[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export function computeSmaAt(values: number[], endIdx: number, period: number): number | null {
  if (endIdx < period - 1) return null;
  let sum = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) {
    sum += values[i];
  }
  return sum / period;
}

export function computeEmaSeries(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += closes[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function computeBollingerAt(
  closes: number[],
  endIdx: number,
  period = 20,
  mult = 2
): { mid: number; upper: number; lower: number; widthPct: number; pctB: number } | null {
  if (endIdx < period - 1) return null;
  let sum = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) sum += closes[i];
  const mid = sum / period;
  if (!(mid > 0)) return null;
  let sqSum = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) {
    const diff = closes[i] - mid;
    sqSum += diff * diff;
  }
  const std = Math.sqrt(sqSum / period);
  const upper = mid + mult * std;
  const lower = mid - mult * std;
  const widthPct = ((upper - lower) / mid) * 100;
  const pctB = upper > lower ? (closes[endIdx] - lower) / (upper - lower) : 0.5;
  return { mid, upper, lower, widthPct, pctB };
}

export function computeUpDownVolRatioAt(bars: OhlcBar[], endIdx: number, window = 20): number | null {
  const start = Math.max(1, endIdx - window + 1);
  let upVol = 0;
  let downVol = 0;
  for (let i = start; i <= endIdx; i++) {
    const v = bars[i].volume || 0;
    if (bars[i].close > bars[i - 1].close) upVol += v;
    else if (bars[i].close < bars[i - 1].close) downVol += v;
  }
  if (downVol <= 0) return upVol > 0 ? 3.0 : null;
  return upVol / downVol;
}

export interface AnchoredVwapResult {
  avwap: number;
  anchorIdx: number;
  anchorDate: string;
  anchorHigh: number;
}

/**
 * True Volume-Weighted Average Price anchored from the major swing high
 * in [endIdx - maxLookback .. endIdx - minLookback]. Strictly causal.
 */
export function computeAnchoredVwapFromPeak(
  bars: OhlcBar[],
  endIdx: number,
  minLookback = 12,
  maxLookback = 60
): AnchoredVwapResult | null {
  if (endIdx < minLookback + 2) return null;
  const start = Math.max(0, endIdx - maxLookback);
  const stop = endIdx - minLookback;
  if (stop < start) return null;

  let peakIdx = start;
  let peakHigh = -Infinity;
  for (let j = start; j <= stop; j++) {
    const h = bars[j].high > 0 ? bars[j].high : bars[j].close;
    if (h > peakHigh) {
      peakHigh = h;
      peakIdx = j;
    }
  }
  if (!Number.isFinite(peakHigh) || peakHigh <= 0) return null;

  let pv = 0;
  let volSum = 0;
  for (let j = peakIdx; j <= endIdx; j++) {
    const b = bars[j];
    const h = b.high > 0 ? b.high : b.close;
    const l = b.low > 0 ? b.low : b.close;
    const typical = (h + l + b.close) / 3;
    const v = Math.max(0, b.volume || 0);
    if (typical > 0 && v > 0) {
      pv += typical * v;
      volSum += v;
    }
  }
  if (volSum <= 0) return null;

  return {
    avwap: pv / volSum,
    anchorIdx: peakIdx,
    anchorDate: bars[peakIdx].date,
    anchorHigh: peakHigh,
  };
}

export interface SupportShelfResult {
  shelfPrice: number;
  touches: number;
  touchIndices: number[];
  dryUpVolRatio: number | null;
}

/**
 * Detects a multi-touch horizontal support shelf (2+ separated swing lows within ±1.8%)
 * over the prior lookback sessions, plus recent volume dry-up ratio vs 20D avg.
 */
export function detectMultiTouchSupportShelf(
  bars: OhlcBar[],
  endIdx: number,
  lookback = 55
): SupportShelfResult | null {
  if (endIdx < 20) return null;
  const start = Math.max(1, endIdx - lookback);
  const endSearch = endIdx - 2;

  // Identify local swing-low candidates (low <= neighbor lows)
  const pivots: Array<{ idx: number; low: number }> = [];
  for (let j = start; j <= endSearch; j++) {
    const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
    const prevL = bars[j - 1].low > 0 ? bars[j - 1].low : bars[j - 1].close;
    const nextL = bars[j + 1].low > 0 ? bars[j + 1].low : bars[j + 1].close;
    if (jl > 0 && jl <= prevL * 1.002 && jl <= nextL * 1.002) {
      pivots.push({ idx: j, low: jl });
    }
  }
  if (pivots.length < 2) return null;

  // Find the strongest multi-touch cluster (>= 3 bars apart, within ±1.8%), favoring true lower-range support shelves
  let rangeLow = Infinity;
  let rangeHigh = 0;
  for (let j = start; j <= endSearch; j++) {
    const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
    const jh = bars[j].high > 0 ? bars[j].high : bars[j].close;
    if (jl > 0 && jl < rangeLow) rangeLow = jl;
    if (jh > rangeHigh) rangeHigh = jh;
  }
  const rangeSpan = Math.max(1e-6, rangeHigh - rangeLow);

  let bestCluster: Array<{ idx: number; low: number }> = [];
  let bestClusterScore = -Infinity;
  for (const seed of pivots) {
    const cluster: Array<{ idx: number; low: number }> = [];
    for (const cand of pivots) {
      if (Math.abs(cand.low - seed.low) / seed.low <= 0.018) {
        if (cluster.every((c) => Math.abs(c.idx - cand.idx) >= 3)) {
          cluster.push(cand);
        }
      }
    }
    if (cluster.length < 2) continue;
    const meanLow = cluster.reduce((s, c) => s + c.low, 0) / cluster.length;
    const posInRange = (meanLow - rangeLow) / rangeSpan; // 0 = exact floor, 1 = ceiling
    // Strong bonus for true lower-range demand shelves over arbitrary mid-range chop
    const score = Math.min(cluster.length, 4) * 10 + (1 - Math.min(1, posInRange)) * 28;
    if (score > bestClusterScore) {
      bestClusterScore = score;
      bestCluster = cluster;
    }
  }
  if (bestCluster.length < 2) return null;

  const shelfPrice = bestCluster.reduce((s, c) => s + c.low, 0) / bestCluster.length;

  // Check volume dry-up over the 3-5 sessions immediately preceding today
  let avgVol20 = 0;
  const vStart = Math.max(0, endIdx - 20);
  const vLen = Math.max(1, endIdx - vStart);
  for (let j = vStart; j < endIdx; j++) avgVol20 += Math.max(0, bars[j].volume || 0);
  avgVol20 /= vLen;

  let dryUpVolRatio: number | null = null;
  if (avgVol20 > 0) {
    let minVol3 = Infinity;
    let sum3 = 0;
    let cnt3 = 0;
    for (let j = Math.max(0, endIdx - 5); j < endIdx; j++) {
      const v = Math.max(0, bars[j].volume || 0);
      if (v > 0 && v < minVol3) minVol3 = v;
      if (j >= endIdx - 3) {
        sum3 += v;
        cnt3 += 1;
      }
    }
    const avg3 = cnt3 > 0 ? sum3 / cnt3 : avgVol20;
    dryUpVolRatio = Math.min(avg3 / avgVol20, Number.isFinite(minVol3) ? minVol3 / avgVol20 : 1);
  }

  return {
    shelfPrice,
    touches: bestCluster.length,
    touchIndices: bestCluster.map((c) => c.idx),
    dryUpVolRatio: dryUpVolRatio !== null ? round2(dryUpVolRatio) : null,
  };
}

export interface BaseStageEstimate {
  baseCount: number;
  stageLabel: 'Base 1 (Fresh)' | 'Base 2 (Prime)' | 'Base 3 (Mature)' | 'Base 4+ (Late)';
  isLateStage: boolean;
  baseRangePct: number | null;
}

/**
 * Counts prior distinct consolidation steps / breakouts inside the up-leg
 * so Stage-2 entries prefer Base 1-2 and penalize late-stage Base 4+ exhaustion.
 */
export function estimateBaseStage(bars: OhlcBar[], endIdx: number): BaseStageEstimate {
  const lookbackStart = Math.max(0, endIdx - 120);
  // Step through non-overlapping 12-bar windows looking for >10% step-up legs after tight pauses
  let completedBases = 0;
  let lastLegAnchor = bars[lookbackStart]?.close || 0;
  for (let j = lookbackStart + 12; j < endIdx - 6; j += 10) {
    const winStart = Math.max(lookbackStart, j - 10);
    let winHigh = 0;
    let winLow = Infinity;
    for (let k = winStart; k <= j; k++) {
      const h = bars[k].high > 0 ? bars[k].high : bars[k].close;
      const l = bars[k].low > 0 ? bars[k].low : bars[k].close;
      if (h > winHigh) winHigh = h;
      if (l > 0 && l < winLow) winLow = l;
    }
    const rangePct = winLow > 0 && Number.isFinite(winLow) ? ((winHigh - winLow) / winLow) * 100 : 99;
    const startClose = bars[winStart]?.close || 0;
    const closeJ = bars[j].close;
    const netDriftPct = startClose > 0 ? Math.abs(((closeJ - startClose) / startClose) * 100) : 99;
    // Count only genuine horizontal consolidation pauses (tight range + low net drift), not straight trend ramps
    if (rangePct <= 15 && netDriftPct <= 6.5 && lastLegAnchor > 0 && closeJ >= lastLegAnchor * 1.1) {
      completedBases += 1;
      lastLegAnchor = closeJ;
    }
  }

  // Current base box range over prior 15 sessions (excluding today's breakout bar)
  const bStart = Math.max(0, endIdx - 15);
  let curHigh = 0;
  let curLow = Infinity;
  for (let j = bStart; j < endIdx; j++) {
    const h = bars[j].high > 0 ? bars[j].high : bars[j].close;
    const l = bars[j].low > 0 ? bars[j].low : bars[j].close;
    if (h > curHigh) curHigh = h;
    if (l > 0 && l < curLow) curLow = l;
  }
  const baseRangePct =
    curLow > 0 && Number.isFinite(curLow) ? round1(((curHigh - curLow) / curLow) * 100) : null;

  const baseCount = Math.min(4, completedBases + 1);
  const stageLabel: BaseStageEstimate['stageLabel'] =
    baseCount === 1
      ? 'Base 1 (Fresh)'
      : baseCount === 2
        ? 'Base 2 (Prime)'
        : baseCount === 3
          ? 'Base 3 (Mature)'
          : 'Base 4+ (Late)';

  return {
    baseCount,
    stageLabel,
    isLateStage: baseCount >= 4,
    baseRangePct,
  };
}

/**
 * Checks whether the stock's Relative Strength line (vs equal-weight market curve)
 * reached a new 20D high before or at bar `endIdx`.
 */
export function checkRsLineLead(
  bars: OhlcBar[],
  endIdx: number,
  marketClosesByDate?: Map<string, number>
): { rsLineNewHigh: boolean; rs20dDeltaPct: number | null } {
  if (endIdx < 20) return { rsLineNewHigh: false, rs20dDeltaPct: null };
  const start = endIdx - 20;
  if (!marketClosesByDate || marketClosesByDate.size < 10) {
    // Fallback without market curve: never fabricate RS lead
    return { rsLineNewHigh: false, rs20dDeltaPct: null };
  }

  const ratios: number[] = [];
  for (let j = start; j <= endIdx; j++) {
    const mkt = marketClosesByDate.get(bars[j].date);
    if (mkt && mkt > 0 && bars[j].close > 0) {
      ratios.push(bars[j].close / mkt);
    }
  }
  if (ratios.length < 10) return { rsLineNewHigh: false, rs20dDeltaPct: null };

  const cur = ratios[ratios.length - 1];
  const first = ratios[0];
  const priorMax = Math.max(...ratios.slice(0, -1));
  return {
    rsLineNewHigh: cur >= priorMax * 0.999,
    rs20dDeltaPct: first > 0 ? round1(((cur - first) / first) * 100) : null,
  };
}

/**
 * Evaluates all world-proven high-win-rate + Support Breakout + Stage-2 Trend algorithms
 * on bar `idx` using STRICTLY causal data (0..idx).
 */
export function evaluateProvenAlgosAt(params: {
  bars: OhlcBar[];
  closes: number[];
  ema20Series: Array<number | null>;
  idx: number;
  minAvgTurnCr?: number;
  marketClosesByDate?: Map<string, number>;
}): ProvenAlgoSignal[] {
  const { bars, closes, ema20Series, idx, marketClosesByDate } = params;
  const minAvgTurnCr = params.minAvgTurnCr ?? 0.2;
  if (idx < 25 || idx >= bars.length) return [];

  const bar = bars[idx];
  const prevBar = bars[idx - 1];
  if (!(bar.close > 0) || !(prevBar.close > 0)) return [];

  // Liquidity check (20D avg turnover in NPR Crore)
  const turnStart = Math.max(0, idx - 19);
  let turnSum = 0;
  let volSum = 0;
  const len20 = idx - turnStart + 1;
  for (let i = turnStart; i <= idx; i++) {
    turnSum += bars[i].turnover || 0;
    volSum += bars[i].volume || 0;
  }
  const avgTurn20Cr = turnSum / len20 / 1e7;
  if (avgTurn20Cr < minAvgTurnCr) return [];
  const avgVol20 = volSum / len20;
  const rvol = avgVol20 > 0 ? bar.volume / avgVol20 : 1;

  const sma50 = computeSmaAt(closes, idx, 50);
  const sma50Prev5 = idx >= 54 ? computeSmaAt(closes, idx - 5, 50) : sma50;
  const sma50Rising = sma50 !== null && sma50Prev5 !== null ? sma50 >= sma50Prev5 * 0.992 : true;
  const ema20 = ema20Series[idx];
  const rsi2 = computeRsiAt(closes, idx, 2);
  const bb = computeBollingerAt(closes, idx, 20, 2);
  const udv20 = computeUpDownVolRatioAt(bars, idx, 20);

  const high = Math.max(bar.high || bar.close, bar.close);
  const low = Math.min(bar.low || bar.close, bar.close);
  const closePosPct = high > low ? ((bar.close - low) / (high - low)) * 100 : bar.close >= prevBar.close ? 100 : 0;
  const chgPct = ((bar.close - prevBar.close) / prevBar.close) * 100;
  const ret3dPct = idx >= 3 && closes[idx - 3] > 0 ? ((bar.close - closes[idx - 3]) / closes[idx - 3]) * 100 : 0;
  const ema20DistPct = ema20 && ema20 > 0 ? ((bar.close - ema20) / ema20) * 100 : null;

  const signals: ProvenAlgoSignal[] = [];

  // 1) Larry Connors RSI-2 Deep Panic Dip (strictly inside rising SMA50 uptrend + stabilizing close)
  if (
    sma50 !== null &&
    bar.close > sma50 &&
    sma50Rising &&
    rsi2 !== null &&
    rsi2 <= 10 &&
    ret3dPct <= -2.0 &&
    chgPct > -8.0 && // exclude circuit-down crashes
    closePosPct >= 45 &&
    (udv20 === null || udv20 >= 1.05)
  ) {
    const score = clamp(
      Math.round(
        60 +
          (10 - rsi2) * 2.0 +
          (closePosPct >= 60 ? 8 : 3) +
          (udv20 !== null && udv20 >= 1.2 ? 7 : 3) +
          (ema20 !== null && sma50 < ema20 ? 4 : 0)
      ),
      0,
      98
    );
    signals.push({
      algoId: 'connors_rsi2',
      score,
      triggerReason: `Deep Wilder RSI(2) at ${round1(rsi2)} inside rising SMA50 uptrend (3D ${round1(ret3dPct)}%, close ${Math.round(closePosPct)}%) — mean-reversion dip`,
      targetPctGross: 8.5,
      stopPctGross: 5.5,
      maxHoldSessions: 10,
      rsi2: round1(rsi2),
      bbWidthPct: bb ? round1(bb.widthPct) : null,
      bbPctB: bb ? round2(bb.pctB) : null,
      ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
      springLow: null,
    });
  }

  // 2) EMA20 / Institutional Pullback (strict uptrend EMA20 >= SMA50, no falling red knives)
  if (
    ema20 !== null &&
    sma50 !== null &&
    ema20 >= sma50 &&
    sma50Rising &&
    ema20DistPct !== null &&
    ema20DistPct >= -2.0 &&
    ema20DistPct <= 2.5 &&
    (udv20 === null || udv20 >= 1.15) &&
    ((chgPct >= 0.0 && closePosPct >= 55) || (rvol <= 0.85 && closePosPct >= 52 && chgPct >= -0.3))
  ) {
    const isReclaim = chgPct >= 0.1 && closePosPct >= 58;
    const score = clamp(
      Math.round(
        60 +
          (isReclaim ? 11 : 5) +
          (bar.close >= ema20 ? 7 : 2) +
          ((udv20 ?? 1) >= 1.3 ? 8 : 4) +
          (2.5 - Math.abs(ema20DistPct)) * 3
      ),
      0,
      98
    );
    signals.push({
      algoId: 'avwap_pullback',
      score,
      triggerReason: `${isReclaim ? 'Green reclaim' : 'Dry-up hold'} at EMA20 (${round1(ema20DistPct)}% dist), strict EMA20>=SMA50 & U/D Vol ${(udv20 ?? 1).toFixed(2)}x`,
      targetPctGross: 12.0,
      stopPctGross: 5.0,
      maxHoldSessions: 15,
      rsi2: rsi2 !== null ? round1(rsi2) : null,
      bbWidthPct: bb ? round1(bb.widthPct) : null,
      bbPctB: bb ? round2(bb.pctB) : null,
      ema20DistPct: round1(ema20DistPct),
      springLow: null,
    });
  }

  // 3) John Bollinger True Squeeze Release (bottom 25th pctile compression + EMA20 reclaim + accumulation)
  if (bb !== null) {
    const lookbackStart = Math.max(20, idx - 59);
    const widths: number[] = [];
    for (let j = lookbackStart; j <= idx; j++) {
      const bj = computeBollingerAt(closes, j, 20, 2);
      if (bj) widths.push(bj.widthPct);
    }
    const belowCount = widths.filter((w) => w <= bb.widthPct).length;
    const widthPctile = widths.length > 0 ? (belowCount / widths.length) * 100 : 50;
    const isSqueeze = widthPctile <= 25 || bb.widthPct <= 9.0;
    const bandRelease =
      bb.pctB >= 0.5 &&
      bb.pctB <= 0.9 &&
      chgPct >= 0.4 &&
      closePosPct >= 58 &&
      rvol >= 1.15 &&
      ema20 !== null &&
      bar.close >= ema20 &&
      (udv20 === null || udv20 >= 1.1);

    if (isSqueeze && bandRelease) {
      const score = clamp(
        Math.round(
          60 +
            (25 - Math.min(25, widthPctile)) * 0.6 +
            (closePosPct >= 68 ? 9 : 4) +
            (rvol >= 1.4 ? 9 : 4) +
            ((udv20 ?? 1) >= 1.25 ? 6 : 2)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'bb_squeeze_bounce',
        score,
        triggerReason: `True BB squeeze ${round1(bb.widthPct)}% (${Math.round(widthPctile)}th pctile) releasing above EMA20 on ${rvol.toFixed(2)}x RVOL & U/D ${(udv20 ?? 1).toFixed(2)}x`,
        targetPctGross: 12.5,
        stopPctGross: 5.0,
        maxHoldSessions: 16,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: round1(bb.widthPct),
        bbPctB: round2(bb.pctB),
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: null,
      });
    }
  }

  // 4) Wyckoff Spring / Turtle Soup (high-conviction stop-hunt reclaim with real volume)
  const lookbackLowStart = Math.max(0, idx - 20);
  let prior20Low = Infinity;
  for (let j = lookbackLowStart; j < idx; j++) {
    const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
    if (jl > 0 && jl < prior20Low) prior20Low = jl;
  }
  if (Number.isFinite(prior20Low) && prior20Low > 0) {
    const sweptToday = low < prior20Low * 1.002 && bar.close >= prior20Low;
    const sweptYesterday =
      prevBar.low > 0 &&
      prevBar.low < prior20Low * 1.002 &&
      bar.close > prevBar.high &&
      bar.close >= prior20Low;
    if (
      (sweptToday || sweptYesterday) &&
      closePosPct >= 65 &&
      chgPct >= 0.5 &&
      chgPct <= 7.0 &&
      rvol >= 1.3 &&
      (udv20 === null || udv20 >= 1.05)
    ) {
      const springLow = sweptToday ? low : Math.min(low, prevBar.low);
      const stopPct = clamp(((bar.close - springLow * 0.99) / bar.close) * 100, 3.0, 6.0);
      const score = clamp(
        Math.round(
          62 +
            (closePosPct >= 78 ? 10 : 5) +
            (rvol >= 1.6 ? 10 : 5) +
            (chgPct >= 1.5 ? 6 : 2) +
            ((udv20 ?? 1) >= 1.2 ? 5 : 0)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'wyckoff_spring',
        score,
        triggerReason: `Undercut 20D low (Rs ${round1(prior20Low)}) reclaimed at ${Math.round(closePosPct)}% close on ${rvol.toFixed(2)}x RVOL — confirmed spring`,
        targetPctGross: 12.0,
        stopPctGross: round1(stopPct),
        maxHoldSessions: 14,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: bb ? round1(bb.widthPct) : null,
        bbPctB: bb ? round2(bb.pctB) : null,
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: round1(springLow),
      });
    }
  }

  // 5) Downtrend Reversal + Volume Breakout (strict institutional volume, no extended chases)
  const lookback20Start = Math.max(0, idx - 20);
  let high20 = 0;
  let low10 = Infinity;
  let hadBelowSma50 = false;
  for (let j = lookback20Start; j < idx; j++) {
    const jh = bars[j].high > 0 ? bars[j].high : bars[j].close;
    if (jh > high20) high20 = jh;
    if (j >= idx - 10) {
      const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
      if (jl > 0 && jl < low10) low10 = jl;
      const smaAtJ = computeSmaAt(closes, j, 50);
      if (smaAtJ !== null && bars[j].close < smaAtJ * 0.995) {
        hadBelowSma50 = true;
      }
    }
  }
  let prior5High = 0;
  for (let j = Math.max(0, idx - 5); j < idx; j++) {
    const jh = bars[j].high > 0 ? bars[j].high : bars[j].close;
    if (jh > prior5High) prior5High = jh;
  }
  const pullbackPct = high20 > 0 && Number.isFinite(low10) ? ((high20 - low10) / high20) * 100 : 0;
  const higherLowOk = Number.isFinite(low10) && low10 > 0 && low >= low10 * 1.005;
  const reclaimOk =
    (prior5High > 0 && bar.close > prior5High) ||
    (ema20 !== null && prevBar.close <= ema20 * 1.005 && bar.close > ema20);

  if (
    (pullbackPct >= 10 || hadBelowSma50) &&
    higherLowOk &&
    reclaimOk &&
    rvol >= 1.8 &&
    (udv20 === null || udv20 >= 1.2) &&
    chgPct >= 0.8 &&
    chgPct <= 6.0 &&
    closePosPct >= 62
  ) {
    const stopPct = clamp(
      Number.isFinite(low10) && low10 > 0 ? ((bar.close - low10 * 0.99) / bar.close) * 100 : 5.5,
      3.5,
      6.5
    );
    const score = clamp(
      Math.round(
        58 +
          Math.min(12, (rvol - 1.2) * 10) +
          (closePosPct >= 75 ? 9 : 4) +
          (pullbackPct >= 14 ? 6 : 2) +
          (ema20 !== null && bar.close > ema20 ? 7 : 0) +
          ((udv20 ?? 1) >= 1.2 ? 5 : 0)
      ),
      0,
      98
    );
    signals.push({
      algoId: 'downtrend_vol_reversal',
      score,
      triggerReason: `Reversal after ${round1(pullbackPct)}% pullback: higher low held, reclaimed ${prior5High > 0 && bar.close > prior5High ? '5D high' : 'EMA20'} on ${rvol.toFixed(2)}x RVOL (${Math.round(closePosPct)}% close)`,
      targetPctGross: 12.0,
      stopPctGross: round1(stopPct),
      maxHoldSessions: 16,
      rsi2: rsi2 !== null ? round1(rsi2) : null,
      bbWidthPct: bb ? round1(bb.widthPct) : null,
      bbPctB: bb ? round2(bb.pctB) : null,
      ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
      springLow: Number.isFinite(low10) ? round1(low10) : null,
    });
  }

  // 6) Steady Climb + Volume (consistent 0.4% to 3.3% incremental rise across 2–5 consecutive days)
  let climbDays = 0;
  let streakVolSum = 0;
  const maxCheck = Math.min(6, idx);
  for (let k = 0; k < maxCheck; k++) {
    const cur = bars[idx - k];
    const prv = bars[idx - k - 1];
    if (!(cur.close > 0) || !(prv.close > 0)) break;
    const dChg = ((cur.close - prv.close) / prv.close) * 100;
    const notDumped = cur.open <= 0 || cur.close >= cur.open * 0.995;
    if (dChg >= 0.4 && dChg <= 3.3 && notDumped) {
      climbDays += 1;
      streakVolSum += cur.volume || 0;
    } else {
      break;
    }
  }
  if (climbDays >= 3) {
    const baseBar = bars[idx - climbDays];
    const cumRisePct = baseBar && baseBar.close > 0 ? ((bar.close - baseBar.close) / baseBar.close) * 100 : 0;
    const avgStreakVol = streakVolSum / climbDays;
    // Compare streak volume against the 20D baseline preceding the streak
    const baseStart = Math.max(0, idx - climbDays - 19);
    let baseVolSum = 0;
    let baseVolCount = 0;
    for (let j = baseStart; j < idx - climbDays + 1; j++) {
      baseVolSum += bars[j].volume || 0;
      baseVolCount += 1;
    }
    const baseAvgVol = baseVolCount > 0 ? baseVolSum / baseVolCount : avgVol20;
    const streakVolRatio = baseAvgVol > 0 ? avgStreakVol / baseAvgVol : 1;
    const volConfirmed = streakVolRatio >= 1.2 || (rvol >= 1.25 && (udv20 ?? 0) >= 1.2);

    if (
      cumRisePct >= 1.8 &&
      cumRisePct <= 8.5 &&
      volConfirmed &&
      closePosPct >= 60 &&
      ema20 !== null &&
      bar.close >= ema20 &&
      (sma50 === null || ema20 >= sma50 * 0.995)
    ) {
      const score = clamp(
        Math.round(
          60 +
            (climbDays === 3 || climbDays === 4 ? 12 : climbDays === 2 ? 7 : 5) +
            Math.min(12, Math.max(0, (Math.max(streakVolRatio, rvol) - 1.0) * 10)) +
            (closePosPct >= 70 ? 6 : 2) +
            ((udv20 ?? 1) >= 1.25 ? 6 : 0) +
            (ema20 !== null && sma50 !== null && ema20 >= sma50 ? 4 : 0)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'steady_staircase_vol',
        score,
        triggerReason: `${climbDays}D steady climb (+${round1(cumRisePct)}% total, 0.4–3.3%/day) with ${Math.max(streakVolRatio, rvol).toFixed(2)}x volume confirmation & ${Math.round(closePosPct)}% close`,
        targetPctGross: 10.5,
        stopPctGross: 5.0,
        maxHoldSessions: 14,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: bb ? round1(bb.widthPct) : null,
        bbPctB: bb ? round2(bb.pctB) : null,
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: baseBar ? round1(baseBar.low > 0 ? baseBar.low : baseBar.close) : null,
      });
    }
  }

  // 7) Support Shelf + Volume Dry-Up Ignition (multi-touch horizontal support launch)
  const shelf = detectMultiTouchSupportShelf(bars, idx, 55);
  if (shelf && shelf.touches >= 2) {
    const testedShelf =
      low <= shelf.shelfPrice * 1.03 &&
      (low >= shelf.shelfPrice * 0.96 || bar.close >= shelf.shelfPrice);
    const heldRecentClose = prevBar.low <= shelf.shelfPrice * 1.045 || testedShelf;
    const volDriedUp = shelf.dryUpVolRatio !== null && shelf.dryUpVolRatio <= 0.72;
    if (
      heldRecentClose &&
      bar.close > shelf.shelfPrice * 1.003 &&
      chgPct >= 1.2 &&
      chgPct <= 7.0 &&
      rvol >= 1.55 &&
      closePosPct >= 62 &&
      (udv20 === null || udv20 >= 1.05) &&
      (volDriedUp || rvol >= 1.85)
    ) {
      const stopPct = clamp(((bar.close - shelf.shelfPrice * 0.985) / bar.close) * 100, 3.0, 6.0);
      const score = clamp(
        Math.round(
          64 +
            Math.min(10, (shelf.touches - 1) * 5) +
            (volDriedUp ? 8 : 0) +
            Math.min(10, (rvol - 1.3) * 8) +
            (closePosPct >= 75 ? 6 : 2)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'support_shelf_ignition',
        score,
        triggerReason: `${shelf.touches}-touch support shelf (Rs ${round1(shelf.shelfPrice)})${volDriedUp ? ` + vol dry-up (${shelf.dryUpVolRatio}x)` : ''} launched on ${rvol.toFixed(2)}x RVOL (${Math.round(closePosPct)}% close)`,
        targetPctGross: 14.0,
        stopPctGross: round1(stopPct),
        maxHoldSessions: 18,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: bb ? round1(bb.widthPct) : null,
        bbPctB: bb ? round2(bb.pctB) : null,
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: round1(shelf.shelfPrice),
        supportShelfPrice: round1(shelf.shelfPrice),
        smartTrailPlan: 'Sell 50% @ +12–14%, trail 50% below EMA20 / support shelf',
      });
    }
  }

  // 8) 60D Peak Anchored VWAP Reclaim (trapped sellers from prior high cleared)
  const peakAvwap = computeAnchoredVwapFromPeak(bars, idx, 12, 60);
  if (peakAvwap && peakAvwap.avwap > 0) {
    let wasBelowAvwap = false;
    for (let j = Math.max(0, idx - 5); j < idx; j++) {
      if (bars[j].close <= peakAvwap.avwap * 1.008) {
        wasBelowAvwap = true;
        break;
      }
    }
    const reclaimedAvwap =
      wasBelowAvwap &&
      prevBar.close <= peakAvwap.avwap * 1.01 &&
      bar.close > peakAvwap.avwap * 1.002;
    if (
      reclaimedAvwap &&
      chgPct >= 0.8 &&
      chgPct <= 7.0 &&
      rvol >= 1.45 &&
      closePosPct >= 60 &&
      (ema20 === null || bar.close >= ema20 * 0.995)
    ) {
      const stopPct = clamp(((bar.close - peakAvwap.avwap * 0.97) / bar.close) * 100, 3.0, 6.0);
      const score = clamp(
        Math.round(
          63 +
            Math.min(12, (rvol - 1.2) * 10) +
            (closePosPct >= 75 ? 8 : 3) +
            (ema20 !== null && bar.close >= ema20 ? 6 : 0) +
            ((udv20 ?? 1) >= 1.15 ? 6 : 0)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'avwap_swing_reclaim',
        score,
        triggerReason: `Reclaimed peak AVWAP (Rs ${round1(peakAvwap.avwap)} anchored ${peakAvwap.anchorDate}) on ${rvol.toFixed(2)}x RVOL — trapped sellers cleared`,
        targetPctGross: 13.0,
        stopPctGross: round1(stopPct),
        maxHoldSessions: 18,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: bb ? round1(bb.widthPct) : null,
        bbPctB: bb ? round2(bb.pctB) : null,
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: round1(peakAvwap.avwap),
        anchoredVwap: round1(peakAvwap.avwap),
        smartTrailPlan: 'Sell 50% @ +13%, trail 50% below AVWAP / EMA20',
      });
    }
  }

  // 9) Breakout -> Quiet Retest ("Support-Flip Throwback Entry")
  if (idx >= 26) {
    let boIdx = -1;
    let boLevel = 0;
    const minBo = Math.max(20, idx - 12);
    const maxBo = idx - 3;
    for (let k = maxBo; k >= minBo; k--) {
      let priorRes = 0;
      for (let j = Math.max(0, k - 20); j < k; j++) {
        const jh = bars[j].high > 0 ? bars[j].high : bars[j].close;
        if (jh > priorRes) priorRes = jh;
      }
      let avgV = 0;
      const vStart = Math.max(0, k - 20);
      for (let j = vStart; j < k; j++) avgV += Math.max(0, bars[j].volume || 0);
      avgV /= Math.max(1, k - vStart);
      const boRvol = avgV > 0 ? bars[k].volume / avgV : 1;
      if (priorRes > 0 && bars[k].close > priorRes * 1.005 && boRvol >= 1.4) {
        boIdx = k;
        boLevel = priorRes;
        break;
      }
    }
    if (boIdx >= 0 && boLevel > 0) {
      let pbVolSum = 0;
      let pbCount = 0;
      let pulledIntoZone = false;
      for (let j = boIdx + 1; j < idx; j++) {
        pbVolSum += Math.max(0, bars[j].volume || 0);
        pbCount += 1;
        const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
        if (jl <= boLevel * 1.025 && jl >= boLevel * 0.965) pulledIntoZone = true;
      }
      const avgPbVol = pbCount > 0 ? pbVolSum / pbCount : avgVol20;
      const pbVolRatio = avgVol20 > 0 ? avgPbVol / avgVol20 : 1;
      const greenReclaim =
        chgPct >= 0.4 &&
        chgPct <= 5.5 &&
        (bar.open <= 0 || bar.close >= bar.open) &&
        closePosPct >= 58 &&
        bar.close >= boLevel * 0.995 &&
        low <= boLevel * 1.032;

      if (pulledIntoZone && pbVolRatio <= 0.85 && greenReclaim) {
        const stopPct = clamp(((bar.close - boLevel * 0.97) / bar.close) * 100, 2.8, 5.2);
        const score = clamp(
          Math.round(
            68 +
              (pbVolRatio <= 0.65 ? 10 : 5) +
              (closePosPct >= 72 ? 8 : 3) +
              (rvol >= 1.2 ? 6 : 2) +
              ((udv20 ?? 1) >= 1.15 ? 4 : 0)
          ),
          0,
          98
        );
        signals.push({
          algoId: 'breakout_quiet_retest',
          score,
          triggerReason: `Support-flip retest of Rs ${round1(boLevel)} (${idx - boIdx}D post-breakout, pullback vol ${pbVolRatio.toFixed(2)}x) holding green (${Math.round(closePosPct)}% close)`,
          targetPctGross: 12.0,
          stopPctGross: round1(stopPct),
          maxHoldSessions: 16,
          rsi2: rsi2 !== null ? round1(rsi2) : null,
          bbWidthPct: bb ? round1(bb.widthPct) : null,
          bbPctB: bb ? round2(bb.pctB) : null,
          ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
          springLow: round1(boLevel),
          supportShelfPrice: round1(boLevel),
          smartTrailPlan: 'Tight SL below flipped support · 50% @ +12%, trail 50% EMA20',
        });
      }
    }
  }

  // 10) Stage-2 / Tier-2 Base Breakout (Base 1-3 tight coil + RS-Line Lead, penalizes Base 4+)
  if (idx >= 52 && sma50 !== null && ema20 !== null) {
    let low60 = Infinity;
    const lStart = Math.max(0, idx - 60);
    for (let j = lStart; j < idx; j++) {
      const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
      if (jl > 0 && jl < low60) low60 = jl;
    }
    const aboveLow60Pct = Number.isFinite(low60) && low60 > 0 ? ((bar.close - low60) / low60) * 100 : 0;
    const distSma50Pct = ((bar.close - sma50) / sma50) * 100;

    let baseHigh15 = 0;
    let baseLow15 = Infinity;
    for (let j = Math.max(0, idx - 15); j < idx; j++) {
      const jh = bars[j].high > 0 ? bars[j].high : bars[j].close;
      const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
      if (jh > baseHigh15) baseHigh15 = jh;
      if (jl > 0 && jl < baseLow15) baseLow15 = jl;
    }
    const baseBoxPct =
      Number.isFinite(baseLow15) && baseLow15 > 0 ? ((baseHigh15 - baseLow15) / baseLow15) * 100 : 99;
    const baseStage = estimateBaseStage(bars, idx);
    const rsLead = checkRsLineLead(bars, idx, marketClosesByDate);

    const stage2Structure =
      bar.close > sma50 &&
      sma50Rising &&
      ema20 >= sma50 * 0.99 &&
      aboveLow60Pct >= 14 &&
      distSma50Pct <= 28;
    const tightBreakout =
      baseBoxPct <= 16.5 &&
      baseHigh15 > 0 &&
      bar.close > baseHigh15 * 1.001 &&
      rvol >= 1.45 &&
      chgPct >= 1.0 &&
      chgPct <= 7.5 &&
      closePosPct >= 62;

    if (stage2Structure && tightBreakout && !baseStage.isLateStage) {
      const stopPct = clamp(
        Number.isFinite(baseLow15) && baseLow15 > 0 ? ((bar.close - baseLow15 * 0.99) / bar.close) * 100 : 6.0,
        3.5,
        7.0
      );
      const score = clamp(
        Math.round(
          64 +
            (baseStage.baseCount <= 2 ? 10 : 4) +
            (baseBoxPct <= 10 ? 7 : 3) +
            Math.min(10, (rvol - 1.2) * 8) +
            (rsLead.rsLineNewHigh ? 8 : 0) +
            ((udv20 ?? 1) >= 1.2 ? 4 : 0)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'stage2_tier2_breakout',
        score,
        triggerReason: `${baseStage.stageLabel} breakout above Rs ${round1(baseHigh15)} (${round1(baseBoxPct)}% tight box) on ${rvol.toFixed(2)}x RVOL${rsLead.rsLineNewHigh ? ' · RS Line NEW HIGH' : ''}`,
        targetPctGross: 15.0,
        stopPctGross: round1(stopPct),
        maxHoldSessions: 25,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: bb ? round1(bb.widthPct) : null,
        bbPctB: bb ? round2(bb.pctB) : null,
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: Number.isFinite(baseLow15) ? round1(baseLow15) : null,
        baseStage: baseStage.baseCount,
        baseStageLabel: baseStage.stageLabel,
        rsLineNewHigh: rsLead.rsLineNewHigh,
        smartTrailPlan: 'Sell 50% @ +15%, trail 50% below EMA20 / rising swing low (+25–40% runners)',
      });
    }
  }

  return signals;
}

let cachedBacktestKey = '';
let cachedBacktestStats: ProvenAlgoBacktestStat[] | null = null;

/**
 * Strictly causal walk-forward backtest of the 4 world-proven algorithms directly
 * on actual NEPSE daily_prices stored in SQLite (net of 0.85% round-trip friction).
 */
export function getCachedHighWinAlgosBacktest(marketStore: MarketStore): ProvenAlgoBacktestStat[] {
  const dates = marketStore.getDates();
  const lastDate = dates[dates.length - 1] ?? '';
  const key = `${lastDate}|${dates.length}`;
  if (cachedBacktestKey === key && cachedBacktestStats) return cachedBacktestStats;

  const evalDates = dates.slice(-Math.min(dates.length, 120));
  const seriesBySymbol = new Map<string, OhlcBar[]>();
  for (const d of evalDates) {
    const rows: PriceRow[] = marketStore.getDayPrices(d, true);
    for (const r of rows) {
      if (!(r.close > 0)) continue;
      const sym = r.symbol.toUpperCase();
      let arr = seriesBySymbol.get(sym);
      if (!arr) {
        arr = [];
        seriesBySymbol.set(sym, arr);
      }
      arr.push({
        date: d,
        open: r.open > 0 ? r.open : r.close,
        high: r.high > 0 ? r.high : r.close,
        low: r.low > 0 ? r.low : r.close,
        close: r.close,
        volume: r.volume || 0,
        turnover: r.turnover || 0,
      });
    }
  }

  interface Bucket {
    wins: number;
    losses: number;
    sumNet: number;
    sumWin: number;
    sumLoss: number;
    sumHold: number;
    trades: number;
  }
  const makeBucket = (): Bucket => ({
    wins: 0,
    losses: 0,
    sumNet: 0,
    sumWin: 0,
    sumLoss: 0,
    sumHold: 0,
    trades: 0,
  });
  const record = (b: Bucket, netRetPct: number, holdDays: number) => {
    b.trades += 1;
    b.sumNet += netRetPct;
    b.sumHold += holdDays;
    if (netRetPct > 0) {
      b.wins += 1;
      b.sumWin += netRetPct;
    } else {
      b.losses += 1;
      b.sumLoss += Math.abs(netRetPct);
    }
  };
  const toVariant = (b: Bucket): AlgoVariantStat => ({
    trades: b.trades,
    winRatePct: b.trades > 0 ? round1((b.wins / b.trades) * 100) : null,
    avgNetReturnPct: b.trades > 0 ? round2(b.sumNet / b.trades) : null,
    profitFactor: b.sumLoss > 0 ? round2(b.sumWin / b.sumLoss) : b.sumWin > 0 ? 9.99 : null,
    avgHoldSessions: b.trades > 0 ? round1(b.sumHold / b.trades) : null,
  });

  // Precompute strictly causal market breadth (% of active stocks above 20-DMA) per date
  const breadthTotal = new Map<string, number>();
  const breadthAbove20 = new Map<string, number>();
  for (const bars of seriesBySymbol.values()) {
    const closes = bars.map((b) => b.close);
    for (let i = 19; i < bars.length; i++) {
      const sma20 = computeSmaAt(closes, i, 20);
      if (sma20 === null) continue;
      const d = bars[i].date;
      breadthTotal.set(d, (breadthTotal.get(d) ?? 0) + 1);
      if (bars[i].close > sma20) {
        breadthAbove20.set(d, (breadthAbove20.get(d) ?? 0) + 1);
      }
    }
  }
  const dateBreadthPct = new Map<string, number>();
  for (const [d, tot] of breadthTotal.entries()) {
    if (tot >= 20) {
      dateBreadthPct.set(d, ((breadthAbove20.get(d) ?? 0) / tot) * 100);
    }
  }

  const makeAlgoRecord = <T,>(fn: () => T): Record<ProvenAlgoId, T> => ({
    connors_rsi2: fn(),
    avwap_pullback: fn(),
    bb_squeeze_bounce: fn(),
    wyckoff_spring: fn(),
    downtrend_vol_reversal: fn(),
    steady_staircase_vol: fn(),
    support_shelf_ignition: fn(),
    avwap_swing_reclaim: fn(),
    breakout_quiet_retest: fn(),
    stage2_tier2_breakout: fn(),
  });

  const acc = makeAlgoRecord<Bucket>(makeBucket);
  const accRatchet = makeAlgoRecord<Bucket>(makeBucket);
  const accRegimeRatchet = makeAlgoRecord<Bucket>(makeBucket);
  const accTightRs = makeAlgoRecord<Bucket>(makeBucket);

  for (const bars of seriesBySymbol.values()) {
    if (bars.length < 40) continue;
    const closes = bars.map((b) => b.close);
    const ema20Series = computeEmaSeries(closes, 20);
    const cooldown = makeAlgoRecord<number>(() => -99);

    // Leave >= 2 forward sessions for realistic exit evaluation
    for (let i = 28; i < bars.length - 2; i++) {
      const sigs = evaluateProvenAlgosAt({
        bars,
        closes,
        ema20Series,
        idx: i,
        minAvgTurnCr: 0.25,
      });
      const sigBreadth = dateBreadthPct.get(bars[i].date) ?? 0;
      for (const sig of sigs) {
        if (i - cooldown[sig.algoId] < 10) continue;
        cooldown[sig.algoId] = i;

        const entry = bars[i + 1].open > 0 ? bars[i + 1].open : bars[i].close;
        if (!(entry > 0)) continue;
        const targetPx = entry * (1 + sig.targetPctGross / 100);
        const stopPx = entry * (1 - sig.stopPctGross / 100);
        const t1Px = entry * 1.045; // +4.5% gross partial exit
        const ratchetStopPx = entry * 1.02; // +2.0% gross protected net-green stop (matches tradeDeskEngine)
        const maxExitIdx = Math.min(bars.length - 1, i + 1 + sig.maxHoldSessions);

        // 1) Baseline: single wide target + fixed stop
        let exitPx = bars[maxExitIdx].close;
        let holdDays = maxExitIdx - (i + 1) + 1;
        for (let j = i + 1; j <= maxExitIdx; j++) {
          const b = bars[j];
          if (b.low <= stopPx) {
            exitPx = stopPx;
            holdDays = j - (i + 1) + 1;
            break;
          }
          if (b.high >= targetPx) {
            exitPx = targetPx;
            holdDays = j - (i + 1) + 1;
            break;
          }
        }
        const netRetPct = ((exitPx - entry) / entry) * 100 - TOTAL_FRICTION_PCT;
        record(acc[sig.algoId], netRetPct, holdDays);

        // 2) Ratchet: sell 50% @ +4.5% gross T1, move remaining SL to +1.5% gross
        let tookT1 = false;
        let rExitPx = bars[maxExitIdx].close;
        let rHoldDays = maxExitIdx - (i + 1) + 1;
        for (let j = i + 1; j <= maxExitIdx; j++) {
          const b = bars[j];
          if (!tookT1) {
            if (b.low <= stopPx) {
              rExitPx = stopPx;
              rHoldDays = j - (i + 1) + 1;
              break;
            }
            if (b.high >= t1Px) {
              tookT1 = true;
              if (b.high >= targetPx) {
                rExitPx = targetPx;
                rHoldDays = j - (i + 1) + 1;
                break;
              }
            }
          } else {
            if (b.low <= ratchetStopPx) {
              rExitPx = ratchetStopPx;
              rHoldDays = j - (i + 1) + 1;
              break;
            }
            if (b.high >= targetPx) {
              rExitPx = targetPx;
              rHoldDays = j - (i + 1) + 1;
              break;
            }
          }
        }
        const ratchetGrossPct = tookT1
          ? 0.5 * 4.5 + 0.5 * (((rExitPx - entry) / entry) * 100)
          : ((rExitPx - entry) / entry) * 100;
        const ratchetNetPct = ratchetGrossPct - TOTAL_FRICTION_PCT;
        record(accRatchet[sig.algoId], ratchetNetPct, rHoldDays);

        // 3) Ratchet + Healthy Market Regime (>=35% active equities above 20-DMA)
        if (sigBreadth >= 35) {
          record(accRegimeRatchet[sig.algoId], ratchetNetPct, rHoldDays);
        }

        // 4) Tight Stop (-3.2% gross) + 50% @ +4.5% Ratchet + positive 20D return (RS/trend filter)
        const c20Ago = i >= 20 ? bars[i - 20].close : 0;
        const ret20Pct = c20Ago > 0 ? ((bars[i].close - c20Ago) / c20Ago) * 100 : -99;
        if (ret20Pct > 0) {
          const tightStopPx = entry * 0.968; // -3.2% gross stop
          let tTookT1 = false;
          let tExitPx = bars[maxExitIdx].close;
          let tHoldDays = maxExitIdx - (i + 1) + 1;
          for (let j = i + 1; j <= maxExitIdx; j++) {
            const b = bars[j];
            if (!tTookT1) {
              if (b.low <= tightStopPx) {
                tExitPx = tightStopPx;
                tHoldDays = j - (i + 1) + 1;
                break;
              }
              if (b.high >= t1Px) {
                tTookT1 = true;
                if (b.high >= targetPx) {
                  tExitPx = targetPx;
                  tHoldDays = j - (i + 1) + 1;
                  break;
                }
              }
            } else {
              if (b.low <= ratchetStopPx) {
                tExitPx = ratchetStopPx;
                tHoldDays = j - (i + 1) + 1;
                break;
              }
              if (b.high >= targetPx) {
                tExitPx = targetPx;
                tHoldDays = j - (i + 1) + 1;
                break;
              }
            }
          }
          const tGrossPct = tTookT1
            ? 0.5 * 4.5 + 0.5 * (((tExitPx - entry) / entry) * 100)
            : ((tExitPx - entry) / entry) * 100;
          record(accTightRs[sig.algoId], tGrossPct - TOTAL_FRICTION_PCT, tHoldDays);
        }
      }
    }
  }

  const order: ProvenAlgoId[] = [
    'stage2_tier2_breakout',
    'support_shelf_ignition',
    'avwap_swing_reclaim',
    'breakout_quiet_retest',
    'steady_staircase_vol',
    'downtrend_vol_reversal',
    'connors_rsi2',
    'avwap_pullback',
    'bb_squeeze_bounce',
    'wyckoff_spring',
  ];

  const stats: ProvenAlgoBacktestStat[] = order.map((id) => {
    const meta = ALGO_META[id];
    const st = acc[id];
    return {
      algoId: id,
      name: meta.name,
      author: meta.author,
      edgeType: meta.edgeType,
      ruleSummary: meta.ruleSummary,
      sessionsAnalyzed: evalDates.length,
      trades: st.trades,
      winRatePct: st.trades > 0 ? round1((st.wins / st.trades) * 100) : null,
      avgNetReturnPct: st.trades > 0 ? round2(st.sumNet / st.trades) : null,
      avgWinPct: st.wins > 0 ? round2(st.sumWin / st.wins) : null,
      avgLossPct: st.losses > 0 ? round2(st.sumLoss / st.losses) : null,
      profitFactor: st.sumLoss > 0 ? round2(st.sumWin / st.sumLoss) : st.sumWin > 0 ? 9.99 : null,
      avgHoldSessions: st.trades > 0 ? round1(st.sumHold / st.trades) : null,
      targetNote: meta.targetNote,
      ratchetStats: toVariant(accRatchet[id]),
      regimeRatchetStats: toVariant(accRegimeRatchet[id]),
      tightStopRsStats: toVariant(accTightRs[id]),
    };
  });

  cachedBacktestKey = key;
  cachedBacktestStats = stats;
  return stats;
}

/**
 * Finds stocks that fired a reversal/breakout/climb signal 1–5 sessions ago
 * and are holding tightly today (quiet pause / retest near highs, like CKHL).
 */
export function getRecentBreakoutRetestWatch(
  marketStore: MarketStore,
  maxLookbackDays = 5,
  asOfDate?: string | null
): RecentBreakoutRetestItem[] {
  const allDates = marketStore.getDates();
  const dates = asOfDate ? allDates.filter((d) => d <= asOfDate) : allDates;
  if (dates.length < 35) return [];
  const evalDates = dates.slice(-65);
  const seriesBySymbol = new Map<string, OhlcBar[]>();

  for (const d of evalDates) {
    const rows: PriceRow[] = marketStore.getDayPrices(d, true);
    for (const r of rows) {
      if (!(r.close > 0)) continue;
      const sym = r.symbol.toUpperCase();
      let arr = seriesBySymbol.get(sym);
      if (!arr) {
        arr = [];
        seriesBySymbol.set(sym, arr);
      }
      arr.push({
        date: d,
        open: r.open > 0 ? r.open : r.close,
        high: r.high > 0 ? r.high : r.close,
        low: r.low > 0 ? r.low : r.close,
        close: r.close,
        volume: r.volume || 0,
        turnover: r.turnover || 0,
      });
    }
  }

  const latestDate = dates[dates.length - 1];
  const watchAlgos = new Set<ProvenAlgoId>([
    'stage2_tier2_breakout',
    'support_shelf_ignition',
    'avwap_swing_reclaim',
    'breakout_quiet_retest',
    'downtrend_vol_reversal',
    'steady_staircase_vol',
    'wyckoff_spring',
    'bb_squeeze_bounce',
  ]);
  const out: RecentBreakoutRetestItem[] = [];

  for (const [symbol, bars] of seriesBySymbol.entries()) {
    if (bars.length < 35) continue;
    const lastIdx = bars.length - 1;
    const today = bars[lastIdx];
    const prev = bars[lastIdx - 1];
    if (today.date !== latestDate || !(prev.close > 0)) continue;

    const closes = bars.map((b) => b.close);
    const ema20Series = computeEmaSeries(closes, 20);
    const todayChangePct = ((today.close - prev.close) / prev.close) * 100;
    let avgVolSum = 0;
    let avgVolCnt = 0;
    for (let j = Math.max(0, lastIdx - 20); j < lastIdx; j++) {
      avgVolSum += bars[j].volume || 0;
      avgVolCnt += 1;
    }
    const todayAvgVol20 = avgVolCnt > 0 ? avgVolSum / avgVolCnt : 0;
    const todayRvol = todayAvgVol20 > 0 ? today.volume / todayAvgVol20 : 1;
    const rng = Math.max(0.01, today.high - today.low);
    const closePosPct = ((today.close - today.low) / rng) * 100;

    // Look for most recent qualifying trigger within 1..maxLookbackDays sessions ago
    for (let ago = 1; ago <= Math.min(maxLookbackDays, lastIdx - 28); ago++) {
      const tIdx = lastIdx - ago;
      const sigs = evaluateProvenAlgosAt({
        bars,
        closes,
        ema20Series,
        idx: tIdx,
        minAvgTurnCr: 0.35,
      }).filter((s) => watchAlgos.has(s.algoId));
      if (sigs.length === 0) continue;

      const bestSig = sigs.sort((a, b) => b.score - a.score)[0];
      const trig = bars[tIdx];
      const trigPrev = bars[tIdx - 1];
      if (!(trigPrev.close > 0)) continue;

      const trigMid = (trig.open + trig.close) / 2;
      const distFromTriggerClosePct = ((today.close - trig.close) / trig.close) * 100;
      let postHigh = trig.high;
      for (let j = tIdx + 1; j <= lastIdx; j++) {
        if (bars[j].high > postHigh) postHigh = bars[j].high;
      }
      const distFromHighPct = postHigh > 0 ? ((today.close - postHigh) / postHigh) * 100 : 0;

      // Must still hold breakout integrity (above trigger midpoint, not crashed or wildly overextended)
      const holdingIntact =
        today.close >= trigMid * 0.995 &&
        distFromTriggerClosePct >= -3.5 &&
        distFromTriggerClosePct <= 11.5 &&
        distFromHighPct >= -5.0 &&
        closePosPct >= 40;
      if (!holdingIntact) continue;

      let tvSum = 0;
      let tvCnt = 0;
      for (let j = Math.max(0, tIdx - 20); j < tIdx; j++) {
        tvSum += bars[j].volume || 0;
        tvCnt += 1;
      }
      const trigRvol = tvCnt > 0 && tvSum > 0 ? trig.volume / (tvSum / tvCnt) : 1;
      const trigChgPct = ((trig.close - trigPrev.close) / trigPrev.close) * 100;
      const holdStatus: RecentBreakoutRetestItem['holdStatus'] =
        distFromHighPct >= -1.8 && closePosPct >= 55
          ? 'Tight Hold'
          : distFromTriggerClosePct <= 1.5
            ? 'Healthy Retest'
            : 'Holding Gains';

      out.push({
        symbol,
        algoId: bestSig.algoId,
        algoName: ALGO_META[bestSig.algoId].name,
        triggerDate: trig.date,
        sessionsAgo: ago,
        triggerClose: round1(trig.close),
        triggerLow: round1(trig.low),
        triggerChangePct: round2(trigChgPct),
        triggerRvol: round2(trigRvol),
        currentClose: round1(today.close),
        distFromTriggerClosePct: round2(distFromTriggerClosePct),
        distFromHighPct: round2(distFromHighPct),
        todayChangePct: round2(todayChangePct),
        todayRvol: round2(todayRvol),
        closePosPct: Math.round(closePosPct),
        holdStatus,
      });
      break;
    }
  }

  return out
    .sort((a, b) => {
      const rank = (s: RecentBreakoutRetestItem['holdStatus']) =>
        s === 'Tight Hold' ? 3 : s === 'Healthy Retest' ? 2 : 1;
      return rank(b.holdStatus) - rank(a.holdStatus) || b.triggerRvol - a.triggerRvol;
    })
    .slice(0, 8);
}
