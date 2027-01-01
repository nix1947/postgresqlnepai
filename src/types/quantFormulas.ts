export type QuantDeskId =
  | 'overview'
  | 'sizing'
  | 'options'
  | 'risk'
  | 'volatility'
  | 'market_making'
  | 'execution'
  | 'stat_arb'
  | 'portfolio';

export interface QuantScreenerRow {
  symbol: string;
  name: string;
  sector: string;
  ltp: number;
  bars: number;
  advShares: number;
  advTurnover: number;
  annReturnPct: number;
  ccVolPct: number;
  parkinsonVolPct: number;
  garmanKlassVolPct: number;
  sharpe: number;
  sortino: number;
  maxDrawdownPct: number;
  calmar: number;
  var95Pct: number;
  cvar95Pct: number;
  psrPct: number;
  winRatePct: number;
  payoffRatio: number;
  kellyFullPct: number;
  kellyHalfPct: number;
  volTargetScalar: number;
  hurst: number;
  regime: 'MEAN-REV' | 'RANDOM' | 'TRENDING';
  tsmomSignal: number;
  rollSpreadBps: number | null;
  sqrtImpactBps100k: number;
  ewmaVolPct: number;
}

export interface QuantScreenerResponse {
  asOfDate: string | null;
  universeCount: number;
  rfPct: number;
  targetVolPct: number;
  rows: QuantScreenerRow[];
}

export interface QuantSeriesPoint {
  date: string;
  value: number;
}

export interface QuantSizingResult {
  winRate: number;
  avgWinPct: number;
  avgLossPct: number;
  payoffRatio: number;
  annMuPct: number;
  annSigmaPct: number;
  rfPct: number;
  targetVolPct: number;
  kellyBinaryFull: number;
  kellyBinaryHalf: number;
  kellyContinuousFull: number;
  kellyContinuousHalf: number;
  volTargetScalar: number;
  suggestedCapitalNpr: number;
  suggestedShares: number;
  growthCurve: Array<{ f: number; excessGrowthPct: number }>;
}

export interface QuantGreeks {
  delta: number;
  gamma: number;
  vegaPer1Pct: number;
  thetaPerDay: number;
  rhoPer1Pct: number;
}

export interface QuantOptionsResult {
  spot: number;
  strike: number;
  expiryDays: number;
  timeYears: number;
  rfPct: number;
  divYieldPct: number;
  sigmaPct: number;
  bsCall: number;
  bsPut: number;
  crrEuroCall: number;
  crrAmerCall: number;
  crrEuroPut: number;
  crrAmerPut: number;
  earlyExercisePutPremium: number;
  callGreeks: QuantGreeks;
  putGreeks: QuantGreeks;
  putCallParityGap: number;
  impliedVolFromMarketPct: number | null;
  strikeGrid: Array<{ strike: number; call: number; put: number; callDelta: number; putDelta: number }>;
}

export interface QuantRiskResult {
  bars: number;
  annReturnPct: number;
  annVolPct: number;
  sharpe: number;
  sortino: number;
  calmar: number;
  maxDrawdownPct: number;
  var95HistPct: number;
  var95ParamPct: number;
  cvar95Pct: number;
  var99HistPct: number;
  cvar99Pct: number;
  skewness: number;
  kurtosisNonExcess: number;
  ewmaVolPct: number;
  psrPct: number;
  nTrials: number;
  srVariance: number;
  expectedMaxSharpe: number;
  dsrPct: number;
  drawdownSeries: QuantSeriesPoint[];
  ewmaSeries: QuantSeriesPoint[];
  returnHistogram: Array<{ binLabel: string; count: number; isTail: boolean }>;
}

export interface QuantVolatilityResult {
  closeToCloseVolPct: number;
  parkinsonVolPct: number;
  garmanKlassVolPct: number;
  parkinsonToCcRatio: number;
  garchOmega: number;
  garchAlpha: number;
  garchBeta: number;
  garchPersistence: number;
  longRunVolPct: number;
  nextDayVolPct: number;
  nextAnnVolPct: number;
  impliedVolProxyPct: number;
  vrpPct2: number;
  garchHistory: Array<{ date: string; condVolPct: number; absReturnPct: number }>;
  garchForecast: Array<{ horizon: number; volPct: number; longRunPct: number }>;
}

export interface QuantMarketMakingResult {
  midPrice: number;
  dailySigmaNpr: number;
  inventoryQ: number;
  gamma: number;
  intensityK: number;
  horizonHours: number;
  reservationPrice: number;
  optimalSpread: number;
  bidQuote: number;
  askQuote: number;
  spreadBps: number;
  rollSpreadNpr: number | null;
  rollSpreadBps: number | null;
  rollCov: number;
  kyleLambda: number | null;
  kyleLambdaPer10k: number | null;
  estimatedBidSize: number;
  estimatedAskSize: number;
  microprice: number;
  orderBookImbalance: number;
}

export interface QuantExecutionResult {
  orderShares: number;
  orderValueNpr: number;
  advShares: number;
  advTurnoverNpr: number;
  participationPct: number;
  dailyVolPct: number;
  horizonDays: number;
  nSlices: number;
  riskAversion: number;
  sqrtImpactBps: number;
  sqrtImpactNpr: number;
  vwap20: number;
  vwapFull: number;
  lastCloseVsVwapBps: number;
  kappa: number;
  acSchedule: Array<{ slice: number; remainingShares: number; acTradeShares: number; twapTradeShares: number }>;
  sampleIsBps: number;
}

export interface QuantStatArbResult {
  symbolY: string;
  symbolX: string;
  sectorX: string;
  alignedBars: number;
  correlation: number;
  olsAlpha: number;
  olsBeta: number;
  olsR2: number;
  kalmanAlpha: number;
  kalmanBeta: number;
  latestSpread: number;
  latestZScore: number;
  ouHalfLifeDays: number | null;
  hurstY: number;
  hurstX: number;
  hurstSpread: number;
  regimeY: 'MEAN-REV' | 'RANDOM' | 'TRENDING';
  regimeSpread: 'MEAN-REV' | 'RANDOM' | 'TRENDING';
  tsmomSignal: number;
  tsmomLabel: 'LONG' | 'SHORT' | 'FLAT';
  signalAction: string;
  spreadSeries: Array<{ date: string; spread: number; zscore: number; kalmanBeta: number }>;
  peerCandidates: Array<{ symbol: string; sector: string; correlation: number }>;
}

export interface QuantPortfolioWeightRow {
  symbol: string;
  sector: string;
  annReturnPct: number;
  annVolPct: number;
  equalPct: number;
  minVarPct: number;
  maxSharpePct: number;
  riskParityPct: number;
  blPct: number;
  rcEqualPct: number;
  rcRiskParityPct: number;
  impliedEqReturnPct: number;
  blPosteriorReturnPct: number;
}

export interface QuantPortfolioResult {
  symbols: string[];
  alignedBars: number;
  rfPct: number;
  delta: number;
  tau: number;
  viewSymbol: string | null;
  viewReturnPct: number;
  rows: QuantPortfolioWeightRow[];
  metrics: {
    equal: { retPct: number; volPct: number; sharpe: number };
    minVar: { retPct: number; volPct: number; sharpe: number };
    maxSharpe: { retPct: number; volPct: number; sharpe: number };
    riskParity: { retPct: number; volPct: number; sharpe: number };
    blackLitterman: { retPct: number; volPct: number; sharpe: number };
  };
  correlationMatrix: number[][];
}

export interface QuantFormulaReportResponse {
  symbol: string;
  name: string;
  sector: string;
  asOfDate: string | null;
  ltp: number;
  bars: number;
  advShares: number;
  advTurnover: number;
  availableSymbols: string[];
  sizing: QuantSizingResult;
  options: QuantOptionsResult;
  risk: QuantRiskResult;
  volatility: QuantVolatilityResult;
  marketMaking: QuantMarketMakingResult;
  execution: QuantExecutionResult;
  statArb: QuantStatArbResult;
  portfolio: QuantPortfolioResult;
}
