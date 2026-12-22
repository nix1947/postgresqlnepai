import type { AnalyzerBar } from '../types/analyzer';
import type {
  FloorPivotLevels,
  MacdPoint,
  TechnicalIndicatorBundle,
  TechnicalIndicatorPoint,
} from '../types/liveMarket';

function computeEmaSeries(bars: AnalyzerBar[], period: number): TechnicalIndicatorPoint[] {
  if (bars.length < period) return [];
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += bars[i].close;
  let ema = sum / period;
  const out: TechnicalIndicatorPoint[] = [{ time: bars[period - 1].date, value: Number(ema.toFixed(2)) }];
  for (let i = period; i < bars.length; i++) {
    ema = bars[i].close * k + ema * (1 - k);
    out.push({ time: bars[i].date, value: Number(ema.toFixed(2)) });
  }
  return out;
}

function computeBollinger(
  bars: AnalyzerBar[],
  period = 20,
  mult = 2
): {
  upper: TechnicalIndicatorPoint[];
  middle: TechnicalIndicatorPoint[];
  lower: TechnicalIndicatorPoint[];
  widthPct: number | null;
  posLabel: string;
} {
  const upper: TechnicalIndicatorPoint[] = [];
  const middle: TechnicalIndicatorPoint[] = [];
  const lower: TechnicalIndicatorPoint[] = [];
  if (bars.length < period) {
    return { upper, middle, lower, widthPct: null, posLabel: 'Insufficient data' };
  }

  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = bars[j].close - mean;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / period);
    const t = bars[i].date;
    upper.push({ time: t, value: Number((mean + mult * std).toFixed(2)) });
    middle.push({ time: t, value: Number(mean.toFixed(2)) });
    lower.push({ time: t, value: Number((mean - mult * std).toFixed(2)) });
  }

  const uLast = upper[upper.length - 1]?.value ?? 0;
  const mLast = middle[middle.length - 1]?.value ?? 0;
  const lLast = lower[lower.length - 1]?.value ?? 0;
  const closeLast = bars[bars.length - 1].close;
  const widthPct = mLast > 0 ? Number((((uLast - lLast) / mLast) * 100).toFixed(2)) : null;

  let posLabel = 'Inside Band';
  if (closeLast >= uLast) posLabel = 'Above Upper Band';
  else if (closeLast <= lLast) posLabel = 'Below Lower Band';
  else if (closeLast >= mLast) posLabel = 'Upper Half';
  else posLabel = 'Lower Half';

  return { upper, middle, lower, widthPct, posLabel };
}

function computeWilderRsi(bars: AnalyzerBar[], period = 14): TechnicalIndicatorPoint[] {
  if (bars.length <= period) return [];
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff > 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const toRsi = (g: number, l: number) => {
    if (l === 0) return 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  const out: TechnicalIndicatorPoint[] = [
    { time: bars[period].date, value: Number(toRsi(avgGain, avgLoss).toFixed(2)) },
  ];
  for (let i = period + 1; i < bars.length; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out.push({ time: bars[i].date, value: Number(toRsi(avgGain, avgLoss).toFixed(2)) });
  }
  return out;
}

function computeMacd(bars: AnalyzerBar[]): MacdPoint[] {
  if (bars.length < 35) return [];
  const ema12 = computeEmaSeries(bars, 12);
  const ema26 = computeEmaSeries(bars, 26);
  const e12Map = new Map(ema12.map((p) => [p.time, p.value]));
  const rawMacd: Array<{ time: string; macd: number }> = [];
  for (const p of ema26) {
    const v12 = e12Map.get(p.time);
    if (v12 !== undefined) {
      rawMacd.push({ time: p.time, macd: v12 - p.value });
    }
  }
  if (rawMacd.length < 9) return [];

  const k = 2 / (9 + 1);
  let sigSum = 0;
  for (let i = 0; i < 9; i++) sigSum += rawMacd[i].macd;
  let signal = sigSum / 9;
  const out: MacdPoint[] = [
    {
      time: rawMacd[8].time,
      macd: Number(rawMacd[8].macd.toFixed(2)),
      signal: Number(signal.toFixed(2)),
      histogram: Number((rawMacd[8].macd - signal).toFixed(2)),
    },
  ];
  for (let i = 9; i < rawMacd.length; i++) {
    signal = rawMacd[i].macd * k + signal * (1 - k);
    out.push({
      time: rawMacd[i].time,
      macd: Number(rawMacd[i].macd.toFixed(2)),
      signal: Number(signal.toFixed(2)),
      histogram: Number((rawMacd[i].macd - signal).toFixed(2)),
    });
  }
  return out;
}

function computeFloorPivots(bars: AnalyzerBar[]): FloorPivotLevels | null {
  if (bars.length === 0) return null;
  const ref = bars.length >= 2 ? bars[bars.length - 2] : bars[bars.length - 1];
  const p = (ref.high + ref.low + ref.close) / 3;
  const r1 = 2 * p - ref.low;
  const s1 = 2 * p - ref.high;
  const r2 = p + (ref.high - ref.low);
  const s2 = p - (ref.high - ref.low);
  return {
    basisDate: ref.date,
    p: Number(p.toFixed(2)),
    r1: Number(r1.toFixed(2)),
    r2: Number(r2.toFixed(2)),
    s1: Number(s1.toFixed(2)),
    s2: Number(s2.toFixed(2)),
  };
}

export function computeWatchlistIndicators(bars: AnalyzerBar[]): TechnicalIndicatorBundle {
  const ema20 = computeEmaSeries(bars, 20);
  const ema50 = computeEmaSeries(bars, 50);
  const ema200 = computeEmaSeries(bars, 200);
  const bb = computeBollinger(bars, 20, 2);
  const rsi14 = computeWilderRsi(bars, 14);
  const macd = computeMacd(bars);
  const pivots = computeFloorPivots(bars);

  const latestEma20 = ema20[ema20.length - 1]?.value ?? null;
  const latestEma50 = ema50[ema50.length - 1]?.value ?? null;
  const latestEma200 = ema200[ema200.length - 1]?.value ?? null;

  let emaStackLabel: TechnicalIndicatorBundle['summary']['emaStackLabel'] = 'Mixed / Transitional';
  if (latestEma20 !== null && latestEma50 !== null && latestEma200 !== null) {
    if (latestEma20 > latestEma50 && latestEma50 > latestEma200) {
      emaStackLabel = 'Bullish Stack (20 > 50 > 200)';
    } else if (latestEma20 < latestEma50 && latestEma50 < latestEma200) {
      emaStackLabel = 'Bearish Stack (20 < 50 < 200)';
    } else if (latestEma20 > latestEma50) {
      emaStackLabel = 'Golden Alignment (20 > 50)';
    }
  } else if (latestEma20 !== null && latestEma50 !== null && latestEma20 > latestEma50) {
    emaStackLabel = 'Golden Alignment (20 > 50)';
  }

  const latestRsi14 = rsi14[rsi14.length - 1]?.value ?? null;
  let rsiRegime: TechnicalIndicatorBundle['summary']['rsiRegime'] = 'Unavailable';
  if (latestRsi14 !== null) {
    if (latestRsi14 >= 70) rsiRegime = 'Overbought';
    else if (latestRsi14 >= 55) rsiRegime = 'Bullish Momentum';
    else if (latestRsi14 >= 40) rsiRegime = 'Neutral';
    else rsiRegime = 'Weak / Oversold';
  }

  const latestMacdPt = macd[macd.length - 1] ?? null;
  const prevMacdPt = macd.length >= 2 ? macd[macd.length - 2] : null;
  let macdRegime: TechnicalIndicatorBundle['summary']['macdRegime'] = 'Unavailable';
  if (latestMacdPt) {
    const expanding = prevMacdPt ? latestMacdPt.histogram >= prevMacdPt.histogram : latestMacdPt.histogram >= 0;
    if (latestMacdPt.macd >= latestMacdPt.signal && expanding) macdRegime = 'Bullish Cross / Expanding';
    else if (latestMacdPt.macd >= latestMacdPt.signal) macdRegime = 'Positive Momentum';
    else if (!expanding) macdRegime = 'Bearish Cross / Weakening';
    else macdRegime = 'Negative Momentum';
  }

  return {
    ema20,
    ema50,
    ema200,
    bbUpper: bb.upper,
    bbMiddle: bb.middle,
    bbLower: bb.lower,
    rsi14,
    macd,
    pivots,
    summary: {
      latestEma20,
      latestEma50,
      latestEma200,
      emaStackLabel,
      latestRsi14,
      rsiRegime,
      latestMacd: latestMacdPt?.macd ?? null,
      latestMacdSignal: latestMacdPt?.signal ?? null,
      latestMacdHist: latestMacdPt?.histogram ?? null,
      macdRegime,
      bbWidthPct: bb.widthPct,
      bbPositionLabel: bb.posLabel,
    },
  };
}
