import type { SectorGroup } from './fundamental';
import type { WashRiskLevel, BrokerFlowDivergenceLabel } from './smartBrokerGuard';

export type EarlyCompounderStage =
  | 'Pre-Rerating Setup'
  | 'Early Compounder'
  | 'Quality Watch'
  | 'Extended / Wait';

export type PeerComparisonBasis = 'sector' | 'market_fallback';

export interface EarlyCompounderCandidate {
  symbol: string;
  companyName: string;
  sector: string;
  sectorGroup: SectorGroup;
  ltp: number | null;
  sessionMode: 'LIVE' | 'EOD';
  score: number; // 0..100
  stage: EarlyCompounderStage;
  dataCoveragePct: number; // 0..100 honest indicator of how many inputs are populated
  peerBasis: PeerComparisonBasis;
  peerCount: number;

  // 5 Zero-Hardcode Signal Pillars
  pillars: {
    divergence: number; // 0..25
    sectorRelative: number; // 0..25
    operatingLeverage: number; // 0..20
    brokerConfluence: number; // 0..20
    kbValidation: number; // 0..10
  };

  // Pillar 1: Fundamental-vs-Price Divergence
  epsYoyPct: number | null;
  epsQoqPct: number | null;
  netProfitYoyPct: number | null;
  bvpsYoyPct: number | null;
  roePct: number | null;
  ret60dPct: number | null;
  ret120dPct: number | null;
  rangeContractionRatio: number | null; // < 0.85 means tight base / VCP

  // Pillar 2: Sector-Relative Percentiles (0..100, 100 = cheapest/strongest vs peers)
  pe: number | null;
  pb: number | null;
  peg: number | null;
  peSectorPct: number | null;
  pbSectorPct: number | null;
  pegSectorPct: number | null;
  eySpreadSectorPct: number | null;

  // Pillar 3: Operating Leverage / Balance Sheet
  revenueYoyPct: number | null;
  operatingProfitYoyPct: number | null;
  netMarginPct: number | null;
  debtToEquity: number | null;
  nplPct: number | null;
  carPct: number | null;
  ocfToProfitRatio: number | null;
  creditRating: string | null;
  ratingOutlook: string | null;

  // Pillar 4: Smart Broker + Lock-In Confluence
  turnoverRankPct: number | null; // lower = less crowded
  smartNetValueCr: number | null;
  herdNetValueCr: number | null;
  divergenceLabel: BrokerFlowDivergenceLabel | null;
  washRiskLevel: WashRiskLevel | null;
  supportToLtpTop5AvgCost: number | null;
  distanceToSupCostPct: number | null; // negative = trading below smart money cost!
  lockInOverhangFlag: boolean;

  reasons: string[];
  caveats: string[];
}

export interface EarlyCompounderResponse {
  asOfDate: string | null;
  sessionMode: 'LIVE' | 'EOD';
  benchmarkFdRatePct: number;
  totalEvaluated: number;
  qualifyingCount: number;
  candidates: EarlyCompounderCandidate[];
  validationSummary: EarlyCompounderValidationResponse;
  methodologyNote: string;
}

export interface EarlyCompounderValidationBucket {
  bucket: '75+' | '60-74' | '<60';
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

export interface EarlyCompounderValidationResponse {
  status: 'validated' | 'insufficient_history' | 'empty';
  totalSnapshots: number;
  distinctDates: number;
  earliestDate: string | null;
  latestDate: string | null;
  buckets: EarlyCompounderValidationBucket[];
  note: string;
}
