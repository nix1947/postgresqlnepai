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

export type DecisionTag = 'BUY' | 'WATCH' | 'WAIT' | 'AVOID';

export type BalanceSheetRiskFlag =
  | 'Healthy'
  | 'Watch'
  | 'Negative Reserve'
  | 'Debt Stress'
  | 'Severe Risk'
  | 'Unavailable';

export interface QuarterlyBalanceSheetRisk {
  flag: BalanceSheetRiskFlag;
  isHardRisk: boolean; // Blocks Undervalued & Improving, Strong archetypes, and Buy Zone
  hasNegativeReserve: boolean;
  hasNegativeRetained: boolean;
  hasHighDebt: boolean;
  hasWeakCoverage: boolean;
  riskReasons: string[];
  note: string;
}

export type DividendCapacityStatus =
  | 'Strong (≥15%)'
  | 'Moderate (5–15%)'
  | 'Low (<5%)'
  | 'Blocked'
  | 'Unavailable';

export type DividendCapacityBasis =
  | 're_plus_rem_np'
  | 'retained_only'
  | 'np_proxy'
  | 'blocked'
  | 'unavailable';

export interface QuarterlyDividendCapacity {
  status: DividendCapacityStatus;
  basis: DividendCapacityBasis;
  estDividendPct: number | null; // Conservative estimate % on Paid-Up Capital (face value Rs 100)
  distributablePoolPct: number | null; // Clamped (>=0) (RE + Remaining FY Adj. NP) / Paid-Up % (no double-count)
  rePlusRemNpToCapPct: number | null; // Unclamped (RE + Remaining FY Adj. NP) / Paid-Up % (after 21% NRB res. for BFIs)
  rePlusNpToCapPct: number | null; // Legacy raw (RE + NP) / Paid-Up % (note: double-counts YTD NP on NFRS balance sheets)
  retainedToCapPct: number | null; // True NFRS current Retained Earnings / Paid-Up % (already includes YTD NP)
  annualizedNpToCapPct: number | null; // Annualized Net Profit / Paid-Up %
  impliedYieldPct: number | null; // estDividendPct * (100 / LTP) if LTP known (cash-equivalent face yield)
  note: string;
}

export type GrowthMomentumLabel =
  | 'Accelerating'
  | 'Recovering'
  | 'Slowing'
  | 'Contracting'
  | 'Turnaround'
  | 'Mixed'
  | 'Unavailable';

export type EpsSourceKind =
  | 'reported_ttm'
  | 'computed_ttm'
  | 'annual_filing'
  | 'raw_quarter'
  | 'annualized_fallback'
  | 'unavailable';

export type QoqCalculationBasis = 'standalone' | 'raw_filing' | 'unavailable';

export interface GrowthMetricComparison {
  current: number | null;
  prevQuarter: number | null;
  prevYearSameQ: number | null;
  qoqPct: number | null;
  qoqDelta: number | null; // for pp/ratio metrics (ROE, NPL)
  yoyPct: number | null;
  yoyDelta: number | null;
  rawFilingQoqPct?: number | null; // raw cumulative filing diff for transparency
  turnaroundQoq?: boolean;
  turnaroundYoy?: boolean;
}

export interface QuarterlyPeriodGrowth {
  currentPeriodLabel: string;
  prevPeriodLabel: string | null;
  yoyPeriodLabel: string | null;
  qoqBasis: QoqCalculationBasis;
  momentum: GrowthMomentumLabel;
  note: string;
  // Flow metrics (standalone quarter subtracted when same-FY prior YTD exists)
  revenue: GrowthMetricComparison;
  operatingProfit: GrowthMetricComparison;
  netProfit: GrowthMetricComparison;
  eps: GrowthMetricComparison;
  // Balance-sheet & ratio metrics (stock items compared filing-to-filing)
  reserves: GrowthMetricComparison;
  retainedEarnings: GrowthMetricComparison;
  bvps: GrowthMetricComparison;
  netWorth: GrowthMetricComparison;
  debt: GrowthMetricComparison;
  roePct: GrowthMetricComparison;
  nplPct: GrowthMetricComparison;
}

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
  peTtm: number | null;
  pb: number | null;
  peg: number | null;
  earningsYieldPct: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;

  sectorPeerCount: number;
  sectorPeerBasis: 'sector' | 'market_fallback' | 'insufficient';
  sectorPePercentile: number | null;
  sectorAvgPe: number | null;
  sectorMedianPe: number | null;
  sectorPePeerCount: number;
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
  epsTtm: number | null;
  epsRawQuarter: number | null; // Non-annualized actual Q1/Q2/Q3 EPS (e.g. EBL Q1 = 8.70)
  epsAnnualized: number | null;
  epsSource: EpsSourceKind;
  epsSourceLabel: string;
  epsTtmPeriod: string | null;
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

  // Balance-Sheet Reserve/Debt Risk Guard & Dividend Capacity (on Paid-Up Capital)
  balanceSheetRisk: QuarterlyBalanceSheetRisk;
  dividendCapacity: QuarterlyDividendCapacity;
  decision: DecisionTag;

  // True Quarter-to-Quarter (standalone YTD-adjusted) & Year-over-Year Growth
  periodGrowth: QuarterlyPeriodGrowth;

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
  avoidRiskCount: number;
  negReserveCount: number;
  debtStressCount: number;
  highDivCapacityCount: number;
  avgEstDividendPct: number | null;
  epsTtmCoverageCount: number;
  epsRawQuarterCount: number;
  epsAnnualizedFallbackCount: number;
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
