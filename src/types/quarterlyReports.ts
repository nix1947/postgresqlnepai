import type { DataQualityFlag, QuarterCode, SectorGroup } from './fundamental.ts';

export type QuarterlyVerdict =
  | 'Undervalued & Improving'
  | 'Improving Watch'
  | 'Fair / Mixed'
  | 'Weak / Overvalued'
  | 'Insufficient Data';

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
  eps: number | null;
  epsYoyPct: number | null;
  epsQoqPct: number | null;
  bvps: number | null;
  bvpsYoyPct: number | null;
  roePct: number | null;
  roeQoqDeltaPct: number | null;
  ocfCr: number | null;
  debtToEquity: number | null;
  nplPct: number | null;
  nplQoqDeltaPct: number | null;
  carPct: number | null;

  // Transparent scores (0–100)
  undervaluedScore: number;
  reportQualityScore: number;
  valuationScore: number;
  dataCoveragePct: number;
  verdict: QuarterlyVerdict;

  // Plain-language digest
  plainSummary: string;
  strengths: string[];
  watchouts: string[];
  dataQualityFlags: DataQualityFlag[];
  quarterlyHistory: QuarterlyHistoryPoint[];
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
  medianRevenueYoyPct: number | null;
  medianNetProfitYoyPct: number | null;
  quarterCounts: Record<string, number>;
  sectors: string[];
}

export interface QuarterlyReportsResponse {
  summary: QuarterlyReportsSummary;
  rows: QuarterlyReportRow[];
  caveats: string[];
}
