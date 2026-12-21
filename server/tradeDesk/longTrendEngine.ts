import type { MasterScreenerResponse, MasterScreenerRow } from '../../src/types/fundamental.ts';
import type { PriceRow } from '../../src/types/market.ts';

export type LongTrendStage =
  | 'Stage 2A: Early Breakout'
  | 'Stage 2B: Trend Leader'
  | 'Stage 2C: Support Pullback'
  | 'Stage 1: Coiling Base'
  | 'Stage 2D: Extended (Wait)'
  | 'Stage 3: Topping'
  | 'Stage 4: Downtrend';

export type BullRunArchetype =
  | 'Momentum Ignition'
  | 'Fresh Pivot Breakout'
  | 'Steady Compounder'
  | 'Coiling Squeeze'
  | 'Pullback Bounce'
  | 'Extended Run'
  | 'Watch / Cooling';

export type BigMoveTier =
  | 'Prime 20–40%+ Setup'
  | '20%+ Trend Ride'
  | 'Launchpad Coil (20%+)'
  | 'Deep-Base Reversal'
  | 'Small Move (<20%)'
  | 'Extended / Avoid';

export interface MarginSignalInput {
  regime: string;
  opportunityScore: number;
  riskScore: number;
  isEligible: boolean;
  isActiveLatest: boolean;
  avgMarginPrice20d: number | null;
  estMarginCallPrice: number | null;
  estMarginPnl5dPct: number | null;
  leverageSurgeRatio: number | null;
  marginTurnoverSharePct: number | null;
  streakDays: number;
  businessDate: string | null;
}

export type MarketTrendRegime =
  | 'Confirmed Uptrend'
  | 'Selective Rotation'
  | 'Range / Chop'
  | 'Defensive / Downtrend';

export interface LongTrendSeriesPoint {
  date: string;
  close: number;
  ema20: number | null;
  sma50: number | null;
}

export interface LongTrendCandidate {
  symbol: string;
  companyName: string;
  sector: string;
  ltp: number;
  changePct: number;
  historyBars: number;
  stage: LongTrendStage;
  trendScore: number; // 0..100
  rsRank: number; // 1..99 percentile vs universe
  rsNewHigh: boolean;
  pillars: {
    structure: number; // /30
    relativeStrength: number; // /25
    volatilityAndVolume: number; // /20
    institutionalConfluence: number; // /15
    entryDiscipline: number; // /10
  };
  mas: {
    ema10: number | null;
    ema20: number | null;
    sma50: number | null;
    longMa: number | null;
    longMaLabel: string;
    sma50SlopePct: number | null; // 10-session % slope
    alignedCount: number; // 0..4 (Close>EMA20, EMA20>SMA50, SMA50>longMa, slope>0)
  };
  metrics: {
    return20dPct: number | null;
    return60dPct: number | null;
    excess20dPct: number | null;
    excess60dPct: number | null;
    adx14: number | null;
    plusDi14: number | null;
    minusDi14: number | null;
    vcpRatio: number | null; // ATR(10)/ATR(30), < 0.85 means tight coil
    upDownVolRatio20: number | null; // >1.25 = accumulation
    volumeRatio20: number | null; // today / 20D avg vol
    avgTurnover20Cr: number;
    pivot20High: number;
    pivot55High: number | null;
    distFromPivotPct: number; // + above pivot, - below pivot
    extensionEma20Pct: number | null;
    extensionSma50Pct: number | null;
    posRangePct: number; // 0..100 within available high/low (up to 120 bars)
  };
  tradePlan: {
    entryZoneLow: number;
    entryZoneHigh: number;
    initialStopLoss: number;
    stopRiskPct: number;
    chandelierStop: number; // HH22 - 3*ATR14 for riding long trends
    maExitRule: string;
    target2R: number;
    target3R: number;
    actionHint: 'Buy Zone' | 'Pullback Watch' | 'Base Watch' | 'Do Not Chase' | 'Avoid';
  };
  smartMoney: {
    brokerAvgNas: number | null;
    brokerVwap: number | null;
    confluenceLabel: string | null;
    mfFundsCount: number;
    mfMonthFavScore: number | null;
    mfAvgCostPrice: number | null;
    fundamentalsVerdict: string | null;
    roePct: number | null;
    pe: number | null;
  };
  flags: {
    lockInOverhang: boolean;
    accumulatedLoss: boolean;
    illiquid: boolean;
    extended: boolean;
  };
  reasons: string[];
  warnings: string[];
  sparkline: LongTrendSeriesPoint[];
  bullRun: {
    archetype: BullRunArchetype;
    bullRunScore: number;
    closeLocationPct: number;
    pocketPivot: boolean;
    nearUpperCircuit: boolean;
    rangeTightness10dPct: number | null;
    baseWeeksEst: number;
    momentumBurst5dPct: number | null;
    drawdownFromHighPct: number;
    reclaimedEma20: boolean;
    pyramidPlan: {
      starterEntry: number;
      addOn1Breakout: number;
      addOn2Pullback: number;
      swingExitRule: string;
      coreTrendExitRule: string;
    };
    marginOverlay: {
      available: boolean;
      regime: string | null;
      opportunityScore: number | null;
      riskScore: number | null;
      estMarginCallPrice: number | null;
      avgMarginPrice20d: number | null;
      confluenceNote: string | null;
      scoreDelta: number;
      crowdedWarning: boolean;
    };
  };
  swingOpportunity: {
    tier: BigMoveTier;
    bigMoveScore: number; // 0..100 composite for 20-40%+ trend rides
    adr14Pct: number; // average daily range % — measures realistic move velocity
    baseDepthPct: number; // depth of prior consolidation base (%)
    headroomToHighPct: number; // % distance to prior 120D high
    isBlueSky: boolean; // near/above period high with minimal overhead supply
    measuredTargetPrice: number; // base-height measured move price
    projectedUpsidePct: number; // objective % upside from LTP to measured target
    target20PctPrice: number;
    target30PctPrice: number;
    target40PctPrice: number;
    rrTo20Pct: number; // reward-to-risk ratio at +20% gain
    rrToMeasured: number; // reward-to-risk ratio at measured target
    estSessionsTo20Pct: number; // estimated sessions to hit +20% using ADR efficiency
    breakevenTriggerPrice: number; // +10% price to move stop to cost
    partialTrimPrice: number; // +20% price to lock 1/3 and trail rest
    holdRule: string; // anti-early-exit rule for riding +20-40%+
    components: {
      runway: number; // /28
      asymmetry: number; // /22
      velocity: number; // /18
      baseAndVolume: number; // /20
      trendFuel: number; // /12
    };
  };
}

export interface LongTrendReport {
  generatedAt: string;
  marketDate: string | null;
  totalSessionsAvailable: number;
  longMaWindowUsed: number;
  longMaLabel: string;
  horizonNote: string;
  marketLeverageRegime?: string | null;
  bullRunCounts: Record<BullRunArchetype, number>;
  bigMoveCounts: Record<BigMoveTier, number>;
  regime: {
    label: MarketTrendRegime;
    guidance: string;
    universeCount: number;
    pctAboveEma20: number;
    pctAboveSma50: number;
    pctNear20dHigh: number;
    medianReturn20dPct: number | null;
    medianReturn60dPct: number | null;
    stageCounts: Record<LongTrendStage, number>;
  };
  sectorLeaders: Array<{
    sector: string;
    count: number;
    avgTrendScore: number;
    stage2Count: number;
    avgReturn20dPct: number | null;
  }>;
  candidates: LongTrendCandidate[];
}

export interface SymbolBarLite {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
}

const NON_EQUITY_RE = /\d|^[A-Z]{2,}D\d|MF$|PO$/i;

function round(val: number | null | undefined, digits = 2): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function median(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

function computeEmaSeries(closes: number[], period: number): Array<number | null> {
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

function computeSmaSeries(closes: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period) return out;
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= period) sum -= closes[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeAtrSeries(bars: SymbolBarLite[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length < period + 1) return out;
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      b.high - b.low,
      Math.abs(b.high - prevClose),
      Math.abs(b.low - prevClose)
    );
    trs.push(tr);
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) sum += trs[i];
  let atr = sum / period;
  out[period] = atr;
  for (let i = period + 1; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}

function computeAdx14(bars: SymbolBarLite[]): {
  adx: number | null;
  plusDi: number | null;
  minusDi: number | null;
} {
  const period = 14;
  if (bars.length < period * 2 + 2) {
    return { adx: null, plusDi: null, minusDi: null };
  }
  const trArr: number[] = [0];
  const plusDmArr: number[] = [0];
  const minusDmArr: number[] = [0];

  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prev = bars[i - 1];
    const upMove = curr.high - prev.high;
    const downMove = prev.low - curr.low;
    plusDmArr.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDmArr.push(downMove > upMove && downMove > 0 ? downMove : 0);
    trArr.push(
      Math.max(
        curr.high - curr.low,
        Math.abs(curr.high - prev.close),
        Math.abs(curr.low - prev.close)
      )
    );
  }

  let trSmooth = 0;
  let plusSmooth = 0;
  let minusSmooth = 0;
  for (let i = 1; i <= period; i++) {
    trSmooth += trArr[i];
    plusSmooth += plusDmArr[i];
    minusSmooth += minusDmArr[i];
  }

  const dxValues: number[] = [];
  let lastPlusDi = 0;
  let lastMinusDi = 0;

  for (let i = period + 1; i < bars.length; i++) {
    trSmooth = trSmooth - trSmooth / period + trArr[i];
    plusSmooth = plusSmooth - plusSmooth / period + plusDmArr[i];
    minusSmooth = minusSmooth - minusSmooth / period + minusDmArr[i];

    const plusDi = trSmooth > 0 ? (plusSmooth / trSmooth) * 100 : 0;
    const minusDi = trSmooth > 0 ? (minusSmooth / trSmooth) * 100 : 0;
    lastPlusDi = plusDi;
    lastMinusDi = minusDi;
    const denom = plusDi + minusDi;
    const dx = denom > 0 ? (Math.abs(plusDi - minusDi) / denom) * 100 : 0;
    dxValues.push(dx);
  }

  if (dxValues.length < period) {
    return { adx: null, plusDi: round(lastPlusDi, 1), minusDi: round(lastMinusDi, 1) };
  }

  let adx = dxValues.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxValues.length; i++) {
    adx = (adx * (period - 1) + dxValues[i]) / period;
  }

  return {
    adx: round(adx, 1),
    plusDi: round(lastPlusDi, 1),
    minusDi: round(lastMinusDi, 1),
  };
}

function isEquitySymbol(sym: string): boolean {
  const s = sym.trim().toUpperCase();
  if (!s || s.length < 2 || s.length > 10) return false;
  if (NON_EQUITY_RE.test(s)) return false;
  return true;
}

export function buildLongTrendReportFromBars(params: {
  barsBySymbol: Map<string, SymbolBarLite[]>;
  companyMeta?: Map<string, { companyName: string; sector: string }>;
  screener?: MasterScreenerResponse | null;
  marginMetricsBySymbol?: Map<string, MarginSignalInput>;
  marketLeverageRegime?: string | null;
  marketDate: string | null;
  totalSessionsAvailable: number;
}): LongTrendReport {
  const {
    barsBySymbol,
    companyMeta,
    screener,
    marginMetricsBySymbol,
    marketLeverageRegime = null,
    marketDate,
    totalSessionsAvailable,
  } = params;

  const longMaWindow =
    totalSessionsAvailable >= 200
      ? 200
      : totalSessionsAvailable >= 150
        ? 150
        : totalSessionsAvailable >= 95
          ? 90
          : 60;
  const longMaLabel = `SMA${longMaWindow}`;
  const horizonNote =
    totalSessionsAvailable >= 200
      ? `Full Weinstein/Minervini alignment using ${longMaLabel} (${totalSessionsAvailable} sessions).`
      : `Adaptive horizon using ${longMaLabel} because ${totalSessionsAvailable} EOD sessions are archived so far (auto-upgrades to SMA150/SMA200 as history grows).`;

  const screenerMap = new Map<string, MasterScreenerRow>();
  if (screener?.rows) {
    for (const r of screener.rows) screenerMap.set(r.symbol.toUpperCase(), r);
  }

  // First pass: compute raw per-symbol indicators & returns for RS percentile ranking
  interface PreEval {
    symbol: string;
    bars: SymbolBarLite[];
    closes: number[];
    ema10: number | null;
    ema20: Array<number | null>;
    sma50: Array<number | null>;
    longMaSeries: Array<number | null>;
    atr10: number | null;
    atr14: number | null;
    atr30: number | null;
    adx: { adx: number | null; plusDi: number | null; minusDi: number | null };
    ltp: number;
    changePct: number;
    ret20: number | null;
    ret60: number | null;
    rsScoreRaw: number;
    rsSeriesNewHigh: boolean;
    pivot20High: number;
    pivot55High: number | null;
    avgVol20: number;
    avgTurnover20Cr: number;
    upDownVolRatio20: number | null;
    vcpRatio: number | null;
    posRangePct: number;
    aboveEma20: boolean;
    aboveSma50: boolean;
    near20High: boolean;
  }

  const preList: PreEval[] = [];
  const allRet20: number[] = [];
  const allRet60: number[] = [];

  for (const [rawSym, rawBars] of barsBySymbol.entries()) {
    const symbol = rawSym.toUpperCase();
    if (!isEquitySymbol(symbol)) continue;
    if (rawBars.length < 35) continue;

    // Ensure chronological order
    const bars = rawBars;
    const n = bars.length;
    const last = bars[n - 1];
    const prev = bars[n - 2];
    if (!(last.close > 0)) continue;

    const closes = bars.map((b) => b.close);
    const ema10Arr = computeEmaSeries(closes, 10);
    const ema20Arr = computeEmaSeries(closes, 20);
    const sma50Arr = computeSmaSeries(closes, 50);
    const longMaArr = computeSmaSeries(closes, Math.min(longMaWindow, Math.max(40, n - 1)));
    const atr10Arr = computeAtrSeries(bars, 10);
    const atr14Arr = computeAtrSeries(bars, 14);
    const atr30Arr = computeAtrSeries(bars, 30);
    const adx = computeAdx14(bars);

    const ltp = last.close;
    const changePct = prev.close > 0 ? ((ltp - prev.close) / prev.close) * 100 : 0;
    const ret20 = n > 20 && bars[n - 21].close > 0 ? ((ltp - bars[n - 21].close) / bars[n - 21].close) * 100 : null;
    const lookback60 = Math.min(60, n - 1);
    const ret60 = bars[n - 1 - lookback60].close > 0
      ? ((ltp - bars[n - 1 - lookback60].close) / bars[n - 1 - lookback60].close) * 100
      : null;

    if (ret20 !== null) allRet20.push(ret20);
    if (ret60 !== null) allRet60.push(ret60);

    // Weighted RS composite (40% 20D + 60% 60D)
    const rsScoreRaw = (ret20 ?? 0) * 0.4 + (ret60 ?? ret20 ?? 0) * 0.6;

    // Prior 20D & 55D resistance pivots (excluding latest bar so breakout detection is causal!)
    const prior20 = bars.slice(Math.max(0, n - 21), n - 1);
    const pivot20High = prior20.length > 0 ? Math.max(...prior20.map((b) => b.high || b.close)) : ltp;
    const prior55 = n >= 56 ? bars.slice(n - 56, n - 1) : bars.slice(0, n - 1);
    const pivot55High = prior55.length >= 30 ? Math.max(...prior55.map((b) => b.high || b.close)) : null;

    // 20D volume & turnover averages (prior 20 sessions)
    const volWindow = bars.slice(Math.max(0, n - 21), n - 1);
    const avgVol20 =
      volWindow.length > 0 ? volWindow.reduce((a, b) => a + b.volume, 0) / volWindow.length : 0;
    const recent20 = bars.slice(Math.max(0, n - 20));
    const avgTurnover20Cr =
      recent20.length > 0
        ? recent20.reduce((a, b) => a + (b.turnover || b.close * b.volume), 0) / recent20.length / 1e7
        : 0;

    // Up/Down volume ratio over last 20 sessions
    let upVol = 0;
    let downVol = 0;
    for (let i = Math.max(1, n - 20); i < n; i++) {
      if (bars[i].close >= bars[i - 1].close) upVol += bars[i].volume;
      else downVol += bars[i].volume;
    }
    const upDownVolRatio20 = downVol > 0 ? upVol / downVol : upVol > 0 ? 3.0 : null;

    const atr10 = atr10Arr[n - 1];
    const atr14 = atr14Arr[n - 1];
    const atr30 = atr30Arr[n - 1];
    const vcpRatio = atr10 !== null && atr30 !== null && atr30 > 0 ? atr10 / atr30 : null;

    const rangeBars = bars.slice(Math.max(0, n - 120));
    const hiAll = Math.max(...rangeBars.map((b) => b.high || b.close));
    const loAll = Math.min(...rangeBars.map((b) => b.low || b.close));
    const posRangePct = hiAll > loAll ? ((ltp - loAll) / (hiAll - loAll)) * 100 : 50;

    const lastEma20 = ema20Arr[n - 1];
    const lastSma50 = sma50Arr[n - 1];

    preList.push({
      symbol,
      bars,
      closes,
      ema10: ema10Arr[n - 1],
      ema20: ema20Arr,
      sma50: sma50Arr,
      longMaSeries: longMaArr,
      atr10,
      atr14,
      atr30,
      adx,
      ltp,
      changePct,
      ret20,
      ret60,
      rsScoreRaw,
      rsSeriesNewHigh: false,
      pivot20High,
      pivot55High,
      avgVol20,
      avgTurnover20Cr,
      upDownVolRatio20,
      vcpRatio,
      posRangePct,
      aboveEma20: lastEma20 !== null && ltp > lastEma20,
      aboveSma50: lastSma50 !== null && ltp > lastSma50,
      near20High: ltp >= pivot20High * 0.96,
    });
  }

  // Build equal-weight market curve across dates present in preList to detect true RS Line new highs
  const dateReturnsSum = new Map<string, { sum: number; count: number }>();
  for (const p of preList) {
    for (let i = 1; i < p.bars.length; i++) {
      const prevClose = p.bars[i - 1].close;
      if (!(prevClose > 0)) continue;
      const r = (p.bars[i].close - prevClose) / prevClose;
      const clampedR = clamp(r, -0.15, 0.15);
      const entry = dateReturnsSum.get(p.bars[i].date) ?? { sum: 0, count: 0 };
      entry.sum += clampedR;
      entry.count += 1;
      dateReturnsSum.set(p.bars[i].date, entry);
    }
  }
  const sortedDates = [...dateReturnsSum.keys()].sort();
  const eqIndexByDate = new Map<string, number>();
  let idxLevel = 100;
  for (const d of sortedDates) {
    const e = dateReturnsSum.get(d)!;
    idxLevel = idxLevel * (1 + (e.count > 0 ? e.sum / e.count : 0));
    eqIndexByDate.set(d, idxLevel);
  }

  for (const p of preList) {
    const tail = p.bars.slice(Math.max(0, p.bars.length - 40));
    if (tail.length >= 20) {
      const rsRatios = tail
        .map((b) => {
          const m = eqIndexByDate.get(b.date);
          return m && m > 0 ? b.close / m : null;
        })
        .filter((v): v is number => v !== null);
      if (rsRatios.length >= 20) {
        const latestRs = rsRatios[rsRatios.length - 1];
        const prevMaxRs = Math.max(...rsRatios.slice(0, -1));
        p.rsSeriesNewHigh = latestRs >= prevMaxRs * 0.995;
      }
    }
  }

  const medRet20 = median(allRet20);
  const medRet60 = median(allRet60);

  // RS Percentile Rank (1..99)
  const sortedRs = [...preList].sort((a, b) => a.rsScoreRaw - b.rsScoreRaw);
  const rsRankMap = new Map<string, number>();
  const denom = Math.max(1, sortedRs.length - 1);
  sortedRs.forEach((p, idx) => {
    rsRankMap.set(p.symbol, Math.max(1, Math.min(99, Math.round((idx / denom) * 98) + 1)));
  });

  // Market breadth & regime
  const universeCount = preList.length;
  const pctAboveEma20 =
    universeCount > 0 ? (preList.filter((p) => p.aboveEma20).length / universeCount) * 100 : 0;
  const pctAboveSma50 =
    universeCount > 0 ? (preList.filter((p) => p.aboveSma50).length / universeCount) * 100 : 0;
  const pctNear20dHigh =
    universeCount > 0 ? (preList.filter((p) => p.near20High).length / universeCount) * 100 : 0;

  let regimeLabel: MarketTrendRegime = 'Range / Chop';
  let regimeGuidance = 'Mixed breadth. Take only top RS Stage 2A/2C setups with half size and tight stops.';
  if (pctAboveSma50 >= 55 && pctAboveEma20 >= 55 && (medRet20 ?? 0) > 1.5) {
    regimeLabel = 'Confirmed Uptrend';
    regimeGuidance = 'Broad trend participation. Favor Stage 2A breakouts and 2C pullbacks; ride leaders using Chandelier / SMA50 trails.';
  } else if (pctAboveSma50 >= 38 && (pctAboveEma20 >= 40 || pctNear20dHigh >= 18)) {
    regimeLabel = 'Selective Rotation';
    regimeGuidance = 'Only leading sectors are trending. Focus on RS ≥ 75 names with Broker/MF confluence and avoid lagging sectors.';
  } else if (pctAboveSma50 < 28 && pctAboveEma20 < 30 && (medRet20 ?? 0) < -1.5) {
    regimeLabel = 'Defensive / Downtrend';
    regimeGuidance = 'Primary market trend is weak. Protect capital, tighten trailing stops, and keep Stage 1 coiling bases on watch only.';
  }

  const stageCounts: Record<LongTrendStage, number> = {
    'Stage 2A: Early Breakout': 0,
    'Stage 2B: Trend Leader': 0,
    'Stage 2C: Support Pullback': 0,
    'Stage 1: Coiling Base': 0,
    'Stage 2D: Extended (Wait)': 0,
    'Stage 3: Topping': 0,
    'Stage 4: Downtrend': 0,
  };

  const bullRunCounts: Record<BullRunArchetype, number> = {
    'Momentum Ignition': 0,
    'Fresh Pivot Breakout': 0,
    'Steady Compounder': 0,
    'Coiling Squeeze': 0,
    'Pullback Bounce': 0,
    'Extended Run': 0,
    'Watch / Cooling': 0,
  };

  const bigMoveCounts: Record<BigMoveTier, number> = {
    'Prime 20–40%+ Setup': 0,
    '20%+ Trend Ride': 0,
    'Launchpad Coil (20%+)': 0,
    'Deep-Base Reversal': 0,
    'Small Move (<20%)': 0,
    'Extended / Avoid': 0,
  };

  const candidates: LongTrendCandidate[] = [];

  for (const p of preList) {
    const n = p.bars.length;
    const ema20 = p.ema20[n - 1];
    const sma50 = p.sma50[n - 1];
    const longMa = p.longMaSeries[n - 1];
    const prevSma50 = n > 10 ? p.sma50[n - 11] : null;
    const sma50SlopePct =
      sma50 !== null && prevSma50 !== null && prevSma50 > 0
        ? ((sma50 - prevSma50) / prevSma50) * 100
        : null;

    const extEma20 = ema20 && ema20 > 0 ? ((p.ltp - ema20) / ema20) * 100 : null;
    const extSma50 = sma50 && sma50 > 0 ? ((p.ltp - sma50) / sma50) * 100 : null;
    const distFromPivot = p.pivot20High > 0 ? ((p.ltp - p.pivot20High) / p.pivot20High) * 100 : 0;
    const lastVol = p.bars[n - 1].volume;
    const volRatio20 = p.avgVol20 > 0 ? lastVol / p.avgVol20 : null;
    const rsRank = rsRankMap.get(p.symbol) ?? 50;

    const alignedChecks = [
      ema20 !== null && p.ltp > ema20,
      ema20 !== null && sma50 !== null && ema20 > sma50,
      sma50 !== null && longMa !== null && sma50 >= longMa,
      sma50SlopePct !== null && sma50SlopePct > 0.25,
    ];
    const alignedCount = alignedChecks.filter(Boolean).length;

    const scr = screenerMap.get(p.symbol);
    const meta = companyMeta?.get(p.symbol);
    const companyName = scr?.companyName || meta?.companyName || p.symbol;
    const sector = scr?.sector || meta?.sector || 'Unknown';
    const mf = scr?.mutualFund ?? null;

    const lockInOverhang = Boolean(scr?.fundamentals?.lockInOverhangFlag);
    const accumulatedLoss = Boolean(scr?.fundamentals?.accumulatedLossFlag);
    const illiquid = p.avgTurnover20Cr < 0.15; // < Rs 15L avg daily turnover
    const extended = (extEma20 !== null && extEma20 > 16) || (extSma50 !== null && extSma50 > 28);

    // Determine Weinstein Stage
    let stage: LongTrendStage;
    const brokePivotRecently =
      distFromPivot >= -1.5 && distFromPivot <= 8.5 && (volRatio20 === null || volRatio20 >= 1.15);
    const nearSupportPullback =
      sma50 !== null &&
      p.ltp >= sma50 * 0.97 &&
      extEma20 !== null &&
      extEma20 >= -5 &&
      extEma20 <= 3.5 &&
      (sma50SlopePct ?? 0) > 0 &&
      (p.upDownVolRatio20 ?? 1) >= 1.05;

    if (extended && alignedCount >= 2) {
      stage = 'Stage 2D: Extended (Wait)';
    } else if (
      alignedCount >= 2 &&
      p.ltp >= p.pivot20High * 0.985 &&
      brokePivotRecently &&
      (sma50SlopePct === null || sma50SlopePct > -0.3)
    ) {
      stage = 'Stage 2A: Early Breakout';
    } else if (alignedCount >= 3 && nearSupportPullback && rsRank >= 55) {
      stage = 'Stage 2C: Support Pullback';
    } else if (alignedCount >= 3 && p.ltp > (ema20 ?? 0) && rsRank >= 50) {
      stage = 'Stage 2B: Trend Leader';
    } else if (
      longMa !== null &&
      sma50 !== null &&
      p.ltp < sma50 &&
      sma50 < longMa &&
      (sma50SlopePct ?? 0) < -0.5
    ) {
      stage = 'Stage 4: Downtrend';
    } else if (
      sma50 !== null &&
      p.ltp < (ema20 ?? p.ltp) &&
      (sma50SlopePct ?? 0) <= 0.4 &&
      p.posRangePct >= 60
    ) {
      stage = 'Stage 3: Topping';
    } else if (
      p.vcpRatio !== null &&
      p.vcpRatio <= 0.92 &&
      Math.abs(extSma50 ?? 99) <= 8 &&
      p.posRangePct >= 25
    ) {
      stage = 'Stage 1: Coiling Base';
    } else if (alignedCount >= 2 && (extSma50 ?? 0) > 0) {
      stage = 'Stage 2B: Trend Leader';
    } else {
      stage = 'Stage 4: Downtrend';
    }
    stageCounts[stage] += 1;

    // 5-Pillar Quantitative Score (0..100)
    // 1. Structure (0..30)
    let structure = alignedCount * 5.5;
    if (sma50SlopePct !== null && sma50SlopePct > 1.5) structure += 4;
    else if (sma50SlopePct !== null && sma50SlopePct > 0.3) structure += 2;
    if (p.adx.adx !== null && p.adx.adx >= 25 && (p.adx.plusDi ?? 0) > (p.adx.minusDi ?? 0)) {
      structure += 4;
    } else if (p.adx.adx !== null && p.adx.adx >= 18 && (p.adx.plusDi ?? 0) > (p.adx.minusDi ?? 0)) {
      structure += 2;
    }
    structure = clamp(Math.round(structure), 0, 30);

    // 2. Relative Strength (0..25)
    let relativeStrength = (rsRank / 99) * 20;
    if (p.rsSeriesNewHigh) relativeStrength += 5;
    relativeStrength = clamp(Math.round(relativeStrength), 0, 25);

    // 3. Volatility Contraction & Volume Quality (0..20)
    let volatilityAndVolume = 0;
    if (p.vcpRatio !== null) {
      if (p.vcpRatio <= 0.72) volatilityAndVolume += 8;
      else if (p.vcpRatio <= 0.88) volatilityAndVolume += 5;
      else if (p.vcpRatio <= 1.05) volatilityAndVolume += 2;
    } else {
      volatilityAndVolume += 3;
    }
    if (p.upDownVolRatio20 !== null) {
      if (p.upDownVolRatio20 >= 1.5) volatilityAndVolume += 7;
      else if (p.upDownVolRatio20 >= 1.2) volatilityAndVolume += 5;
      else if (p.upDownVolRatio20 >= 1.0) volatilityAndVolume += 2;
    }
    if (volRatio20 !== null && p.changePct > 0 && volRatio20 >= 1.35) {
      volatilityAndVolume += 5;
    } else if (p.ltp >= p.pivot20High * 0.99) {
      volatilityAndVolume += 3;
    }
    volatilityAndVolume = clamp(Math.round(volatilityAndVolume), 0, 20);

    // 4. Institutional / Smart-Money Confluence (0..15)
    let institutionalConfluence = 5; // neutral baseline if MF/floor-sheet missing
    if (mf) {
      if (mf.brokerAvgNas !== null) {
        if (mf.brokerAvgNas >= 25) institutionalConfluence += 4;
        else if (mf.brokerAvgNas >= 10) institutionalConfluence += 2;
        else if (mf.brokerAvgNas <= -15) institutionalConfluence -= 3;
      }
      if (mf.confluenceLabel?.includes('Align') || mf.confluenceLabel?.includes('Confirm')) {
        institutionalConfluence += 3;
      } else if (mf.confluenceLabel?.includes('Divergence')) {
        institutionalConfluence -= 3;
      }
      if (mf.monthFavScore !== null && mf.monthFavScore >= 60) institutionalConfluence += 2;
      if (mf.fundsHoldingCount >= 5) institutionalConfluence += 1;
    }
    if (
      scr?.fundamentals?.verdict === 'STRONG BUY' ||
      scr?.fundamentals?.verdict === 'BUY' ||
      scr?.fundamentals?.verdict === 'ACCUMULATE'
    ) {
      institutionalConfluence += 2;
    }
    if (lockInOverhang) institutionalConfluence -= 4;
    if (accumulatedLoss) institutionalConfluence -= 3;
    if (illiquid) institutionalConfluence -= 4;
    institutionalConfluence = clamp(Math.round(institutionalConfluence), 0, 15);

    // 5. Entry Discipline (0..10)
    let entryDiscipline = 4;
    if (stage === 'Stage 2A: Early Breakout' || stage === 'Stage 2C: Support Pullback') {
      entryDiscipline = 10;
    } else if (stage === 'Stage 1: Coiling Base') {
      entryDiscipline = 7;
    } else if (stage === 'Stage 2B: Trend Leader') {
      entryDiscipline = extEma20 !== null && extEma20 <= 8 ? 8 : 5;
    } else if (stage === 'Stage 2D: Extended (Wait)') {
      entryDiscipline = 1;
    } else if (stage === 'Stage 3: Topping' || stage === 'Stage 4: Downtrend') {
      entryDiscipline = 0;
    }

    const trendScore = clamp(
      structure + relativeStrength + volatilityAndVolume + institutionalConfluence + entryDiscipline,
      0,
      100
    );

    // Trade Plan & Chandelier Trailing Exit (ADR-aware stop buffer prevents fake 4% stops on volatile names)
    const atr = p.atr14 ?? p.ltp * 0.03;
    const adrWindow = p.bars.slice(Math.max(0, n - 14));
    const adr14PctRaw =
      adrWindow.length > 0
        ? adrWindow.reduce((sum, b) => {
            const hi = Math.max(b.high || b.close, b.close);
            const lo = Math.min(b.low || b.close, b.close);
            return sum + (b.close > 0 ? ((hi - lo) / b.close) * 100 : 0);
          }, 0) / adrWindow.length
        : 2.5;
    const minStopBufferPct = clamp(adr14PctRaw * 1.2, 4.0, 7.0);
    const recent15Low = Math.min(...p.bars.slice(Math.max(0, n - 15)).map((b) => b.low || b.close));
    const recent22High = Math.max(...p.bars.slice(Math.max(0, n - 22)).map((b) => b.high || b.close));
    const structuralStop = Math.max(recent15Low * 0.99, p.ltp - atr * 2.2);
    const maxAllowedStop = p.ltp * 0.91; // cap initial stop risk at ~9% for disciplined trend entries
    const adrSafeStopCeiling = p.ltp * (1 - minStopBufferPct / 100);
    const initialStopLoss = Number(clamp(Math.min(structuralStop, adrSafeStopCeiling), maxAllowedStop, p.ltp * 0.96).toFixed(1));
    const riskPerShare = Math.max(1, p.ltp - initialStopLoss);
    const stopRiskPct = Number(((riskPerShare / p.ltp) * 100).toFixed(1));
    const chandelierStop = Number(Math.max(initialStopLoss * 0.96, recent22High - atr * 3).toFixed(1));

    const entryZoneLow =
      stage === 'Stage 2C: Support Pullback' && ema20
        ? Number((Math.min(p.ltp, ema20) * 0.985).toFixed(1))
        : Number((p.ltp * 0.98).toFixed(1));
    const entryZoneHigh =
      stage === 'Stage 2D: Extended (Wait)' && ema20
        ? Number((ema20 * 1.04).toFixed(1))
        : Number((p.ltp * 1.02).toFixed(1));

    let actionHint: LongTrendCandidate['tradePlan']['actionHint'] = 'Avoid';
    if (stage === 'Stage 2A: Early Breakout' || stage === 'Stage 2C: Support Pullback') {
      actionHint = illiquid ? 'Base Watch' : 'Buy Zone';
    } else if (stage === 'Stage 2B: Trend Leader') {
      actionHint = (extEma20 ?? 0) <= 6 ? 'Buy Zone' : 'Pullback Watch';
    } else if (stage === 'Stage 1: Coiling Base') {
      actionHint = 'Base Watch';
    } else if (stage === 'Stage 2D: Extended (Wait)') {
      actionHint = 'Do Not Chase';
    }

    const reasons: string[] = [];
    if (alignedCount === 4) reasons.push(`Full MA alignment: Close > EMA20 > SMA50 > ${longMaLabel} (rising slope)`);
    else if (alignedCount >= 3) reasons.push(`${alignedCount}/4 trend MAs stacked constructively`);
    if (p.rsSeriesNewHigh) reasons.push(`RS Line at 40-session high (RS Rank ${rsRank}/99)`);
    else if (rsRank >= 75) reasons.push(`Top-quartile Relative Strength (${rsRank}/99)`);
    if (p.vcpRatio !== null && p.vcpRatio <= 0.85) {
      reasons.push(`Volatility coil (VCP ${p.vcpRatio.toFixed(2)}x) — tight supply before expansion`);
    }
    if (p.upDownVolRatio20 !== null && p.upDownVolRatio20 >= 1.3) {
      reasons.push(`Up/Down volume ratio ${p.upDownVolRatio20.toFixed(2)}x shows accumulation`);
    }
    if (p.adx.adx !== null && p.adx.adx >= 22 && (p.adx.plusDi ?? 0) > (p.adx.minusDi ?? 0)) {
      reasons.push(`Strong directional trend (ADX ${p.adx.adx}, +DI > -DI)`);
    }
    if (mf?.brokerAvgNas !== null && mf?.brokerAvgNas !== undefined && mf.brokerAvgNas >= 15) {
      reasons.push(`Broker accumulation confirming trend (NAS ${mf.brokerAvgNas.toFixed(1)})`);
    }
    if (stage === 'Stage 2A: Early Breakout') {
      reasons.push(`Fresh breakout within ${Math.max(0, distFromPivot).toFixed(1)}% of 20D pivot (Rs ${p.pivot20High.toFixed(1)})`);
    } else if (stage === 'Stage 2C: Support Pullback') {
      reasons.push(`Healthy pullback into rising EMA20/SMA50 support zone`);
    }

    const warnings: string[] = [];
    if (extended) {
      warnings.push(`Extended +${extEma20?.toFixed(1)}% above EMA20 — wait for pullback rather than chasing`);
    }
    if (lockInOverhang) warnings.push('Promoter lock-in overhang risk active — watch supply unlocks');
    if (accumulatedLoss) warnings.push('Accumulated loss on balance sheet — treat as technical trade only');
    if (illiquid) warnings.push(`Low liquidity (avg Rs ${p.avgTurnover20Cr.toFixed(2)} Cr/day) — higher slippage risk`);
    if (mf?.confluenceLabel?.includes('Divergence')) {
      warnings.push(`Institutional divergence: ${mf.confluenceLabel}`);
    }

    // ─── Bull-Run Archetype, Pocket Pivot, Pyramiding & Margin Confluence ───
    const lastBar = p.bars[n - 1];
    const barHigh = Math.max(lastBar.high || lastBar.close, lastBar.close);
    const barLow = Math.min(lastBar.low || lastBar.close, lastBar.close);
    const closeLocationPct =
      barHigh > barLow
        ? clamp(((lastBar.close - barLow) / (barHigh - barLow)) * 100, 0, 100)
        : p.changePct >= 0
          ? 100
          : 0;

    // Pocket Pivot: up-day volume exceeds highest down-day volume in prior 10 sessions
    let maxDownVol10 = 0;
    for (let i = Math.max(1, n - 11); i < n - 1; i++) {
      if (p.bars[i].close < p.bars[i - 1].close) {
        if (p.bars[i].volume > maxDownVol10) maxDownVol10 = p.bars[i].volume;
      }
    }
    const pocketPivot = p.changePct > 0 && lastVol > 0 && maxDownVol10 > 0 && lastVol > maxDownVol10;
    const nearUpperCircuit = p.changePct >= 7.5 && closeLocationPct >= 80;

    // 10-session range tightness (VCP base compression)
    const last10Bars = p.bars.slice(Math.max(0, n - 10));
    const hi10 = Math.max(...last10Bars.map((b) => b.high || b.close));
    const lo10 = Math.min(...last10Bars.map((b) => b.low || b.close));
    const rangeTightness10dPct = lo10 > 0 ? ((hi10 - lo10) / lo10) * 100 : null;

    // Estimate base duration (trading weeks within 14% of recent 10D midpoint)
    let baseBars = 0;
    const midRef = (hi10 + lo10) / 2;
    for (let i = n - 1; i >= 0; i--) {
      const c = p.bars[i].close;
      if (midRef > 0 && Math.abs(c - midRef) / midRef <= 0.085) baseBars++;
      else break;
    }
    const baseWeeksEst = Number(Math.max(0.2, baseBars / 5).toFixed(1));

    const momentumBurst5dPct =
      n > 5 && p.bars[n - 6].close > 0 ? ((p.ltp - p.bars[n - 6].close) / p.bars[n - 6].close) * 100 : null;

    const range120 = p.bars.slice(Math.max(0, n - 120));
    const peak120 = Math.max(...range120.map((b) => b.high || b.close));
    const drawdownFromHighPct = peak120 > 0 ? ((p.ltp - peak120) / peak120) * 100 : 0;

    const reclaimedEma20 = Boolean(
      ema20 !== null &&
        p.ltp > ema20 &&
        [n - 2, n - 3, n - 4].some((idx) => {
          const prevE = idx >= 0 ? p.ema20[idx] : null;
          return idx >= 0 && prevE !== null && p.bars[idx].close < prevE;
        })
    );

    // Strictly causal margin overlay (max ±3 on institutionalConfluence / bullRunScore)
    const mRaw = marginMetricsBySymbol?.get(p.symbol) ?? null;
    const mCausal = Boolean(
      mRaw &&
        mRaw.isEligible &&
        (!mRaw.businessDate || !marketDate || mRaw.businessDate <= marketDate)
    );
    let marginScoreDelta = 0;
    let marginCrowded = false;
    let marginNote: string | null = null;
    if (mCausal && mRaw) {
      const aboveAvg20 =
        mRaw.avgMarginPrice20d !== null && mRaw.avgMarginPrice20d > 0 && p.ltp >= mRaw.avgMarginPrice20d;
      const nearCall =
        mRaw.estMarginCallPrice !== null && mRaw.estMarginCallPrice > 0 && p.ltp <= mRaw.estMarginCallPrice * 1.03;
      if (mRaw.regime === 'Margin-Call Risk' || nearCall) {
        marginScoreDelta = -3;
        marginNote = `Margin-call risk zone${mRaw.estMarginCallPrice ? ` near Rs ${mRaw.estMarginCallPrice.toFixed(0)}` : ''}`;
        warnings.push(`Margin-call risk: ${marginNote}`);
      } else if (mRaw.regime === 'Crowded / Caution' || (mRaw.leverageSurgeRatio !== null && mRaw.leverageSurgeRatio >= 2.0)) {
        marginCrowded = true;
        marginScoreDelta = -2;
        marginNote = `Crowded margin (${mRaw.leverageSurgeRatio?.toFixed(1) ?? 'high'}x surge) — wait for pullback`;
        warnings.push(marginNote);
      } else if (mRaw.regime === 'Accumulation Opportunity' || (mRaw.regime === 'Healthy Leverage' && aboveAvg20)) {
        marginScoreDelta = aboveAvg20 && mRaw.streakDays >= 2 ? 3 : 2;
        marginNote = `${mRaw.regime}${aboveAvg20 ? ' · above 20D margin entry' : ''}${mRaw.streakDays >= 2 ? ` · ${mRaw.streakDays}D streak` : ''}`;
        reasons.push(`Margin confluence: ${marginNote}`);
      }
      if (
        mRaw.estMarginCallPrice !== null &&
        mRaw.estMarginCallPrice > initialStopLoss &&
        mRaw.estMarginCallPrice < p.ltp
      ) {
        warnings.push(
          `Est. margin-call price (Rs ${mRaw.estMarginCallPrice.toFixed(0)}) sits above chart stop (Rs ${initialStopLoss.toFixed(0)})`
        );
      }
    }

    // Bull-Run Archetype Classification (generic price/volume/volatility rules)
    let archetype: BullRunArchetype = 'Watch / Cooling';
    if (extended && alignedCount >= 2) {
      archetype = 'Extended Run';
    } else if (
      (p.changePct >= 3.5 && closeLocationPct >= 70 && (volRatio20 ?? 0) >= 1.35) ||
      (nearUpperCircuit && (volRatio20 ?? 0) >= 1.1) ||
      (pocketPivot && p.changePct >= 3.0 && (reclaimedEma20 || p.ltp >= p.pivot20High * 0.98))
    ) {
      archetype = 'Momentum Ignition';
    } else if (
      stage === 'Stage 2A: Early Breakout' ||
      (alignedCount >= 2 && distFromPivot >= -1.0 && distFromPivot <= 9.0 && (pocketPivot || (volRatio20 ?? 0) >= 1.2))
    ) {
      archetype = 'Fresh Pivot Breakout';
    } else if (
      ((p.vcpRatio !== null && p.vcpRatio <= 0.85 && (rangeTightness10dPct ?? 99) <= 9.5) ||
        ((rangeTightness10dPct ?? 99) <= 6.0 && (volRatio20 ?? 1) <= 0.9)) &&
      p.ltp >= (sma50 ?? 0) * 0.95
    ) {
      archetype = 'Coiling Squeeze';
    } else if (stage === 'Stage 2C: Support Pullback' || (alignedCount >= 2 && reclaimedEma20 && closeLocationPct >= 60)) {
      archetype = 'Pullback Bounce';
    } else if (alignedCount >= 3 && rsRank >= 60 && (p.upDownVolRatio20 ?? 0) >= 1.05) {
      archetype = 'Steady Compounder';
    }
    bullRunCounts[archetype] += 1;

    if (pocketPivot) {
      reasons.push(`Pocket Pivot volume spike (beat max 10D down-day volume)`);
    }
    if (nearUpperCircuit) {
      reasons.push(`Circuit-band closing thrust (+${p.changePct.toFixed(1)}%, close at ${closeLocationPct.toFixed(0)}% of range)`);
    } else if (reclaimedEma20) {
      reasons.push(`Reclaimed rising EMA20 with closing conviction`);
    }
    if (rangeTightness10dPct !== null && rangeTightness10dPct <= 7.5 && p.ltp >= (sma50 ?? 0) * 0.96) {
      reasons.push(`Tight 10D coil (${rangeTightness10dPct.toFixed(1)}% range) — breakout energy building`);
    }

    // Bull-Run Readiness Score (0..100)
    let brScore = trendScore * 0.45;
    if (rsRank >= 75) brScore += 9;
    else if (rsRank >= 55) brScore += 5;
    if (p.rsSeriesNewHigh) brScore += 6;
    if (pocketPivot) brScore += 6;
    if (closeLocationPct >= 75) brScore += 4;
    if ((volRatio20 ?? 0) >= 1.5 && p.changePct > 0) brScore += 4;
    if (nearUpperCircuit) brScore += 4;
    if (p.vcpRatio !== null && p.vcpRatio <= 0.78) brScore += 6;
    if (rangeTightness10dPct !== null && rangeTightness10dPct <= 8.0) brScore += 4;
    if (reclaimedEma20) brScore += 4;
    if (distFromPivot >= -1.5 && distFromPivot <= 8.5) brScore += 4;
    if (mf?.brokerAvgNas !== null && mf?.brokerAvgNas !== undefined && mf.brokerAvgNas >= 15) brScore += 4;
    brScore += marginScoreDelta;
    if (illiquid) brScore -= 10;
    if (lockInOverhang) brScore -= 6;
    if (stage === 'Stage 4: Downtrend' && archetype !== 'Momentum Ignition') brScore -= 12;
    const bullRunScore = clamp(Math.round(brScore), 0, 100);

    const starterEntry = Number(p.ltp.toFixed(1));
    const addOn1Breakout = Number(Math.max(p.pivot20High * 1.01, p.ltp * 1.04).toFixed(1));
    const addOn2Pullback = Number(
      (ema20 && ema20 > initialStopLoss && ema20 < p.ltp ? ema20 * 1.01 : p.ltp * 0.97).toFixed(1)
    );

    // ─── 20%–40%+ Big-Move Trend-Ride Engine (strictly price/volume/volatility math) ───
    const adr14Pct = adr14PctRaw;

    const baseWindow = p.bars.slice(Math.max(0, n - 50));
    const baseHigh = Math.max(...baseWindow.map((b) => b.high || b.close));
    const baseLow = Math.min(...baseWindow.map((b) => b.low || b.close));
    const baseRange = Math.max(0, baseHigh - baseLow);
    const baseDepthPct = baseHigh > 0 ? clamp((baseRange / baseHigh) * 100, 0, 65) : 0;

    const headroomToHighPct = peak120 > 0 ? Math.max(0, ((peak120 - p.ltp) / p.ltp) * 100) : 0;
    const isBlueSky = p.ltp >= peak120 * 0.94 && stage !== 'Stage 4: Downtrend';
    const isWeakOverheadSupply =
      stage === 'Stage 4: Downtrend' || stage === 'Stage 3: Topping' || rsRank < 40;

    // Objective measured move:
    // - Blue-sky / breakout above or near 120D high: Darvas/Cup measured extension = pivot + 1.05 * baseRange
    // - Constructive base with clear overhead room: reclaim of prior 120D high or conservative base projection
    // - Weak / downtrending stocks: cap target at realistic overhead supply (SMA50/longMa/pivot) instead of stale 120D crash highs
    const effectiveBaseRange = Math.max(baseRange, p.ltp * (adr14Pct / 100) * 5);
    let rawMeasuredTarget: number;
    if (isWeakOverheadSupply) {
      const supplyCandidates = [p.pivot20High * 1.12, sma50 ?? 0, longMa ?? 0, p.ltp + effectiveBaseRange * 0.55].filter(
        (v) => v > p.ltp
      );
      const realisticSupply = supplyCandidates.length > 0 ? Math.min(peak120, Math.max(...supplyCandidates)) : p.ltp * 1.12;
      rawMeasuredTarget = realisticSupply;
    } else if (isBlueSky) {
      rawMeasuredTarget = p.pivot20High + effectiveBaseRange * 1.05;
    } else if (headroomToHighPct >= 18) {
      rawMeasuredTarget = Math.max(peak120, p.pivot20High + effectiveBaseRange * 0.65);
    } else {
      rawMeasuredTarget = p.pivot20High + effectiveBaseRange * 0.8;
    }
    const maxTargetMultiple = isWeakOverheadSupply ? 1.42 : 1.65;
    const measuredTargetPrice = Number(
      clamp(rawMeasuredTarget, p.ltp * 1.02, p.ltp * maxTargetMultiple).toFixed(1)
    );
    const projectedUpsidePct = Number(
      Math.max(0, ((measuredTargetPrice - p.ltp) / p.ltp) * 100).toFixed(1)
    );

    const target20PctPrice = Number((p.ltp * 1.2).toFixed(1));
    const target30PctPrice = Number((p.ltp * 1.3).toFixed(1));
    const target40PctPrice = Number((p.ltp * 1.4).toFixed(1));
    const breakevenTriggerPrice = Number((p.ltp * 1.1).toFixed(1));
    const partialTrimPrice = target20PctPrice;

    const rrTo20Pct = Number(((p.ltp * 0.2) / riskPerShare).toFixed(2));
    const rrToMeasured = Number(((measuredTargetPrice - p.ltp) / riskPerShare).toFixed(2));
    // Realistic swing duration: assumes ~42% net directional efficiency per ADR session
    const estSessionsTo20Pct = Math.max(
      4,
      Math.min(180, Math.round(20 / Math.max(0.55, adr14Pct * 0.42)))
    );

    // Big-Move Score (0..100) tuned specifically for capturing +20% to +40%+ waves WITHOUT rewarding falling knives
    const runway =
      projectedUpsidePct >= 40
        ? 28
        : projectedUpsidePct >= 30
          ? 24
          : projectedUpsidePct >= 25
            ? 20
            : projectedUpsidePct >= 20
              ? 16
              : projectedUpsidePct >= 15
                ? 8
                : 2;

    const rawAsymmetry =
      rrTo20Pct >= 4.0
        ? 22
        : rrTo20Pct >= 3.2
          ? 18
          : rrTo20Pct >= 2.7
            ? 14
            : rrTo20Pct >= 2.2
              ? 10
              : 4;
    const asymmetry = rsRank < 45 ? Math.min(rawAsymmetry, 12) : rawAsymmetry;

    const velocity =
      adr14Pct >= 2.8 && adr14Pct <= 6.8
        ? 18
        : adr14Pct >= 2.1 && adr14Pct < 2.8
          ? 12
          : adr14Pct > 6.8
            ? 11
            : adr14Pct >= 1.5
              ? 6
              : 2;

    let baseAndVolume = 0;
    if (p.vcpRatio !== null && p.vcpRatio <= 0.82) baseAndVolume += 6;
    else if (p.vcpRatio !== null && p.vcpRatio <= 0.95) baseAndVolume += 3;
    if (rangeTightness10dPct !== null && rangeTightness10dPct <= 8.5) baseAndVolume += 4;
    if (pocketPivot) baseAndVolume += 5;
    if ((p.upDownVolRatio20 ?? 0) >= 1.25) baseAndVolume += 5;
    else if ((p.upDownVolRatio20 ?? 0) >= 1.05) baseAndVolume += 2;
    baseAndVolume = clamp(baseAndVolume, 0, 20);

    let trendFuel = 0;
    if (rsRank >= 75) trendFuel += 4;
    else if (rsRank >= 55) trendFuel += 2;
    if (alignedCount >= 3) trendFuel += 4;
    else if (alignedCount >= 2 || reclaimedEma20) trendFuel += 2;
    if (p.avgTurnover20Cr >= 0.75) trendFuel += 2;
    else if (p.avgTurnover20Cr >= 0.3) trendFuel += 1;
    trendFuel += marginScoreDelta > 0 ? Math.min(2, marginScoreDelta) : marginScoreDelta;
    trendFuel = clamp(trendFuel, 0, 12);

    const verifiedBottomTurn =
      reclaimedEma20 &&
      pocketPivot &&
      closeLocationPct >= 65 &&
      rsRank >= 40 &&
      !illiquid &&
      !lockInOverhang;

    let rawBigMoveScore = runway + asymmetry + velocity + baseAndVolume + trendFuel;
    if (actionHint === 'Buy Zone') rawBigMoveScore += 4;
    else if (actionHint === 'Avoid') rawBigMoveScore -= 10;
    if (illiquid) rawBigMoveScore -= 18;
    if (lockInOverhang) rawBigMoveScore -= 8;
    if (extended) rawBigMoveScore -= 16;
    if (stage === 'Stage 3: Topping') rawBigMoveScore -= 16;
    if (stage === 'Stage 4: Downtrend') rawBigMoveScore -= verifiedBottomTurn ? 12 : 26;
    if (rsRank < 25) rawBigMoveScore -= 14;
    else if (rsRank < 40) rawBigMoveScore -= 8;
    if (stopRiskPct > 9.0) rawBigMoveScore -= 6;
    const bigMoveScore = clamp(Math.round(rawBigMoveScore), 0, 100);

    let bigMoveTier: BigMoveTier;
    const isConstructiveStage =
      stage === 'Stage 2A: Early Breakout' ||
      stage === 'Stage 2B: Trend Leader' ||
      stage === 'Stage 2C: Support Pullback' ||
      (stage === 'Stage 1: Coiling Base' && rsRank >= 65);

    if (
      extended ||
      stage === 'Stage 3: Topping' ||
      (stage === 'Stage 4: Downtrend' && !verifiedBottomTurn) ||
      (rsRank < 35 && !verifiedBottomTurn)
    ) {
      bigMoveTier = 'Extended / Avoid';
    } else if (projectedUpsidePct < 20) {
      bigMoveTier = 'Small Move (<20%)';
    } else if (
      isConstructiveStage &&
      actionHint !== 'Avoid' &&
      rsRank >= 55 &&
      projectedUpsidePct >= 25 &&
      stopRiskPct <= 8.0 &&
      bigMoveScore >= 68 &&
      !illiquid &&
      !lockInOverhang
    ) {
      bigMoveTier = 'Prime 20–40%+ Setup';
    } else if (
      stage !== 'Stage 4: Downtrend' &&
      rsRank >= 45 &&
      (archetype === 'Coiling Squeeze' || stage === 'Stage 1: Coiling Base') &&
      ((rangeTightness10dPct ?? 99) <= 9.5 || (p.vcpRatio ?? 99) <= 0.88) &&
      !illiquid
    ) {
      bigMoveTier = 'Launchpad Coil (20%+)';
    } else if (
      headroomToHighPct >= 22 &&
      (reclaimedEma20 || pocketPivot || archetype === 'Momentum Ignition') &&
      closeLocationPct >= 55 &&
      rsRank >= 40 &&
      !illiquid &&
      !lockInOverhang
    ) {
      bigMoveTier = 'Deep-Base Reversal';
    } else if (stage !== 'Stage 4: Downtrend' && rsRank >= 40) {
      bigMoveTier = '20%+ Trend Ride';
    } else {
      bigMoveTier = 'Extended / Avoid';
    }
    bigMoveCounts[bigMoveTier] += 1;

    const holdRule =
      `Do not sell below +10% (Rs ${breakevenTriggerPrice}). Move stop to cost at Rs ${breakevenTriggerPrice}, trim 1/3 at +20% (Rs ${target20PctPrice}), and trail the remaining 2/3 below ${ema20 ? `EMA20 (Rs ${ema20.toFixed(1)})` : 'swing lows'} / SMA50${sma50 ? ` (Rs ${sma50.toFixed(1)})` : ''} toward +30–40% (Rs ${target30PctPrice}–${target40PctPrice}).`;

    const sparkStart = Math.max(0, n - 60);
    const sparkline: LongTrendSeriesPoint[] = [];
    for (let i = sparkStart; i < n; i++) {
      sparkline.push({
        date: p.bars[i].date,
        close: Number(p.bars[i].close.toFixed(1)),
        ema20: p.ema20[i] !== null ? Number(p.ema20[i]!.toFixed(1)) : null,
        sma50: p.sma50[i] !== null ? Number(p.sma50[i]!.toFixed(1)) : null,
      });
    }

    candidates.push({
      symbol: p.symbol,
      companyName,
      sector,
      ltp: Number(p.ltp.toFixed(1)),
      changePct: Number(p.changePct.toFixed(2)),
      historyBars: n,
      stage,
      trendScore,
      rsRank,
      rsNewHigh: p.rsSeriesNewHigh,
      pillars: {
        structure,
        relativeStrength,
        volatilityAndVolume,
        institutionalConfluence,
        entryDiscipline,
      },
      mas: {
        ema10: round(p.ema10, 1),
        ema20: round(ema20, 1),
        sma50: round(sma50, 1),
        longMa: round(longMa, 1),
        longMaLabel,
        sma50SlopePct: round(sma50SlopePct, 2),
        alignedCount,
      },
      metrics: {
        return20dPct: round(p.ret20, 2),
        return60dPct: round(p.ret60, 2),
        excess20dPct: p.ret20 !== null && medRet20 !== null ? round(p.ret20 - medRet20, 2) : null,
        excess60dPct: p.ret60 !== null && medRet60 !== null ? round(p.ret60 - medRet60, 2) : null,
        adx14: p.adx.adx,
        plusDi14: p.adx.plusDi,
        minusDi14: p.adx.minusDi,
        vcpRatio: round(p.vcpRatio, 2),
        upDownVolRatio20: round(p.upDownVolRatio20, 2),
        volumeRatio20: round(volRatio20, 2),
        avgTurnover20Cr: Number(p.avgTurnover20Cr.toFixed(2)),
        pivot20High: Number(p.pivot20High.toFixed(1)),
        pivot55High: p.pivot55High !== null ? Number(p.pivot55High.toFixed(1)) : null,
        distFromPivotPct: Number(distFromPivot.toFixed(1)),
        extensionEma20Pct: round(extEma20, 1),
        extensionSma50Pct: round(extSma50, 1),
        posRangePct: Number(p.posRangePct.toFixed(1)),
      },
      tradePlan: {
        entryZoneLow,
        entryZoneHigh,
        initialStopLoss,
        stopRiskPct,
        chandelierStop,
        maExitRule: `Exit on confirmed close below SMA50${sma50 ? ` (Rs ${sma50.toFixed(1)})` : ''}`,
        target2R: Number((p.ltp + riskPerShare * 2).toFixed(1)),
        target3R: Number((p.ltp + riskPerShare * 3).toFixed(1)),
        actionHint,
      },
      smartMoney: {
        brokerAvgNas: mf?.brokerAvgNas ?? null,
        brokerVwap: mf?.brokerVwap ?? null,
        confluenceLabel: mf?.confluenceLabel ?? null,
        mfFundsCount: mf?.fundsHoldingCount ?? 0,
        mfMonthFavScore: mf?.monthFavScore ?? null,
        mfAvgCostPrice: mf?.avgCostPrice ?? null,
        fundamentalsVerdict: scr?.fundamentals?.verdict ?? null,
        roePct: scr?.fundamentals?.roePct ?? null,
        pe: scr?.valuation?.pe ?? null,
      },
      flags: {
        lockInOverhang,
        accumulatedLoss,
        illiquid,
        extended,
      },
      reasons,
      warnings,
      sparkline,
      bullRun: {
        archetype,
        bullRunScore,
        closeLocationPct: Number(closeLocationPct.toFixed(1)),
        pocketPivot,
        nearUpperCircuit,
        rangeTightness10dPct: round(rangeTightness10dPct, 1),
        baseWeeksEst,
        momentumBurst5dPct: round(momentumBurst5dPct, 2),
        drawdownFromHighPct: Number(drawdownFromHighPct.toFixed(1)),
        reclaimedEma20,
        pyramidPlan: {
          starterEntry,
          addOn1Breakout,
          addOn2Pullback,
          swingExitRule: `Trim on confirmed close below EMA20${ema20 ? ` (Rs ${ema20.toFixed(1)})` : ''}`,
          coreTrendExitRule: `Exit core bull-run hold below SMA50${sma50 ? ` (Rs ${sma50.toFixed(1)})` : ''} or Chandelier Rs ${chandelierStop.toFixed(1)}`,
        },
        marginOverlay: {
          available: mCausal && Boolean(mRaw),
          regime: mCausal && mRaw ? mRaw.regime : null,
          opportunityScore: mCausal && mRaw ? mRaw.opportunityScore : null,
          riskScore: mCausal && mRaw ? mRaw.riskScore : null,
          estMarginCallPrice: mCausal && mRaw ? mRaw.estMarginCallPrice : null,
          avgMarginPrice20d: mCausal && mRaw ? mRaw.avgMarginPrice20d : null,
          confluenceNote: marginNote,
          scoreDelta: marginScoreDelta,
          crowdedWarning: marginCrowded,
        },
      },
      swingOpportunity: {
        tier: bigMoveTier,
        bigMoveScore,
        adr14Pct: Number(adr14Pct.toFixed(2)),
        baseDepthPct: Number(baseDepthPct.toFixed(1)),
        headroomToHighPct: Number(headroomToHighPct.toFixed(1)),
        isBlueSky,
        measuredTargetPrice,
        projectedUpsidePct,
        target20PctPrice,
        target30PctPrice,
        target40PctPrice,
        rrTo20Pct,
        rrToMeasured,
        estSessionsTo20Pct,
        breakevenTriggerPrice,
        partialTrimPrice,
        holdRule,
        components: {
          runway,
          asymmetry,
          velocity,
          baseAndVolume,
          trendFuel,
        },
      },
    });
  }

  candidates.sort(
    (a, b) =>
      b.swingOpportunity.bigMoveScore - a.swingOpportunity.bigMoveScore ||
      b.trendScore - a.trendScore ||
      b.rsRank - a.rsRank
  );

  // Sector Trend Leadership
  const secAgg = new Map<
    string,
    { count: number; scoreSum: number; stage2Count: number; ret20s: number[] }
  >();
  for (const c of candidates) {
    if (c.sector === 'Unknown') continue;
    const agg = secAgg.get(c.sector) ?? { count: 0, scoreSum: 0, stage2Count: 0, ret20s: [] };
    agg.count += 1;
    agg.scoreSum += c.trendScore;
    if (c.stage.startsWith('Stage 2') && !c.stage.includes('Extended')) agg.stage2Count += 1;
    if (c.metrics.return20dPct !== null) agg.ret20s.push(c.metrics.return20dPct);
    secAgg.set(c.sector, agg);
  }
  const sectorLeaders = [...secAgg.entries()]
    .map(([sector, a]) => ({
      sector,
      count: a.count,
      avgTrendScore: Math.round(a.scoreSum / a.count),
      stage2Count: a.stage2Count,
      avgReturn20dPct:
        a.ret20s.length > 0
          ? Number((a.ret20s.reduce((x, y) => x + y, 0) / a.ret20s.length).toFixed(2))
          : null,
    }))
    .sort((a, b) => b.avgTrendScore - a.avgTrendScore)
    .slice(0, 10);

  return {
    generatedAt: new Date().toISOString(),
    marketDate,
    totalSessionsAvailable,
    longMaWindowUsed: longMaWindow,
    longMaLabel,
    horizonNote,
    marketLeverageRegime,
    bullRunCounts,
    bigMoveCounts,
    regime: {
      label: regimeLabel,
      guidance: regimeGuidance,
      universeCount,
      pctAboveEma20: Number(pctAboveEma20.toFixed(1)),
      pctAboveSma50: Number(pctAboveSma50.toFixed(1)),
      pctNear20dHigh: Number(pctNear20dHigh.toFixed(1)),
      medianReturn20dPct: round(medRet20, 2),
      medianReturn60dPct: round(medRet60, 2),
      stageCounts,
    },
    sectorLeaders,
    candidates,
  };
}

export function buildBarsMapFromPrices(
  dates: string[],
  getDayPrices: (date: string, equityOnly: boolean) => PriceRow[],
  maxSessions = 220
): Map<string, SymbolBarLite[]> {
  const usedDates = dates.slice(-maxSessions);
  const barsBySymbol = new Map<string, SymbolBarLite[]>();

  for (const date of usedDates) {
    const rows = getDayPrices(date, true);
    for (const r of rows) {
      if (!(r.close > 0)) continue;
      const sym = r.symbol.toUpperCase();
      let list = barsBySymbol.get(sym);
      if (!list) {
        list = [];
        barsBySymbol.set(sym, list);
      }
      list.push({
        date: r.date || date,
        open: r.open > 0 ? r.open : r.close,
        high: r.high > 0 ? r.high : r.close,
        low: r.low > 0 ? r.low : r.close,
        close: r.close,
        volume: r.volume || 0,
        turnover: r.turnover || r.close * (r.volume || 0),
      });
    }
  }
  return barsBySymbol;
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildLongTrendCsv(report: LongTrendReport): string {
  const header = [
    'Symbol',
    'Company',
    'Sector',
    'Stage',
    'BullRunArchetype',
    'BullRunScore',
    'TrendScore',
    'RS_Rank',
    'RS_NewHigh',
    'PocketPivot',
    'CloseLoc_%',
    'LTP',
    'Chg_%',
    'Ret5D_%',
    'Ret20D_%',
    'Ret60D_%',
    'ADX14',
    'VCP_Ratio',
    'Range10D_%',
    'UpDownVol',
    'Ext_EMA20_%',
    'EntryLow',
    'EntryHigh',
    'AddOn1',
    'InitialStop',
    'ChandelierStop',
    'Target2R',
    'ActionHint',
    'BrokerNAS',
    'MarginRegime',
    'MF_Confluence',
    'AvgTurnover20Cr',
    'BigMoveTier',
    'BigMoveScore',
    'ProjUpside_%',
    'ADR14_%',
    'RR_to_20Pct',
    'EstDays20Pct',
    'Target20Pct',
    'Target30Pct',
    'Target40Pct',
    'MeasuredTarget',
    'BlueSky',
  ];
  const lines = [header.join(',')];
  for (const c of report.candidates) {
    lines.push(
      [
        c.symbol,
        c.companyName,
        c.sector,
        c.stage,
        c.bullRun.archetype,
        c.bullRun.bullRunScore,
        c.trendScore,
        c.rsRank,
        c.rsNewHigh ? 'YES' : 'NO',
        c.bullRun.pocketPivot ? 'YES' : 'NO',
        c.bullRun.closeLocationPct,
        c.ltp,
        c.changePct,
        c.bullRun.momentumBurst5dPct ?? '',
        c.metrics.return20dPct ?? '',
        c.metrics.return60dPct ?? '',
        c.metrics.adx14 ?? '',
        c.metrics.vcpRatio ?? '',
        c.bullRun.rangeTightness10dPct ?? '',
        c.metrics.upDownVolRatio20 ?? '',
        c.metrics.extensionEma20Pct ?? '',
        c.tradePlan.entryZoneLow,
        c.tradePlan.entryZoneHigh,
        c.bullRun.pyramidPlan.addOn1Breakout,
        c.tradePlan.initialStopLoss,
        c.tradePlan.chandelierStop,
        c.tradePlan.target2R,
        c.tradePlan.actionHint,
        c.smartMoney.brokerAvgNas ?? '',
        c.bullRun.marginOverlay.regime ?? '',
        c.smartMoney.confluenceLabel ?? '',
        c.metrics.avgTurnover20Cr,
        c.swingOpportunity.tier,
        c.swingOpportunity.bigMoveScore,
        c.swingOpportunity.projectedUpsidePct,
        c.swingOpportunity.adr14Pct,
        c.swingOpportunity.rrTo20Pct,
        c.swingOpportunity.estSessionsTo20Pct,
        c.swingOpportunity.target20PctPrice,
        c.swingOpportunity.target30PctPrice,
        c.swingOpportunity.target40PctPrice,
        c.swingOpportunity.measuredTargetPrice,
        c.swingOpportunity.isBlueSky ? 'YES' : 'NO',
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
