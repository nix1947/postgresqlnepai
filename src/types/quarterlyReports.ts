import type { DataQualityFlag, QuarterCode, SectorGroup } from './fundamental.ts';
import type { BrokerFlowDivergenceLabel, WashRiskLevel } from './smartBrokerGuard.ts';

export type QuarterlyVerdict =
  | 'Undervalued & Improving'
  | 'Improving Watch'
  | 'Fair / Mixed'
  | 'Weak / Overvalued'
  | 'Insufficient Data';

export type CoreEarningsQualityFlag =
  | 'Core-Driven'
  | 'Mixed'
  | 'One-Off Risk'
  | 'Cash-Flow Alert'
  | 'Data Anomaly'
  | 'Unavailable';

export type InflectionLabel =
  | 'Turnaround Accelerating'
  | 'Steady Climb'
  | 'Mixed / Flat'
  | 'Decelerating'
  | 'Insufficient History';

export type DilutionStatus = 'Accretive' | 'Neutral' | 'Diluted' | 'Unavailable';

export type MarketCapCategory = 'Low Cap' | 'Mid Cap' | 'High Cap' | 'Unknown';

export type OwnBandStatus =
  | 'Below Own History'
  | 'Near Own Median'
  | 'Above Own History'
  | 'Insufficient History';

export interface QuarterlyCoreQualitySignal {
  flag: CoreEarningsQualityFlag;
  oneOffGapPct: number | null; // netProfitYoY - operatingProfitYoY (large positive => non-core boost risk)
  ocfToProfitRatio: number | null; // ocfCr / netProfitCr
  note: string;
}

export interface QuarterlyInflectionSignal {
  label: InflectionLabel;
  periodsAnalyzed: number;
  revenueStreak: number;
  epsStreak: number;
  marginTrendDeltaPct: number | null;
  turnaroundFromLoss: boolean;
  note: string;
}

export interface QuarterlyDilutionSignal {
  status: DilutionStatus;
  shareCapitalYoyPct: number | null;
  profitVsEpsGapPct: number | null; // netProfitYoY - epsYoY
  note: string;
}

export interface QuarterlySectorDrivers {
  // BFIs / Microfinance
  costOfFundsPct: number | null;
  costOfFundsDeltaPct: number | null;
  cdRatioPct: number | null;
  loanYoyPct: number | null;
  depositYoyPct: number | null;
  retainedPerShareRs: number | null; // proxy when explicit distributable profit isn't reported
  // Hydropower
  installedCapacityMw: number | null;
  revenuePerMwCr: number | null;
  interestToRevenuePct: number | null;
  interestToRevenueDeltaPct: number | null;
  // Insurance
  netPremiumCr: number | null;
  claimRatioPct: number | null;
  solvencyRatio: number | null;
  note: string;
}

export interface QuarterlyReactionAndBrokerSignal {
  priceRet30dPct: number | null;
  priceRet60dPct: number | null;
  priceRet90dPct: number | null;
  reactionGapPct: number | null; // earnings YoY - 60d price return (positive => uncrowded underreaction)
  uncrowdedSetup: boolean;
  smartBrokerLabel: BrokerFlowDivergenceLabel | null;
  smartNetValueCr: number | null;
  supportToLtpSmartAvgCost: number | null;
  supportToLtpTop5AvgCost: number | null;
  distanceFromSupCostPct: number | null;
  washRiskLevel: WashRiskLevel | null;
  note: string;
}

export interface OwnHistoricalValuationBand {
  status: OwnBandStatus;
  sampleCount: number;
  ownPeMedian: number | null;
  ownPeMin: number | null;
  ownPeMax: number | null;
  ownPeDiscountPct: number | null; // positive => cheaper than own median
  ownPbMedian: number | null;
  ownPbDiscountPct: number | null;
  note: string;
}

export interface QuarterlyHistoryPoint {
  periodLabel: string;
  fiscalYear: string;
  quarter: QuarterCode;
  publicationDate: string | null;
  revenueCr: number | null;
  operatingProfitCr: number | null;
  netProfitCr: number | null;
  eps: number | null;
  bvps: number | null;
  roePct: number | null;
  netMarginPct: number | null;
  ocfCr: number | null;
  nplPct: number | null;
  carPct: number | null;
}

export type EarlyArchetypeId =
  | 'operating_leverage'
  | 'reserve_compounder'
  | 'quality_low_band'
  | 'cash_flow_fortress'
  | 'deep_value_divergence';

export type EarlyArchetypeStatus = 'Strong' | 'Developing' | 'Weak' | 'Unavailable';

export interface QuarterlyDerivedRatios {
  ebitdaCr: number | null;
  interestCoverage: number | null;
  cashEarningsPerShare: number | null;
  priceToEbitda: number | null;
  reserveToCapitalRatio: number | null;
  retainedToCapitalPct: number | null;
  netDebtCr: number | null;
  netDebtToEquity: number | null;
  fcfYieldPct: number | null;
  ownerEarningsYieldPct: number | null;
  assetTurnover: number | null;
  leverageRatio: number | null;
}

export interface QuarterlyEarlySignal {
  id: EarlyArchetypeId;
  label: string;
  shortLabel: string;
  status: EarlyArchetypeStatus;
  score: number; // 0-100 confidence-adjusted
  evidenceMet: number;
  evidenceTotal: number;
  availableChecks: number;
  reasons: string[];
  missing: string[];
}

export type BuyZoneStatus =
  | 'In Buy Zone'
  | 'Near Buy Zone'
  | 'Above Zone'
  | 'Blocked (Trap)'
  | 'Unavailable';

export type TrendGuardState =
  | 'Base / Stabilizing'
  | 'Deep Oversold'
  | 'Falling Knife'
  | 'Extended'
  | 'Neutral'
  | 'Unavailable';

export type SniperActionTag = 'SNIPER BUY ZONE' | 'DIP WATCH' | 'WAIT';

export interface QuarterlyBuyZoneSignal {
  status: BuyZoneStatus;
  actionTag: SniperActionTag;
  buyZoneLow: number | null;
  buyZoneHigh: number | null;
  distanceToZonePct: number | null; // <=0 means at or below buyZoneHigh
  anchorsUsed: string[]; // e.g. ['MoS 15% Anchor', 'Own Median P/E', 'Sup->LTP Cost', '120d Support']
  high52w: number | null;
  low52w: number | null;
  drawdown52wPct: number | null; // negative % from 52w high
  support120d: number | null;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  trendState: TrendGuardState;
  note: string;
}

export interface SniperWatchItem {
  symbol: string;
  targetBuyPrice: number | null;
  thesisNote: string | null;
  primaryArchetype: string | null;
  earlySignalScore: number | null;
  alertEnabled: boolean;
  addedAt: string;
  updatedAt: string;
  // Live-enriched fields
  currentLtp?: number | null;
  effectiveTriggerPrice?: number | null;
  distancePct?: number | null;
  triggered?: boolean;
  buyZoneStatus?: BuyZoneStatus;
  actionTag?: SniperActionTag;
  trendState?: TrendGuardState;
}

export interface QuarterlyReportRow {
  symbol: string;
  companyName: string;
  sector: string;
  sectorGroup: SectorGroup;
  fiscalYear: string;
  quarter: QuarterCode;
  periodLabel: string;
  publicationDate: string | null;
  freshnessDays: number | null;

  ltp: number | null;
  isLiveLtp: boolean;
  paidUpCapitalCr: number | null;
  marketCapCr: number | null;
  capBasis: 'shares' | 'paid_up_proxy' | 'unavailable';
  capCategory: MarketCapCategory;
  pe: number | null;
  pb: number | null;
  peg: number | null;
  earningsYieldPct: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;

  sectorPeerCount: number;
  sectorPeerBasis: 'sector' | 'market_fallback' | 'insufficient';
  sectorPePercentile: number | null;
  sectorPbPercentile: number | null;

  // Core quarterly report metrics
  revenueCr: number | null;
  revenueYoyPct: number | null;
  revenueQoqPct: number | null;
  operatingProfitCr: number | null;
  operatingProfitYoyPct: number | null;
  operatingProfitQoqPct: number | null;
  netProfitCr: number | null;
  netProfitYoyPct: number | null;
  netProfitQoqPct: number | null;
  operatingMarginPct: number | null;
  netMarginPct: number | null;
  ebitCr: number | null;
  depreciationCr: number | null;
  interestExpenseCr: number | null;
  eps: number | null;
  epsYoyPct: number | null;
  epsQoqPct: number | null;
  bvps: number | null;
  bvpsYoyPct: number | null;
  roePct: number | null;
  roaPct: number | null;
  roicPct: number | null;
  roeQoqDeltaPct: number | null;
  ocfCr: number | null;
  capexCr: number | null;
  fcfCr: number | null;
  ownerEarningsCr: number | null;
  dividendYieldPct: number | null;
  payoutRatioPct: number | null;

  // Balance Sheet statement metrics
  netWorthCr: number | null;
  totalAssetsCr: number | null;
  totalLiabilitiesCr: number | null;
  reservesCr: number | null;
  retainedEarningsCr: number | null;
  outstandingShares: number | null;
  totalDebtCr: number | null;
  cashCr: number | null;
  currentAssetsCr: number | null;
  currentLiabilitiesCr: number | null;
  currentRatio: number | null;
  debtToEquity: number | null;
  depositsCr: number | null;
  loansCr: number | null;
  cdRatioPct: number | null;
  nplPct: number | null;
  nplQoqDeltaPct: number | null;
  carPct: number | null;
  netPremiumCr: number | null;
  claimRatioPct: number | null;
  solvencyRatio: number | null;

  // Derived BS/PL/CF ratios & Early Undervalued Archetype Signals
  derivedRatios: QuarterlyDerivedRatios;
  earlySignals: QuarterlyEarlySignal[];
  earlySignalScore: number; // 0-100
  earlySignalCount: number; // count of 'Strong' archetypes
  primaryArchetype: string; // e.g. 'Operating Leverage', 'Reserve Compounder', 'None'
  primaryArchetypeId: EarlyArchetypeId | null;

  // Buy-Zone & 52W Falling-Knife Guard
  buyZone: QuarterlyBuyZoneSignal;

  // Transparent scores (0–100)
  undervaluedScore: number;
  reportQualityScore: number;
  valuationScore: number;
  dataCoveragePct: number;
  verdict: QuarterlyVerdict;

  // 6 Expert Signals
  coreQuality: QuarterlyCoreQualitySignal;
  inflection: QuarterlyInflectionSignal;
  dilution: QuarterlyDilutionSignal;
  sectorDrivers: QuarterlySectorDrivers;
  reactionBroker: QuarterlyReactionAndBrokerSignal;
  ownValuationBand: OwnHistoricalValuationBand;

  // Plain-language digest
  missingGateReasons: string[];
  plainSummary: string;
  strengths: string[];
  watchouts: string[];
  dataQualityFlags: DataQualityFlag[];
  quarterlyHistory: QuarterlyHistoryPoint[];
}

export interface QuarterlyValidationBucket {
  verdict: string;
  label: string;
  count: number;
  matured3mCount: number;
  avgRet3mPct: number | null;
  hitRate3mPct: number | null;
  matured6mCount: number;
  avgRet6mPct: number | null;
  hitRate6mPct: number | null;
  matured12mCount: number;
  avgRet12mPct: number | null;
  hitRate12mPct: number | null;
}

export interface QuarterlyValidationResponse {
  status: 'empty' | 'insufficient_history' | 'validated';
  totalSnapshots: number;
  distinctDates: number;
  earliestDate: string | null;
  latestDate: string | null;
  buckets: QuarterlyValidationBucket[];
  note: string;
}

export interface QuarterlyReportsSummary {
  asOfDate: string | null;
  sessionMode: 'LIVE' | 'EOD';
  benchmarkFdRatePct: number;
  totalEvaluated: number;
  undervaluedImprovingCount: number;
  improvingWatchCount: number;
  fairMixedCount: number;
  weakOvervaluedCount: number;
  insufficientDataCount: number;
  oneOffRiskCount: number;
  dilutedCount: number;
  turnaroundCount: number;
  uncrowdedCount: number;
  earlySetupCount: number;
  multiArchetypeCount: number;
  archetypeCounts: Record<EarlyArchetypeId, number>;
  sniperBuyZoneCount: number;
  inBuyZoneCount: number;
  nearBuyZoneCount: number;
  fallingKnifeCount: number;
  lowCapCount: number;
  midCapCount: number;
  highCapCount: number;
  capThresholds: {
    lowMaxCr: number;
    midMaxCr: number;
    sampleCount: number;
  } | null;
  medianRevenueYoyPct: number | null;
  medianNetProfitYoyPct: number | null;
  quarterCounts: Record<string, number>;
  fiscalYears: string[];
  selectedFiscalYear: string;
  sectors: string[];
}

export interface QuarterlyReportsResponse {
  summary: QuarterlyReportsSummary;
  rows: QuarterlyReportRow[];
  validationSummary: QuarterlyValidationResponse;
  caveats: string[];
}
