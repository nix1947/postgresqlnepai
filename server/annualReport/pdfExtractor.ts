import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AnnualBalanceSheetRecord,
  AnnualCashFlowRecord,
  AnnualChangesInEquityRecord,
  AnnualFinancialNotesRecord,
  AnnualIncomeStatementRecord,
  AnnualUnit,
  AnnualValidationCheckRecord,
  AnnualValidationStatus,
} from '../../src/types/annualReportSuite.ts';

const execFileAsync = promisify(execFile);

export interface ExtractedAnnualPackage {
  pageCount: number | null;
  reportingUnit: AnnualUnit;
  isConsolidated: boolean;
  isAudited: boolean;
  balanceSheet: Partial<AnnualBalanceSheetRecord>;
  incomeStatement: Partial<AnnualIncomeStatementRecord>;
  cashFlow: Partial<AnnualCashFlowRecord>;
  changesInEquity: Partial<AnnualChangesInEquityRecord>;
  notes: Partial<AnnualFinancialNotesRecord>;
  validations: Array<Omit<AnnualValidationCheckRecord, 'id' | 'documentId' | 'symbol' | 'fiscalYear' | 'checkedAt'>>;
  rawTextPreview: string;
}

const UNIT_MULTIPLIER: Record<AnnualUnit, number> = {
  rupees: 1,
  thousands: 1_000,
  lakhs: 100_000,
  crores: 10_000_000,
};

export function detectReportingUnit(text: string): AnnualUnit {
  const sample = (text || '').slice(0, 6000).toLowerCase();
  if (/(?:in\s+(?:npr\s+|rs\.?\s+)?crores?|npr\s+(?:in\s+)?cr|rs\.?\s+(?:in\s+)?cr|करोड)/.test(sample)) return 'crores';
  if (/(?:in\s+(?:npr\s+|rs\.?\s+)?lakhs?|npr\s+(?:in\s+)?lakh|rs\.?\s+(?:in\s+)?lakh|लाख)/.test(sample)) return 'lakhs';
  if (/(?:in\s+(?:npr\s+|rs\.?\s+)?thousands?|'000|npr\s+(?:in\s+)?'000|rs\.?\s+(?:in\s+)?'000|हजार)/.test(sample)) return 'thousands';
  return 'rupees';
}

export function normalizeToRupees(value: number | null, unit: AnnualUnit): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return value * UNIT_MULTIPLIER[unit];
}

function parseNumericToken(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s || s === '-' || s === '—') return null;
  const neg = /^\(.*\)$/.test(s);
  const cleaned = s.replace(/[(),\s]/g, '').replace(/NPR|Rs\.?/gi, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return neg ? -Math.abs(num) : num;
}

/**
 * Extracts labeled financial line items while storing the exact original label & page number.
 */
function matchLineValue(
  pages: Array<{ page: number; text: string }>,
  patterns: RegExp[]
): { value: number | null; rawLabel: string | null; page: number | null } {
  for (const p of pages) {
    const lines = p.text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.length > 220) continue;
      for (const re of patterns) {
        if (re.test(trimmed)) {
          const tokens = trimmed.match(/\(?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?\)?|\(\d+(?:\.\d+)?\)/g);
          if (tokens && tokens.length > 0) {
            // Take first numeric column after label (current year column in standard NEPSE tables)
            const val = parseNumericToken(tokens[0]);
            if (val !== null) {
              const rawLabel = trimmed.replace(/\s*\(?\d.*$/, '').trim().slice(0, 120) || trimmed.slice(0, 80);
              return { value: val, rawLabel, page: p.page };
            }
          }
        }
      }
    }
  }
  return { value: null, rawLabel: null, page: null };
}

function grabSnippet(pages: Array<{ page: number; text: string }>, re: RegExp, maxLen = 700): {
  text: string | null;
  page: number | null;
} {
  for (const p of pages) {
    const m = re.exec(p.text);
    if (m && m.index !== undefined) {
      return {
        text: p.text.slice(m.index, m.index + maxLen).replace(/\s+/g, ' ').trim(),
        page: p.page,
      };
    }
  }
  return { text: null, page: null };
}

/**
 * Extracts text from a PDF file using pdf-parse (pure JS), with pdftotext fallback for complex/scanned files.
 */
export async function extractPdfPagesText(pdfPath: string): Promise<{
  pages: Array<{ page: number; text: string }>;
  pageCount: number | null;
}> {
  if (!fs.existsSync(pdfPath)) {
    throw new Error(`PDF file not found: ${pdfPath}`);
  }
  try {
    const mod = await import('pdf-parse');
    const buf = fs.readFileSync(pdfPath);
    const PDFParseClass = (mod as { PDFParse?: new (opts: { data: Buffer }) => { getText: () => Promise<{ text?: string; pages?: Array<{ num: number; text: string }>; total?: number }> } }).PDFParse;
    if (PDFParseClass) {
      const parser = new PDFParseClass({ data: buf });
      const res = await parser.getText();
      if (Array.isArray(res.pages) && res.pages.length > 0) {
        return {
          pages: res.pages.map((pg, idx) => ({ page: pg.num ?? idx + 1, text: pg.text || '' })),
          pageCount: res.total ?? res.pages.length,
        };
      }
      const chunks = String(res.text || '').split(/\f/);
      return {
        pages: chunks.map((text, idx) => ({ page: idx + 1, text })),
        pageCount: res.total ?? chunks.length,
      };
    }
    const fn = (mod as unknown as { default?: (b: Buffer) => Promise<{ text?: string; numpages?: number }> }).default;
    if (typeof fn === 'function') {
      const res = await fn(buf);
      const chunks = String(res.text || '').split(/\f/);
      return {
        pages: chunks.map((text, idx) => ({ page: idx + 1, text })),
        pageCount: res.numpages ?? chunks.length,
      };
    }
  } catch {
    // Fall back to pdftotext if installed
  }

  try {
    const { stdout } = await execFileAsync('pdftotext', ['-layout', pdfPath, '-'], {
      maxBuffer: 25 * 1024 * 1024,
      timeout: 30_000,
    });
    const chunks = stdout.split(/\f/).filter((c) => c.trim().length > 0);
    return {
      pages: chunks.map((text, idx) => ({ page: idx + 1, text })),
      pageCount: chunks.length || null,
    };
  } catch {
    return { pages: [], pageCount: null };
  }
}

/**
 * Normalizes extracted pages into structured Balance Sheet, Income Statement, Cash Flow,
 * Changes in Equity, Notes, Auditor's Report, and automated validation checks.
 */
export function parseAnnualFinancialPackage(
  pages: Array<{ page: number; text: string }>,
  pageCount: number | null = null
): ExtractedAnnualPackage {
  const fullText = pages.map((p) => p.text).join('\n');
  const unit = detectReportingUnit(fullText);
  const isConsolidated = /consolidated\s+statement|समेकित/i.test(fullText.slice(0, 8000));
  const isAudited = !/unaudited|provisional/i.test(fullText.slice(0, 4000));

  const rawLabelsBs: Record<string, string> = {};
  const pageRefsBs: Record<string, number> = {};
  const pickBs = (field: string, patterns: RegExp[], scale = true): number | null => {
    const m = matchLineValue(pages, patterns);
    if (m.rawLabel) rawLabelsBs[field] = m.rawLabel;
    if (m.page !== null) pageRefsBs[field] = m.page;
    return m.value !== null ? (scale ? normalizeToRupees(m.value, unit) : m.value) : null;
  };

  const balanceSheet: Partial<AnnualBalanceSheetRecord> = {
    isConsolidated,
    isAudited,
    reportingUnit: 'rupees',
    totalAssets: pickBs('totalAssets', [/\btotal\s+assets\b|कुल\s*सम्पत्ति/i]),
    currentAssets: pickBs('currentAssets', [/\btotal\s+current\s+assets\b|\bcurrent\s+assets\b/i]),
    nonCurrentAssets: pickBs('nonCurrentAssets', [/\btotal\s+non[\s-]?current\s+assets\b|\bnon[\s-]?current\s+assets\b/i]),
    cashAndEquivalents: pickBs('cashAndEquivalents', [/cash\s+and\s+cash\s+equivalents|नगद\s*तथा\s*नगद/i]),
    investments: pickBs('investments', [/\binvestment\s+securities\b|\btotal\s+investments\b|\blong[\s-]?term\s+investments\b/i]),
    loansAndReceivables: pickBs('loansAndReceivables', [/loans?\s+and\s+advances\s+to\s+customers|trade\s+and\s+other\s+receivables/i]),
    propertyPlantEquipment: pickBs('propertyPlantEquipment', [/property\s*,?\s*plant\s+and\s+equipment|fixed\s+assets/i]),
    intangibleAssets: pickBs('intangibleAssets', [/intangible\s+assets/i]),
    totalLiabilities: pickBs('totalLiabilities', [/\btotal\s+liabilities\b|कुल\s*दायित्व/i]),
    borrowings: pickBs('borrowings', [/\btotal\s+borrowings\b|\bbank\s+borrowings\b|\blong[\s-]?term\s+debt\b/i]),
    deposits: pickBs('deposits', [/deposits?\s+from\s+customers|customer\s+deposits/i]),
    currentLiabilities: pickBs('currentLiabilities', [/\btotal\s+current\s+liabilities\b|\bcurrent\s+liabilities\b/i]),
    nonCurrentLiabilities: pickBs('nonCurrentLiabilities', [/\btotal\s+non[\s-]?current\s+liabilities\b/i]),
    shareCapital: pickBs('shareCapital', [/\bshare\s+capital\b|\bpaid[\s-]?up\s+capital\b|चुक्ता\s*पूँजी/i]),
    reserves: pickBs('reserves', [/\breserves?\s+and\s+surplus\b|\bgeneral\s+reserve\b/i]),
    retainedEarnings: pickBs('retainedEarnings', [/\bretained\s+earnings\b|\baccumulated\s+profit/i]),
    totalEquity: pickBs('totalEquity', [/\btotal\s+equity\b|\btotal\s+shareholders['’]?\s+equity\b|कुल\s*इक्विटी/i]),
    rawLabelsJson: rawLabelsBs,
    pageRefsJson: pageRefsBs,
  };

  const rawLabelsIs: Record<string, string> = {};
  const pageRefsIs: Record<string, number> = {};
  const pickIs = (field: string, patterns: RegExp[], scale = true): number | null => {
    const m = matchLineValue(pages, patterns);
    if (m.rawLabel) rawLabelsIs[field] = m.rawLabel;
    if (m.page !== null) pageRefsIs[field] = m.page;
    return m.value !== null ? (scale ? normalizeToRupees(m.value, unit) : m.value) : null;
  };

  const incomeStatement: Partial<AnnualIncomeStatementRecord> = {
    isConsolidated,
    isAudited,
    reportingUnit: 'rupees',
    revenue: pickIs('revenue', [/\btotal\s+revenue\b|\btotal\s+operating\s+income\b|\bturnover\b/i]),
    operatingRevenue: pickIs('operatingRevenue', [/\boperating\s+revenue\b|\brevenue\s+from\s+operations\b/i]),
    otherIncome: pickIs('otherIncome', [/\bother\s+(?:operating\s+)?income\b/i]),
    investmentIncome: pickIs('investmentIncome', [/\binvestment\s+income\b|\bnet\s+trading\s+income\b/i]),
    interestIncome: pickIs('interestIncome', [/\binterest\s+income\b/i]),
    netInterestIncome: pickIs('netInterestIncome', [/\bnet\s+interest\s+income\b/i]),
    premiumIncome: pickIs('premiumIncome', [/\bnet\s+(?:earned\s+)?premium\b|\bgross\s+premium\b/i]),
    operatingExpenses: pickIs('operatingExpenses', [/\btotal\s+operating\s+expenses\b|\bother\s+operating\s+expenses\b/i]),
    employeeExpenses: pickIs('employeeExpenses', [/\bpersonnel\s+expenses\b|\bemployee\s+benefits?\s+expenses\b/i]),
    financeCosts: pickIs('financeCosts', [/\bfinance\s+costs?\b|\binterest\s+expenses?\b/i]),
    depreciation: pickIs('depreciation', [/\bdepreciation\s+(?:and|&)\s+amortization\b|\bdepreciation\b/i]),
    impairment: pickIs('impairment', [/\bimpairment\s+charge\b|\bprovision\s+for\s+possible\s+loss/i]),
    taxExpenses: pickIs('taxExpenses', [/\bincome\s+tax\s+expense\b|\btax\s+expense\b/i]),
    profitBeforeTax: pickIs('profitBeforeTax', [/\bprofit\s+before\s+(?:income\s+)?tax\b/i]),
    profitAfterTax: pickIs('profitAfterTax', [/\bprofit\s+for\s+the\s+year\b|\bprofit\s+after\s+tax\b|\bnet\s+profit\b|खुद\s*नाफा/i]),
    eps: pickIs('eps', [/\bbasic\s+earnings?\s+per\s+share\b|\bearnings?\s+per\s+share\b|\beps\b/i], false),
    rawLabelsJson: rawLabelsIs,
    pageRefsJson: pageRefsIs,
  };

  if (incomeStatement.profitBeforeTax !== null && incomeStatement.profitBeforeTax !== undefined) {
    incomeStatement.ebitda =
      incomeStatement.profitBeforeTax +
      (incomeStatement.financeCosts ?? 0) +
      (incomeStatement.depreciation ?? 0);
  }

  const rawLabelsCf: Record<string, string> = {};
  const pageRefsCf: Record<string, number> = {};
  const pickCf = (field: string, patterns: RegExp[]): number | null => {
    const m = matchLineValue(pages, patterns);
    if (m.rawLabel) rawLabelsCf[field] = m.rawLabel;
    if (m.page !== null) pageRefsCf[field] = m.page;
    return m.value !== null ? normalizeToRupees(m.value, unit) : null;
  };

  const cashFlow: Partial<AnnualCashFlowRecord> = {
    isConsolidated,
    reportingUnit: 'rupees',
    operatingCashFlow: pickCf('operatingCashFlow', [/net\s+cash\s+(?:flow\s+)?from\s+operating\s+activities|cash\s+generated\s+from\s+operations/i]),
    investingCashFlow: pickCf('investingCashFlow', [/net\s+cash\s+(?:flow\s+)?(?:used\s+in|from)\s+investing\s+activities/i]),
    financingCashFlow: pickCf('financingCashFlow', [/net\s+cash\s+(?:flow\s+)?(?:used\s+in|from)\s+financing\s+activities/i]),
    netCashChange: pickCf('netCashChange', [/net\s+(?:increase|decrease)\s+in\s+cash/i]),
    openingCash: pickCf('openingCash', [/cash\s+and\s+cash\s+equivalents\s+at\s+(?:the\s+)?beginning|opening\s+cash/i]),
    closingCash: pickCf('closingCash', [/cash\s+and\s+cash\s+equivalents\s+at\s+(?:the\s+)?end|closing\s+cash/i]),
    rawLabelsJson: rawLabelsCf,
    pageRefsJson: pageRefsCf,
  };

  const changesInEquity: Partial<AnnualChangesInEquityRecord> = {
    reportingUnit: 'rupees',
    openingShareCapital: balanceSheet.shareCapital ?? null,
    bonusShares: matchLineValue(pages, [/bonus\s+shares?\s+issued|issue\s+of\s+bonus/i]).value !== null
      ? normalizeToRupees(matchLineValue(pages, [/bonus\s+shares?\s+issued|issue\s+of\s+bonus/i]).value, unit)
      : null,
    rightsShares: matchLineValue(pages, [/right\s+shares?\s+issued|issue\s+of\s+right/i]).value !== null
      ? normalizeToRupees(matchLineValue(pages, [/right\s+shares?\s+issued|issue\s+of\s+right/i]).value, unit)
      : null,
    dividendDistribution: matchLineValue(pages, [/dividends?\s+paid|cash\s+dividend\s+distributed/i]).value !== null
      ? normalizeToRupees(matchLineValue(pages, [/dividends?\s+paid|cash\s+dividend\s+distributed/i]).value, unit)
      : null,
    profitForYear: incomeStatement.profitAfterTax ?? null,
    closingEquity: balanceSheet.totalEquity ?? null,
    rawLabelsJson: {},
    pageRefsJson: {},
  };

  const auditorBlock = grabSnippet(pages, /independent\s+auditor['’]?s?\s+report|auditor['’]?s?\s+opinion/i, 900);
  const opinionMatch = auditorBlock.text?.match(/(unqualified\s+opinion|unmodified\s+opinion|qualified\s+opinion|adverse\s+opinion|disclaimer\s+of\s+opinion)/i);
  const eom = grabSnippet(pages, /emphasis\s+of\s+matter/i, 450);
  const kam = grabSnippet(pages, /key\s+audit\s+matters?/i, 500);
  const gc = grabSnippet(pages, /going\s+concern/i, 400);
  const nplM = matchLineValue(pages, [/\bnpl\b|non[\s-]?performing\s+loans?\s*\(?\s*%?\)?/i]);
  const carM = matchLineValue(pages, [/capital\s+adequacy\s+ratio|\bcar\b/i]);
  const cofM = matchLineValue(pages, [/cost\s+of\s+funds?/i]);
  const nimM = matchLineValue(pages, [/net\s+interest\s+margin/i]);

  const notes: Partial<AnnualFinancialNotesRecord> = {
    investmentsNote: grabSnippet(pages, /note\s+.*investments/i, 450).text,
    borrowingsNote: grabSnippet(pages, /note\s+.*borrowings/i, 450).text,
    relatedPartyNote: grabSnippet(pages, /related[\s-]?party\s+transactions?/i, 450).text,
    contingentLiabilitiesNote: grabSnippet(pages, /contingent\s+liabilities?/i, 450).text,
    provisionsNote: grabSnippet(pages, /provisions?\s+for\s+/i, 400).text,
    nplPct: nplM.value,
    carPct: carM.value,
    costOfFundsPct: cofM.value,
    netInterestMarginPct: nimM.value,
    claimsRatioPct: matchLineValue(pages, [/claims?\s+ratio/i]).value,
    solvencyRatio: matchLineValue(pages, [/solvency\s+ratio/i]).value,
    generationCapacityMw: matchLineValue(pages, [/installed\s+capacity|generation\s+capacity/i]).value,
    segmentReportingNote: grabSnippet(pages, /segment\s+reporting|operating\s+segments?/i, 450).text,
    accountingPoliciesNote: grabSnippet(pages, /significant\s+accounting\s+policies|material\s+accounting\s+policies/i, 450).text,
    riskExposuresNote: grabSnippet(pages, /risk\s+management|credit\s+risk|liquidity\s+risk/i, 450).text,
    auditorName: auditorBlock.text?.match(/(?:Chartered\s+Accountants|Associates|Partners)\b[^.,\n]{0,40}/i)?.[0]?.trim() ?? null,
    auditOpinion: opinionMatch ? opinionMatch[1] : auditorBlock.text ? 'Present (review opinion)' : null,
    emphasisOfMatter: eom.text,
    keyAuditMatters: kam.text,
    goingConcernObs: gc.text,
    pageRefsJson: {
      ...(auditorBlock.page ? { auditorReport: auditorBlock.page } : {}),
      ...(eom.page ? { emphasisOfMatter: eom.page } : {}),
      ...(kam.page ? { keyAuditMatters: kam.page } : {}),
    },
  };

  const validations = validateAnnualStatements({ balanceSheet, incomeStatement, cashFlow, changesInEquity });
  const overallStatus: AnnualValidationStatus = validations.some((v) => v.status === 'error')
    ? 'error'
    : validations.some((v) => v.status === 'warning')
      ? 'warning'
      : 'valid';

  balanceSheet.validationStatus = overallStatus;
  incomeStatement.validationStatus = overallStatus;
  cashFlow.validationStatus = overallStatus;
  changesInEquity.validationStatus = overallStatus;

  return {
    pageCount,
    reportingUnit: unit,
    isConsolidated,
    isAudited,
    balanceSheet,
    incomeStatement,
    cashFlow,
    changesInEquity,
    notes,
    validations,
    rawTextPreview: fullText.slice(0, 1200),
  };
}

/**
 * Core accounting validation checks — flags inconsistencies explicitly without silently altering figures.
 */
export function validateAnnualStatements(params: {
  balanceSheet: Partial<AnnualBalanceSheetRecord>;
  incomeStatement: Partial<AnnualIncomeStatementRecord>;
  cashFlow: Partial<AnnualCashFlowRecord>;
  changesInEquity: Partial<AnnualChangesInEquityRecord>;
  priorClosingCash?: number | null;
}): Array<Omit<AnnualValidationCheckRecord, 'id' | 'documentId' | 'symbol' | 'fiscalYear' | 'checkedAt'>> {
  const checks: Array<Omit<AnnualValidationCheckRecord, 'id' | 'documentId' | 'symbol' | 'fiscalYear' | 'checkedAt'>> = [];
  const { balanceSheet: bs, incomeStatement: is, cashFlow: cf, changesInEquity: eq } = params;

  // 1) Assets = Liabilities + Equity
  if (bs.totalAssets != null && bs.totalLiabilities != null && bs.totalEquity != null) {
    const expected = bs.totalLiabilities + bs.totalEquity;
    const diff = bs.totalAssets - expected;
    const tol = Math.max(1000, Math.abs(bs.totalAssets) * 0.01);
    checks.push({
      checkName: 'balance_sheet_equation',
      status: Math.abs(diff) <= tol ? 'valid' : 'error',
      expectedValue: expected,
      actualValue: bs.totalAssets,
      diffValue: diff,
      message:
        Math.abs(diff) <= tol
          ? 'Assets = Liabilities + Equity reconciled within 1%.'
          : `Imbalance detected: Assets (${bs.totalAssets.toFixed(0)}) vs L+E (${expected.toFixed(0)}).`,
    });
  } else {
    checks.push({
      checkName: 'balance_sheet_equation',
      status: 'pending',
      expectedValue: null,
      actualValue: bs.totalAssets ?? null,
      diffValue: null,
      message: 'Incomplete balance sheet totals — manual review recommended.',
    });
  }

  // 2) Cash flow reconciliation: CFO + CFI + CFF = Net Cash Change
  if (
    cf.operatingCashFlow != null &&
    cf.investingCashFlow != null &&
    cf.financingCashFlow != null &&
    cf.netCashChange != null
  ) {
    const expected = cf.operatingCashFlow + cf.investingCashFlow + cf.financingCashFlow;
    const diff = cf.netCashChange - expected;
    const tol = Math.max(1000, Math.abs(expected) * 0.02);
    checks.push({
      checkName: 'cash_flow_sum',
      status: Math.abs(diff) <= tol ? 'valid' : 'warning',
      expectedValue: expected,
      actualValue: cf.netCashChange,
      diffValue: diff,
      message:
        Math.abs(diff) <= tol
          ? 'CFO + CFI + CFF matches net cash change.'
          : `Cash flow sum differs by ${diff.toFixed(0)} (check FX/adjustments).`,
    });
  }

  // 3) Opening cash + net cash change = Closing cash
  if (cf.openingCash != null && cf.netCashChange != null && cf.closingCash != null) {
    const expected = cf.openingCash + cf.netCashChange;
    const diff = cf.closingCash - expected;
    const tol = Math.max(1000, Math.abs(cf.closingCash) * 0.02);
    checks.push({
      checkName: 'closing_cash_reconciliation',
      status: Math.abs(diff) <= tol ? 'valid' : 'error',
      expectedValue: expected,
      actualValue: cf.closingCash,
      diffValue: diff,
      message:
        Math.abs(diff) <= tol
          ? 'Opening cash + net movement equals closing cash.'
          : `Closing cash mismatch: expected ${expected.toFixed(0)}, got ${cf.closingCash.toFixed(0)}.`,
    });
  }

  // 4) Profit consistency between Income Statement and Changes in Equity
  if (is.profitAfterTax != null && eq.profitForYear != null) {
    const diff = is.profitAfterTax - eq.profitForYear;
    const tol = Math.max(100, Math.abs(is.profitAfterTax) * 0.01);
    checks.push({
      checkName: 'profit_consistency',
      status: Math.abs(diff) <= tol ? 'valid' : 'warning',
      expectedValue: is.profitAfterTax,
      actualValue: eq.profitForYear,
      diffValue: diff,
      message:
        Math.abs(diff) <= tol
          ? 'Net profit matches between Income Statement and Equity statement.'
          : `Profit difference (${diff.toFixed(0)}) between P&L and Equity statement.`,
    });
  }

  // 5) Prior-year comparative cash check (when consecutive reports available)
  if (params.priorClosingCash != null && cf.openingCash != null) {
    const diff = cf.openingCash - params.priorClosingCash;
    const tol = Math.max(1000, Math.abs(params.priorClosingCash) * 0.02);
    checks.push({
      checkName: 'comparative_opening_cash',
      status: Math.abs(diff) <= tol ? 'valid' : 'warning',
      expectedValue: params.priorClosingCash,
      actualValue: cf.openingCash,
      diffValue: diff,
      message:
        Math.abs(diff) <= tol
          ? 'Opening cash matches prior FY closing cash.'
          : `Comparative opening cash differs from prior FY closing cash by ${diff.toFixed(0)}.`,
    });
  }

  return checks;
}
