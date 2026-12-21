import crypto from 'node:crypto';

export type ValidationSeverity = 'info' | 'warning' | 'error';

export interface DataQualityIssue {
  dataset: string;
  recordKey: string;
  severity: ValidationSeverity;
  ruleCode: string;
  message: string;
  sourceWebsite?: string;
}

export interface ValidationOutcome<T> {
  valid: boolean;
  sanitized: T | null;
  issues: DataQualityIssue[];
}

export const SOURCE_PRIORITY_RANK: Record<string, number> = {
  company_official: 100,
  official_website: 100,
  'nepalstock.com.np': 90,
  nepse_official: 90,
  nepse: 90,
  'sebon.gov.np': 90,
  sebon: 90,
  'nrb.org.np': 90,
  nrb: 90,
  'mof.gov.np': 90,
  mof: 90,
  'cdsc.com.np': 80,
  cdsc: 80,
  'nia.gov.np': 80,
  nia: 80,
  'icranepal.com': 80,
  'careratingsnepal.com': 80,
  'sharesansar.com': 50,
  sharesansar: 50,
  'merolagani.com': 40,
  merolagani: 40,
  'nepsealpha.com': 30,
  nepsealpha: 30,
  third_party_archive: 30,
  ai_distilled: 15,
};

export function resolveSourcePriority(source?: string | null): number {
  if (!source) return 20;
  const lower = String(source).trim().toLowerCase();
  if (SOURCE_PRIORITY_RANK[lower] !== undefined) {
    return SOURCE_PRIORITY_RANK[lower];
  }
  for (const [key, rank] of Object.entries(SOURCE_PRIORITY_RANK)) {
    if (lower.includes(key)) return rank;
  }
  return 20;
}

export function normalizeSymbol(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = String(raw)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned || cleaned.length > 16) return null;
  return cleaned;
}

export function normalizeFiscalYear(raw?: string | null): string | null {
  if (!raw) return null;
  const text = String(raw).trim();
  const match = text.match(/(?:FY\s*)?(\d{4})\s*[-/]\s*(\d{2,4})/i);
  if (!match) return null;
  const startYear = match[1];
  const endPart = match[2].length >= 2 ? match[2].slice(-2) : match[2].padStart(2, '0');
  return `${startYear}/${endPart}`;
}

export function normalizeQuarter(raw?: string | null): 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Annual' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'Q1' || s.includes('1ST') || s.includes('FIRST')) return 'Q1';
  if (s === 'Q2' || s.includes('2ND') || s.includes('SECOND')) return 'Q2';
  if (s === 'Q3' || s.includes('3RD') || s.includes('THIRD')) return 'Q3';
  if (s === 'Q4' || s.includes('4TH') || s.includes('FOURTH')) return 'Q4';
  if (s.includes('ANNUAL') || s === 'FY') return 'Annual';
  return 'Q4';
}

export function computeFiscalSortKey(fiscalYear: string, quarter: string): number {
  const normalizedFy = normalizeFiscalYear(fiscalYear);
  const baseYear = normalizedFy ? Number.parseInt(normalizedFy.slice(0, 4), 10) : 0;
  const qMap: Record<string, number> = { Q1: 1, Q2: 2, Q3: 3, Q4: 4, Annual: 5 };
  const qNum = qMap[normalizeQuarter(quarter)] ?? 4;
  return baseYear * 100 + qNum;
}

export function normalizeIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'n/a') return null;

  const isoPrefix = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoPrefix) {
    const year = Number(isoPrefix[1]);
    const month = Number(isoPrefix[2]);
    const day = Number(isoPrefix[3]);
    if (year >= 1950 && year <= 2150 && month >= 1 && month <= 12 && day >= 1 && day <= 32) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function sanitizeFiniteNumber(raw: unknown, opts?: { min?: number; max?: number }): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned =
    typeof raw === 'string'
      ? Number(raw.replace(/[,\s%]/g, '').replace(/^\((.+)\)$/, '-$1'))
      : Number(raw);
  if (!Number.isFinite(cleaned)) return null;
  if (opts?.min !== undefined && cleaned < opts.min) return null;
  if (opts?.max !== undefined && cleaned > opts.max) return null;
  return cleaned;
}

export function sanitizeFiniteInt(raw: unknown, opts?: { min?: number; max?: number }): number | null {
  const num = sanitizeFiniteNumber(raw, opts);
  if (num === null) return null;
  return Math.round(num);
}

export function deterministicId(parts: Array<string | number | null | undefined>): string {
  const key = parts.map((p) => String(p ?? '').trim()).join('|');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 32);
}

export function shouldOverwriteValue(
  existingPriority: number,
  existingValue: unknown,
  incomingPriority: number,
  incomingValue: unknown
): boolean {
  const incomingHasValue =
    incomingValue !== null &&
    incomingValue !== undefined &&
    (typeof incomingValue !== 'string' || incomingValue.trim().length > 0);
  if (!incomingHasValue) return false;

  const existingHasValue =
    existingValue !== null &&
    existingValue !== undefined &&
    (typeof existingValue !== 'string' || existingValue.trim().length > 0);
  if (!existingHasValue) return true;

  return incomingPriority >= existingPriority;
}

export interface CompanyProfileInput {
  symbol: string;
  companyName: string;
  sector?: string;
  sectorGroup?: string;
  industry?: string | null;
  businessOverview?: string | null;
  companyId?: string | null;
  paidUpCapitalNpr?: number | null;
  listedShares?: number | null;
  faceValue?: number | null;
  promoterPct?: number | null;
  publicPct?: number | null;
  promoterShares?: number | null;
  publicShares?: number | null;
  registrar?: string | null;
  website?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  listingDate?: string | null;
  sourceWebsite?: string;
  sourceUrl?: string | null;
  collectedAt?: string;
  sourcePriority?: number;
  profileJson?: string;
}

export function validateCompanyProfile(input: CompanyProfileInput): ValidationOutcome<
  Required<Omit<CompanyProfileInput, 'industry' | 'businessOverview' | 'companyId' | 'paidUpCapitalNpr' | 'listedShares' | 'faceValue' | 'promoterPct' | 'publicPct' | 'promoterShares' | 'publicShares' | 'registrar' | 'website' | 'email' | 'phone' | 'address' | 'listingDate' | 'sourceUrl'>> & {
    industry: string | null;
    businessOverview: string | null;
    companyId: string | null;
    paidUpCapitalNpr: number | null;
    listedShares: number | null;
    faceValue: number | null;
    promoterPct: number | null;
    publicPct: number | null;
    promoterShares: number | null;
    publicShares: number | null;
    registrar: string | null;
    website: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    listingDate: string | null;
    sourceUrl: string | null;
    updatedAt: string;
    validationStatus: string;
  }
> {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) {
    issues.push({
      dataset: 'company_profiles',
      recordKey: String(input.symbol || 'unknown'),
      severity: 'error',
      ruleCode: 'INVALID_SYMBOL',
      message: `Invalid company symbol "${input.symbol}"`,
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }

  const companyName = String(input.companyName || '').trim() || symbol;
  const promoterPct = sanitizeFiniteNumber(input.promoterPct, { min: 0, max: 100 });
  const publicPct = sanitizeFiniteNumber(input.publicPct, { min: 0, max: 100 });
  if (promoterPct !== null && publicPct !== null && Math.abs(promoterPct + publicPct - 100) > 2.5) {
    issues.push({
      dataset: 'company_profiles',
      recordKey: symbol,
      severity: 'warning',
      ruleCode: 'SHAREHOLDING_SUM_MISMATCH',
      message: `Promoter (${promoterPct}%) + Public (${publicPct}%) deviates from 100%`,
      sourceWebsite: input.sourceWebsite,
    });
  }

  const now = new Date().toISOString();
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const sourcePriority = input.sourcePriority ?? resolveSourcePriority(sourceWebsite);

  return {
    valid: true,
    issues,
    sanitized: {
      symbol,
      companyName,
      sector: String(input.sector || 'Other').trim() || 'Other',
      sectorGroup: String(input.sectorGroup || input.sector || 'Other').trim() || 'Other',
      industry: input.industry ? String(input.industry).trim() : null,
      businessOverview: input.businessOverview ? String(input.businessOverview).trim() : null,
      companyId: input.companyId ? String(input.companyId).trim() : null,
      paidUpCapitalNpr: sanitizeFiniteNumber(input.paidUpCapitalNpr, { min: 0 }),
      listedShares: sanitizeFiniteInt(input.listedShares, { min: 0 }),
      faceValue: sanitizeFiniteNumber(input.faceValue, { min: 1, max: 10000 }),
      promoterPct,
      publicPct,
      promoterShares: sanitizeFiniteInt(input.promoterShares, { min: 0 }),
      publicShares: sanitizeFiniteInt(input.publicShares, { min: 0 }),
      registrar: input.registrar ? String(input.registrar).trim() : null,
      website: input.website ? String(input.website).trim() : null,
      email: input.email ? String(input.email).trim() : null,
      phone: input.phone ? String(input.phone).trim() : null,
      address: input.address ? String(input.address).trim() : null,
      listingDate: normalizeIsoDate(input.listingDate),
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      collectedAt: input.collectedAt || now,
      updatedAt: now,
      validationStatus: issues.some((i) => i.severity === 'warning') ? 'NeedsReview' : 'Verified',
      sourcePriority,
      profileJson: input.profileJson || '{}',
    },
  };
}

export interface FinancialLineInput {
  symbol: string;
  statementType: 'balance_sheet' | 'profit_loss' | 'cash_flow' | 'key_ratios' | 'other';
  section: string;
  particulars: string;
  fiscalYear: string;
  quarter: string;
  periodLabel?: string;
  rawValue?: string | null;
  numericValue?: number | null;
  unit?: string | null;
  sourceWebsite: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
  reportingDate?: string | null;
}

export function validateFinancialStatementLine(input: FinancialLineInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const fiscalYear = normalizeFiscalYear(input.fiscalYear);
  const particulars = String(input.particulars || '').trim();
  if (!symbol || !fiscalYear || !particulars) {
    issues.push({
      dataset: 'financial_statement_lines',
      recordKey: `${input.symbol}|${input.fiscalYear}|${input.particulars}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol, valid fiscal year, and particulars are required for financial statement line',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const quarter = normalizeQuarter(input.quarter);
  const sortKey = computeFiscalSortKey(fiscalYear, quarter);
  const numericValue = sanitizeFiniteNumber(
    input.numericValue !== undefined ? input.numericValue : input.rawValue
  );
  const now = new Date().toISOString();
  const id = deterministicId([symbol, input.statementType, input.section, particulars, fiscalYear, quarter]);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      statementType: input.statementType,
      section: String(input.section || input.statementType).trim(),
      particulars,
      fiscalYear,
      quarter,
      periodLabel: String(input.periodLabel || `${quarter} ${fiscalYear}`).trim(),
      sortKey,
      rawValue: input.rawValue !== undefined && input.rawValue !== null ? String(input.rawValue).trim() : null,
      numericValue,
      unit: input.unit ? String(input.unit).trim() : null,
      sourceWebsite: String(input.sourceWebsite || 'sharesansar.com').trim(),
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(input.sourceWebsite),
      reportingDate: normalizeIsoDate(input.reportingDate),
      collectedAt: now,
      updatedAt: now,
      validationStatus: numericValue === null && !input.rawValue ? 'Incomplete' : 'Verified',
    },
  };
}

export interface CorporateAnnouncementInput {
  id?: string;
  symbol: string;
  category: string;
  title: string;
  slug?: string | null;
  publishedDate?: string | null;
  bodyText?: string | null;
  attachmentUrls?: string[];
  sourceWebsite?: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
}

export function validateCorporateAnnouncement(input: CorporateAnnouncementInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const title = String(input.title || '').trim();
  if (!symbol || !title) {
    issues.push({
      dataset: 'corporate_announcements',
      recordKey: `${input.symbol}|${input.title}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol and title are required for corporate announcement',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const category = String(input.category || 'announcement').trim().toLowerCase();
  const publishedDate = normalizeIsoDate(input.publishedDate);
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const now = new Date().toISOString();
  const id =
    input.id ||
    deterministicId([symbol, category, title.toLowerCase(), publishedDate || '', input.sourceUrl || '']);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      category,
      title,
      slug: input.slug ? String(input.slug).trim() : null,
      publishedDate,
      bodyText: input.bodyText ? String(input.bodyText).trim() : null,
      attachmentUrlsJson: JSON.stringify(Array.isArray(input.attachmentUrls) ? input.attachmentUrls : []),
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: 'Verified',
    },
  };
}

export interface DividendHistoryInput {
  id?: string;
  symbol: string;
  fiscalYear: string;
  bonusPct?: number | null;
  cashPct?: number | null;
  totalPct?: number | null;
  announcementDate?: string | null;
  bookClosureDate?: string | null;
  distributionDate?: string | null;
  bonusListingDate?: string | null;
  sourceWebsite?: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
}

export function validateDividendHistory(input: DividendHistoryInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const fiscalYear = normalizeFiscalYear(input.fiscalYear) || String(input.fiscalYear || '').trim();
  if (!symbol || !fiscalYear) {
    issues.push({
      dataset: 'dividend_history',
      recordKey: `${input.symbol}|${input.fiscalYear}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol and fiscal year are required for dividend record',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const bonusPct = sanitizeFiniteNumber(input.bonusPct, { min: 0, max: 1000 });
  const cashPct = sanitizeFiniteNumber(input.cashPct, { min: 0, max: 5000 });
  let totalPct = sanitizeFiniteNumber(input.totalPct, { min: 0, max: 5000 });
  if (totalPct === null && (bonusPct !== null || cashPct !== null)) {
    totalPct = Number(((bonusPct ?? 0) + (cashPct ?? 0)).toFixed(4));
  }
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol, fiscalYear, bonusPct ?? '', cashPct ?? '']);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      fiscalYear,
      bonusPct,
      cashPct,
      totalPct,
      announcementDate: normalizeIsoDate(input.announcementDate),
      bookClosureDate: normalizeIsoDate(input.bookClosureDate),
      distributionDate: normalizeIsoDate(input.distributionDate),
      bonusListingDate: normalizeIsoDate(input.bonusListingDate),
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: totalPct === null ? 'Incomplete' : 'Verified',
    },
  };
}

export interface AgmHistoryInput {
  id?: string;
  symbol: string;
  agmLabel: string;
  fiscalYear?: string | null;
  meetingDate?: string | null;
  bookClosureDate?: string | null;
  venueTime?: string | null;
  agenda?: string | null;
  resolutions?: string | null;
  noticeUrl?: string | null;
  sourceWebsite?: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
}

export function validateAgmHistory(input: AgmHistoryInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const agmLabel = String(input.agmLabel || '').trim();
  if (!symbol || !agmLabel) {
    issues.push({
      dataset: 'agm_history',
      recordKey: `${input.symbol}|${input.agmLabel}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol and AGM label are required',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const fiscalYear = normalizeFiscalYear(input.fiscalYear) || (input.fiscalYear ? String(input.fiscalYear).trim() : null);
  const meetingDate = normalizeIsoDate(input.meetingDate);
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol, agmLabel, meetingDate || fiscalYear || '']);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      agmLabel,
      fiscalYear,
      meetingDate,
      bookClosureDate: normalizeIsoDate(input.bookClosureDate),
      venueTime: input.venueTime ? String(input.venueTime).trim() : null,
      agenda: input.agenda ? String(input.agenda).trim() : null,
      resolutions: input.resolutions ? String(input.resolutions).trim() : null,
      noticeUrl: input.noticeUrl ? String(input.noticeUrl).trim() : null,
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: 'Verified',
    },
  };
}

export interface RightShareHistoryInput {
  id?: string;
  symbol: string;
  ratioValue: string;
  ratioPct?: number | null;
  totalUnits?: number | null;
  issuePrice?: number | null;
  openingDate?: string | null;
  closingDate?: string | null;
  bookClosureDate?: string | null;
  listingDate?: string | null;
  approvalStatus?: string | null;
  allotmentDetails?: string | null;
  issueManager?: string | null;
  announcementUrl?: string | null;
  sourceWebsite?: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
}

export function validateRightShareHistory(input: RightShareHistoryInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const ratioValue = String(input.ratioValue || '').trim();
  if (!symbol || !ratioValue) {
    issues.push({
      dataset: 'right_share_history',
      recordKey: `${input.symbol}|${input.ratioValue}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol and ratio are required for right share record',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const bookClosureDate = normalizeIsoDate(input.bookClosureDate);
  const openingDate = normalizeIsoDate(input.openingDate);
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol, ratioValue, bookClosureDate || openingDate || '']);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      ratioValue,
      ratioPct: sanitizeFiniteNumber(input.ratioPct, { min: 0, max: 5000 }),
      totalUnits: sanitizeFiniteNumber(input.totalUnits, { min: 0 }),
      issuePrice: sanitizeFiniteNumber(input.issuePrice, { min: 1 }),
      openingDate,
      closingDate: normalizeIsoDate(input.closingDate),
      bookClosureDate,
      listingDate: normalizeIsoDate(input.listingDate),
      approvalStatus: input.approvalStatus ? String(input.approvalStatus).trim() : null,
      allotmentDetails: input.allotmentDetails ? String(input.allotmentDetails).trim() : null,
      issueManager: input.issueManager ? String(input.issueManager).trim() : null,
      announcementUrl: input.announcementUrl ? String(input.announcementUrl).trim() : null,
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: 'Verified',
    },
  };
}

export interface AuctionHistoryInput {
  id?: string;
  symbol: string;
  shareType: string;
  totalAuctionUnits?: number | null;
  totalAllotted?: number | null;
  cutOffPrice?: number | null;
  bidOpeningDate?: string | null;
  openingDate?: string | null;
  closingDate?: string | null;
  issueManager?: string | null;
  announcementUrl?: string | null;
  sourceWebsite?: string;
  sourceUrl?: string | null;
  sourcePriority?: number;
}

export function validateAuctionHistory(input: AuctionHistoryInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  if (!symbol) {
    issues.push({
      dataset: 'auction_history',
      recordKey: String(input.symbol || ''),
      severity: 'error',
      ruleCode: 'INVALID_SYMBOL',
      message: 'Valid symbol is required for auction record',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const shareType = String(input.shareType || 'Public').trim();
  const openingDate = normalizeIsoDate(input.openingDate);
  const sourceWebsite = String(input.sourceWebsite || 'sharesansar.com').trim();
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol, shareType, openingDate || input.closingDate || '']);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      shareType,
      totalAuctionUnits: sanitizeFiniteNumber(input.totalAuctionUnits, { min: 0 }),
      totalAllotted: sanitizeFiniteNumber(input.totalAllotted, { min: 0 }),
      cutOffPrice: sanitizeFiniteNumber(input.cutOffPrice, { min: 0 }),
      bidOpeningDate: normalizeIsoDate(input.bidOpeningDate),
      openingDate,
      closingDate: normalizeIsoDate(input.closingDate),
      issueManager: input.issueManager ? String(input.issueManager).trim() : null,
      announcementUrl: input.announcementUrl ? String(input.announcementUrl).trim() : null,
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: 'Verified',
    },
  };
}

export interface AnnualReportInput {
  id?: string;
  symbol: string;
  fiscalYear: string;
  publicationYear?: number | null;
  title: string;
  documentUrl: string;
  localArchivePath?: string | null;
  sha256?: string | null;
  sourceType?: 'company_official' | 'regulatory_filing' | 'third_party_archive' | string;
  sourcePriority?: number;
  annualFinancialsJson?: string | null;
  mdaSummary?: string | null;
  auditorReportSummary?: string | null;
  corporateGovernanceSummary?: string | null;
  businessPerformanceSummary?: string | null;
  riskDisclosuresJson?: string | null;
  futureOutlookSummary?: string | null;
  extractionStatus?: string;
}

export function validateAnnualReport(input: AnnualReportInput) {
  const issues: DataQualityIssue[] = [];
  const symbol = normalizeSymbol(input.symbol);
  const fiscalYear = normalizeFiscalYear(input.fiscalYear) || String(input.fiscalYear || '').trim();
  const documentUrl = String(input.documentUrl || '').trim();
  if (!symbol || !fiscalYear || !documentUrl) {
    issues.push({
      dataset: 'annual_reports',
      recordKey: `${input.symbol}|${input.fiscalYear}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'Symbol, fiscal year, and documentUrl are required for annual report',
    });
    return { valid: false, sanitized: null, issues };
  }
  const sourceType = String(input.sourceType || 'company_official').trim();
  const sourcePriority = input.sourcePriority ?? resolveSourcePriority(sourceType);
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol, fiscalYear, documentUrl]);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      fiscalYear,
      publicationYear: sanitizeFiniteInt(input.publicationYear, { min: 1990, max: 2150 }),
      title: String(input.title || `${symbol} Annual Report ${fiscalYear}`).trim(),
      documentUrl,
      localArchivePath: input.localArchivePath ? String(input.localArchivePath).trim() : null,
      sha256: input.sha256 ? String(input.sha256).trim() : null,
      sourceType,
      sourcePriority,
      annualFinancialsJson: input.annualFinancialsJson ?? null,
      mdaSummary: input.mdaSummary ?? null,
      auditorReportSummary: input.auditorReportSummary ?? null,
      corporateGovernanceSummary: input.corporateGovernanceSummary ?? null,
      businessPerformanceSummary: input.businessPerformanceSummary ?? null,
      riskDisclosuresJson: input.riskDisclosuresJson ?? null,
      futureOutlookSummary: input.futureOutlookSummary ?? null,
      extractionStatus: String(input.extractionStatus || 'indexed').trim(),
      validationStatus: 'Verified',
      collectedAt: now,
      updatedAt: now,
    },
  };
}

export interface MacroIndicatorInput {
  id?: string;
  indicatorKey: string;
  category: string;
  label: string;
  valueNumeric?: number | null;
  valueText?: string | null;
  unit?: string | null;
  periodLabel?: string | null;
  publishedDate?: string | null;
  sourceAgency: string;
  sourceWebsite: string;
  sourceUrl?: string | null;
  isOfficial?: boolean | number;
  sourcePriority?: number;
  payloadJson?: string;
}

export function validateMacroIndicator(input: MacroIndicatorInput) {
  const issues: DataQualityIssue[] = [];
  const indicatorKey = String(input.indicatorKey || '').trim().toLowerCase().replace(/\s+/g, '_');
  const sourceAgency = String(input.sourceAgency || '').trim();
  if (!indicatorKey || !sourceAgency) {
    issues.push({
      dataset: 'macro_indicators',
      recordKey: `${input.indicatorKey}|${input.sourceAgency}`,
      severity: 'error',
      ruleCode: 'MISSING_REQUIRED_FIELD',
      message: 'indicatorKey and sourceAgency are required',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const periodLabel = input.periodLabel ? String(input.periodLabel).trim() : 'latest';
  const sourceWebsite = String(input.sourceWebsite || sourceAgency).trim();
  const isOfficial = input.isOfficial === false || input.isOfficial === 0 ? 0 : 1;
  const now = new Date().toISOString();
  const id = input.id || deterministicId([indicatorKey, periodLabel, sourceAgency]);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      indicatorKey,
      category: String(input.category || 'macro').trim().toLowerCase(),
      label: String(input.label || indicatorKey).trim(),
      valueNumeric: sanitizeFiniteNumber(input.valueNumeric),
      valueText: input.valueText ? String(input.valueText).trim() : null,
      unit: input.unit ? String(input.unit).trim() : null,
      periodLabel,
      publishedDate: normalizeIsoDate(input.publishedDate),
      sourceAgency,
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      isOfficial,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: 'Verified',
      payloadJson: input.payloadJson || '{}',
    },
  };
}

export interface ResearchAnalyticInput {
  id?: string;
  symbol?: string | null;
  sector?: string | null;
  analyticsType: string;
  title: string;
  summary: string;
  publishedDate?: string | null;
  reportingPeriod?: string | null;
  sourceWebsite: string;
  sourceUrl?: string | null;
  isOfficial?: boolean | number;
  sourcePriority?: number;
  payloadJson?: string;
}

export function validateResearchAnalytic(input: ResearchAnalyticInput) {
  const issues: DataQualityIssue[] = [];
  const title = String(input.title || '').trim();
  const analyticsType = String(input.analyticsType || 'analysis').trim().toLowerCase();
  if (!title) {
    issues.push({
      dataset: 'research_analytics',
      recordKey: `${input.symbol || 'MARKET'}|${analyticsType}`,
      severity: 'error',
      ruleCode: 'MISSING_TITLE',
      message: 'Research analytic title is required',
      sourceWebsite: input.sourceWebsite,
    });
    return { valid: false, sanitized: null, issues };
  }
  const symbol = input.symbol ? normalizeSymbol(input.symbol) : null;
  const sourceWebsite = String(input.sourceWebsite || 'nepsealpha.com').trim();
  const isOfficial = input.isOfficial === true || input.isOfficial === 1 ? 1 : 0;
  const now = new Date().toISOString();
  const id = input.id || deterministicId([symbol || 'MARKET', analyticsType, title, input.reportingPeriod || '', sourceWebsite]);
  return {
    valid: true,
    issues,
    sanitized: {
      id,
      symbol,
      sector: input.sector ? String(input.sector).trim() : null,
      analyticsType,
      title,
      summary: String(input.summary || '').trim(),
      publishedDate: normalizeIsoDate(input.publishedDate),
      reportingPeriod: input.reportingPeriod ? String(input.reportingPeriod).trim() : null,
      sourceWebsite,
      sourceUrl: input.sourceUrl ? String(input.sourceUrl).trim() : null,
      isOfficial,
      sourcePriority: input.sourcePriority ?? resolveSourcePriority(sourceWebsite),
      collectedAt: now,
      updatedAt: now,
      validationStatus: isOfficial ? 'Verified' : 'ThirdPartyAnalytical',
      payloadJson: input.payloadJson || '{}',
    },
  };
}
