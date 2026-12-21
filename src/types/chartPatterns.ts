import type { AnalyzerBar } from './analyzer';

export type PatternTimeframeFilter = 'MTF' | '1D' | '1W' | '1M';
export type SinglePatternTimeframe = '1D' | '1W' | '1M';

export type ChartPatternKind =
  | 'Double Bottom'
  | 'Double Top'
  | 'Cup & Handle'
  | 'Inverse Head & Shoulders'
  | 'Head & Shoulders'
  | 'Ascending Triangle'
  | 'Descending Triangle'
  | 'Symmetrical Triangle'
  | 'Falling Wedge'
  | 'Rising Wedge'
  | 'Bull Flag'
  | 'Box / Base Breakout'
  | 'VCP Volatility Contraction'
  | 'Pullback to Rising Support'
  | 'Channel Breakout'
  | 'Accumulation → Explosive Breakout'
  | 'Downtrend → Bullish Reversal';

export type PatternStage = 'Confirmed Breakout' | 'At Trigger / Coil' | 'Forming';

export interface PatternLineSegment {
  startDate: string;
  startPrice: number;
  endDate: string;
  endPrice: number;
}

export interface PatternAnchorPoint {
  date: string;
  price: number;
  label?: string;
}

export interface PatternOverlayGeometry {
  points: PatternAnchorPoint[];
  upperLine?: PatternLineSegment | null;
  lowerLine?: PatternLineSegment | null;
  necklinePrice: number;
  entryZoneLow: number;
  entryZoneHigh: number;
  idealEntry: number;
  stopLoss: number;
  target1: number;
  target2: number;
}

export interface PatternDetectionCandidate {
  id: string;
  symbol: string;
  timeframe: SinglePatternTimeframe;
  pattern: ChartPatternKind;
  direction: 'bullish' | 'bearish';
  stage: PatternStage;
  confidenceScore: number;
  netRrT1: number;
  netRrT2: number;
  distToTriggerPct: number;
  volumeRatio: number;
  entrySuggestion: string;
  highlights: string[];
  geometry: PatternOverlayGeometry;
}

export interface TimeframePatternSummary {
  timeframe: SinglePatternTimeframe;
  barsCount: number;
  trendBias: 'Bullish' | 'Bearish' | 'Ranging';
  structureEvent: string | null;
  ema20: number | null;
  ema50: number | null;
  rsi14: number | null;
  inDiscount: boolean;
  patterns: PatternDetectionCandidate[];
  bestPattern: PatternDetectionCandidate | null;
}

export interface MtfConfluenceSummary {
  alignmentLabel:
    | 'Full MTF Bullish Confluence'
    | 'HTF Base + LTF Entry Trigger'
    | 'Weekly / Daily Sync'
    | 'Mixed / Transitional'
    | 'Bearish / Caution';
  mtfScore: number;
  entryHorizon:
    | 'Multi-Timeframe Cascade'
    | 'Daily Swing Trigger'
    | 'Weekly Positional Base'
    | 'Monthly Macro Accumulation';
  recommendedTimeframe: SinglePatternTimeframe;
  recommendedAction: string;
  monthlyBias: 'Bullish' | 'Bearish' | 'Ranging';
  weeklyBias: 'Bullish' | 'Bearish' | 'Ranging';
  dailyBias: 'Bullish' | 'Bearish' | 'Ranging';
  reasons: string[];
}

export interface TradeDeskAlgoOverlay {
  matchedAlgorithms: string[];
  inTodaysTradingScripts: boolean;
  inTripleLock: boolean;
  inAccumExplosive: boolean;
  inDowntrendReversal: boolean;
  inPrecisionTop5: boolean;
  inSmartDeployer: boolean;
  setupLabel: string | null;
  methodLabel: string | null;
  confluenceScore: number | null;
  confidencePct: number | null;
  positionalAlgoScore: number | null;
  expectedHoldingPeriod: string | null;
  floorSheetNas: number | null;
  netTop5FlowCr: number | null;
  fundamentalVerdict: string | null;
  marginOfSafetyPct: number | null;
  masterScore: number | null;
  reasons: string[];
}

export interface PatternUniverseSuggestion {
  symbol: string;
  companyName: string;
  sector: string;
  asOfDate: string;
  ltp: number;
  changePct: number;
  turnoverCr: number;
  timeframeMatched: SinglePatternTimeframe | 'MTF';
  primaryPattern: ChartPatternKind;
  stage: PatternStage;
  direction: 'bullish' | 'bearish';
  confidenceScore: number;
  mtfScore: number;
  tradeDeskScore: number | null;
  combinedRankScore: number;
  entryZoneLow: number;
  entryZoneHigh: number;
  idealEntry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  netRrT1: number;
  netRrT2: number;
  distToTriggerPct: number;
  monthlyBias: 'Bullish' | 'Bearish' | 'Ranging';
  weeklyBias: 'Bullish' | 'Bearish' | 'Ranging';
  dailyBias: 'Bullish' | 'Bearish' | 'Ranging';
  matchedAlgorithms: string[];
  entrySummary: string;
  surpriseReason: string;
}

export interface PatternExecutionGateCheck {
  id: 'market_gate' | 'net_rr' | 'mtf_alignment' | 'circuit_liquidity' | 'smart_money' | 'historical_edge';
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

export interface PatternExecutionGate {
  verdict: 'GO' | 'WAIT' | 'AVOID';
  summary: string;
  circuitPctUsed: number;
  nearUpperCircuit: boolean;
  historicalEdge: {
    strategyName: string;
    totalTrades: number;
    winRatePct: number;
    beatNepseWinRatePct: number;
    profitFactor: number | null;
    avgAlphaPct: number;
  } | null;
  checks: PatternExecutionGateCheck[];
}

export interface PatternSymbolDetailResponse {
  symbol: string;
  companyName: string;
  sector: string;
  asOfDate: string;
  ltp: number;
  prevClose: number;
  changePct: number;
  turnoverCr: number;
  barsByTimeframe: Record<SinglePatternTimeframe, AnalyzerBar[]>;
  timeframes: Record<SinglePatternTimeframe, TimeframePatternSummary>;
  mtf: MtfConfluenceSummary;
  tradeDesk: TradeDeskAlgoOverlay;
  bestSuggestedSetup: PatternDetectionCandidate | null;
  allPatterns: PatternDetectionCandidate[];
  executionGate?: PatternExecutionGate;
}

export interface PatternScanResponse {
  asOfDate: string;
  timeframe: PatternTimeframeFilter;
  scannedCount: number;
  matchedCount: number;
  availablePatterns: ChartPatternKind[];
  availableAlgorithms: string[];
  marketGate: {
    gateStatus: string;
    gateSummary: string;
  } | null;
  suggestions: PatternUniverseSuggestion[];
  surprisePick: PatternUniverseSuggestion | null;
}

export interface PatternSurpriseResponse {
  asOfDate: string;
  suggestion: PatternUniverseSuggestion | null;
  detail: PatternSymbolDetailResponse | null;
}
