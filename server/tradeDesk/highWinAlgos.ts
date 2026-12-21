import type { MarketStore } from '../marketStore.ts';
import type { PriceRow } from '../../src/types/market.ts';

export type ProvenAlgoId =
  | 'connors_rsi2'
  | 'avwap_pullback'
  | 'bb_squeeze_bounce'
  | 'wyckoff_spring';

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
}

export interface ProvenAlgoBacktestStat {
  algoId: ProvenAlgoId;
  name: string;
  author: string;
  edgeType: 'Mean Reversion' | 'Trend Pullback' | 'Volatility Squeeze' | 'Liquidity Sweep';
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
    ruleSummary: 'Close > SMA50 uptrend, sharp 2-day oversold RSI(2) <= 18, buy the panic dip for quick snap-back.',
    targetNote: '+7% to +12% swing / EMA10 revert',
  },
  avwap_pullback: {
    name: 'EMA20 / VWAP Pullback',
    author: 'Brian Shannon / Minervini',
    edgeType: 'Trend Pullback',
    ruleSummary: 'EMA20 >= SMA50 uptrend, quiet retest within -2.5% to +2.8% of EMA20 with positive Up/Down volume.',
    targetNote: '+10% to +18% continuation leg',
  },
  bb_squeeze_bounce: {
    name: 'Bollinger Squeeze',
    author: 'John Bollinger',
    edgeType: 'Volatility Squeeze',
    ruleSummary: '20D Bollinger Band width compressed into bottom 40% of 60D range with green release candle.',
    targetNote: '+10% to +20% expansion wave',
  },
  wyckoff_spring: {
    name: 'Wyckoff Spring / Turtle Soup',
    author: 'Wyckoff / Linda Raschke',
    edgeType: 'Liquidity Sweep',
    ruleSummary: 'Brief undercut below prior 20D low that snaps right back above support on strong closing conviction.',
    targetNote: '+10% to +18% short-trap rebound',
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
  let gains = 0;
  let losses = 0;
  for (let i = endIdx - period + 1; i <= endIdx; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta > 0) gains += delta;
    else losses -= delta;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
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

/**
 * Evaluates all 4 world-proven high-win-rate algorithms on bar `idx` using STRICTLY causal data (0..idx).
 */
export function evaluateProvenAlgosAt(params: {
  bars: OhlcBar[];
  closes: number[];
  ema20Series: Array<number | null>;
  idx: number;
  minAvgTurnCr?: number;
}): ProvenAlgoSignal[] {
  const { bars, closes, ema20Series, idx } = params;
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

  // 1) Larry Connors RSI-2 Uptrend Pullback (Classic 65–75% equity win-rate mean reversion)
  if (
    sma50 !== null &&
    bar.close > sma50 * 0.995 &&
    sma50Rising &&
    rsi2 !== null &&
    rsi2 <= 18 &&
    ret3dPct <= -1.2 &&
    chgPct > -8.5 // exclude circuit-down crashes
  ) {
    const score = clamp(
      Math.round(
        58 +
          (18 - rsi2) * 1.4 +
          (bar.close > sma50 ? 6 : 0) +
          (closePosPct >= 40 ? 6 : 0) +
          (udv20 !== null && udv20 >= 1.1 ? 5 : 0)
      ),
      0,
      98
    );
    signals.push({
      algoId: 'connors_rsi2',
      score,
      triggerReason: `RSI(2) oversold at ${round1(rsi2)} inside rising SMA50 uptrend (3D ${round1(ret3dPct)}%) — classic mean-reversion dip`,
      targetPctGross: 8.5,
      stopPctGross: 6.0,
      maxHoldSessions: 10,
      rsi2: round1(rsi2),
      bbWidthPct: bb ? round1(bb.widthPct) : null,
      bbPctB: bb ? round2(bb.pctB) : null,
      ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
      springLow: null,
    });
  }

  // 2) EMA20 / Institutional Pullback (Brian Shannon / Mark Minervini)
  if (
    ema20 !== null &&
    sma50 !== null &&
    ema20 >= sma50 * 0.99 &&
    ema20DistPct !== null &&
    ema20DistPct >= -2.5 &&
    ema20DistPct <= 2.8 &&
    (udv20 === null || udv20 >= 1.02) &&
    ((chgPct >= 0.0 && closePosPct >= 52) || (rvol <= 1.05 && closePosPct >= 48 && chgPct >= -1.8))
  ) {
    const isReclaim = chgPct >= 0.1 && closePosPct >= 55;
    const score = clamp(
      Math.round(
        60 +
          (isReclaim ? 10 : 4) +
          (ema20 > sma50 ? 8 : 0) +
          ((udv20 ?? 1) >= 1.2 ? 7 : 3) +
          (2.8 - Math.abs(ema20DistPct)) * 3
      ),
      0,
      98
    );
    signals.push({
      algoId: 'avwap_pullback',
      score,
      triggerReason: `${isReclaim ? 'Green reclaim' : 'Quiet dry-up retest'} at EMA20 (${round1(ema20DistPct)}% dist) with Uptrend EMA20>=SMA50 & U/D Vol ${(udv20 ?? 1).toFixed(2)}x`,
      targetPctGross: 12.0,
      stopPctGross: 5.5,
      maxHoldSessions: 15,
      rsi2: rsi2 !== null ? round1(rsi2) : null,
      bbWidthPct: bb ? round1(bb.widthPct) : null,
      bbPctB: bb ? round2(bb.pctB) : null,
      ema20DistPct: round1(ema20DistPct),
      springLow: null,
    });
  }

  // 3) John Bollinger Squeeze Release / Band Bounce
  if (bb !== null) {
    const lookbackStart = Math.max(20, idx - 59);
    const widths: number[] = [];
    for (let j = lookbackStart; j <= idx; j++) {
      const bj = computeBollingerAt(closes, j, 20, 2);
      if (bj) widths.push(bj.widthPct);
    }
    const belowCount = widths.filter((w) => w <= bb.widthPct).length;
    const widthPctile = widths.length > 0 ? (belowCount / widths.length) * 100 : 50;
    const isSqueeze = widthPctile <= 40 || bb.widthPct <= 11.5;
    const bandRelease =
      bb.pctB >= 0.42 && bb.pctB <= 0.9 && chgPct >= 0.15 && closePosPct >= 52 && rvol >= 0.95;
    const lowerBounce =
      bb.pctB >= 0.04 && bb.pctB <= 0.36 && chgPct >= 0.25 && closePosPct >= 58 && (sma50 === null || bar.close >= sma50 * 0.96);

    if (isSqueeze && (bandRelease || lowerBounce)) {
      const score = clamp(
        Math.round(
          58 +
            (40 - Math.min(40, widthPctile)) * 0.45 +
            (closePosPct >= 65 ? 8 : 3) +
            (rvol >= 1.25 ? 8 : 3) +
            (bandRelease && ema20 && bar.close > ema20 ? 5 : 0)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'bb_squeeze_bounce',
        score,
        triggerReason: `Bollinger Bandwidth tight at ${round1(bb.widthPct)}% (${Math.round(widthPctile)}th pctile) — ${bandRelease ? 'mid-band release' : 'lower-band bounce'} (%B ${bb.pctB.toFixed(2)})`,
        targetPctGross: 12.5,
        stopPctGross: 5.5,
        maxHoldSessions: 16,
        rsi2: rsi2 !== null ? round1(rsi2) : null,
        bbWidthPct: round1(bb.widthPct),
        bbPctB: round2(bb.pctB),
        ema20DistPct: ema20DistPct !== null ? round1(ema20DistPct) : null,
        springLow: null,
      });
    }
  }

  // 4) Wyckoff Spring / Linda Raschke Turtle Soup (Failed Breakdown Sweep)
  const lookbackLowStart = Math.max(0, idx - 20);
  let prior20Low = Infinity;
  for (let j = lookbackLowStart; j < idx; j++) {
    const jl = bars[j].low > 0 ? bars[j].low : bars[j].close;
    if (jl > 0 && jl < prior20Low) prior20Low = jl;
  }
  if (Number.isFinite(prior20Low) && prior20Low > 0) {
    const sweptToday = low < prior20Low * 1.003 && bar.close >= prior20Low * 0.998;
    const sweptYesterday =
      prevBar.low > 0 &&
      prevBar.low < prior20Low * 1.003 &&
      bar.close > prevBar.high * 0.995 &&
      bar.close >= prior20Low;
    if (
      (sweptToday || sweptYesterday) &&
      closePosPct >= 56 &&
      chgPct >= 0.0 &&
      rvol >= 0.95
    ) {
      const springLow = sweptToday ? low : Math.min(low, prevBar.low);
      const stopPct = clamp(((bar.close - springLow * 0.99) / bar.close) * 100, 3.0, 7.0);
      const score = clamp(
        Math.round(
          62 +
            (closePosPct >= 75 ? 10 : 5) +
            (rvol >= 1.3 ? 10 : 4) +
            (chgPct >= 1.5 ? 6 : 2)
        ),
        0,
        98
      );
      signals.push({
        algoId: 'wyckoff_spring',
        score,
        triggerReason: `Undercut 20D low (Rs ${round1(prior20Low)}) and reclaimed on ${Math.round(closePosPct)}% close location (${rvol.toFixed(2)}x RVOL) — stop-hunt reversal`,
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

  const acc: Record<
    ProvenAlgoId,
    { wins: number; losses: number; sumNet: number; sumWin: number; sumLoss: number; sumHold: number; trades: number }
  > = {
    connors_rsi2: { wins: 0, losses: 0, sumNet: 0, sumWin: 0, sumLoss: 0, sumHold: 0, trades: 0 },
    avwap_pullback: { wins: 0, losses: 0, sumNet: 0, sumWin: 0, sumLoss: 0, sumHold: 0, trades: 0 },
    bb_squeeze_bounce: { wins: 0, losses: 0, sumNet: 0, sumWin: 0, sumLoss: 0, sumHold: 0, trades: 0 },
    wyckoff_spring: { wins: 0, losses: 0, sumNet: 0, sumWin: 0, sumLoss: 0, sumHold: 0, trades: 0 },
  };

  for (const bars of seriesBySymbol.values()) {
    if (bars.length < 40) continue;
    const closes = bars.map((b) => b.close);
    const ema20Series = computeEmaSeries(closes, 20);
    const cooldown: Record<ProvenAlgoId, number> = {
      connors_rsi2: -99,
      avwap_pullback: -99,
      bb_squeeze_bounce: -99,
      wyckoff_spring: -99,
    };

    // Leave >= 2 forward sessions for realistic exit evaluation
    for (let i = 28; i < bars.length - 2; i++) {
      const sigs = evaluateProvenAlgosAt({
        bars,
        closes,
        ema20Series,
        idx: i,
        minAvgTurnCr: 0.25,
      });
      for (const sig of sigs) {
        if (i - cooldown[sig.algoId] < 6) continue;
        cooldown[sig.algoId] = i;

        const entry = bars[i + 1].open > 0 ? bars[i + 1].open : bars[i].close;
        if (!(entry > 0)) continue;
        const targetPx = entry * (1 + sig.targetPctGross / 100);
        const stopPx = entry * (1 - sig.stopPctGross / 100);
        const maxExitIdx = Math.min(bars.length - 1, i + 1 + sig.maxHoldSessions);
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
        const netRetPct = ((exitPx - entry) / entry) * 100 - ROUND_TRIP_FEE_PCT;
        const st = acc[sig.algoId];
        st.trades += 1;
        st.sumNet += netRetPct;
        st.sumHold += holdDays;
        if (netRetPct > 0) {
          st.wins += 1;
          st.sumWin += netRetPct;
        } else {
          st.losses += 1;
          st.sumLoss += Math.abs(netRetPct);
        }
      }
    }
  }

  const order: ProvenAlgoId[] = [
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
    };
  });

  cachedBacktestKey = key;
  cachedBacktestStats = stats;
  return stats;
}
