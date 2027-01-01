export type AnnualReportSubmenu =
  | 'dashboard'
  | 'screener'
  | 'availability'
  | 'statements'
  | 'ratios'
  | 'valuation'
  | 'sector'
  | 'historical'
  | 'status';

export type AnnualDownloadStatus = 'downloaded' | 'pending' | 'failed';
export type AnnualExtractionStatus = 'extracted' | 'pending' | 'failed' | 'manual_review';
export type AnnualValidationStatus = 'valid' | 'warning' | 'error' | 'pending';
export type AnnualUnit = 'rupees' | 'thousands' | 'lakhs' | 'crores';

export interface AnnualCompanyRecord {
  symbol: string;
  companyName: string;
  companyId: string | null;
  securityId: string | null;
  sector: string;
  subSector: string | null;
  officialWebsite: string | null;
  irUrl: string | null;
  status: string;
  lastDiscoveredAt: string;
}

export interface AnnualReportDocumentRecord {
  id: string;
  symbol: string;
  fiscalYear: string;
  reportType: string;
  title: string;
  sourcePriority: number;
  sourceType: string;
  sourceUrl: string | null;
  localPath: string | null;
  sha256Hash: string | null;
  publicationDate: string | null;
  downloadStatus: AnnualDownloadStatus;
  extractionStatus: AnnualExtractionStatus;
  validationStatus: AnnualValidationStatus;
  isConsolidated: boolean;
  isAudited: boolean;
  reportingCurrency: string;
  reportingUnit: AnnualUnit;
  pageCount: number | null;
  version: number;
  errorMessage: string | null;
  lastCheckedAt: string;
  downloadedAt: string | null;
}

export interface AnnualBalanceSheetRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  isConsolidated: boolean;
  isAudited: boolean;
  reportingUnit: AnnualUnit;
  totalAssets: number | null;
  currentAssets: number | null;
  nonCurrentAssets: number | null;
  cashAndEquivalents: number | null;
  investments: number | null;
  loansAndReceivables: number | null;
  propertyPlantEquipment: number | null;
  intangibleAssets: number | null;
  totalLiabilities: number | null;
  borrowings: number | null;
  deposits: number | null;
  currentLiabilities: number | null;
  nonCurrentLiabilities: number | null;
  shareCapital: number | null;
  reserves: number | null;
  retainedEarnings: number | null;
  totalEquity: number | null;
  rawLabelsJson: Record<string, string>;
  pageRefsJson: Record<string, number>;
  validationStatus: AnnualValidationStatus;
}

export interface AnnualIncomeStatementRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  isConsolidated: boolean;
  isAudited: boolean;
  reportingUnit: AnnualUnit;
  revenue: number | null;
  operatingRevenue: number | null;
  otherIncome: number | null;
  investmentIncome: number | null;
  interestIncome: number | null;
  netInterestIncome: number | null;
  premiumIncome: number | null;
  operatingExpenses: number | null;
  employeeExpenses: number | null;
  financeCosts: number | null;
  depreciation: number | null;
  impairment: number | null;
  taxExpenses: number | null;
  ebitda: number | null;
  profitBeforeTax: number | null;
  profitAfterTax: number | null;
  eps: number | null;
  rawLabelsJson: Record<string, string>;
  pageRefsJson: Record<string, number>;
  validationStatus: AnnualValidationStatus;
}

export interface AnnualCashFlowRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  isConsolidated: boolean;
  reportingUnit: AnnualUnit;
  operatingCashFlow: number | null;
  investingCashFlow: number | null;
  financingCashFlow: number | null;
  netCashChange: number | null;
  openingCash: number | null;
  closingCash: number | null;
  rawLabelsJson: Record<string, string>;
  pageRefsJson: Record<string, number>;
  validationStatus: AnnualValidationStatus;
}

export interface AnnualChangesInEquityRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  reportingUnit: AnnualUnit;
  openingShareCapital: number | null;
  shareIssuance: number | null;
  bonusShares: number | null;
  rightsShares: number | null;
  dividendDistribution: number | null;
  reserveMovements: number | null;
  retainedEarnings: number | null;
  profitForYear: number | null;
  closingEquity: number | null;
  rawLabelsJson: Record<string, string>;
  pageRefsJson: Record<string, number>;
  validationStatus: AnnualValidationStatus;
}

export interface AnnualFinancialNotesRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  investmentsNote: string | null;
  borrowingsNote: string | null;
  relatedPartyNote: string | null;
  contingentLiabilitiesNote: string | null;
  provisionsNote: string | null;
  nplPct: number | null;
  carPct: number | null;
  costOfFundsPct: number | null;
  netInterestMarginPct: number | null;
  claimsRatioPct: number | null;
  solvencyRatio: number | null;
  insuranceContractLiabilities: number | null;
  generationCapacityMw: number | null;
  segmentReportingNote: string | null;
  accountingPoliciesNote: string | null;
  riskExposuresNote: string | null;
  auditorName: string | null;
  auditOpinion: string | null;
  emphasisOfMatter: string | null;
  keyAuditMatters: string | null;
  goingConcernObs: string | null;
  pageRefsJson: Record<string, number>;
}

export interface AnnualFinancialRatiosRecord {
  symbol: string;
  fiscalYear: string;
  sectorGroup: string;
  roePct: number | null;
  roaPct: number | null;
  roicPct: number | null;
  grossMarginPct: number | null;
  operatingMarginPct: number | null;
  netMarginPct: number | null;
  roiPct: number | null;
  revenueGrowthPct: number | null;
  epsGrowthPct: number | null;
  netProfitGrowthPct: number | null;
  bookValueGrowthPct: number | null;
  dividendGrowthPct: number | null;
  cagr3yProfitPct: number | null;
  cagr5yProfitPct: number | null;
  cagr10yProfitPct: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  quickRatio: number | null;
  interestCoverage: number | null;
  ocfToNetProfit: number | null;
  cashFlowGrowthPct: number | null;
  assetTurnover: number | null;
  inventoryTurnover: number | null;
  receivablesTurnover: number | null;
  workingCapitalEfficiency: number | null;
  notApplicableFields: string[];
}

export interface AnnualValuationAssumptions {
  discountRatePct: number;
  terminalGrowthPct: number;
  projectionYears: number;
  costOfEquityPct: number;
  payoutRatioPct: number;
}

export interface AnnualCompanyValuationRecord {
  symbol: string;
  fiscalYear: string;
  sectorGroup: string;
  sectorMethod: string;
  marketPrice: number | null;
  marketPriceDate: string | null;
  outstandingShares: number | null;
  eps: number | null;
  bvps: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  evToEbitda: number | null;
  dividendYieldPct: number | null;
  marketCapNpr: number | null;
  enterpriseValueNpr: number | null;
  dcfValue: number | null;
  ddmValue: number | null;
  residualIncomeValue: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;
  assumptions: AnnualValuationAssumptions;
}

export interface AnnualValidationCheckRecord {
  id: string;
  documentId: string | null;
  symbol: string;
  fiscalYear: string;
  checkName: string;
  status: AnnualValidationStatus;
  expectedValue: number | null;
  actualValue: number | null;
  diffValue: number | null;
  message: string;
  checkedAt: string;
}

export interface AnnualDashboardSummary {
  totalListedCompanies: number;
  companiesWithReports: number;
  companiesPendingReports: number;
  totalDownloadedReports: number;
  reportsAwaitingExtraction: number;
  extractionFailures: number;
  validationWarnings: number;
  latestFiscalYear: string;
  fiscalYearCoverage: Array<{
    fiscalYear: string;
    companiesCovered: number;
    downloadedCount: number;
    extractedCount: number;
    pendingCount: number;
  }>;
  sectorBreakdown: Array<{
    sector: string;
    totalCompanies: number;
    withReports: number;
    coveragePct: number;
  }>;
  lastScanAt: string | null;
  lastScanStatus: string;
  nextScheduledScan: string;
  timezone: string;
}

export interface AnnualAvailabilityRow {
  symbol: string;
  companyName: string;
  sector: string;
  officialWebsite: string | null;
  fiscalYear: string;
  publicationDate: string | null;
  downloadStatus: AnnualDownloadStatus;
  extractionStatus: AnnualExtractionStatus;
  validationStatus: AnnualValidationStatus;
  documentId: string | null;
  sourceUrl: string | null;
  sourceType?: string | null;
  hasLocalPdf: boolean;
  isSynced: boolean;
  isAudited: boolean;
  isConsolidated: boolean;
  errorMessage: string | null;
}

export interface AnnualMonitorStatusResponse {
  lastScanAt: string | null;
  lastSuccessfulScanAt: string | null;
  lastDownloadedAt: string | null;
  lastDownloadedLabel: string | null;
  nextScheduledScan: string;
  cronExpression: string;
  timezone: string;
  isRunning: boolean;
  summary: {
    pendingCount: number;
    failedDownloadCount: number;
    extractionErrorCount: number;
    validationErrorCount: number;
    manualReviewCount: number;
  };
  recentLogs: Array<{
    id: string;
    symbol: string | null;
    fiscalYear: string | null;
    action: string;
    status: string;
    sourceUrl: string | null;
    message: string | null;
    createdAt: string;
  }>;
  validationIssues: AnnualValidationCheckRecord[];
}

export type AnnualScreenerPresetId =
  | 'all'
  | 'undervalued'
  | 'growth'
  | 'compounders'
  | 'garp'
  | 'dividend'
  | 'turnaround'
  | 'safe_bs';

export type AnnualScreenerVerdict =
  | 'Deep Value'
  | 'Quality Compounder'
  | 'GARP'
  | 'Dividend Value'
  | 'Turnaround'
  | 'Watch / Fair'
  | 'Value Trap Risk'
  | 'Data Review';

export interface AnnualScreenerCheck {
  key: string;
  label: string;
  passed: boolean | null;
  detail: string;
}

export interface AnnualScreenerPillarScores {
  valuation: number | null;
  growth: number | null;
  quality: number | null;
  safety: number | null;
}

export interface AnnualScreenerYearPoint {
  fiscalYear: string;
  bsYear: number;
  revenue: number | null;
  profitAfterTax: number | null;
  operatingCashFlow: number | null;
  totalAssets: number | null;
  totalEquity: number | null;
  eps: number | null;
  bvps: number | null;
  roePct: number | null;
  roaPct: number | null;
  netMarginPct: number | null;
  operatingMarginPct: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  dividendTotalPct: number | null;
  cashDividendPct: number | null;
}

export interface AnnualScreenerRow {
  symbol: string;
  companyName: string;
  sector: string;
  sectorGroup: string;
  latestFiscalYear: string;
  yearsAvailable: number;
  fiscalYears: string[];
  marketPrice: number | null;
  marketPriceDate: string | null;
  eps: number | null;
  bvps: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  justifiedPb: number | null;
  pbVsJustifiedRatio: number | null;
  evToEbitda: number | null;
  dividendYieldPct: number | null;
  latestTotalDividendPct: number | null;
  dividendYearsCount: number;
  intrinsicValue: number | null;
  dcfValue: number | null;
  ddmValue: number | null;
  residualIncomeValue: number | null;
  marginOfSafetyPct: number | null;
  buyZoneLow: number | null;
  buyZoneHigh: number | null;
  inBuyZone: boolean;
  revenueLatest: number | null;
  patLatest: number | null;
  ocfLatest: number | null;
  roePct: number | null;
  avgRoePct: number | null;
  roaPct: number | null;
  roicPct: number | null;
  netMarginPct: number | null;
  operatingMarginPct: number | null;
  ocfToPat: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  interestCoverage: number | null;
  nplPct: number | null;
  carPct: number | null;
  revGrowthYoyPct: number | null;
  patGrowthYoyPct: number | null;
  epsGrowthYoyPct: number | null;
  revCagrPct: number | null;
  revCagrYears: number;
  patCagrPct: number | null;
  patCagrYears: number;
  patCagr3yPct: number | null;
  patCagr5yPct: number | null;
  epsCagrPct: number | null;
  bvpsCagrPct: number | null;
  profitableYears: number;
  patReportedYears: number;
  fScore: number;
  fScoreMax: number;
  checks: AnnualScreenerCheck[];
  totalScore: number | null;
  pillars: AnnualScreenerPillarScores;
  dataConfidencePct: number;
  verdict: AnnualScreenerVerdict;
  highlights: string[];
  auditOpinion: string | null;
  auditFlags: string[];
  dataQualityFlags: string[];
  matchedPresets: AnnualScreenerPresetId[];
  latestDocumentId: string | null;
  history: AnnualScreenerYearPoint[];
}

export interface AnnualScreenerSummary {
  totalCompaniesScreened: number;
  multiYearCompanies: number;
  undervaluedCount: number;
  growthCount: number;
  compounderCount: number;
  garpCount: number;
  dividendCount: number;
  turnaroundCount: number;
  safeBsCount: number;
  inBuyZoneCount: number;
  dataReviewCount: number;
}

export interface AnnualScreenerQuery {
  preset?: AnnualScreenerPresetId;
  search?: string;
  sector?: string;
  minYears?: number;
  minScore?: number;
  maxPe?: number;
  maxPb?: number;
  minRoe?: number;
  minMos?: number;
  minPatCagr?: number;
  minRevCagr?: number;
  maxDebtToEquity?: number;
  minDivYield?: number;
  minConfidence?: number;
  hideDataReview?: boolean;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface AnnualScreenerResponse {
  rows: AnnualScreenerRow[];
  summary: AnnualScreenerSummary;
  sectors: string[];
  generatedAt: string;
}

