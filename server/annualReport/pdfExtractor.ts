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

function isLikelyNoteToken(raw: string): boolean {
  const s = (raw || '').trim();
  // Pure unformatted small integer (no commas, no decimal, no parens) — classic NFRS Note column (1..99)
  return /^\d{1,3}$/.test(s) && Number(s) >= 1 && Number(s) <= 120;
}

/**
 * Picks the Current Year column value from a tokenized NFRS table row:
 * - Standard 3-col row: [Note, Current Year, Previous Year] -> skips Note, returns Current Year
 * - Standard 2-col row: [Current Year, Previous Year] -> returns Current Year
 * - Single value row: returns it unless it looks like a bare note ref on a non-zero monetary row
 */
function pickCurrentYearToken(
  tokens: string[],
  opts: { isPerShare?: boolean; allowSmallSingle?: boolean } = {}
): number | null {
  if (!tokens.length) return null;
  const parsed = tokens.map((t) => ({ raw: t, num: parseNumericToken(t) })).filter((x) => x.num !== null);
  if (!parsed.length) return null;

  if (parsed.length >= 3 && isLikelyNoteToken(parsed[0].raw)) {
    const secondAbs = Math.abs(parsed[1].num!);
    const thirdAbs = Math.abs(parsed[2].num!);
    const secondFormatted = /,|\./.test(parsed[1].raw) || secondAbs >= 100;
    if (opts.isPerShare || secondFormatted || thirdAbs >= 100 || Math.abs(parsed[0].num!) < 80) {
      return parsed[1].num;
    }
  }

  if (parsed.length === 2 && isLikelyNoteToken(parsed[0].raw)) {
    const secondRaw = parsed[1].raw;
    const secondAbs = Math.abs(parsed[1].num!);
    const firstHasFormat = /,|\./.test(parsed[0].raw);
    const secondHasFormat = /,|\./.test(secondRaw);
    // In NFRS: [Note, CurrentYear] when previous year was blank/dash
    if (!firstHasFormat && (secondHasFormat || (opts.isPerShare && /\./.test(secondRaw)) || secondAbs >= 1000)) {
      return parsed[1].num;
    }
  }

  if (parsed.length === 1) {
    // Reject lone unformatted small integer note ref (e.g. "Earning Per Share 38" or "Income Tax 34")
    if (!opts.allowSmallSingle && isLikelyNoteToken(parsed[0].raw) && !/,|\./.test(parsed[0].raw)) {
      return null;
    }
  }

  return parsed[0].num;
}

/**
 * Splits a raw PDF line into cleaned numeric tokens after stripping bracketed subtotal tags like [1], [1+2+3], [A]
 * and trailing label punctuation.
 */
function extractNumericTokensFromLine(line: string): string[] {
  const withoutBrackets = line
    .replace(/\[[^\]]{1,12}\]/g, ' ')
    .replace(/\b(?:note|ref|refer)\s*\.?\s*\d{1,3}\b/gi, ' ');
  return (
    withoutBrackets.match(/\(?\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\)?|\(\d+(?:\.\d+)?\)|\b\d+\.\d+\b|\b\d+\b/g) ?? []
  );
}

/**
 * Finds the subset of pages corresponding to primary financial statements (BS/PL/CF),
 * so line-item extraction never accidentally grabs a footnote heading on page 128.
 */
function findPrimaryStatementPages(
  pages: Array<{ page: number; text: string }>,
  headerRe: RegExp
): Array<{ page: number; text: string }> {
  const hits = pages.filter((p) => {
    const t = p.text;
    const hasHeader = headerRe.test(t);
    const hasManyAmounts = (t.match(/\d{1,3}(?:,\d{2,3})+/g) ?? []).length >= 5;
    return hasHeader && hasManyAmounts;
  });
  return hits.length > 0 ? hits : pages;
}

/**
 * Extracts labeled financial line items while skipping NFRS Note columns,
 * storing the exact original label & page number.
 */
function matchLineValue(
  pages: Array<{ page: number; text: string }>,
  patterns: RegExp[],
  opts: { isPerShare?: boolean; allowSmallSingle?: boolean; skipLeadingNumber?: boolean } = {}
): { value: number | null; rawLabel: string | null; page: number | null } {
  for (const re of patterns) {
    for (const p of pages) {
      const lines = p.text.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.length > 260) continue;
        // Skip footnote section headings like "34 Income Tax Expense" or "25 Revenue from operations"
        if (opts.skipLeadingNumber !== false && /^\d{1,3}(?:\.\d+)?\s+[A-Z]/.test(trimmed)) continue;
        // Skip pure prose sentences
        if (/[.!?]\s+[A-Z]/.test(trimmed) && !/\d{1,3}(?:,\d{2,3})+/.test(trimmed)) continue;
        if (!re.test(trimmed)) continue;

        // Only inspect numeric tokens appearing AFTER the matched label text
        const m = re.exec(trimmed);
        const tail = m ? trimmed.slice(m.index + m[0].length) : trimmed;
        const tokens = extractNumericTokensFromLine(tail);
        if (tokens.length === 0) continue;

        // For EPS, prefer lines with decimal figures
        if (opts.isPerShare && tokens.every((t) => /^\d+$/.test(t))) continue;

        const val = pickCurrentYearToken(tokens, opts);
        if (val !== null) {
          const rawLabel =
            trimmed
              .replace(/\t+/g, ' ')
              .replace(/\s+(?:\d{1,3}\s+)?\(?\d{1,3}(?:,\d{2,3})*.*$/, '')
              .trim()
              .slice(0, 120) || trimmed.slice(0, 80);
          return { value: val, rawLabel, page: p.page };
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

  const bsPages = findPrimaryStatementPages(pages, /statement\s+of\s+financial\s+position|balance\s+sheet/i);
  const isPages = findPrimaryStatementPages(pages, /statement\s+of\s+profit\s+or\s+loss|income\s+statement/i);
  const cfPages = findPrimaryStatementPages(pages, /statement\s+of\s+cash\s+flows?/i);

  const rawLabelsBs: Record<string, string> = {};
  const pageRefsBs: Record<string, number> = {};
  const pickBs = (field: string, patterns: RegExp[], scale = true, allowFallback = false): number | null => {
    let m = matchLineValue(bsPages, patterns);
    if (m.value === null && allowFallback && bsPages !== pages) {
      m = matchLineValue(pages, patterns);
    }
    if (m.rawLabel) rawLabelsBs[field] = m.rawLabel;
    if (m.page !== null) pageRefsBs[field] = m.page;
    return m.value !== null ? (scale ? normalizeToRupees(m.value, unit) : m.value) : null;
  };

  const nonCurrentBorrowings = pickBs('nonCurrentBorrowings', [/\bnon[\s-]?current\s+borrowings?\b/i]);
  const currentBorrowings = pickBs('currentBorrowings', [/(?<!non[\s-])\bcurrent\s+borrowings?\b/i]);
  const explicitBorrowings = pickBs('borrowings', [/\btotal\s+borrowings?\b|\bbank\s+borrowings?\b|\blong[\s-]?term\s+debt\b/i]);
  const combinedBorrowings =
    explicitBorrowings !== null
      ? explicitBorrowings
      : nonCurrentBorrowings !== null || currentBorrowings !== null
        ? (nonCurrentBorrowings ?? 0) + (currentBorrowings ?? 0)
        : null;

  const balanceSheet: Partial<AnnualBalanceSheetRecord> = {
    isConsolidated,
    isAudited,
    reportingUnit: 'rupees',
    totalAssets: pickBs('totalAssets', [/^total\s+assets\b|\btotal\s+assets\b|कुल\s*सम्पत्ति/i]),
    currentAssets: pickBs('currentAssets', [/^total\s+current\s+assets\b/i, /^(?<!non[\s-])current\s+assets\b/i]),
    nonCurrentAssets: pickBs('nonCurrentAssets', [/^total\s+non[\s-]?current\s+assets\b/i, /^non[\s-]?current\s+assets\b/i]),
    cashAndEquivalents: pickBs('cashAndEquivalents', [/cash\s+(?:and|&)\s+cash\s+equivalents|नगद\s*तथा\s*नगद/i]),
    investments: pickBs('investments', [/\binvestment\s+securities\b|\btotal\s+investments\b|\blong[\s-]?term\s+investments\b|\binvestment\s+in\s+subsidiaries\b/i]),
    loansAndReceivables: pickBs('loansAndReceivables', [/loans?\s+and\s+advances\s+to\s+customers|trade\s+(?:and|&)\s+other\s+receivables|\btrade\s+receivables\b/i]),
    propertyPlantEquipment: pickBs('propertyPlantEquipment', [/property\s*,?\s*plant\s+and\s+equipment|fixed\s+assets/i]),
    intangibleAssets: pickBs('intangibleAssets', [/\bintangible\s+assets\b/i]),
    totalLiabilities: pickBs('totalLiabilities', [/^total\s+liabilities\b|\btotal\s+liabilities\b|कुल\s*दायित्व/i]),
    borrowings: combinedBorrowings,
    deposits: pickBs('deposits', [/deposits?\s+from\s+customers|customer\s+deposits/i]),
    currentLiabilities: pickBs('currentLiabilities', [/^total\s+current\s+liabilities\b/i, /^current\s+liabilities\b/i]),
    nonCurrentLiabilities: pickBs('nonCurrentLiabilities', [/^total\s+non[\s-]?current\s+liabilities\b/i, /^non[\s-]?current\s+liabilities\b/i]),
    shareCapital: pickBs('shareCapital', [/\bequity\s+share\s+capital\b|\bpaid[\s-]?up\s+capital\b|\bshare\s+capital\b|चुक्ता\s*पूँजी/i]),
    reserves: pickBs('reserves', [/\breserves?\s+and\s+surplus\b|\bother\s+equity\b|\bgeneral\s+reserve\b/i]),
    retainedEarnings: pickBs('retainedEarnings', [/\bretained\s+earnings\b|\baccumulated\s+profit/i]),
    totalEquity: pickBs('totalEquity', [/\btotal\s+equity\b(?!\s+and\s+liabilities)|\btotal\s+shareholders['’]?\s+equity\b|कुल\s*इक्विटी/i]),
    rawLabelsJson: rawLabelsBs,
    pageRefsJson: pageRefsBs,
  };

  const rawLabelsIs: Record<string, string> = {};
  const pageRefsIs: Record<string, number> = {};
  const pickIs = (
    field: string,
    patterns: RegExp[],
    opts: { scale?: boolean; isPerShare?: boolean } = {}
  ): number | null => {
    const scale = opts.scale ?? true;
    const m = matchLineValue(isPages, patterns, { isPerShare: opts.isPerShare });
    if (m.rawLabel) rawLabelsIs[field] = m.rawLabel;
    if (m.page !== null) pageRefsIs[field] = m.page;
    return m.value !== null ? (scale ? normalizeToRupees(m.value, unit) : m.value) : null;
  };

  const operatingRevenue = pickIs('operatingRevenue', [/\brevenue\s+from\s+operations\b|\boperating\s+revenue\b/i]);
  const explicitRevenue = pickIs('revenue', [/\btotal\s+revenue\b|\btotal\s+operating\s+income\b|\bturnover\b/i]);
  const explicitTax = pickIs('taxExpenses', [/\bincome\s+tax\s+expense\b|\btax\s+expense\b/i]);
  const currentTax = pickIs('currentTax', [/\bcurrent\s+tax\b/i]);
  const deferredTax = pickIs('deferredTax', [/\bdeferred\s+tax\b/i]);
  const combinedTax =
    explicitTax !== null
      ? explicitTax
      : currentTax !== null || deferredTax !== null
        ? (currentTax ?? 0) + (deferredTax ?? 0)
        : null;

  const operatingExpensesRaw = pickIs('operatingExpenses', [/\btotal\s+operating\s+expenses\b|\badministrative\s+expenses?\b|\bother\s+operating\s+expenses\b/i]);
  const employeeExpensesRaw = pickIs('employeeExpenses', [/\bpersonnel\s+expenses\b|\bemployee\s+benefits?\s+expenses\b|^staff\s+bonus\b/i]);
  const financeCostsRaw = pickIs('financeCosts', [/\bfinance\s+costs?\b|\binterest\s+expenses?\b/i]);
  const depreciationRaw = pickIs('depreciation', [/\bdepreciation\s+(?:and|&)\s+amorti[sz]ation\b|\bdepreciation\b/i]);
  const financeCostsAbs = financeCostsRaw !== null ? Math.abs(financeCostsRaw) : null;
  const depreciationAbs = depreciationRaw !== null ? Math.abs(depreciationRaw) : null;

  const incomeStatement: Partial<AnnualIncomeStatementRecord> = {
    isConsolidated,
    isAudited,
    reportingUnit: 'rupees',
    revenue: explicitRevenue ?? operatingRevenue,
    operatingRevenue,
    otherIncome: pickIs('otherIncome', [/\bother\s+(?:operating\s+)?income\b/i]),
    investmentIncome: pickIs('investmentIncome', [/\binvestment\s+income\b|\bnet\s+trading\s+income\b/i]),
    interestIncome: pickIs('interestIncome', [/\binterest\s+income\b|\bfinance\s+income\b/i]),
    netInterestIncome: pickIs('netInterestIncome', [/\bnet\s+interest\s+income\b/i]),
    premiumIncome: pickIs('premiumIncome', [/\bnet\s+(?:earned\s+)?premium\b|\bgross\s+premium\b/i]),
    operatingExpenses: operatingExpensesRaw !== null ? Math.abs(operatingExpensesRaw) : null,
    employeeExpenses: employeeExpensesRaw !== null ? Math.abs(employeeExpensesRaw) : null,
    financeCosts: financeCostsAbs,
    depreciation: depreciationAbs,
    impairment: pickIs('impairment', [/\bimpairment\s+charge\b|\bprovision\s+for\s+possible\s+loss/i]),
    taxExpenses: combinedTax !== null ? Math.abs(combinedTax) : null,
    profitBeforeTax: pickIs('profitBeforeTax', [/^profit\s+before\s+(?:income\s+)?tax\b/i, /\bprofit\s+before\s+staff\s+bonus\s+and\s+tax\b/i]),
    profitAfterTax: pickIs('profitAfterTax', [/\bprofit\s+for\s+the\s+year\b|\bprofit\s+after\s+tax\b|\bnet\s+profit\b|खुद\s*नाफा/i]),
    eps: pickIs('eps', [/\bbasic\s+earnings?\s+per\s+share\b|\bearnings?\s+per\s+share\b|\beps\b/i], {
      scale: false,
      isPerShare: true,
    }),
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
    const m = matchLineValue(cfPages, patterns);
    if (m.rawLabel) rawLabelsCf[field] = m.rawLabel;
    if (m.page !== null) pageRefsCf[field] = m.page;
    return m.value !== null ? normalizeToRupees(m.value, unit) : null;
  };

  const cashFlow: Partial<AnnualCashFlowRecord> = {
    isConsolidated,
    reportingUnit: 'rupees',
    operatingCashFlow: pickCf('operatingCashFlow', [
      /net\s+cash\s+(?:flow\s+)?from\s+operating\s+activities|cash\s+generated\s+from\s+operations|total\s+cash\s+flow\s+from\s+operating\s+activities/i,
    ]),
    investingCashFlow: pickCf('investingCashFlow', [
      /(?:net|total)\s+cash\s+(?:flow\s+)?(?:used\s+in|from)\s+investing\s+activities/i,
    ]),
    financingCashFlow: pickCf('financingCashFlow', [
      /(?:net|total)\s+cash\s+(?:flow\s+)?(?:used\s+in|from)\s+financing\s+activities/i,
    ]),
    netCashChange: pickCf('netCashChange', [
      /net\s+(?:increase|decrease)\s*(?:\/\(decrease\))?\s+in\s+cash/i,
    ]),
    openingCash: pickCf('openingCash', [
      /cash\s+(?:and|&)\s+cash\s+equivalents\s+at\s+(?:the\s+)?beginning|opening\s+cash/i,
    ]),
    closingCash: pickCf('closingCash', [
      /cash\s+(?:and|&)\s+cash\s+equivalents\s+at\s+(?:the\s+)?end|closing\s+cash/i,
    ]),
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
