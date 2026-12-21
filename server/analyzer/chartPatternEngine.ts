import type { AnalyzerBar, AnalyzerConfig } from '../../src/types/analyzer.ts';
import type {
  ChartPatternKind,
  MtfConfluenceSummary,
  PatternDetectionCandidate,
  PatternExecutionGate,
  PatternExecutionGateCheck,
  PatternLineSegment,
  PatternOverlayGeometry,
  PatternScanResponse,
  PatternStage,
  PatternSurpriseResponse,
  PatternSymbolDetailResponse,
  PatternTimeframeFilter,
  PatternUniverseSuggestion,
  SinglePatternTimeframe,
  TimeframePatternSummary,
  TradeDeskAlgoOverlay,
} from '../../src/types/chartPatterns.ts';
import type { PriceRow } from '../../src/types/market.ts';
import {
  STRATEGY_SCANNER_META,
  type StrategyScannerId,
  type TradeDeskRecommendation,
  type TradeDeskResponse,
} from '../../src/types/tradeDesk.ts';
import { buildAnalyzerBars, mergeAnalyzerConfig, round2, roundToNepseTick } from './config.ts';
import { detectPriceAction } from './priceAction.ts';
import { detectMarketStructure } from './structure.ts';
import { detectAllSwings } from './swings.ts';
import { computeAfterCostRr, computeNepseCircuitLimits } from '../live/nepseCostModel.ts';
import type { MarketStore } from '../marketStore.ts';
import { getNepseSector } from '../sectors.ts';
import { detectBullishBreakoutPatterns } from '../tradeDesk/patternBreakoutScanner.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function calcEmaLast(values: number[], period: number): number | null {
  if (values.length < Math.min(3, period)) return null;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return round2(ema);
}

function calcRsi14Last(closes: number[]): number | null {
  if (closes.length < 8) return null;
  const period = Math.min(14, closes.length - 1);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }
  if (avgLoss === 0) return avgGain > 0 ? 100 : 50;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

function computeAvgVolume(bars: AnalyzerBar[], lookback = 20): number {
  const slice = bars.slice(-Math.min(lookback, Math.max(1, bars.length - 1)));
  if (slice.length === 0) return 1;
  return Math.max(
    1,
    slice.reduce((sum, b) => sum + Math.max(0, b.volume), 0) / slice.length
  );
}

function buildLongEntryPlan(params: {
  ltp: number;
  trigger: number;
  stopRaw: number;
  measuredTarget: number;
  atr: number;
  tf: SinglePatternTimeframe;
}): {
  entryZoneLow: number;
  entryZoneHigh: number;
  idealEntry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  netRrT1: number;
  netRrT2: number;
  stage: PatternStage;
  distToTriggerPct: number;
} {
  const { ltp, trigger, atr, tf } = params;
  const distToTriggerPct = trigger > 0 ? round2(((ltp - trigger) / trigger) * 100) : 0;

  let stage: PatternStage = 'Forming';
  if (distToTriggerPct >= 0.4 && distToTriggerPct <= 11) {
    stage = 'Confirmed Breakout';
  } else if (distToTriggerPct >= -4.5 && distToTriggerPct < 0.4) {
    stage = 'At Trigger / Coil';
  } else if (distToTriggerPct > 11) {
    stage = 'Confirmed Breakout';
  }

  const tfPad = tf === '1M' ? 0.025 : tf === '1W' ? 0.018 : 0.012;
  const entryZoneLow =
    stage === 'Confirmed Breakout'
      ? roundToNepseTick(Math.max(trigger * 0.985, Math.min(ltp * 0.985, trigger * 1.005)))
      : roundToNepseTick(Math.max(ltp * (1 - tfPad), trigger * 0.965));
  const entryZoneHigh = roundToNepseTick(
    Math.max(entryZoneLow * 1.01, Math.min(trigger * 1.022, Math.max(trigger, ltp) * 1.01))
  );
  const idealEntry = roundToNepseTick(clamp(ltp, entryZoneLow, entryZoneHigh));

  const maxStopPct = tf === '1M' ? 0.85 : tf === '1W' ? 0.88 : 0.91;
  const minStopPct = tf === '1M' ? 0.94 : tf === '1W' ? 0.955 : 0.965;
  const stopLoss = roundToNepseTick(
    clamp(
      Math.min(params.stopRaw * 0.99, idealEntry - atr * 1.15),
      idealEntry * maxStopPct,
      idealEntry * minStopPct
    )
  );

  const risk = Math.max(idealEntry * 0.025, idealEntry - stopLoss);
  const target1 = roundToNepseTick(
    Math.max(
      idealEntry + risk * 1.85,
      Math.min(params.measuredTarget, idealEntry + risk * 3.1)
    )
  );
  const target2 = roundToNepseTick(
    Math.max(params.measuredTarget, target1 + risk * 1.35, idealEntry + risk * 3.2)
  );

  const rr1 = computeAfterCostRr({
    entryPrice: idealEntry,
    stopLoss,
    targetPrice: target1,
    sampleCapitalNpr: 100_000,
  });
  const rr2 = computeAfterCostRr({
    entryPrice: idealEntry,
    stopLoss,
    targetPrice: target2,
    sampleCapitalNpr: 100_000,
  });

  return {
    entryZoneLow,
    entryZoneHigh,
    idealEntry,
    stopLoss,
    target1,
    target2,
    netRrT1: round2(rr1.netRr ?? 0),
    netRrT2: round2(rr2.netRr ?? 0),
    stage,
    distToTriggerPct,
  };
}

function buildBearishWarningPlan(params: {
  ltp: number;
  trigger: number;
  stopRaw: number;
  measuredTarget: number;
  atr: number;
}): {
  entryZoneLow: number;
  entryZoneHigh: number;
  idealEntry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  netRrT1: number;
  netRrT2: number;
  stage: PatternStage;
  distToTriggerPct: number;
} {
  const { ltp, trigger, stopRaw, measuredTarget, atr } = params;
  const distToTriggerPct = trigger > 0 ? round2(((ltp - trigger) / trigger) * 100) : 0;
  const stage: PatternStage =
    ltp < trigger
      ? 'Confirmed Breakout'
      : distToTriggerPct <= 3.5
        ? 'At Trigger / Coil'
        : 'Forming';

  const idealEntry = roundToNepseTick(trigger);
  const stopLoss = roundToNepseTick(Math.max(stopRaw, trigger + atr));
  const risk = Math.max(idealEntry * 0.025, stopLoss - idealEntry);
  const target1 = roundToNepseTick(Math.max(1, Math.min(measuredTarget, idealEntry - risk * 1.5)));
  const target2 = roundToNepseTick(Math.max(1, Math.min(measuredTarget, target1 - risk)));

  return {
    entryZoneLow: roundToNepseTick(trigger * 0.99),
    entryZoneHigh: roundToNepseTick(trigger * 1.01),
    idealEntry,
    stopLoss,
    target1,
    target2,
    netRrT1: round2((idealEntry - target1) / risk),
    netRrT2: round2((idealEntry - target2) / risk),
    stage,
    distToTriggerPct,
  };
}

function detectBoxBaseBreakout(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe
): PatternDetectionCandidate | null {
  const minLen = tf === '1M' ? 5 : tf === '1W' ? 7 : 14;
  if (bars.length < minLen) return null;

  const lookbacks =
    tf === '1M'
      ? [12, 8, 5]
      : tf === '1W'
        ? [24, 16, 10, 7]
        : [45, 30, 20, 14];

  const lastBar = bars[bars.length - 1];
  const avgVol = computeAvgVolume(bars, tf === '1M' ? 6 : tf === '1W' ? 12 : 20);
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  for (const len of lookbacks) {
    if (bars.length < len) continue;
    const win = bars.slice(-len);
    const baseSlice = win.slice(0, -1);
    if (baseSlice.length < 4) continue;

    const baseHigh = Math.max(...baseSlice.map((b) => b.high));
    const baseLow = Math.min(...baseSlice.map((b) => b.low));
    if (baseLow <= 0 || baseHigh <= baseLow) continue;

    const rangePct = round2(((baseHigh - baseLow) / baseLow) * 100);
    const maxRange = tf === '1M' ? 28 : tf === '1W' ? 22 : 16;
    if (rangePct < 2.2 || rangePct > maxRange) continue;

    // Last close shouldn't have broken down below box support
    if (lastBar.close < baseLow * 0.985) continue;

    const plan = buildLongEntryPlan({
      ltp: lastBar.close,
      trigger: baseHigh,
      stopRaw: Math.max(baseLow, baseHigh - (baseHigh - baseLow) * 0.68),
      measuredTarget: baseHigh + (baseHigh - baseLow) * 1.3,
      atr: lastBar.atr14 || lastBar.close * 0.025,
      tf,
    });
    if (plan.netRrT1 < 1.35 || plan.distToTriggerPct < -9 || plan.distToTriggerPct > 12) continue;

    const touchesTop = baseSlice.filter((b) => b.high >= baseHigh * 0.975).length;
    const touchesBottom = baseSlice.filter((b) => b.low <= baseLow * 1.03).length;
    if (touchesTop < 1 || touchesBottom < 1) continue;

    const stagePts =
      plan.stage === 'At Trigger / Coil' ? 24 : plan.stage === 'Confirmed Breakout' ? 22 : 12;
    const tightPts = clamp(26 - rangePct * 0.85, 6, 26);
    const volPts = clamp((volRatio - 0.8) * 18, 4, 22);
    const rrPts = clamp((plan.netRrT1 - 1.2) * 12, 4, 18);
    const touchPts = clamp((touchesTop + touchesBottom) * 2.5, 4, 12);
    const confidenceScore = round2(clamp(stagePts + tightPts + volPts + rrPts + touchPts, 45, 96));

    const geometry: PatternOverlayGeometry = {
      points: [
        { date: win[0].date, price: round2(baseLow), label: 'Base Low' },
        { date: baseSlice[Math.floor(baseSlice.length / 2)].date, price: round2(baseHigh), label: 'Box Ceiling' },
        { date: lastBar.date, price: round2(lastBar.close), label: plan.stage === 'Confirmed Breakout' ? 'Breakout' : 'Pivot' },
      ],
      upperLine: {
        startDate: win[0].date,
        startPrice: round2(baseHigh),
        endDate: lastBar.date,
        endPrice: round2(baseHigh),
      },
      lowerLine: {
        startDate: win[0].date,
        startPrice: round2(baseLow),
        endDate: lastBar.date,
        endPrice: round2(baseLow),
      },
      necklinePrice: round2(baseHigh),
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    };

    const actionVerb =
      plan.stage === 'Confirmed Breakout'
        ? `Confirmed breakout above ${tf} box ceiling Rs ${baseHigh.toFixed(1)}`
        : plan.stage === 'At Trigger / Coil'
          ? `Coiling right under ${tf} resistance Rs ${baseHigh.toFixed(1)} (${plan.distToTriggerPct.toFixed(1)}%)`
          : `Building ${len}-bar ${tf} horizontal base (${rangePct.toFixed(1)}% range)`;

    return {
      id: `CP-${symbol}-${tf}-BOX-${len}`,
      symbol,
      timeframe: tf,
      pattern: 'Box / Base Breakout',
      direction: 'bullish',
      stage: plan.stage,
      confidenceScore,
      netRrT1: plan.netRrT1,
      netRrT2: plan.netRrT2,
      distToTriggerPct: plan.distToTriggerPct,
      volumeRatio: volRatio,
      entrySuggestion: `${actionVerb}. Enter Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)} on volume expansion; SL Rs ${plan.stopLoss.toFixed(1)}, Target Rs ${plan.target1.toFixed(1)} / ${plan.target2.toFixed(1)} (1:${plan.netRrT1.toFixed(1)} Net R:R).`,
      highlights: [
        `${len}-bar ${tf} horizontal box (${rangePct.toFixed(1)}% spread, Rs ${baseLow.toFixed(1)}–${baseHigh.toFixed(1)})`,
        `${touchesBottom} support tests & ${touchesTop} ceiling probes · Vol ${volRatio.toFixed(2)}x avg`,
      ],
      geometry,
    };
  }
  return null;
}

function detectVcpContraction(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe
): PatternDetectionCandidate | null {
  const minBars = tf === '1M' ? 5 : tf === '1W' ? 10 : 21;
  if (bars.length < minBars) return null;

  const lookback = Math.min(bars.length, tf === '1M' ? 14 : tf === '1W' ? 28 : 54);
  const win = bars.slice(-lookback);
  const third = Math.max(1, Math.floor(win.length / 3));

  const s1 = win.slice(0, Math.max(2, third));
  const s2 = win.slice(Math.max(1, third), Math.max(3, third * 2));
  const s3 = win.slice(-Math.max(2, win.length - third * 2));

  const rangePctOf = (seg: AnalyzerBar[]) => {
    const hi = Math.max(...seg.map((b) => b.high));
    const lo = Math.min(...seg.map((b) => b.low));
    return { hi, lo, pct: lo > 0 ? ((hi - lo) / lo) * 100 : 99 };
  };

  const r1 = rangePctOf(s1);
  const r2 = rangePctOf(s2);
  const r3 = rangePctOf(s3);

  // Classic volatility contraction: progressive tightening from left to right + higher lows
  const tightens = r1.pct >= r2.pct * 1.06 && r2.pct >= r3.pct * 1.03 && r3.pct <= (tf === '1M' ? 19 : 14);
  const higherLows = r2.lo >= r1.lo * 0.985 && r3.lo >= r2.lo * 0.99;
  if (!tightens || !higherLows) return null;

  const lastBar = win[win.length - 1];
  const pivotHigh = Math.max(r2.hi, r3.hi, ...win.slice(-Math.max(2, third)).map((b) => b.high));
  if (lastBar.close < r3.lo * 0.985) return null;

  const avgVol = computeAvgVolume(win, Math.max(4, third * 2));
  const tailVol =
    s3.slice(0, -1).length > 0
      ? s3.slice(0, -1).reduce((s, b) => s + b.volume, 0) / Math.max(1, s3.slice(0, -1).length)
      : avgVol;
  const volDryUpRatio = round2(tailVol / Math.max(1, avgVol));
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  const plan = buildLongEntryPlan({
    ltp: lastBar.close,
    trigger: pivotHigh,
    stopRaw: r3.lo,
    measuredTarget: pivotHigh + (r1.hi - r1.lo) * 1.15,
    atr: lastBar.atr14 || lastBar.close * 0.024,
    tf,
  });
  if (plan.netRrT1 < 1.35 || plan.distToTriggerPct < -9 || plan.distToTriggerPct > 11) return null;

  const contractionScore = clamp((r1.pct - r3.pct) * 2.1, 8, 26);
  const dryBonus = volDryUpRatio <= 0.9 ? 15 : 7;
  const stagePts =
    plan.stage === 'At Trigger / Coil' ? 24 : plan.stage === 'Confirmed Breakout' ? 21 : 13;
  const confidenceScore = round2(
    clamp(42 + contractionScore + dryBonus + stagePts * 0.65, 50, 94)
  );

  return {
    id: `CP-${symbol}-${tf}-VCP-${lookback}`,
    symbol,
    timeframe: tf,
    pattern: 'VCP Volatility Contraction',
    direction: 'bullish',
    stage: plan.stage,
    confidenceScore,
    netRrT1: plan.netRrT1,
    netRrT2: plan.netRrT2,
    distToTriggerPct: plan.distToTriggerPct,
    volumeRatio: volRatio,
    entrySuggestion: `VCP Pivot at Rs ${pivotHigh.toFixed(1)} (${r1.pct.toFixed(1)}% → ${r2.pct.toFixed(1)}% → ${r3.pct.toFixed(1)}% contraction). Enter Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)}; SL Rs ${plan.stopLoss.toFixed(1)}, T1 Rs ${plan.target1.toFixed(1)}.`,
    highlights: [
      `3-step contraction: ${r1.pct.toFixed(1)}% → ${r2.pct.toFixed(1)}% → ${r3.pct.toFixed(1)}% with rising lows`,
      `Right-side dry-up ${volDryUpRatio.toFixed(2)}x avg · Pivot trigger Rs ${pivotHigh.toFixed(1)}`,
    ],
    geometry: {
      points: [
        { date: s1[0].date, price: round2(r1.lo), label: 'C1 Low' },
        { date: s2[0].date, price: round2(r2.lo), label: 'C2 Low' },
        { date: s3[0].date, price: round2(r3.lo), label: 'Tight Coil' },
        { date: lastBar.date, price: round2(pivotHigh), label: 'VCP Pivot' },
      ],
      upperLine: {
        startDate: s1[0].date,
        startPrice: round2(r1.hi),
        endDate: lastBar.date,
        endPrice: round2(pivotHigh),
      },
      lowerLine: {
        startDate: s1[0].date,
        startPrice: round2(r1.lo),
        endDate: lastBar.date,
        endPrice: round2(r3.lo),
      },
      necklinePrice: round2(pivotHigh),
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    },
  };
}

function detectBullFlagShortFriendly(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe
): PatternDetectionCandidate | null {
  const minBars = tf === '1M' ? 5 : tf === '1W' ? 9 : 16;
  if (bars.length < minBars) return null;

  const poleLen = tf === '1M' ? 2 : tf === '1W' ? 4 : 7;
  const flagLen = tf === '1M' ? 2 : tf === '1W' ? 4 : 6;
  if (bars.length < poleLen + flagLen) return null;

  const pole = bars.slice(-(poleLen + flagLen), -flagLen);
  const flag = bars.slice(-flagLen);
  const poleLow = Math.min(...pole.map((b) => b.low));
  const poleHigh = Math.max(...pole.map((b) => b.high));
  if (poleLow <= 0) return null;

  const poleGainPct = ((poleHigh - poleLow) / poleLow) * 100;
  const minPoleGain = tf === '1M' ? 11 : tf === '1W' ? 9.5 : 7.5;
  if (poleGainPct < minPoleGain) return null;

  const flagHigh = Math.max(...flag.map((b) => b.high));
  const flagLow = Math.min(...flag.map((b) => b.low));
  const flagRangePct = ((flagHigh - flagLow) / Math.max(0.1, flagLow)) * 100;
  const maxFlagRange = tf === '1M' ? 15 : tf === '1W' ? 12 : 9.5;
  if (flagRangePct > maxFlagRange || flagLow <= poleLow * 1.005) return null;

  const lastBar = flag[flag.length - 1];
  const avgVol = computeAvgVolume(bars, tf === '1M' ? 5 : 15);
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  const plan = buildLongEntryPlan({
    ltp: lastBar.close,
    trigger: flagHigh,
    stopRaw: flagLow,
    measuredTarget: flagHigh + (poleHigh - poleLow) * 0.78,
    atr: lastBar.atr14 || lastBar.close * 0.025,
    tf,
  });
  if (plan.netRrT1 < 1.25 || plan.distToTriggerPct < -9 || plan.distToTriggerPct > 11) return null;

  const confidenceScore = round2(
    clamp(
      52 +
        clamp(poleGainPct, 0, 21) +
        clamp(14 - flagRangePct, 0, 14) +
        (plan.stage === 'At Trigger / Coil' ? 10 : plan.stage === 'Confirmed Breakout' ? 11 : 4),
      50,
      94
    )
  );

  return {
    id: `CP-${symbol}-${tf}-BFLAG`,
    symbol,
    timeframe: tf,
    pattern: 'Bull Flag',
    direction: 'bullish',
    stage: plan.stage,
    confidenceScore,
    netRrT1: plan.netRrT1,
    netRrT2: plan.netRrT2,
    distToTriggerPct: plan.distToTriggerPct,
    volumeRatio: volRatio,
    entrySuggestion: `Bull Flag after +${poleGainPct.toFixed(1)}% impulse pole. Enter breakout above Rs ${flagHigh.toFixed(1)} (zone ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)}); SL Rs ${plan.stopLoss.toFixed(1)}, T1 Rs ${plan.target1.toFixed(1)}.`,
    highlights: [
      `+${poleGainPct.toFixed(1)}% impulse pole followed by tight ${flagRangePct.toFixed(1)}% ${flagLen}-bar flag`,
      `Breakout trigger Rs ${flagHigh.toFixed(1)} · Flag support Rs ${flagLow.toFixed(1)}`,
    ],
    geometry: {
      points: [
        { date: pole[0].date, price: round2(poleLow), label: 'Pole Base' },
        { date: flag[0].date, price: round2(flagHigh), label: 'Flag Top' },
        { date: lastBar.date, price: round2(flagLow), label: 'Flag Low' },
      ],
      upperLine: {
        startDate: flag[0].date,
        startPrice: round2(flagHigh),
        endDate: lastBar.date,
        endPrice: round2(lastBar.high > flagHigh ? lastBar.high : flagHigh * 0.995),
      },
      lowerLine: {
        startDate: flag[0].date,
        startPrice: round2(flagLow),
        endDate: lastBar.date,
        endPrice: round2(lastBar.low),
      },
      necklinePrice: round2(flagHigh),
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    },
  };
}

function detectCupAndHandleFlexible(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe
): PatternDetectionCandidate | null {
  const minLen = tf === '1M' ? 9 : tf === '1W' ? 16 : 32;
  if (bars.length < minLen) return null;

  const total = Math.min(bars.length, tf === '1M' ? 18 : tf === '1W' ? 36 : 55);
  const win = bars.slice(-total);
  const handleLen = Math.max(2, Math.floor(total * 0.16));
  const cup = win.slice(0, -handleLen);
  const handle = win.slice(-handleLen);
  if (cup.length < 6) return null;

  const edge = Math.max(2, Math.floor(cup.length * 0.22));
  const leftSlice = cup.slice(0, edge);
  const midSlice = cup.slice(edge, cup.length - edge);
  const rightSlice = cup.slice(cup.length - edge);
  if (midSlice.length < 2) return null;

  const leftRim = Math.max(...leftSlice.map((b) => b.high));
  const rightRim = Math.max(...rightSlice.map((b) => b.high));
  const cupBottom = Math.min(...midSlice.map((b) => b.low));
  const handleLow = Math.min(...handle.map((b) => b.low));
  if (leftRim <= 0 || cupBottom <= 0) return null;

  const cupDepthPct = ((leftRim - cupBottom) / leftRim) * 100;
  const rimDiffPct = (Math.abs(leftRim - rightRim) / leftRim) * 100;
  const handleDepthPct = ((rightRim - handleLow) / Math.max(0.1, rightRim)) * 100;

  if (cupDepthPct < 9 || cupDepthPct > 42 || rimDiffPct > 6.5 || handleDepthPct > 13) {
    return null;
  }

  const lastBar = win[win.length - 1];
  const trigger = Math.max(leftRim, rightRim);
  const avgVol = computeAvgVolume(win, Math.max(5, Math.floor(total * 0.6)));
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  const plan = buildLongEntryPlan({
    ltp: lastBar.close,
    trigger,
    stopRaw: handleLow,
    measuredTarget: trigger + (trigger - cupBottom),
    atr: lastBar.atr14 || lastBar.close * 0.025,
    tf,
  });
  if (plan.netRrT1 < 1.4 || plan.distToTriggerPct < -10 || plan.distToTriggerPct > 12) return null;

  const leftIdx = leftSlice.reduce((best, b, i) => (b.high > leftSlice[best].high ? i : best), 0);
  const midIdx = midSlice.reduce((best, b, i) => (b.low < midSlice[best].low ? i : best), 0);
  const rightIdx = rightSlice.reduce((best, b, i) => (b.high > rightSlice[best].high ? i : best), 0);

  const confidenceScore = round2(
    clamp(
      62 +
        clamp(10 - rimDiffPct, 0, 10) +
        clamp(14 - handleDepthPct, 0, 14) +
        (plan.stage === 'At Trigger / Coil' ? 8 : plan.stage === 'Confirmed Breakout' ? 10 : 3),
      52,
      96
    )
  );

  return {
    id: `CP-${symbol}-${tf}-CUP-${total}`,
    symbol,
    timeframe: tf,
    pattern: 'Cup & Handle',
    direction: 'bullish',
    stage: plan.stage,
    confidenceScore,
    netRrT1: plan.netRrT1,
    netRrT2: plan.netRrT2,
    distToTriggerPct: plan.distToTriggerPct,
    volumeRatio: volRatio,
    entrySuggestion: `${tf} Cup & Handle (${cupDepthPct.toFixed(1)}% cup, ${handleDepthPct.toFixed(1)}% handle). Rim breakout at Rs ${trigger.toFixed(1)}; enter Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)}, SL Rs ${plan.stopLoss.toFixed(1)}, Target Rs ${plan.target1.toFixed(1)}.`,
    highlights: [
      `Rounded ${cup.length}-bar cup (-${cupDepthPct.toFixed(1)}% depth) with tight ${handleDepthPct.toFixed(1)}% handle`,
      `Cup rim resistance Rs ${trigger.toFixed(1)} · Measured target Rs ${(trigger + (trigger - cupBottom)).toFixed(1)}`,
    ],
    geometry: {
      points: [
        { date: leftSlice[leftIdx].date, price: round2(leftRim), label: 'Left Rim' },
        { date: midSlice[midIdx].date, price: round2(cupBottom), label: 'Cup Bottom' },
        { date: rightSlice[rightIdx].date, price: round2(rightRim), label: 'Right Rim' },
        { date: handle[handle.length - 1].date, price: round2(handleLow), label: 'Handle Low' },
      ],
      upperLine: {
        startDate: leftSlice[leftIdx].date,
        startPrice: round2(trigger),
        endDate: lastBar.date,
        endPrice: round2(trigger),
      },
      lowerLine: {
        startDate: rightSlice[rightIdx].date,
        startPrice: round2(handleLow),
        endDate: lastBar.date,
        endPrice: round2(handleLow),
      },
      necklinePrice: round2(trigger),
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    },
  };
}

function detectPullbackToSupport(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe,
  ema20: number | null
): PatternDetectionCandidate | null {
  const minLen = tf === '1M' ? 4 : tf === '1W' ? 8 : 16;
  if (bars.length < minLen || ema20 === null || ema20 <= 0) return null;

  const win = bars.slice(-Math.min(bars.length, tf === '1M' ? 8 : tf === '1W' ? 18 : 30));
  const lastBar = win[win.length - 1];
  const startBar = win[0];
  if (lastBar.close < startBar.close * 0.99) return null;

  // Higher low structure near EMA20 / trendline support
  const midIdx = Math.floor(win.length / 2);
  const firstHalfLow = Math.min(...win.slice(0, midIdx).map((b) => b.low));
  const secondHalfLow = Math.min(...win.slice(midIdx).map((b) => b.low));
  if (secondHalfLow < firstHalfLow * 0.99) return null;

  const swingHigh = Math.max(...win.map((b) => b.high));
  const distToEmaPct = ((lastBar.close - ema20) / ema20) * 100;
  // Require clean pullback near rising support / EMA20 (-3.5% to +3.5%)
  if (distToEmaPct < -3.5 || distToEmaPct > 3.8) return null;
  if (swingHigh <= lastBar.close * 1.02) return null;

  const avgVol = computeAvgVolume(win, Math.max(4, win.length - 1));
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  const trigger = roundToNepseTick(Math.max(lastBar.high * 1.004, Math.min(swingHigh, lastBar.close * 1.03)));
  const plan = buildLongEntryPlan({
    ltp: lastBar.close,
    trigger,
    stopRaw: Math.min(secondHalfLow, ema20 * 0.975),
    measuredTarget: Math.max(swingHigh, trigger * 1.08),
    atr: lastBar.atr14 || lastBar.close * 0.024,
    tf,
  });
  if (plan.netRrT1 < 1.35) return null;

  const confidenceScore = round2(
    clamp(
      55 +
        clamp(10 - Math.abs(distToEmaPct) * 2.5, 0, 10) +
        clamp((plan.netRrT1 - 1.2) * 8, 2, 16) +
        (lastBar.close >= lastBar.open ? 6 : 2),
      50,
      91
    )
  );

  return {
    id: `CP-${symbol}-${tf}-PBSUP-${win.length}`,
    symbol,
    timeframe: tf,
    pattern: 'Pullback to Rising Support',
    direction: 'bullish',
    stage: plan.stage,
    confidenceScore,
    netRrT1: plan.netRrT1,
    netRrT2: plan.netRrT2,
    distToTriggerPct: plan.distToTriggerPct,
    volumeRatio: volRatio,
    entrySuggestion: `${tf} Higher-Low Pullback near EMA20 (Rs ${ema20.toFixed(1)}). Accumulate Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)} above rising support; SL Rs ${plan.stopLoss.toFixed(1)}, Target Rs ${plan.target1.toFixed(1)}.`,
    highlights: [
      `Higher low formed (${firstHalfLow.toFixed(1)} → ${secondHalfLow.toFixed(1)}) holding EMA20 Rs ${ema20.toFixed(1)}`,
      `Prior swing high target Rs ${swingHigh.toFixed(1)} · Net R:R 1:${plan.netRrT1.toFixed(1)}`,
    ],
    geometry: {
      points: [
        { date: win[0].date, price: round2(firstHalfLow), label: 'HL1' },
        { date: win[midIdx].date, price: round2(secondHalfLow), label: 'HL2' },
        { date: lastBar.date, price: round2(lastBar.close), label: 'Support Test' },
      ],
      upperLine: {
        startDate: win[0].date,
        startPrice: round2(swingHigh),
        endDate: lastBar.date,
        endPrice: round2(swingHigh),
      },
      lowerLine: {
        startDate: win[0].date,
        startPrice: round2(firstHalfLow),
        endDate: lastBar.date,
        endPrice: round2(secondHalfLow),
      },
      necklinePrice: trigger,
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    },
  };
}

function detectChannelBreakout(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe
): PatternDetectionCandidate | null {
  const minLen = tf === '1M' ? 4 : tf === '1W' ? 7 : 15;
  if (bars.length < minLen) return null;

  const lookback = Math.min(bars.length, tf === '1M' ? 7 : tf === '1W' ? 16 : 32);
  const win = bars.slice(-lookback);
  const half = Math.max(2, Math.floor(win.length / 2));
  const left = win.slice(0, half);
  const right = win.slice(half);
  if (right.length < 2) return null;

  const leftHigh = Math.max(...left.map((b) => b.high));
  const rightHigh = Math.max(...right.slice(0, -1).length > 0 ? right.slice(0, -1).map((b) => b.high) : right.map((b) => b.high));
  const leftLow = Math.min(...left.map((b) => b.low));
  const rightLow = Math.min(...right.map((b) => b.low));
  if (leftLow <= 0) return null;

  // Ascending channel / upward trendline squeeze: rising highs + rising lows
  const risingHighs = rightHigh >= leftHigh * 1.015;
  const risingLows = rightLow >= leftLow * 1.02;
  if (!risingHighs || !risingLows) return null;

  const lastBar = win[win.length - 1];
  const avgVol = computeAvgVolume(win, Math.max(4, win.length - 1));
  const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

  const trigger = roundToNepseTick(rightHigh);
  const plan = buildLongEntryPlan({
    ltp: lastBar.close,
    trigger,
    stopRaw: rightLow,
    measuredTarget: trigger + Math.max(rightHigh - rightLow, trigger * 0.08),
    atr: lastBar.atr14 || lastBar.close * 0.025,
    tf,
  });
  if (plan.netRrT1 < 1.3 || plan.distToTriggerPct < -8 || plan.distToTriggerPct > 10) return null;

  const confidenceScore = round2(
    clamp(
      54 +
        clamp((plan.netRrT1 - 1.2) * 10, 4, 18) +
        (volRatio >= 1.15 ? 10 : 4) +
        (plan.stage === 'Confirmed Breakout' ? 10 : plan.stage === 'At Trigger / Coil' ? 12 : 4),
      50,
      92
    )
  );

  return {
    id: `CP-${symbol}-${tf}-CHAN-${lookback}`,
    symbol,
    timeframe: tf,
    pattern: 'Channel Breakout',
    direction: 'bullish',
    stage: plan.stage,
    confidenceScore,
    netRrT1: plan.netRrT1,
    netRrT2: plan.netRrT2,
    distToTriggerPct: plan.distToTriggerPct,
    volumeRatio: volRatio,
    entrySuggestion: `${tf} Ascending Channel. Upper rail trigger Rs ${trigger.toFixed(1)}, lower support Rs ${rightLow.toFixed(1)}. Enter Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)}; SL Rs ${plan.stopLoss.toFixed(1)}, T1 Rs ${plan.target1.toFixed(1)}.`,
    highlights: [
      `Higher highs (${leftHigh.toFixed(1)} → ${rightHigh.toFixed(1)}) & higher lows (${leftLow.toFixed(1)} → ${rightLow.toFixed(1)})`,
      `Channel breakout rail Rs ${trigger.toFixed(1)} · Vol ${volRatio.toFixed(2)}x avg`,
    ],
    geometry: {
      points: [
        { date: left[0].date, price: round2(leftLow), label: 'Ch Low 1' },
        { date: left[Math.floor(left.length / 2)].date, price: round2(leftHigh), label: 'Ch High 1' },
        { date: right[0].date, price: round2(rightLow), label: 'Ch Low 2' },
        { date: lastBar.date, price: round2(rightHigh), label: 'Rail Trigger' },
      ],
      upperLine: {
        startDate: left[0].date,
        startPrice: round2(leftHigh),
        endDate: lastBar.date,
        endPrice: round2(rightHigh),
      },
      lowerLine: {
        startDate: left[0].date,
        startPrice: round2(leftLow),
        endDate: lastBar.date,
        endPrice: round2(rightLow),
      },
      necklinePrice: trigger,
      entryZoneLow: plan.entryZoneLow,
      entryZoneHigh: plan.entryZoneHigh,
      idealEntry: plan.idealEntry,
      stopLoss: plan.stopLoss,
      target1: plan.target1,
      target2: plan.target2,
    },
  };
}

function buildTimeframeSummary(
  symbol: string,
  bars: AnalyzerBar[],
  tf: SinglePatternTimeframe,
  baseCfg: AnalyzerConfig
): TimeframePatternSummary {
  const closes = bars.map((b) => b.close);
  const ema20 = calcEmaLast(closes, Math.min(20, Math.max(4, bars.length)));
  const ema50 = bars.length >= 18 ? calcEmaLast(closes, Math.min(50, bars.length)) : null;
  const rsi14 = calcRsi14Last(closes);

  const tfCfg: AnalyzerConfig =
    tf === '1M'
      ? { ...baseCfg, swingLeft: 1, swingRight: 1, externalSwingLeft: 2, externalSwingRight: 2, eqTolerancePct: 2.2 }
      : tf === '1W'
        ? { ...baseCfg, swingLeft: 2, swingRight: 2, externalSwingLeft: 3, externalSwingRight: 3, eqTolerancePct: 1.5 }
        : { ...baseCfg, eqTolerancePct: 1.2 };

  const swings = bars.length >= 5 ? detectAllSwings(bars, tfCfg) : [];
  const { breaks, trendState } =
    bars.length >= 5
      ? detectMarketStructure(bars, swings, tfCfg)
      : { breaks: [], trendState: 'Ranging' as const };
  const lastBreak = breaks[breaks.length - 1] ?? null;

  let resolvedBias: 'Bullish' | 'Bearish' | 'Ranging' = trendState;
  const lastClose = bars[bars.length - 1]?.close ?? 0;
  if (resolvedBias === 'Ranging' && bars.length >= 3 && lastClose > 0) {
    const refBar = bars[Math.max(0, bars.length - (tf === '1M' ? 4 : tf === '1W' ? 6 : 12))];
    const pct = ((lastClose - refBar.close) / Math.max(0.1, refBar.close)) * 100;
    if (pct >= 4 && (ema20 === null || lastClose >= ema20 * 0.99)) resolvedBias = 'Bullish';
    else if (pct <= -4 && (ema20 === null || lastClose <= ema20 * 1.01)) resolvedBias = 'Bearish';
  }

  const win20 = bars.slice(-Math.min(bars.length, 20));
  const hi20 = win20.length > 0 ? Math.max(...win20.map((b) => b.high)) : lastClose;
  const lo20 = win20.length > 0 ? Math.min(...win20.map((b) => b.low)) : lastClose;
  const inDiscount = hi20 > lo20 ? (lastClose - lo20) / (hi20 - lo20) <= 0.52 : true;

  const candidates: PatternDetectionCandidate[] = [];
  const seenKinds = new Set<string>();

  const pushCandidate = (c: PatternDetectionCandidate | null) => {
    if (!c) return;
    if (seenKinds.has(c.pattern)) return;
    seenKinds.add(c.pattern);
    candidates.push(c);
  };

  if (bars.length >= 5) {
    const lastBar = bars[bars.length - 1];
    const prevBar = bars.length >= 2 ? bars[bars.length - 2] : lastBar;
    const avgVol = computeAvgVolume(bars, tf === '1M' ? 6 : tf === '1W' ? 12 : 20);
    const volRatio = round2(lastBar.volume / Math.max(1, avgVol));

    // 1. PriceAction classical chart patterns (Double Bottom/Top, H&S, Triangles, Wedges, Bull Flag, Cup & Handle)
    // Relax minor swings if fewer than 2 external swings exist (e.g., Monthly timeframe)
    const effectiveSwings =
      swings.filter((s) => s.tier !== 'minor').length >= 4
        ? swings
        : swings.map((s) => ({ ...s, tier: 'internal' as const }));
    const pa = detectPriceAction(bars, effectiveSwings, tfCfg);

    for (const cp of pa.chartPatterns) {
      const atr = lastBar.atr14 || lastClose * 0.025;
      const isBull = cp.direction === 'bullish';
      const plan = isBull
        ? buildLongEntryPlan({
            ltp: lastClose,
            trigger: cp.necklineOrTrigger,
            stopRaw: cp.invalidationPrice,
            measuredTarget: cp.measuredTarget,
            atr,
            tf,
          })
        : buildBearishWarningPlan({
            ltp: lastClose,
            trigger: cp.necklineOrTrigger,
            stopRaw: cp.invalidationPrice,
            measuredTarget: cp.measuredTarget,
            atr,
          });

      if (isBull && (plan.netRrT1 < 1.2 || plan.distToTriggerPct < -12 || plan.distToTriggerPct > 14)) {
        continue;
      }

      const stageScore =
        plan.stage === 'Confirmed Breakout' ? 22 : plan.stage === 'At Trigger / Coil' ? 24 : 13;
      const volBoost = volRatio >= 1.25 ? 12 : volRatio >= 0.95 ? 6 : 2;
      const rrBoost = clamp((plan.netRrT1 - 1.0) * 10, 0, 18);
      const trendBoost = resolvedBias === (isBull ? 'Bullish' : 'Bearish') ? 10 : 3;
      const conf = round2(clamp(42 + stageScore + volBoost + rrBoost + trendBoost, 42, 95));

      const pts = cp.points.map((p, idx) => ({
        date: p.date,
        price: round2(p.price),
        label: `P${idx + 1}`,
      }));

      let upperLine: PatternLineSegment | null = null;
      let lowerLine: PatternLineSegment | null = null;
      if (cp.name === 'Double Bottom' || cp.name === 'Inverse Head & Shoulders' || cp.name === 'Cup & Handle') {
        upperLine = {
          startDate: cp.startDate,
          startPrice: round2(cp.necklineOrTrigger),
          endDate: cp.endDate,
          endPrice: round2(cp.necklineOrTrigger),
        };
        if (pts.length >= 2) {
          lowerLine = {
            startDate: pts[0].date,
            startPrice: pts[0].price,
            endDate: pts[pts.length - 1].date,
            endPrice: pts[pts.length - 1].price,
          };
        }
      } else if (pts.length >= 2) {
        lowerLine = {
          startDate: pts[0].date,
          startPrice: pts[0].price,
          endDate: pts[pts.length - 1].date,
          endPrice: pts[pts.length - 1].price,
        };
        upperLine = {
          startDate: cp.startDate,
          startPrice: round2(cp.necklineOrTrigger),
          endDate: cp.endDate,
          endPrice: round2(cp.necklineOrTrigger),
        };
      }

      pushCandidate({
        id: `CP-${symbol}-${tf}-${cp.id}`,
        symbol,
        timeframe: tf,
        pattern: cp.name as ChartPatternKind,
        direction: cp.direction,
        stage: plan.stage,
        confidenceScore: conf,
        netRrT1: plan.netRrT1,
        netRrT2: plan.netRrT2,
        distToTriggerPct: plan.distToTriggerPct,
        volumeRatio: volRatio,
        entrySuggestion: isBull
          ? `${tf} ${cp.name} (${plan.stage}). Neckline/Trigger Rs ${cp.necklineOrTrigger.toFixed(1)}. Entry Rs ${plan.entryZoneLow.toFixed(1)}–${plan.entryZoneHigh.toFixed(1)}, SL Rs ${plan.stopLoss.toFixed(1)}, Target Rs ${plan.target1.toFixed(1)} / ${plan.target2.toFixed(1)}.`
          : `${tf} ${cp.name} bearish warning below Rs ${cp.necklineOrTrigger.toFixed(1)}. Tighten trailing stops or trim held longs.`,
        highlights: [
          `${cp.name} spanning ${cp.startDate} → ${cp.endDate} (${cp.status})`,
          `Trigger Rs ${cp.necklineOrTrigger.toFixed(1)} · Invalidation Rs ${cp.invalidationPrice.toFixed(1)} · Measured Target Rs ${cp.measuredTarget.toFixed(1)}`,
        ],
        geometry: {
          points: pts,
          upperLine,
          lowerLine,
          necklinePrice: round2(cp.necklineOrTrigger),
          entryZoneLow: plan.entryZoneLow,
          entryZoneHigh: plan.entryZoneHigh,
          idealEntry: plan.idealEntry,
          stopLoss: plan.stopLoss,
          target1: plan.target1,
          target2: plan.target2,
        },
      });
    }

    // 2. Flexible Cup & Handle + Bull Flag + VCP + Box Breakout + Channel + Pullback
    pushCandidate(detectVcpContraction(symbol, bars, tf));
    pushCandidate(detectCupAndHandleFlexible(symbol, bars, tf));
    pushCandidate(detectBoxBaseBreakout(symbol, bars, tf));
    pushCandidate(detectBullFlagShortFriendly(symbol, bars, tf));
    pushCandidate(detectChannelBreakout(symbol, bars, tf));
    pushCandidate(detectPullbackToSupport(symbol, bars, tf, ema20));

    // 3. Trade Desk implemented specialized pattern detectors (Accumulation -> Explosive, Downtrend Reversal)
    const tdPatterns = detectBullishBreakoutPatterns({
      symbol,
      bars,
      ltp: lastClose,
      prevClose: prevBar.close,
      open: lastBar.open,
      high: lastBar.high,
      low: lastBar.low,
      volume: lastBar.volume,
      turnoverCr: (lastBar.turnover || 0) / 1e7,
      tradingDate: lastBar.date,
      ema20,
      ema50,
      atr14: lastBar.atr14 || lastClose * 0.025,
      nas: null,
      cai: null,
      cdi: null,
      windowNetAccCr: null,
    });

    for (const tdCand of [tdPatterns.accumExplosive, tdPatterns.downtrendReversal]) {
      if (!tdCand) continue;
      const mappedStage: PatternStage =
        tdCand.stage === 'Breakout Confirmation' || tdCand.stage === 'Extended'
          ? 'Confirmed Breakout'
          : tdCand.stage === 'Early Ignition'
            ? 'At Trigger / Coil'
            : 'Forming';

      const rr2Info = computeAfterCostRr({
        entryPrice: tdCand.idealEntry,
        stopLoss: tdCand.stopLoss,
        targetPrice: tdCand.target2,
        sampleCapitalNpr: 100_000,
      });

      const miniBars = tdCand.miniChart.bars;
      const startD = miniBars[0]?.date ?? lastBar.date;
      const endD = miniBars[miniBars.length - 1]?.date ?? lastBar.date;

      const pts = [];
      if (tdCand.miniChart.peakIdx !== null && miniBars[tdCand.miniChart.peakIdx]) {
        const b = miniBars[tdCand.miniChart.peakIdx];
        pts.push({ date: b.date, price: round2(b.high), label: 'Prior Peak' });
      }
      if (tdCand.miniChart.troughIdx !== null && miniBars[tdCand.miniChart.troughIdx]) {
        const b = miniBars[tdCand.miniChart.troughIdx];
        pts.push({ date: b.date, price: round2(b.low), label: 'Trough' });
      }
      pts.push({ date: startD, price: tdCand.miniChart.supportStartPrice, label: 'Base Low' });
      pts.push({ date: endD, price: tdCand.miniChart.supportEndPrice, label: 'Rising Support' });

      pushCandidate({
        id: `CP-${symbol}-${tf}-TD-${tdCand.category}`,
        symbol,
        timeframe: tf,
        pattern: tdCand.patternTitle as ChartPatternKind,
        direction: 'bullish',
        stage: mappedStage,
        confidenceScore: round2(clamp(tdCand.scores.compositeScore, 45, 97)),
        netRrT1: tdCand.netRr,
        netRrT2: round2(rr2Info.netRr ?? tdCand.netRr * 1.5),
        distToTriggerPct: tdCand.distToConfirmPct,
        volumeRatio: tdCand.recentVolExpansionRatio,
        entrySuggestion: `${tf} ${tdCand.patternTitle} (${tdCand.stage}). Entry Rs ${tdCand.entryZoneLow.toFixed(1)}–${tdCand.entryZoneHigh.toFixed(1)}, Breakout Confirm Rs ${tdCand.breakoutConfirmLevel.toFixed(1)}, SL Rs ${tdCand.stopLoss.toFixed(1)}, Targets Rs ${tdCand.target1.toFixed(1)} / ${tdCand.target2.toFixed(1)}.`,
        highlights: tdCand.highlights,
        geometry: {
          points: pts,
          upperLine: {
            startDate: startD,
            startPrice: tdCand.breakoutConfirmLevel,
            endDate: endD,
            endPrice: tdCand.breakoutConfirmLevel,
          },
          lowerLine: {
            startDate: startD,
            startPrice: tdCand.miniChart.supportStartPrice,
            endDate: endD,
            endPrice: tdCand.miniChart.supportEndPrice,
          },
          necklinePrice: tdCand.breakoutConfirmLevel,
          entryZoneLow: tdCand.entryZoneLow,
          entryZoneHigh: tdCand.entryZoneHigh,
          idealEntry: tdCand.idealEntry,
          stopLoss: tdCand.stopLoss,
          target1: tdCand.target1,
          target2: tdCand.target2,
        },
      });
    }
  }

  candidates.sort((a, b) => {
    const bullA = a.direction === 'bullish' ? 1 : 0;
    const bullB = b.direction === 'bullish' ? 1 : 0;
    if (bullA !== bullB) return bullB - bullA;
    return b.confidenceScore - a.confidenceScore || b.netRrT1 - a.netRrT1;
  });

  const bestPattern = candidates[0] ?? null;

  return {
    timeframe: tf,
    barsCount: bars.length,
    trendBias: resolvedBias,
    structureEvent: lastBreak ? `${lastBreak.kind} (${lastBreak.direction})` : null,
    ema20,
    ema50,
    rsi14,
    inDiscount,
    patterns: candidates,
    bestPattern,
  };
}

function computeMtfConfluence(
  monthly: TimeframePatternSummary,
  weekly: TimeframePatternSummary,
  daily: TimeframePatternSummary
): MtfConfluenceSummary {
  const mBull = monthly.trendBias === 'Bullish' || monthly.bestPattern?.direction === 'bullish';
  const wBull = weekly.trendBias === 'Bullish' || weekly.bestPattern?.direction === 'bullish';
  const dBull = daily.trendBias === 'Bullish' || daily.bestPattern?.direction === 'bullish';
  const bullCount = [mBull, wBull, dBull].filter(Boolean).length;

  let mtfScore = 40;
  if (monthly.trendBias === 'Bullish') mtfScore += 18;
  else if (monthly.trendBias === 'Ranging' && monthly.bestPattern?.direction === 'bullish') mtfScore += 12;
  else if (monthly.trendBias === 'Bearish') mtfScore -= 12;

  if (weekly.trendBias === 'Bullish') mtfScore += 18;
  else if (weekly.bestPattern?.direction === 'bullish') mtfScore += 11;
  else if (weekly.trendBias === 'Bearish') mtfScore -= 10;

  if (daily.trendBias === 'Bullish') mtfScore += 14;
  else if (daily.bestPattern?.direction === 'bullish') mtfScore += 9;
  else if (daily.trendBias === 'Bearish') mtfScore -= 8;

  if (daily.bestPattern?.direction === 'bullish' && daily.bestPattern.stage !== 'Forming') {
    mtfScore += 8;
  }
  if (weekly.bestPattern?.direction === 'bullish' && weekly.bestPattern.stage !== 'Forming') {
    mtfScore += 6;
  }
  mtfScore = round2(clamp(mtfScore, 15, 98));

  let alignmentLabel: MtfConfluenceSummary['alignmentLabel'] = 'Mixed / Transitional';
  if (monthly.trendBias === 'Bearish' && weekly.trendBias === 'Bearish') {
    alignmentLabel = 'Bearish / Caution';
  } else if (bullCount === 3 && (weekly.bestPattern || daily.bestPattern)) {
    alignmentLabel = 'Full MTF Bullish Confluence';
  } else if (mBull && wBull && !dBull) {
    alignmentLabel = 'HTF Base + LTF Entry Trigger';
  } else if (wBull && dBull) {
    alignmentLabel = 'Weekly / Daily Sync';
  }

  let recommendedTimeframe: SinglePatternTimeframe = '1D';
  let entryHorizon: MtfConfluenceSummary['entryHorizon'] = 'Daily Swing Trigger';
  if (
    daily.bestPattern?.direction === 'bullish' &&
    daily.bestPattern.stage !== 'Forming' &&
    (wBull || mBull)
  ) {
    recommendedTimeframe = '1D';
    entryHorizon = bullCount === 3 ? 'Multi-Timeframe Cascade' : 'Daily Swing Trigger';
  } else if (weekly.bestPattern?.direction === 'bullish') {
    recommendedTimeframe = '1W';
    entryHorizon = 'Weekly Positional Base';
  } else if (monthly.bestPattern?.direction === 'bullish') {
    recommendedTimeframe = '1M';
    entryHorizon = 'Monthly Macro Accumulation';
  } else if (daily.bestPattern) {
    recommendedTimeframe = '1D';
  }

  const chosen =
    (recommendedTimeframe === '1D' ? daily.bestPattern : null) ??
    (recommendedTimeframe === '1W' ? weekly.bestPattern : null) ??
    (recommendedTimeframe === '1M' ? monthly.bestPattern : null) ??
    daily.bestPattern ??
    weekly.bestPattern ??
    monthly.bestPattern;

  const recommendedAction = chosen
    ? `Enter via ${chosen.timeframe} ${chosen.pattern} (${chosen.stage}) around Rs ${chosen.geometry.entryZoneLow.toFixed(1)}–${chosen.geometry.entryZoneHigh.toFixed(1)} with stop Rs ${chosen.geometry.stopLoss.toFixed(1)}.`
    : bullCount >= 2
      ? 'Higher timeframes lean constructive — wait for a clean Daily trigger candle near support or breakout.'
      : 'Mixed timeframe alignment — keep on watchlist until Weekly/Daily structure turns bullish.';

  const reasons: string[] = [
    `Monthly (1M): ${monthly.trendBias}${monthly.bestPattern ? ` · ${monthly.bestPattern.pattern} (${monthly.bestPattern.stage})` : ''}`,
    `Weekly (1W): ${weekly.trendBias}${weekly.bestPattern ? ` · ${weekly.bestPattern.pattern} (${weekly.bestPattern.stage})` : ''}`,
    `Daily (1D): ${daily.trendBias}${daily.bestPattern ? ` · ${daily.bestPattern.pattern} (${daily.bestPattern.stage})` : ''}`,
  ];

  return {
    alignmentLabel,
    mtfScore,
    entryHorizon,
    recommendedTimeframe,
    recommendedAction,
    monthlyBias: monthly.trendBias,
    weeklyBias: weekly.trendBias,
    dailyBias: daily.trendBias,
    reasons,
  };
}

export function buildTradeDeskOverlayForSymbol(
  symbol: string,
  tradeDesk?: TradeDeskResponse | null
): TradeDeskAlgoOverlay {
  const clean = symbol.trim().toUpperCase();
  const empty: TradeDeskAlgoOverlay = {
    matchedAlgorithms: [],
    inTodaysTradingScripts: false,
    inTripleLock: false,
    inAccumExplosive: false,
    inDowntrendReversal: false,
    inPrecisionTop5: false,
    inSmartDeployer: false,
    setupLabel: null,
    methodLabel: null,
    confluenceScore: null,
    confidencePct: null,
    positionalAlgoScore: null,
    expectedHoldingPeriod: null,
    floorSheetNas: null,
    netTop5FlowCr: null,
    fundamentalVerdict: null,
    marginOfSafetyPct: null,
    masterScore: null,
    reasons: [],
  };
  if (!tradeDesk) return empty;

  const findIn = (arr?: TradeDeskRecommendation[]) =>
    arr?.find((r) => r.symbol.toUpperCase() === clean) ?? null;

  const inScripts = findIn(tradeDesk.todaysTradingScripts);
  const inTriple = findIn(tradeDesk.tripleLockTop5Breakouts);
  const inAccum = findIn(tradeDesk.accumToExplosiveBreakouts);
  const inReversal = findIn(tradeDesk.downtrendReversalBreakouts);
  const inPrecision = findIn(tradeDesk.precisionTop5Breakouts);
  const inDeployer = findIn(tradeDesk.smartDeployerBasket);
  const inPositional = findIn(tradeDesk.positionalTrendPicks);
  const inConcentrated = findIn(tradeDesk.concentratedVolumeBuys);

  const primary =
    inTriple ||
    inScripts ||
    inAccum ||
    inReversal ||
    inPrecision ||
    inDeployer ||
    inPositional ||
    inConcentrated;

  const algos = new Set<string>();
  if (inTriple) algos.add('Triple-Lock Win Maximizer');
  if (inAccum) algos.add('Accum → Explosive');
  if (inReversal) algos.add('Downtrend Reversal');
  if (inPrecision) algos.add('2–3% Precision Breakout');
  if (inDeployer) algos.add('Smart Capital Deployer');
  if (inPositional) algos.add('Positional Trend');
  if (inConcentrated) algos.add('Concentrated Volume');
  if (primary?.classicalVolumeBreakout?.triggered) {
    algos.add(primary.classicalVolumeBreakout.patternKind);
  }
  for (const sid of primary?.strategyMatches ?? []) {
    const meta = STRATEGY_SCANNER_META[sid as StrategyScannerId];
    if (meta?.shortLabel) algos.add(meta.shortLabel);
  }
  if ((primary?.floorSheetEdge?.nas ?? 0) >= 58) {
    algos.add('Floor Sheet Accumulation');
  }
  if (primary?.fundamental?.fundamentalStrong) {
    algos.add('Fundamentally Strong');
  }

  return {
    matchedAlgorithms: Array.from(algos),
    inTodaysTradingScripts: Boolean(inScripts),
    inTripleLock: Boolean(inTriple),
    inAccumExplosive: Boolean(inAccum),
    inDowntrendReversal: Boolean(inReversal),
    inPrecisionTop5: Boolean(inPrecision),
    inSmartDeployer: Boolean(inDeployer),
    setupLabel: primary?.setupLabel ?? null,
    methodLabel: primary?.methodLabel ?? null,
    confluenceScore: primary?.confluenceScore ?? null,
    confidencePct: primary?.confidencePct ?? null,
    positionalAlgoScore: primary?.positionalAlgoScore ?? null,
    expectedHoldingPeriod: primary?.expectedHoldingPeriod ?? null,
    floorSheetNas: primary?.floorSheetEdge?.nas ?? null,
    netTop5FlowCr: primary?.floorSheetEdge?.netTop5FlowCr ?? null,
    fundamentalVerdict: primary?.fundamental?.verdict ?? null,
    marginOfSafetyPct: primary?.fundamental?.marginOfSafetyPct ?? null,
    masterScore: primary?.fundamental?.masterScore ?? null,
    reasons: (primary?.reasons ?? []).slice(0, 5),
  };
}

export function analyzeSymbolPatternsFromRows(params: {
  symbol: string;
  companyName?: string;
  sector?: string;
  dailyRows: PriceRow[];
  asOfDate?: string;
  tradeDesk?: TradeDeskResponse | null;
  config?: Partial<AnalyzerConfig>;
}): PatternSymbolDetailResponse | null {
  const sym = params.symbol.trim().toUpperCase();
  const sorted = [...params.dailyRows]
    .filter((r) => r.close > 0 && r.open > 0 && r.high > 0 && r.low > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 5) return null;

  const filtered = params.asOfDate ? sorted.filter((r) => r.date <= params.asOfDate!) : sorted;
  if (filtered.length < 5) return null;

  const latest = filtered[filtered.length - 1];
  const cfg = mergeAnalyzerConfig(params.config);

  const bars1D = buildAnalyzerBars(filtered, '1D', cfg.atrPeriod);
  const bars1W = buildAnalyzerBars(filtered, '1W', cfg.atrPeriod);
  const bars1M = buildAnalyzerBars(filtered, '1M', cfg.atrPeriod);

  const tf1D = buildTimeframeSummary(sym, bars1D, '1D', cfg);
  const tf1W = buildTimeframeSummary(sym, bars1W, '1W', cfg);
  const tf1M = buildTimeframeSummary(sym, bars1M, '1M', cfg);
  const mtf = computeMtfConfluence(tf1M, tf1W, tf1D);
  const tradeDesk = buildTradeDeskOverlayForSymbol(sym, params.tradeDesk);

  const allPatterns = [...tf1D.patterns, ...tf1W.patterns, ...tf1M.patterns].sort((a, b) => {
    const bullA = a.direction === 'bullish' ? 1 : 0;
    const bullB = b.direction === 'bullish' ? 1 : 0;
    if (bullA !== bullB) return bullB - bullA;
    const stageWeight = (s: PatternStage) => (s === 'At Trigger / Coil' ? 3 : s === 'Confirmed Breakout' ? 2 : 1);
    return (
      b.confidenceScore + stageWeight(b.stage) * 4 -
      (a.confidenceScore + stageWeight(a.stage) * 4)
    );
  });

  const bestSuggestedSetup =
    allPatterns.find((p) => p.direction === 'bullish' && p.timeframe === mtf.recommendedTimeframe) ??
    allPatterns.find((p) => p.direction === 'bullish') ??
    allPatterns[0] ??
    null;

  const companyName = params.companyName || latest.name || sym;
  const sector = params.sector || getNepseSector(sym, companyName);
  const prevClose = latest.prev_close > 0 ? latest.prev_close : latest.open;
  const changePct =
    latest.diff_pct !== null && latest.diff_pct !== undefined
      ? round2(latest.diff_pct)
      : prevClose > 0
        ? round2(((latest.close - prevClose) / prevClose) * 100)
        : 0;

  return {
    symbol: sym,
    companyName,
    sector,
    asOfDate: latest.date,
    ltp: round2(latest.close),
    prevClose: round2(prevClose),
    changePct,
    turnoverCr: round2((latest.turnover || 0) / 1e7),
    barsByTimeframe: {
      '1D': bars1D.slice(-150),
      '1W': bars1W.slice(-120),
      '1M': bars1M.slice(-80),
    },
    timeframes: {
      '1D': tf1D,
      '1W': tf1W,
      '1M': tf1M,
    },
    mtf,
    tradeDesk,
    bestSuggestedSetup,
    allPatterns,
  };
}

export function scanUniverseChartPatterns(params: {
  store: MarketStore;
  timeframe?: PatternTimeframeFilter;
  patternFilter?: string;
  algorithmFilter?: string;
  directionFilter?: 'all' | 'bullish' | 'bearish';
  equityOnly?: boolean;
  limit?: number;
  tradeDesk?: TradeDeskResponse | null;
}): PatternScanResponse {
  const timeframe: PatternTimeframeFilter = params.timeframe ?? 'MTF';
  const equityOnly = params.equityOnly !== false;
  const limit = clamp(Math.round(params.limit ?? 160), 10, 300);

  const dates = params.store.getDates();
  const asOfDate = dates[dates.length - 1] ?? '';
  if (!asOfDate) {
    return {
      asOfDate: '',
      timeframe,
      scannedCount: 0,
      matchedCount: 0,
      availablePatterns: [],
      availableAlgorithms: [],
      marketGate: params.tradeDesk?.marketGate
        ? {
            gateStatus: params.tradeDesk.marketGate.gateStatus,
            gateSummary: params.tradeDesk.marketGate.gateSummary,
          }
        : null,
      suggestions: [],
      surprisePick: null,
    };
  }

  const dayRows = params.store.getDayPrices(asOfDate, equityOnly);
  // Prioritize liquid symbols + any symbol present in Trade Desk top lists, covering up to 280 active equities
  const tdPrioritySet = new Set<string>(
    (params.tradeDesk?.todaysTradingScripts ?? []).slice(0, 60).map((r) => r.symbol.toUpperCase())
  );
  const candidates = [...dayRows]
    .filter((r) => r.close > 0 && (r.turnover >= 100_000 || tdPrioritySet.has(r.symbol.toUpperCase())))
    .sort((a, b) => {
      const pa = tdPrioritySet.has(a.symbol.toUpperCase()) ? 1 : 0;
      const pb = tdPrioritySet.has(b.symbol.toUpperCase()) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return b.turnover - a.turnover;
    })
    .slice(0, 280);

  const suggestions: PatternUniverseSuggestion[] = [];
  const patternSet = new Set<ChartPatternKind>();
  const algoSet = new Set<string>();

  for (const row of candidates) {
    const history = params.store.getSymbolHistory(row.symbol, asOfDate);
    if (history.length < 10) continue;

    const detail = analyzeSymbolPatternsFromRows({
      symbol: row.symbol,
      companyName: row.name,
      dailyRows: history,
      asOfDate,
      tradeDesk: params.tradeDesk,
    });
    if (!detail) continue;

    const tfCandidates =
      timeframe === 'MTF'
        ? detail.allPatterns
        : detail.timeframes[timeframe].patterns;

    if (tfCandidates.length === 0) continue;

    for (const p of tfCandidates) {
      patternSet.add(p.pattern);
    }
    for (const a of detail.tradeDesk.matchedAlgorithms) {
      algoSet.add(a);
    }

    const picked =
      tfCandidates.find((p) => p.direction === 'bullish' && p.stage === 'At Trigger / Coil') ??
      tfCandidates.find((p) => p.direction === 'bullish' && p.stage === 'Confirmed Breakout') ??
      tfCandidates.find((p) => p.direction === 'bullish') ??
      tfCandidates[0];
    if (!picked) continue;

    if (params.directionFilter && params.directionFilter !== 'all' && picked.direction !== params.directionFilter) {
      continue;
    }
    if (params.patternFilter && params.patternFilter !== 'all' && !tfCandidates.some((p) => p.pattern === params.patternFilter)) {
      continue;
    }
    if (
      params.algorithmFilter &&
      params.algorithmFilter !== 'all' &&
      !detail.tradeDesk.matchedAlgorithms.includes(params.algorithmFilter)
    ) {
      continue;
    }

    const tdScore = detail.tradeDesk.confluenceScore ?? detail.tradeDesk.positionalAlgoScore ?? null;
    const stageBonus =
      picked.stage === 'At Trigger / Coil' ? 7 : picked.stage === 'Confirmed Breakout' ? 5.5 : 1.5;
    const algoBonus = clamp(detail.tradeDesk.matchedAlgorithms.length * 1.8, 0, 7.5);
    const rrBonus = clamp((picked.netRrT1 - 1.2) * 2.2, 0, 5.5);
    const tripleLockBonus = detail.tradeDesk.inTripleLock ? 3 : 0;
    const mtfCascadeBonus =
      detail.mtf.alignmentLabel === 'Full MTF Bullish Confluence' ? 2.5 : 0;

    const combinedRankScore = round2(
      clamp(
        picked.confidenceScore * 0.36 +
          detail.mtf.mtfScore * 0.24 +
          (tdScore ?? picked.confidenceScore * 0.72) * 0.24 +
          stageBonus +
          algoBonus +
          rrBonus +
          tripleLockBonus +
          mtfCascadeBonus,
        28,
        97.5
      )
    );

    const surprisePieces: string[] = [];
    if (detail.mtf.alignmentLabel === 'Full MTF Bullish Confluence') {
      surprisePieces.push('Full 1M/1W/1D alignment');
    } else if (detail.mtf.mtfScore >= 72) {
      surprisePieces.push(`${detail.mtf.alignmentLabel}`);
    }
    surprisePieces.push(`${picked.timeframe} ${picked.pattern} (${picked.stage})`);
    if (detail.tradeDesk.matchedAlgorithms.length > 0) {
      surprisePieces.push(`Trade Desk: ${detail.tradeDesk.matchedAlgorithms.slice(0, 2).join(' + ')}`);
    }
    surprisePieces.push(`1:${picked.netRrT1.toFixed(1)} Net R:R`);

    suggestions.push({
      symbol: detail.symbol,
      companyName: detail.companyName,
      sector: detail.sector,
      asOfDate: detail.asOfDate,
      ltp: detail.ltp,
      changePct: detail.changePct,
      turnoverCr: detail.turnoverCr,
      timeframeMatched: timeframe === 'MTF' ? picked.timeframe : timeframe,
      primaryPattern: picked.pattern,
      stage: picked.stage,
      direction: picked.direction,
      confidenceScore: picked.confidenceScore,
      mtfScore: detail.mtf.mtfScore,
      tradeDeskScore: tdScore,
      combinedRankScore,
      entryZoneLow: picked.geometry.entryZoneLow,
      entryZoneHigh: picked.geometry.entryZoneHigh,
      idealEntry: picked.geometry.idealEntry,
      stopLoss: picked.geometry.stopLoss,
      target1: picked.geometry.target1,
      target2: picked.geometry.target2,
      netRrT1: picked.netRrT1,
      netRrT2: picked.netRrT2,
      distToTriggerPct: picked.distToTriggerPct,
      monthlyBias: detail.mtf.monthlyBias,
      weeklyBias: detail.mtf.weeklyBias,
      dailyBias: detail.mtf.dailyBias,
      matchedAlgorithms: detail.tradeDesk.matchedAlgorithms,
      entrySummary: picked.entrySuggestion,
      surpriseReason: surprisePieces.join(' · '),
    });
  }

  suggestions.sort((a, b) => {
    const bullA = a.direction === 'bullish' ? 1 : 0;
    const bullB = b.direction === 'bullish' ? 1 : 0;
    if (bullA !== bullB) return bullB - bullA;
    return b.combinedRankScore - a.combinedRankScore || b.netRrT1 - a.netRrT1;
  });

  const limited = suggestions.slice(0, limit);
  const surprisePick = pickSurpriseSuggestion(limited, []);

  return {
    asOfDate,
    timeframe,
    scannedCount: candidates.length,
    matchedCount: suggestions.length,
    availablePatterns: Array.from(patternSet).sort(),
    availableAlgorithms: Array.from(algoSet).sort(),
    marketGate: params.tradeDesk?.marketGate
      ? {
          gateStatus: params.tradeDesk.marketGate.gateStatus,
          gateSummary: params.tradeDesk.marketGate.gateSummary,
        }
      : null,
    suggestions: limited,
    surprisePick,
  };
}

export function pickSurpriseSuggestion(
  suggestions: PatternUniverseSuggestion[],
  excludeSymbols: string[],
  seed = 0
): PatternUniverseSuggestion | null {
  const bullish = suggestions.filter((s) => s.direction === 'bullish');
  const pool = bullish.length > 0 ? bullish : suggestions;
  if (pool.length === 0) return null;

  const excl = new Set(excludeSymbols.map((s) => s.trim().toUpperCase()));
  const unseen = pool.filter((s) => !excl.has(s.symbol.toUpperCase()));
  const candidates = unseen.length > 0 ? unseen : pool;

  // Score asymmetric surprise quality: MTF + Algo confluence + R:R + coil proximity
  const scored = [...candidates]
    .map((item) => {
      const rrEdge = clamp(item.netRrT1 * 8, 0, 28);
      const algoEdge = clamp(item.matchedAlgorithms.length * 7, 0, 21);
      const mtfEdge = item.mtfScore * 0.35;
      const coilEdge = item.stage === 'At Trigger / Coil' ? 14 : item.stage === 'Confirmed Breakout' ? 10 : 3;
      const surpriseScore = item.combinedRankScore * 0.45 + rrEdge + algoEdge + mtfEdge + coilEdge;
      return { item, surpriseScore };
    })
    .sort((a, b) => b.surpriseScore - a.surpriseScore);

  const topSlice = scored.slice(0, Math.min(8, scored.length));
  const idx = Math.abs(Math.floor(seed)) % topSlice.length;
  return topSlice[idx]?.item ?? null;
}

export function getSurpriseSetupResponse(params: {
  store: MarketStore;
  timeframe?: PatternTimeframeFilter;
  excludeSymbols?: string[];
  seed?: number;
  equityOnly?: boolean;
  tradeDesk?: TradeDeskResponse | null;
}): PatternSurpriseResponse {
  const scan = scanUniverseChartPatterns({
    store: params.store,
    timeframe: params.timeframe ?? 'MTF',
    directionFilter: 'bullish',
    equityOnly: params.equityOnly,
    limit: 60,
    tradeDesk: params.tradeDesk,
  });

  const suggestion = pickSurpriseSuggestion(
    scan.suggestions,
    params.excludeSymbols ?? [],
    params.seed ?? 0
  );
  if (!suggestion) {
    return { asOfDate: scan.asOfDate, suggestion: null, detail: null };
  }

  const history = params.store.getSymbolHistory(suggestion.symbol, scan.asOfDate);
  const detail = analyzeSymbolPatternsFromRows({
    symbol: suggestion.symbol,
    companyName: suggestion.companyName,
    sector: suggestion.sector,
    dailyRows: history,
    asOfDate: scan.asOfDate,
    tradeDesk: params.tradeDesk,
  });

  return {
    asOfDate: scan.asOfDate,
    suggestion,
    detail,
  };
}

export function buildExecutionGateForDetail(params: {
  detail: PatternSymbolDetailResponse;
  tradeDesk?: TradeDeskResponse | null;
  symbolBacktest?: {
    strategyName: string;
    totalTrades: number;
    winRatePct: number;
    beatNepseWinRatePct: number;
    profitFactor: number | null;
    avgAlphaVsNepsePct: number;
  } | null;
}): PatternExecutionGate {
  const { detail, tradeDesk, symbolBacktest } = params;
  const best = detail.bestSuggestedSetup;
  const gateStatus = tradeDesk?.marketGate?.gateStatus;
  const { upperCircuit } = computeNepseCircuitLimits(detail.prevClose);
  const nearUpperCircuit = upperCircuit > 0 && detail.ltp >= upperCircuit * 0.985;
  const circuitPctUsed =
    detail.prevClose > 0 ? round2(((detail.ltp - detail.prevClose) / detail.prevClose) * 100) : detail.changePct;

  const checks: PatternExecutionGateCheck[] = [];

  // 1. Market Regime Gate
  if (gateStatus === 'RISK_ON_OPEN') {
    checks.push({
      id: 'market_gate',
      label: 'Market Regime',
      status: 'PASS',
      detail: 'RISK_ON_OPEN — breadth supports breakout continuation.',
    });
  } else if (gateStatus === 'DEFENSIVE_HALT') {
    checks.push({
      id: 'market_gate',
      label: 'Market Regime',
      status: 'FAIL',
      detail: tradeDesk?.marketGate?.gateSummary || 'DEFENSIVE_HALT — broad NEPSE pressure high; cut size or wait.',
    });
  } else {
    checks.push({
      id: 'market_gate',
      label: 'Market Regime',
      status: 'WARN',
      detail: tradeDesk?.marketGate?.gateSummary || 'Selective tape — prioritize A+ MTF & smart-money leaders only.',
    });
  }

  // 2. Net After-Cost R:R
  if (!best) {
    checks.push({
      id: 'net_rr',
      label: 'Net R:R Edge',
      status: 'WARN',
      detail: 'No confirmed pattern geometry yet — define clear support stop before entry.',
    });
  } else if (best.direction === 'bearish') {
    checks.push({
      id: 'net_rr',
      label: 'Net R:R Edge',
      status: 'FAIL',
      detail: `Primary structure is bearish (${best.pattern}) — avoid long breakout entries.`,
    });
  } else if (best.netRrT1 >= 1.6) {
    checks.push({
      id: 'net_rr',
      label: 'Net R:R Edge',
      status: 'PASS',
      detail: `1 : ${best.netRrT1.toFixed(2)} to T1 (1 : ${best.netRrT2.toFixed(2)} to T2) after NEPSE fees & CGT.`,
    });
  } else if (best.netRrT1 >= 1.2) {
    checks.push({
      id: 'net_rr',
      label: 'Net R:R Edge',
      status: 'WARN',
      detail: `Marginal 1 : ${best.netRrT1.toFixed(2)} after fees — wait for minor pullback to improve R:R.`,
    });
  } else {
    checks.push({
      id: 'net_rr',
      label: 'Net R:R Edge',
      status: 'FAIL',
      detail: `Sub-1.2 R:R (1 : ${best.netRrT1.toFixed(2)}) — unfavorable after NEPSE brokerage & CGT.`,
    });
  }

  // 3. Multi-Timeframe Alignment
  if (
    detail.mtf.mtfScore >= 65 &&
    (detail.mtf.monthlyBias === 'Bullish' || detail.mtf.weeklyBias === 'Bullish')
  ) {
    checks.push({
      id: 'mtf_alignment',
      label: 'MTF Trend Sync',
      status: 'PASS',
      detail: `${detail.mtf.alignmentLabel} (${detail.mtf.mtfScore.toFixed(0)}/100).`,
    });
  } else if (detail.mtf.monthlyBias === 'Bearish' && detail.mtf.weeklyBias === 'Bearish') {
    checks.push({
      id: 'mtf_alignment',
      label: 'MTF Trend Sync',
      status: 'FAIL',
      detail: 'Both Monthly & Weekly trends are Bearish — high bull-trap probability.',
    });
  } else {
    checks.push({
      id: 'mtf_alignment',
      label: 'MTF Trend Sync',
      status: 'WARN',
      detail: `${detail.mtf.alignmentLabel} (1M ${detail.mtf.monthlyBias} / 1W ${detail.mtf.weeklyBias} / 1D ${detail.mtf.dailyBias}).`,
    });
  }

  // 4. Circuit & Liquidity Safety
  if (nearUpperCircuit) {
    checks.push({
      id: 'circuit_liquidity',
      label: 'Circuit & Liquidity',
      status: 'FAIL',
      detail: `Near +10% upper circuit (${circuitPctUsed >= 0 ? '+' : ''}${circuitPctUsed.toFixed(1)}%, cap Rs ${upperCircuit.toFixed(1)}) — chasing lock-risk.`,
    });
  } else if (detail.turnoverCr < 0.15) {
    checks.push({
      id: 'circuit_liquidity',
      label: 'Circuit & Liquidity',
      status: 'FAIL',
      detail: `Thin session turnover Rs ${detail.turnoverCr.toFixed(2)} Cr (< 0.15 Cr floor) — wide slippage risk.`,
    });
  } else if (detail.turnoverCr < 0.45) {
    checks.push({
      id: 'circuit_liquidity',
      label: 'Circuit & Liquidity',
      status: 'WARN',
      detail: `Moderate turnover Rs ${detail.turnoverCr.toFixed(2)} Cr — cap single position size.`,
    });
  } else {
    checks.push({
      id: 'circuit_liquidity',
      label: 'Circuit & Liquidity',
      status: 'PASS',
      detail: `Liquid Rs ${detail.turnoverCr.toFixed(2)} Cr session & safe from circuit lock.`,
    });
  }

  // 5. Smart-Money Floor Sheet Flow
  const nas = detail.tradeDesk.floorSheetNas;
  const top5 = detail.tradeDesk.netTop5FlowCr;
  if ((nas !== null && nas >= 56) || (top5 !== null && top5 >= 0.05)) {
    checks.push({
      id: 'smart_money',
      label: 'Floor Sheet Flow',
      status: 'PASS',
      detail: `Accumulation bias (NAS ${nas !== null ? nas.toFixed(0) : '—'}, Top-5 ${top5 !== null ? `Rs ${top5.toFixed(2)} Cr` : 'positive'}).`,
    });
  } else if ((nas !== null && nas < 42) || (top5 !== null && top5 <= -0.15)) {
    checks.push({
      id: 'smart_money',
      label: 'Floor Sheet Flow',
      status: 'FAIL',
      detail: `Broker distribution detected (NAS ${nas !== null ? nas.toFixed(0) : '—'}, Top-5 ${top5 !== null ? `Rs ${top5.toFixed(2)} Cr` : 'negative'}).`,
    });
  } else {
    checks.push({
      id: 'smart_money',
      label: 'Floor Sheet Flow',
      status: 'WARN',
      detail:
        nas !== null
          ? `Neutral broker footprint (NAS ${nas.toFixed(0)}) — wait for volume surge confirmation.`
          : 'No active Floor Sheet accumulation edge logged in top window.',
    });
  }

  // 6. Historical Edge
  if (symbolBacktest && symbolBacktest.totalTrades >= 2) {
    if (symbolBacktest.winRatePct >= 50 || symbolBacktest.beatNepseWinRatePct >= 55) {
      checks.push({
        id: 'historical_edge',
        label: 'Historical Edge',
        status: 'PASS',
        detail: `${symbolBacktest.winRatePct.toFixed(0)}% WR · ${symbolBacktest.beatNepseWinRatePct.toFixed(0)}% Beat-NEPSE across ${symbolBacktest.totalTrades} triggers.`,
      });
    } else if (symbolBacktest.winRatePct < 35 && symbolBacktest.totalTrades >= 4) {
      checks.push({
        id: 'historical_edge',
        label: 'Historical Edge',
        status: 'FAIL',
        detail: `Weak ${symbolBacktest.winRatePct.toFixed(0)}% historical WR on ${symbolBacktest.totalTrades} triggers (${symbolBacktest.strategyName}).`,
      });
    } else {
      checks.push({
        id: 'historical_edge',
        label: 'Historical Edge',
        status: 'WARN',
        detail: `${symbolBacktest.winRatePct.toFixed(0)}% WR (${symbolBacktest.totalTrades} triggers) — wait for volume trigger.`,
      });
    }
  } else {
    checks.push({
      id: 'historical_edge',
      label: 'Historical Edge',
      status: 'WARN',
      detail: 'Few historical triggers in lookback window — treat with disciplined 1R stop.',
    });
  }

  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const passCount = checks.filter((c) => c.status === 'PASS').length;
  const circuitFail = checks.some((c) => c.id === 'circuit_liquidity' && c.status === 'FAIL');
  const rrFail = checks.some((c) => c.id === 'net_rr' && c.status === 'FAIL');

  let verdict: PatternExecutionGate['verdict'] = 'WAIT';
  if (
    circuitFail ||
    rrFail ||
    failCount >= 2 ||
    (gateStatus === 'DEFENSIVE_HALT' && detail.mtf.mtfScore < 68)
  ) {
    verdict = 'AVOID';
  } else if (failCount === 0 && passCount >= 3) {
    verdict = 'GO';
  }

  const summary =
    verdict === 'GO'
      ? `Cleared ${passCount}/6 pro execution gates with zero disqualifiers — execute sized plan.`
      : verdict === 'AVOID'
        ? `Blocked by ${failCount} critical risk filter${failCount === 1 ? '' : 's'} — preserve capital for cleaner setups.`
        : `Selective setup (${passCount} pass, ${failCount} fail) — wait for trigger confirmation or tighter R:R.`;

  return {
    verdict,
    summary,
    circuitPctUsed,
    nearUpperCircuit,
    historicalEdge: symbolBacktest
      ? {
          strategyName: symbolBacktest.strategyName,
          totalTrades: symbolBacktest.totalTrades,
          winRatePct: symbolBacktest.winRatePct,
          beatNepseWinRatePct: symbolBacktest.beatNepseWinRatePct,
          profitFactor: symbolBacktest.profitFactor,
          avgAlphaPct: symbolBacktest.avgAlphaVsNepsePct,
        }
      : null,
    checks,
  };
}
