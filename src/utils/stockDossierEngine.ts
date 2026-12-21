import type {
  ExplorerOverviewResponse,
  MasterScreenerRow,
  QuarterlyStatementRecord,
  SectorGroup,
  StatementLineItem,
} from '../types/fundamental';

export type AuditSeverity = 'Pass' | 'Watch' | 'Warning' | 'Critical' | 'Info';

export interface ParsedStatementRow {
  id: string;
  tab: string;
  section: string;
  particulars: string;
  rawValue: string;
  displayValue: string;
  valueRs: number | null;
  valueCr: number | null;
  numericRaw: number | null;
  isCurrency: boolean;
  isTotalOrKey: boolean;
  commonSizePct: number | null;
  commonSizeBasis: string | null;
}

export interface ParsedStatementTab {
  tab: string;
  label: string;
  unitNote: string;
  rows: ParsedStatementRow[];
  detectedScale: number;
}

export interface SectorKpiItem {
  key: string;
  label: string;
  value: string;
  benchmark: string;
  status: 'Strong' | 'Constructive' | 'Watch' | 'Risk' | 'Neutral';
  note?: string;
}

export interface DuPontBreakdown {
  available: boolean;
  basisLabel: string;
  netMarginPct: number | null;
  assetTurnover: number | null;
  equityMultiplier: number | null;
  computedAnnualizedRoePct: number | null;
  reportedRoePct: number | null;
  computedAnnualizedRoaPct: number | null;
  reportedRoaPct: number | null;
  annualizationFactor: number;
  dominantDriver: string;
  divergenceNote: string | null;
}

export interface ForensicAuditFlag {
  id: string;
  category:
    | 'Data Sanity'
    | 'Earnings Quality'
    | 'Seasonality'
    | 'Asset Quality'
    | 'Capital & Solvency'
    | 'Liquidity & Debt'
    | 'Tax & OCI'
    | 'Valuation'
    | 'Disclosure';
  severity: AuditSeverity;
  title: string;
  detail: string;
  metric?: string;
}

export interface ValuationScenarioCell {
  label: string;
  multiple: number;
  basis: 'PE' | 'PB';
  impliedPrice: number;
  upsidePct: number | null;
}

export interface ValuationSuite {
  ltp: number | null;
  eps: number | null;
  bvps: number | null;
  livePe: number | null;
  reportedPe: number | null;
  livePb: number | null;
  reportedPb: number | null;
  grahamNumber: number | null;
  grahamUpsidePct: number | null;
  earningsYieldPct: number | null;
  fdRatePct: number;
  fdSpreadPp: number | null;
  sectorAvgPe: number | null;
  sectorAvgPb: number | null;
  compositeFairValue: number | null;
  marginOfSafetyPct: number | null;
  impliedEpsAt15x: number | null;
  impliedEpsAtSectorPe: number | null;
  impliedRoeAtCurrentPbPct: number | null;
  impliedParValue: number | null;
  peScenarios: ValuationScenarioCell[];
  pbScenarios: ValuationScenarioCell[];
  zoneLabel: 'Deep Value' | 'Reasonable / Fair' | 'Full / Rich' | 'Speculative / Priced for Perfection' | 'Unrated';
  summary: string;
}

export interface EquityDossierAnalysis {
  periodLabel: string | null;
  quarter: string | null;
  fiscalYear: string | null;
  sector: string;
  sectorGroup: SectorGroup;
  annualizationFactor: number;
  tabs: ParsedStatementTab[];
  sectorKpis: SectorKpiItem[];
  dupont: DuPontBreakdown;
  valuation: ValuationSuite;
  auditFlags: ForensicAuditFlag[];
  highlights: {
    revenueCr: number | null;
    operatingProfitCr: number | null;
    netProfitCr: number | null;
    ociCr: number | null;
    totalComprehensiveCr: number | null;
    totalAssetsCr: number | null;
    totalEquityCr: number | null;
    paidUpCapitalCr: number | null;
    reservesCr: number | null;
    totalDebtCr: number | null;
    currentRatio: number | null;
    debtToEquity: number | null;
    interestCoverage: number | null;
    netMarginPct: number | null;
    ebitdaMarginPct: number | null;
    reportedEps: number | null;
    bvps: number | null;
    roePct: number | null;
    roaPct: number | null;
    computedRoaPct: number | null;
    impliedParValue: number | null;
  };
}

function parseRawNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').replace(/[%\s]/g, '').replace(/Rs\.?/gi, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned.toLowerCase() === 'n/a') {
    return null;
  }
  const parenMatch = /^\((.+)\)$/.exec(cleaned);
  if (parenMatch) {
    const n = Number(parenMatch[1]);
    return Number.isFinite(n) ? -n : null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function annualizationFactorForQuarter(quarter: string | null | undefined): number {
  const q = (quarter ?? '').toUpperCase();
  if (q === 'Q1') return 4;
  if (q === 'Q2') return 2;
  if (q === 'Q3') return 4 / 3;
  return 1;
}

function isNonCurrencyRatioLabel(particulars: string, tab: string): boolean {
  const t = tab.toUpperCase();
  if (t.includes('RATIO') || t.includes('KEY METRIC')) {
    if (/equity \(in rs|total assets \(in rs|paid up|deposits \(in rs|loans \(in rs|reserve|outstanding shares|no\. of .*shares/i.test(particulars)) {
      return false;
    }
    return true;
  }
  return /(\(%|\b%\b|\bratio\b|\bper share\b|\beps\b|\bbvps\b|p\/e|p\/b|\broe\b|\broa\b|base rate|spread rate|cost of fund|\bnpl\b|\brwa\b|capital fund|no\. of|shares count|\bmargin\b|\byield\b)/i.test(
    particulars
  );
}

function isPerShareOrCountLabel(particulars: string): boolean {
  return /(per share|\beps\b|\bbvps\b|market value|net worth per share|networth per share|no\. of .*shares|outstanding shares)/i.test(
    particulars
  );
}

function isTotalLine(particulars: string): boolean {
  return /^(total |net profit|profit for the|profit before|operating profit|operating income|gross profit|net interest income|net earned premium|sources of fund|application of fund|paid up capital|share capital|basic earnings|non-performing loan|capital fund to rwa|return on equity|return on assets|net worth per share|networth per share)/i.test(
    particulars.trim()
  );
}

/**
 * Detects whether a statement tab reports monetary values in Rs '000 (standard NEPSE quarterly format)
 * rather than absolute Rs, by inspecting explicit header text and cross-checking numericValue ratios.
 */
function detectTabScale(items: StatementLineItem[]): number {
  let thousandVotes = 0;
  let unitVotes = 0;

  for (const item of items) {
    if (isNonCurrencyRatioLabel(item.particulars, item.tab) || isPerShareOrCountLabel(item.particulars)) {
      continue;
    }
    const rawNum = parseRawNumber(item.rawValue);
    if (rawNum === null || Math.abs(rawNum) < 10) continue;
    if (item.numericValue !== null && Math.abs(item.numericValue) > 0) {
      const ratio = item.numericValue / rawNum;
      if (ratio >= 900 && ratio <= 1100) {
        thousandVotes += 1;
      } else if (ratio >= 0.9 && ratio <= 1.1) {
        unitVotes += 1;
      }
    }
    if (/in rs\.?\s*'000|in '000|in thousands/i.test(item.particulars)) {
      thousandVotes += 3;
    }
  }

  if (thousandVotes > 0) return 1000;
  // If Balance Sheet / P&L has a total assets line between 100k and 1B, it is almost certainly in Rs '000
  const anchor = items.find((i) =>
    /^(total assets|application of fund|sources of fund|total liabilities and equit)/i.test(i.particulars.trim())
  );
  if (anchor) {
    const rawNum = parseRawNumber(anchor.rawValue);
    if (rawNum !== null && rawNum >= 50_000 && rawNum <= 5_000_000_000) {
      return 1000;
    }
  }
  return unitVotes > 0 ? 1 : 1000;
}

function normalizeTabLabel(tab: string): string {
  const up = tab.toUpperCase();
  if (up.includes('PROFIT') || up.includes('INCOME')) return 'Income Statement (P&L)';
  if (up.includes('BALANCE')) return 'Balance Sheet';
  if (up.includes('KEY METRIC')) return 'Key Metrics';
  if (up.includes('KEY RATIO') || up.includes('RATIO ANALYSIS')) return 'Key Ratios';
  return tab
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function findLine(
  tabs: ParsedStatementTab[],
  patterns: RegExp[],
  preferredTabIncludes?: string
): ParsedStatementRow | null {
  const orderedTabs = preferredTabIncludes
    ? [
        ...tabs.filter((t) => t.tab.toUpperCase().includes(preferredTabIncludes.toUpperCase())),
        ...tabs.filter((t) => !t.tab.toUpperCase().includes(preferredTabIncludes.toUpperCase())),
      ]
    : tabs;

  for (const pat of patterns) {
    for (const tab of orderedTabs) {
      const hit = tab.rows.find((r) => pat.test(r.particulars));
      if (hit) return hit;
    }
  }
  return null;
}

function fmtCrShort(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toFixed(2)} Cr`;
}

function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

function fmtX(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}x`;
}

export function buildParsedStatementTabs(rawItems: StatementLineItem[]): ParsedStatementTab[] {
  const grouped = new Map<string, StatementLineItem[]>();
  for (const item of rawItems) {
    const tabKey = (item.tab || 'OTHER').trim();
    if (!grouped.has(tabKey)) grouped.set(tabKey, []);
    grouped.get(tabKey)!.push(item);
  }

  // Detect global scale from Balance Sheet first (most reliable anchor in NEPSE filings)
  const bsKey = Array.from(grouped.keys()).find((k) => k.toUpperCase().includes('BALANCE'));
  const globalCurrencyScale = bsKey ? detectTabScale(grouped.get(bsKey)!) : 1000;

  const orderRank = (tab: string): number => {
    const u = tab.toUpperCase();
    if (u.includes('PROFIT') || u.includes('INCOME')) return 1;
    if (u.includes('BALANCE')) return 2;
    if (u.includes('KEY METRIC')) return 3;
    if (u.includes('RATIO')) return 4;
    return 5;
  };

  const tabEntries = Array.from(grouped.entries()).sort((a, b) => orderRank(a[0]) - orderRank(b[0]));

  return tabEntries.map(([tab, items]) => {
    const upper = tab.toUpperCase();
    const isStatementTab = upper.includes('BALANCE') || upper.includes('PROFIT') || upper.includes('INCOME');
    const detectedScale = isStatementTab ? globalCurrencyScale : detectTabScale(items);

    const interim: ParsedStatementRow[] = items.map((item, idx) => {
      const rawNum = parseRawNumber(item.rawValue);
      const isRatio = isNonCurrencyRatioLabel(item.particulars, tab);
      const isPerShareOrCount = isPerShareOrCountLabel(item.particulars);
      const isExplicitRs000 = /in rs\.?\s*'000|in '000/i.test(item.particulars);
      const isCurrency = isExplicitRs000 || (isStatementTab && !isRatio && !isPerShareOrCount);

      let valueRs: number | null = null;
      let valueCr: number | null = null;
      let displayValue = item.rawValue || '—';

      if (isCurrency && rawNum !== null) {
        // Compute from rawValue * scale to avoid mixed per-line numericValue scaling anomalies
        valueRs = rawNum * (isExplicitRs000 ? 1000 : detectedScale);
        valueCr = valueRs / 1e7;
        displayValue = `${valueCr.toFixed(2)} Cr`;
      } else if (rawNum !== null) {
        if (/(\b%\b|ratio.*%|roe|roa|npl|rwa|capital fund|base rate|spread|cost of fund|provision to total)/i.test(item.particulars)) {
          displayValue = `${rawNum.toFixed(2)}%`;
        } else if (/shares/i.test(item.particulars)) {
          displayValue = Math.round(rawNum).toLocaleString('en-US');
        } else if (/(p\/e|price to earning|p\/b|price to book|current ratio|pb ratio|pe ratio)/i.test(item.particulars)) {
          displayValue = `${rawNum.toFixed(2)}x`;
        } else if (/(per share|\beps\b|\bbvps\b|market value)/i.test(item.particulars)) {
          displayValue = `Rs ${rawNum.toFixed(2)}`;
        } else {
          displayValue = rawNum.toLocaleString('en-US', { maximumFractionDigits: 2 });
        }
      }

      return {
        id: `${tab}-${idx}`,
        tab,
        section: item.section || 'General',
        particulars: item.particulars,
        rawValue: item.rawValue,
        displayValue,
        valueRs,
        valueCr,
        numericRaw: rawNum,
        isCurrency,
        isTotalOrKey: isTotalLine(item.particulars),
        commonSizePct: null,
        commonSizeBasis: null,
      };
    });

    // Compute common-size % column
    if (upper.includes('BALANCE')) {
      const totalAssetsRow = interim.find(
        (r) =>
          r.isCurrency &&
          r.valueCr !== null &&
          r.valueCr > 0 &&
          /^(total assets|application of fund|sources of fund|total liabilities and equit|total equity and liabilit)/i.test(
            r.particulars.trim()
          )
      );
      if (totalAssetsRow && totalAssetsRow.valueCr && totalAssetsRow.valueCr > 0) {
        for (const r of interim) {
          if (r.isCurrency && r.valueCr !== null) {
            r.commonSizePct = (r.valueCr / totalAssetsRow.valueCr) * 100;
            r.commonSizeBasis = 'of Assets';
          }
        }
      }
    } else if (upper.includes('PROFIT') || upper.includes('INCOME')) {
      const topLineRow = interim.find(
        (r) =>
          r.isCurrency &&
          r.valueCr !== null &&
          r.valueCr > 0 &&
          /^(total operating income|operating income|net interest income|net earned premium|revenue from operation|total income|income from sales of electricity|sales|revenue)/i.test(
            r.particulars.trim()
          )
      );
      if (topLineRow && topLineRow.valueCr && topLineRow.valueCr > 0) {
        for (const r of interim) {
          if (r.isCurrency && r.valueCr !== null) {
            r.commonSizePct = (r.valueCr / topLineRow.valueCr) * 100;
            r.commonSizeBasis = 'of Rev';
          }
        }
      }
    }

    return {
      tab,
      label: normalizeTabLabel(tab),
      unitNote: isStatementTab
        ? detectedScale === 1000
          ? 'Normalized from Rs ’000 filing → Rs Cr'
          : 'Normalized to Rs Cr'
        : 'Reported ratios & per-share metrics',
      rows: interim,
      detectedScale,
    };
  });
}

function getMetricNum(
  kmVal: number | null | undefined,
  row: ParsedStatementRow | null,
  mode: 'raw' | 'cr' = 'raw'
): number | null {
  if (kmVal !== null && kmVal !== undefined && Number.isFinite(kmVal)) return kmVal;
  if (!row) return null;
  return mode === 'cr' ? row.valueCr : row.numericRaw;
}

export function buildEquityDossierAnalysis(params: {
  explorer: ExplorerOverviewResponse | null;
  masterRow: MasterScreenerRow | null;
  ltp: number | null;
  sectorFallback?: string;
}): EquityDossierAnalysis {
  const { explorer, masterRow, ltp, sectorFallback } = params;
  const statement: QuarterlyStatementRecord | null = explorer?.fundamental?.statements?.[0] ?? null;
  const rawItems = statement?.rawLineItems ?? [];
  const tabs = rawItems.length > 0 ? buildParsedStatementTabs(rawItems) : [];

  const sector = explorer?.sector ?? statement?.sector ?? masterRow?.sector ?? sectorFallback ?? 'NEPSE';
  const sectorLower = sector.toLowerCase();
  const sectorGroup: SectorGroup =
    statement?.sectorGroup ??
    (sectorLower.includes('microfinance')
      ? 'Microfinance'
      : sectorLower.includes('bank') || sectorLower.includes('finance')
        ? 'Banking'
        : sectorLower.includes('insurance')
          ? 'Insurance'
          : sectorLower.includes('hydro')
            ? 'Hydropower'
            : sectorLower.includes('manufactur') || sectorLower.includes('hotel') || sectorLower.includes('cement')
              ? 'Manufacturing'
              : 'Other');

  const quarter = statement?.quarter ?? null;
  const fiscalYear = statement?.fiscalYear ?? null;
  const periodLabel =
    statement?.periodLabel ?? explorer?.fundamental?.summary.latestPeriod.periodLabel ?? null;
  const annFactor = annualizationFactorForQuarter(quarter);
  const km = explorer?.fundamental?.summary.keyMetrics ?? null;

  // Core statement lines (strict regexes avoiding false matches)
  const totalAssetsRow = findLine(
    tabs,
    [/^total assets$/i, /^application of fund/i, /^sources of fund/i, /^total liabilities and equit/i, /^total equity and liabilit/i],
    'BALANCE'
  );
  const totalEquityRow = findLine(
    tabs,
    [/^total shareholder'?s? equit/i, /^total equit(y|ies)(\s+attributable.*)?$/i],
    'BALANCE'
  );
  const paidUpRow = findLine(
    tabs,
    [/^paid[\s-]*up capital$/i, /^equity share capital$/i, /^share capital$/i],
    'BALANCE'
  );
  const reservesRow = findLine(
    tabs,
    [/^reserve\s*(&|and)\s*surplus$/i, /^reserves$/i, /^retained earnings?$/i],
    'BALANCE'
  );
  const debtRow = findLine(
    tabs,
    [/^loans\s*(&|and)\s*long-term liabilit/i, /^due to bfis$/i, /^long[\s-]*term borrowings?$/i, /^borrowings$/i, /^debt securities issued$/i],
    'BALANCE'
  );
  const currentAssetsRow = findLine(tabs, [/^total current assets$/i], 'BALANCE');
  const currentLiabRow = findLine(tabs, [/^total current liabilit/i], 'BALANCE');
  const sharesCountRow = findLine(
    tabs,
    [/^no\.?\s*of\s*outstanding\s*shares$/i, /outstanding shares/i, /listed shares/i]
  );

  // P&L lines
  const revenueRow = findLine(
    tabs,
    [
      /^total operating income$/i,
      /^net earned premiums?$/i,
      /^income from sales of electricity$/i,
      /^revenue from sale of goods$/i,
      /^operating income$/i,
      /^revenue from operation/i,
      /^total income$/i,
      /^net interest income$/i,
      /^sales$/i,
      /^revenue$/i,
    ],
    'PROFIT'
  );
  const grossProfitRow = findLine(tabs, [/^gross profit(\/\(loss\))?$/i], 'PROFIT');
  const opProfitRow = findLine(
    tabs,
    [/^operating profit$/i, /^profit before tax$/i, /^net profit\/\(loss\) before tax$/i, /^profit from operation/i],
    'PROFIT'
  );
  const netProfitRow = findLine(
    tabs,
    [
      /^profit for the (period|year)$/i,
      /^net profit\/\(loss\) for the (period|year)$/i,
      /^net profit for the (period|year)$/i,
      /^net profit$/i,
      /^net income$/i,
    ],
    'PROFIT'
  );
  const opExRow = findLine(tabs, [/^operating expenses$/i, /^total operating expenses$/i], 'PROFIT');
  const depRow = findLine(tabs, [/^depreciation/i], 'PROFIT');
  const finExpRow = findLine(
    tabs,
    [/^financial expenses$/i, /^finance (expenses|costs?)$/i, /^interest expenses?$/i],
    'PROFIT'
  );
  const taxRow = findLine(tabs, [/^provision for tax$/i, /^income tax(es)?$/i, /^tax expense/i], 'PROFIT');
  const ociRow = findLine(tabs, [/other comprehensive income for the/i], 'PROFIT');
  const tciRow = findLine(tabs, [/total comprehensive income/i], 'PROFIT');

  // Key metrics from filing
  const reportedEpsRow = findLine(tabs, [/basic earnings per share/i, /earnings per share/i, /annualized earning.*per share/i]);
  const bvpsRow = findLine(tabs, [/net\s*worth per share/i, /networth per share/i, /book value per share/i]);
  const reportedPeRow = findLine(tabs, [/^p\/e ratio$/i, /price (to|\/) earning/i]);
  const reportedPbRow = findLine(tabs, [/price to book/i, /\bp\/b\b/i]);
  const reportedRoeRow = findLine(tabs, [/^return on equity/i, /\broe\b/i]);
  const reportedRoaRow = findLine(tabs, [/^return on asset/i, /\broa\b/i]);
  const currentRatioRow = findLine(tabs, [/^current ratio/i]);

  // Derived totals
  const paidUpCapitalCr = paidUpRow?.valueCr ?? null;
  const reservesCr = reservesRow?.valueCr ?? null;
  const totalEquityCr =
    totalEquityRow?.valueCr ??
    (paidUpCapitalCr !== null && reservesCr !== null ? paidUpCapitalCr + reservesCr : null);
  const totalAssetsCr = totalAssetsRow?.valueCr ?? null;
  const totalDebtCr = debtRow?.valueCr ?? null;
  const revenueCr = revenueRow?.valueCr ?? km?.operatingProfitCr ?? null;
  const opProfitCr =
    opProfitRow?.valueCr ??
    (revenueRow?.valueCr !== null && revenueRow?.valueCr !== undefined && opExRow?.valueCr !== null && opExRow?.valueCr !== undefined
      ? revenueRow.valueCr - opExRow.valueCr
      : km?.operatingProfitCr ?? null);
  const netProfitCr = netProfitRow?.valueCr ?? km?.netProfitCr ?? null;
  const ociCr = ociRow?.valueCr ?? null;
  const totalComprehensiveCr = tciRow?.valueCr ?? null;

  const reportedEps = getMetricNum(km?.eps, reportedEpsRow, 'raw') ?? masterRow?.earnings.eps ?? null;
  const bvps =
    getMetricNum(km?.bvps, bvpsRow, 'raw') ??
    (ltp !== null && masterRow?.valuation.pb && masterRow.valuation.pb > 0
      ? ltp / masterRow.valuation.pb
      : null);
  const reportedPe = reportedPeRow?.numericRaw ?? km?.pe ?? null;
  const reportedPb = reportedPbRow?.numericRaw ?? km?.pb ?? null;
  const reportedRoe = getMetricNum(km?.roePct, reportedRoeRow, 'raw') ?? masterRow?.fundamentals.roePct ?? null;
  const reportedRoa = reportedRoaRow?.numericRaw ?? null;

  const computedCurrentRatio =
    currentRatioRow?.numericRaw ??
    (currentAssetsRow?.valueCr !== null &&
    currentAssetsRow?.valueCr !== undefined &&
    currentLiabRow?.valueCr !== null &&
    currentLiabRow?.valueCr !== undefined &&
    currentLiabRow.valueCr > 0
      ? currentAssetsRow.valueCr / currentLiabRow.valueCr
      : null);

  const computedDebtToEquity =
    sectorGroup === 'Banking' || sectorGroup === 'Microfinance' || sectorGroup === 'Insurance'
      ? null
      : km?.debtToEquity ??
        (totalDebtCr !== null && totalEquityCr !== null && totalEquityCr > 0
          ? totalDebtCr / totalEquityCr
          : null);

  const interestCoverage =
    sectorGroup === 'Banking' || sectorGroup === 'Microfinance' || sectorGroup === 'Insurance'
      ? null
      : opProfitCr !== null && finExpRow?.valueCr !== null && finExpRow?.valueCr !== undefined && finExpRow.valueCr > 0
        ? (opProfitCr - (depRow?.valueCr ?? 0)) / finExpRow.valueCr
        : null;

  const netMarginPct =
    revenueCr !== null && revenueCr > 0 && netProfitCr !== null
      ? (netProfitCr / revenueCr) * 100
      : null;

  const ebitdaCr =
    sectorGroup === 'Hydropower' || sectorGroup === 'Manufacturing'
      ? revenueCr !== null && opExRow?.valueCr !== null && opExRow?.valueCr !== undefined
        ? revenueCr - opExRow.valueCr
        : null
      : null;
  const ebitdaMarginPct =
    ebitdaCr !== null && revenueCr !== null && revenueCr > 0 ? (ebitdaCr / revenueCr) * 100 : null;

  // Detect non-100 par value (e.g., HATHY par Rs 50)
  let impliedParValue: number | null = null;
  if (paidUpCapitalCr !== null && totalEquityCr !== null && bvps !== null && bvps > 0 && totalEquityCr > 0) {
    const sharesFromEquity = (totalEquityCr * 1e7) / bvps;
    if (sharesFromEquity > 0) {
      const rawPar = (paidUpCapitalCr * 1e7) / sharesFromEquity;
      if (rawPar >= 8 && rawPar <= 12) impliedParValue = 10;
      else if (rawPar >= 45 && rawPar <= 55) impliedParValue = 50;
      else if (rawPar >= 90 && rawPar <= 110) impliedParValue = 100;
    }
  } else if (sharesCountRow?.numericRaw && paidUpCapitalCr !== null && sharesCountRow.numericRaw > 0) {
    const rawPar = (paidUpCapitalCr * 1e7) / sharesCountRow.numericRaw;
    if (rawPar >= 45 && rawPar <= 55) impliedParValue = 50;
    else if (rawPar >= 90 && rawPar <= 110) impliedParValue = 100;
  }

  // Computed ROA / ROE & DuPont
  const computedAnnualizedRoaPct =
    netProfitCr !== null && totalAssetsCr !== null && totalAssetsCr > 0
      ? ((netProfitCr * annFactor) / totalAssetsCr) * 100
      : null;
  const assetTurnover =
    revenueCr !== null && revenueCr > 0 && totalAssetsCr !== null && totalAssetsCr > 0
      ? (revenueCr * annFactor) / totalAssetsCr
      : null;
  const equityMultiplier =
    totalAssetsCr !== null && totalEquityCr !== null && totalEquityCr > 0
      ? totalAssetsCr / totalEquityCr
      : null;
  const computedAnnualizedRoePct =
    netProfitCr !== null && totalEquityCr !== null && totalEquityCr > 0
      ? ((netProfitCr * annFactor) / totalEquityCr) * 100
      : null;

  let dominantDriver = 'Insufficient statement lines';
  if (netMarginPct !== null && assetTurnover !== null && equityMultiplier !== null) {
    if (equityMultiplier >= 6) {
      dominantDriver = 'Balance-sheet leverage (typical for BFIs/Insurers) amplifies thin asset returns into ROE.';
    } else if (netMarginPct >= 28) {
      dominantDriver = 'High net margin is the primary ROE engine — focus on margin durability & pricing power.';
    } else if (assetTurnover >= 0.8) {
      dominantDriver = 'Strong asset turnover drives capital efficiency.';
    } else {
      dominantDriver = 'Capital-heavy asset base limits ROE unless margin or utilization expands.';
    }
  }

  let dupontDivergenceNote: string | null = null;
  if (reportedRoa !== null && computedAnnualizedRoaPct !== null && Math.abs(reportedRoa - computedAnnualizedRoaPct) > 4) {
    dupontDivergenceNote = `Reported ROA (${reportedRoa.toFixed(2)}%) differs sharply from computed annualized ROA (${computedAnnualizedRoaPct.toFixed(2)}%). Use computed ROA from Total Assets.`;
  }

  const dupont: DuPontBreakdown = {
    available: netMarginPct !== null && assetTurnover !== null && equityMultiplier !== null,
    basisLabel: annFactor > 1 ? `Annualized (${quarter} × ${annFactor === 4 ? '4' : annFactor.toFixed(2)})` : 'Full-Year / Trailing',
    netMarginPct,
    assetTurnover,
    equityMultiplier,
    computedAnnualizedRoePct,
    reportedRoePct: reportedRoe,
    computedAnnualizedRoaPct,
    reportedRoaPct: reportedRoa,
    annualizationFactor: annFactor,
    dominantDriver,
    divergenceNote: dupontDivergenceNote,
  };

  // Sector-Specific KPIs
  const sectorKpis: SectorKpiItem[] = [];
  if (sectorGroup === 'Banking' || sectorGroup === 'Microfinance') {
    const car = findLine(tabs, [/capital fund to rwa/i, /capital adequacy/i])?.numericRaw ?? null;
    const tier1 = findLine(tabs, [/tier\s*i\s*capital to rwa/i])?.numericRaw ?? null;
    const cet1 = findLine(tabs, [/cet\s*i\s*capital to rwa/i])?.numericRaw ?? null;
    const npl = findLine(tabs, [/non-performing loan/i, /\bnpl\b/i])?.numericRaw ?? km?.nplPct ?? null;
    const llpCov = findLine(tabs, [/loan loss provision to total npl/i, /provision coverage/i])?.numericRaw ?? null;
    const cof = findLine(tabs, [/cost of funds/i])?.numericRaw ?? null;
    const cd = findLine(tabs, [/credit to deposit/i, /\bcd ratio\b/i])?.numericRaw ?? null;
    const baseRate = findLine(tabs, [/base rate/i])?.numericRaw ?? null;
    const spread = findLine(tabs, [/interest spread/i])?.numericRaw ?? null;

    if (car !== null) {
      sectorKpis.push({
        key: 'car',
        label: 'CAR (Capital Fund / RWA)',
        value: fmtPct(car),
        benchmark: sectorGroup === 'Microfinance' ? 'NRB Min ≥ 8.0%' : 'NRB Min ≥ 11.0%',
        status: car >= (sectorGroup === 'Microfinance' ? 10 : 12.5) ? 'Strong' : car >= (sectorGroup === 'Microfinance' ? 8.5 : 11.2) ? 'Constructive' : car >= (sectorGroup === 'Microfinance' ? 8 : 11) ? 'Watch' : 'Risk',
      });
    }
    if (tier1 !== null) {
      sectorKpis.push({
        key: 'tier1',
        label: 'Tier-I / CET-I Capital',
        value: `${fmtPct(tier1)}${cet1 !== null ? ` / ${fmtPct(cet1)}` : ''}`,
        benchmark: 'Tier-I ≥ 8.5% · CET-I ≥ 7.0%',
        status: tier1 >= 9.5 && (cet1 === null || cet1 >= 8) ? 'Strong' : tier1 >= 8.5 ? 'Constructive' : 'Risk',
      });
    }
    if (npl !== null) {
      sectorKpis.push({
        key: 'npl',
        label: 'NPL Ratio',
        value: fmtPct(npl),
        benchmark: '< 3.0% Strong · > 5.0% NRB Limit',
        status: npl < 2.5 ? 'Strong' : npl < 3.5 ? 'Constructive' : npl < 5.0 ? 'Watch' : 'Risk',
      });
    }
    if (llpCov !== null) {
      sectorKpis.push({
        key: 'llpCov',
        label: 'Provision Coverage (LLP/NPL)',
        value: fmtPct(llpCov),
        benchmark: '≥ 100% Fully Covered',
        status: llpCov >= 115 ? 'Strong' : llpCov >= 100 ? 'Constructive' : llpCov >= 85 ? 'Watch' : 'Risk',
      });
    }
    if (cd !== null) {
      sectorKpis.push({
        key: 'cd',
        label: 'Credit-to-Deposit (CD)',
        value: fmtPct(cd),
        benchmark: 'NRB Cap ≤ 90.0%',
        status: cd <= 80 ? 'Strong' : cd <= 86 ? 'Constructive' : cd <= 90 ? 'Watch' : 'Risk',
      });
    }
    if (cof !== null) {
      sectorKpis.push({
        key: 'cof',
        label: 'Cost of Funds',
        value: fmtPct(cof),
        benchmark: 'Lower = Cheaper CASA franchise',
        status: cof <= 4.0 ? 'Strong' : cof <= 5.5 ? 'Constructive' : 'Watch',
      });
    }
    if (baseRate !== null || spread !== null) {
      sectorKpis.push({
        key: 'spread',
        label: 'Base Rate / Spread',
        value: `${fmtPct(baseRate)} / ${fmtPct(spread)}`,
        benchmark: 'NRB Spread Cap ≤ 4.0%',
        status: spread !== null && spread >= 3.4 ? 'Strong' : 'Neutral',
      });
    }
    if (paidUpCapitalCr !== null && reservesCr !== null && paidUpCapitalCr > 0) {
      const resRatio = reservesCr / paidUpCapitalCr;
      sectorKpis.push({
        key: 'resRatio',
        label: 'Reserves / Paid-Up',
        value: fmtX(resRatio),
        benchmark: '> 0.8x = Bonus & Buffer Capacity',
        status: resRatio >= 1.0 ? 'Strong' : resRatio >= 0.6 ? 'Constructive' : 'Watch',
      });
    }
  } else if (sectorGroup === 'Hydropower') {
    const elecSales = findLine(tabs, [/income from sales of electricity/i], 'PROFIT')?.valueCr ?? null;
    const taxCr = taxRow?.valueCr ?? null;
    const finCr = finExpRow?.valueCr ?? null;
    const depCr = depRow?.valueCr ?? null;
    const elecShare = elecSales !== null && revenueCr !== null && revenueCr > 0 ? (elecSales / revenueCr) * 100 : null;

    sectorKpis.push({
      key: 'elecSales',
      label: 'Electricity Sales',
      value: fmtCrShort(elecSales),
      benchmark: elecShare !== null ? `${elecShare.toFixed(1)}% of Operating Income` : 'Core generation revenue',
      status: elecShare !== null && elecShare >= 90 ? 'Strong' : 'Constructive',
    });
    if (ebitdaCr !== null) {
      sectorKpis.push({
        key: 'ebitda',
        label: 'EBITDA / Margin',
        value: `${fmtCrShort(ebitdaCr)} (${fmtPct(ebitdaMarginPct, 1)})`,
        benchmark: 'Mature hydro > 70% EBITDA margin',
        status: (ebitdaMarginPct ?? 0) >= 75 ? 'Strong' : (ebitdaMarginPct ?? 0) >= 55 ? 'Constructive' : 'Watch',
      });
    }
    if (computedDebtToEquity !== null) {
      sectorKpis.push({
        key: 'de',
        label: 'Debt-to-Equity',
        value: fmtX(computedDebtToEquity),
        benchmark: '< 1.0x De-levered · > 2.0x Heavy',
        status: computedDebtToEquity <= 0.8 ? 'Strong' : computedDebtToEquity <= 1.5 ? 'Constructive' : computedDebtToEquity <= 2.2 ? 'Watch' : 'Risk',
      });
    }
    if (interestCoverage !== null) {
      sectorKpis.push({
        key: 'ic',
        label: 'Interest Coverage',
        value: fmtX(interestCoverage),
        benchmark: '> 3.0x Comfortable · < 1.5x Tight',
        status: interestCoverage >= 3.5 ? 'Strong' : interestCoverage >= 2.0 ? 'Constructive' : interestCoverage >= 1.2 ? 'Watch' : 'Risk',
      });
    }
    if (computedCurrentRatio !== null) {
      sectorKpis.push({
        key: 'cr',
        label: 'Current Ratio',
        value: fmtX(computedCurrentRatio),
        benchmark: '≥ 1.0x Working Capital Cover',
        status: computedCurrentRatio >= 1.2 ? 'Strong' : computedCurrentRatio >= 1.0 ? 'Constructive' : 'Risk',
      });
    }
    sectorKpis.push({
      key: 'depFin',
      label: 'Depreciation / Interest',
      value: `${fmtCrShort(depCr)} / ${fmtCrShort(finCr)}`,
      benchmark: 'Fixed non-cash + debt service',
      status: 'Neutral',
    });
    sectorKpis.push({
      key: 'tax',
      label: 'Tax Provision',
      value: fmtCrShort(taxCr),
      benchmark: taxCr === 0 ? 'Tax Holiday Active (verify expiry)' : 'Effective tax expense',
      status: taxCr === 0 ? 'Watch' : 'Neutral',
    });
  } else if (sectorGroup === 'Insurance') {
    const grossPrem = findLine(tabs, [/gross earned premiums?/i, /gross premiums?/i], 'PROFIT')?.valueCr ?? null;
    const netPrem = findLine(tabs, [/net earned premiums?/i], 'PROFIT')?.valueCr ?? null;
    const invInc = findLine(tabs, [/income from investments/i], 'PROFIT')?.valueCr ?? null;
    const catRes = findLine(tabs, [/catastrophe reserve/i], 'BALANCE')?.valueCr ?? null;
    const liabCr = findLine(tabs, [/gross insurance contract liabilit/i, /insurance contract liabilit/i], 'BALANCE')?.valueCr ?? null;
    const retention = grossPrem && grossPrem > 0 && netPrem !== null ? (netPrem / grossPrem) * 100 : null;
    const floatLev = liabCr !== null && totalEquityCr !== null && totalEquityCr > 0 ? liabCr / totalEquityCr : null;

    if (grossPrem !== null) {
      sectorKpis.push({
        key: 'grossPrem',
        label: 'Gross / Net Earned Prem.',
        value: `${fmtCrShort(grossPrem)} / ${fmtCrShort(netPrem)}`,
        benchmark: retention !== null ? `Retention ${retention.toFixed(1)}%` : 'Underwriting scale',
        status: retention !== null && retention >= 65 ? 'Strong' : 'Constructive',
      });
    }
    if (invInc !== null) {
      sectorKpis.push({
        key: 'invInc',
        label: 'Investment & Loan Income',
        value: fmtCrShort(invInc),
        benchmark: 'Core float monetization engine',
        status: invInc > 0 ? 'Strong' : 'Watch',
      });
    }
    if (floatLev !== null) {
      sectorKpis.push({
        key: 'floatLev',
        label: 'Policy Liab. / Equity',
        value: fmtX(floatLev),
        benchmark: 'Insurance float leverage',
        status: 'Neutral',
      });
    }
    if (catRes !== null) {
      sectorKpis.push({
        key: 'catRes',
        label: 'Catastrophe Reserve',
        value: fmtCrShort(catRes),
        benchmark: 'NIA shock buffer',
        status: catRes > 0 ? 'Constructive' : 'Watch',
      });
    }
    if (totalAssetsCr !== null) {
      sectorKpis.push({
        key: 'assets',
        label: 'Total Assets',
        value: fmtCrShort(totalAssetsCr),
        benchmark: 'Balance-sheet scale',
        status: 'Neutral',
      });
    }
  } else if (sectorLower.includes('invest')) {
    const invSec = findLine(tabs, [/investment in securities/i], 'BALANCE')?.valueCr ?? null;
    const fvRes = findLine(tabs, [/fair value reserve/i], 'BALANCE')?.valueCr ?? null;
    const mtmSwing = findLine(tabs, [/increase\)\/?decrease in investments/i, /fair value change/i], 'PROFIT')?.valueCr ?? null;
    const opRev = findLine(tabs, [/^revenue from operation/i, /^total income$/i], 'PROFIT')?.valueCr ?? null;
    const secShare = invSec !== null && totalAssetsCr !== null && totalAssetsCr > 0 ? (invSec / totalAssetsCr) * 100 : null;
    const fvShare = fvRes !== null && totalEquityCr !== null && totalEquityCr > 0 ? (fvRes / totalEquityCr) * 100 : null;

    sectorKpis.push({
      key: 'invSec',
      label: 'Securities Portfolio',
      value: fmtCrShort(invSec),
      benchmark: secShare !== null ? `${secShare.toFixed(1)}% of Total Assets` : 'Core equity book',
      status: 'Constructive',
    });
    sectorKpis.push({
      key: 'opVsMtm',
      label: 'Core Rev vs MTM Swing',
      value: `${fmtCrShort(opRev)} / ${fmtCrShort(mtmSwing)}`,
      benchmark: 'Check if profit is cash vs paper gain',
      status: mtmSwing !== null && Math.abs(mtmSwing) > Math.abs(opRev ?? 0) * 2 ? 'Watch' : 'Constructive',
    });
    if (fvRes !== null) {
      sectorKpis.push({
        key: 'fvRes',
        label: 'Fair Value Reserve',
        value: fmtCrShort(fvRes),
        benchmark: fvShare !== null ? `${fvShare.toFixed(1)}% of Total Equity` : 'Unrealized cushion',
        status: fvRes >= 0 ? 'Constructive' : 'Risk',
      });
    }
    if (computedDebtToEquity !== null) {
      sectorKpis.push({
        key: 'de',
        label: 'Borrowings / Equity',
        value: fmtX(computedDebtToEquity),
        benchmark: 'Leverage on investment book',
        status: computedDebtToEquity <= 0.35 ? 'Strong' : computedDebtToEquity <= 0.8 ? 'Watch' : 'Risk',
      });
    }
  } else {
    // Manufacturing, Hotels, Trading, Others
    if (revenueCr !== null) {
      sectorKpis.push({
        key: 'rev',
        label: 'Operating Revenue',
        value: fmtCrShort(revenueCr),
        benchmark: 'Quarterly top line',
        status: revenueCr > 0 ? 'Constructive' : 'Neutral',
      });
    }
    const grossProfitCr = grossProfitRow?.valueCr ?? null;
    if (grossProfitCr !== null && revenueCr !== null && revenueCr > 0) {
      const gm = (grossProfitCr / revenueCr) * 100;
      sectorKpis.push({
        key: 'gm',
        label: 'Gross Profit / Margin',
        value: `${fmtCrShort(grossProfitCr)} (${gm.toFixed(1)}%)`,
        benchmark: '> 30% Brand / Moat Pricing Power',
        status: gm >= 32 ? 'Strong' : gm >= 20 ? 'Constructive' : gm >= 10 ? 'Watch' : 'Risk',
      });
    }
    if (opProfitCr !== null && revenueCr !== null && revenueCr > 0) {
      const om = (opProfitCr / revenueCr) * 100;
      sectorKpis.push({
        key: 'om',
        label: 'Operating Margin',
        value: fmtPct(om, 1),
        benchmark: '> 15% Efficient Operations',
        status: om >= 18 ? 'Strong' : om >= 10 ? 'Constructive' : om >= 0 ? 'Watch' : 'Risk',
      });
    }
    if (netMarginPct !== null) {
      sectorKpis.push({
        key: 'nm',
        label: 'Net Profit Margin',
        value: fmtPct(netMarginPct, 1),
        benchmark: '> 12% Durable Profitability',
        status: netMarginPct >= 15 ? 'Strong' : netMarginPct >= 8 ? 'Constructive' : netMarginPct >= 0 ? 'Watch' : 'Risk',
      });
    }
    if (computedCurrentRatio !== null) {
      sectorKpis.push({
        key: 'cr',
        label: 'Current Ratio',
        value: fmtX(computedCurrentRatio),
        benchmark: '≥ 1.2x Healthy Liquidity',
        status: computedCurrentRatio >= 1.5 ? 'Strong' : computedCurrentRatio >= 1.1 ? 'Constructive' : 'Risk',
      });
    }
    if (computedDebtToEquity !== null) {
      sectorKpis.push({
        key: 'de',
        label: 'Debt-to-Equity',
        value: fmtX(computedDebtToEquity),
        benchmark: '< 1.0x Conservative',
        status: computedDebtToEquity <= 0.5 ? 'Strong' : computedDebtToEquity <= 1.2 ? 'Constructive' : 'Watch',
      });
    }
  }

  // Always add Total Assets / Equity & Net Profit summary anchors if space helps
  if (totalAssetsCr !== null && totalEquityCr !== null && !sectorKpis.some((k) => k.key === 'assets')) {
    sectorKpis.push({
      key: 'balance',
      label: 'Total Assets / Equity',
      value: `${totalAssetsCr.toFixed(1)} / ${totalEquityCr.toFixed(1)} Cr`,
      benchmark: paidUpCapitalCr !== null ? `Paid-up Rs ${paidUpCapitalCr.toFixed(1)} Cr` : 'Scale check',
      status: 'Neutral',
    });
  }

  // Valuation Sensitivity Matrix
  const fdRatePct = explorer?.decisionPlaybook?.benchmarkFdRatePct ?? 6.5;
  const livePe = ltp !== null && reportedEps !== null && reportedEps > 0 ? ltp / reportedEps : null;
  const livePb = ltp !== null && bvps !== null && bvps > 0 ? ltp / bvps : null;
  const grahamNumber =
    reportedEps !== null && reportedEps > 0 && bvps !== null && bvps > 0
      ? Math.sqrt(22.5 * reportedEps * bvps)
      : null;
  const grahamUpsidePct =
    grahamNumber !== null && ltp !== null && ltp > 0 ? ((grahamNumber - ltp) / ltp) * 100 : null;
  const earningsYieldPct = livePe !== null && livePe > 0 ? (100 / livePe) : null;
  const fdSpreadPp = earningsYieldPct !== null ? earningsYieldPct - fdRatePct : null;

  const sectorAvgPe = explorer?.sectorBenchmark?.averages.avgPe ?? null;
  const sectorAvgPb = explorer?.sectorBenchmark?.averages.avgPb ?? null;

  const peMultiples =
    sectorGroup === 'Banking' || sectorGroup === 'Microfinance'
      ? [10, 14, 18, 22]
      : sectorGroup === 'Hydropower'
        ? [12, 16, 20, 25]
        : [12, 18, 25, 32];

  const pbMultiples =
    sectorGroup === 'Banking' || sectorGroup === 'Microfinance'
      ? [1.2, 1.6, 2.0, 2.5]
      : sectorGroup === 'Hydropower'
        ? [1.8, 2.5, 3.2, 4.0]
        : [1.5, 2.5, 3.5, 5.0];

  const peScenarios: ValuationScenarioCell[] =
    reportedEps !== null && reportedEps > 0
      ? peMultiples.map((m, idx) => {
          const impliedPrice = reportedEps * m;
          const label = idx === 0 ? 'Bear' : idx === 1 ? 'Base' : idx === 2 ? 'Fair Bull' : 'Peak';
          return {
            label,
            multiple: m,
            basis: 'PE',
            impliedPrice,
            upsidePct: ltp !== null && ltp > 0 ? ((impliedPrice - ltp) / ltp) * 100 : null,
          };
        })
      : [];

  const pbScenarios: ValuationScenarioCell[] =
    bvps !== null && bvps > 0
      ? pbMultiples.map((m, idx) => {
          const impliedPrice = bvps * m;
          const label = idx === 0 ? 'Bear' : idx === 1 ? 'Base' : idx === 2 ? 'Fair Bull' : 'Peak';
          return {
            label,
            multiple: m,
            basis: 'PB',
            impliedPrice,
            upsidePct: ltp !== null && ltp > 0 ? ((impliedPrice - ltp) / ltp) * 100 : null,
          };
        })
      : [];

  const compositeFairValue =
    km?.intrinsicValue ?? masterRow?.valuation.compositeFairValue ?? null;
  const marginOfSafetyPct =
    km?.marginOfSafetyPct ?? masterRow?.valuation.marginOfSafetyPct ?? null;

  let zoneLabel: ValuationSuite['zoneLabel'] = 'Unrated';
  if (livePe !== null) {
    if (livePe <= 13 && (marginOfSafetyPct === null || marginOfSafetyPct >= -10)) zoneLabel = 'Deep Value';
    else if (livePe <= 20) zoneLabel = 'Reasonable / Fair';
    else if (livePe <= 32) zoneLabel = 'Full / Rich';
    else zoneLabel = 'Speculative / Priced for Perfection';
  }

  const impliedEpsAt15x = ltp !== null && ltp > 0 ? ltp / 15 : null;
  const impliedEpsAtSectorPe =
    ltp !== null && ltp > 0 && sectorAvgPe !== null && sectorAvgPe > 0 ? ltp / sectorAvgPe : null;
  // At 10% CoE & 4% terminal growth, P/B = (ROE - 4%) / (10% - 4%) => ROE = P/B * 6% + 4%
  const impliedRoeAtCurrentPbPct = livePb !== null ? livePb * 6 + 4 : null;

  const valSummary =
    ltp !== null && livePe !== null
      ? `At Rs ${ltp.toFixed(1)}, ${zoneLabel}: trading at ${livePe.toFixed(1)}x P/E and ${fmtX(livePb)} P/B. Justifying 15x P/E requires Rs ${(impliedEpsAt15x ?? 0).toFixed(1)} EPS${impliedRoeAtCurrentPbPct !== null ? ` (implied sustainable ROE ~${impliedRoeAtCurrentPbPct.toFixed(1)}%)` : ''}.`
      : 'Valuation multiples require a positive reported EPS and active market price.';

  const valuation: ValuationSuite = {
    ltp,
    eps: reportedEps,
    bvps,
    livePe,
    reportedPe,
    livePb,
    reportedPb,
    grahamNumber,
    grahamUpsidePct,
    earningsYieldPct,
    fdRatePct,
    fdSpreadPp,
    sectorAvgPe,
    sectorAvgPb,
    compositeFairValue,
    marginOfSafetyPct,
    impliedEpsAt15x,
    impliedEpsAtSectorPe,
    impliedRoeAtCurrentPbPct,
    impliedParValue,
    peScenarios,
    pbScenarios,
    zoneLabel,
    summary: valSummary,
  };

  // Forensic & Earnings-Quality Audit Flags
  const auditFlags: ForensicAuditFlag[] = [];

  if (statement === null) {
    auditFlags.push({
      id: 'missing-stmt',
      category: 'Disclosure',
      severity: 'Watch',
      title: 'No Quarterly Statement Indexed Yet',
      detail: 'Price action, chart structure, and regulatory metadata are loaded, but no quarterly BS/P&L filing exists in fundamental_statements for this ticker yet.',
    });
  } else {
    if (dupontDivergenceNote) {
      auditFlags.push({
        id: 'roa-anomaly',
        category: 'Data Sanity',
        severity: 'Warning',
        title: 'Reported ROA Anomaly Detected',
        detail: dupontDivergenceNote,
        metric: `Raw ${reportedRoa?.toFixed(1)}% vs Calc ${computedAnnualizedRoaPct?.toFixed(1)}%`,
      });
    }

    if (reportedPe !== null && livePe !== null && reportedPe > 0 && Math.abs((livePe - reportedPe) / reportedPe) > 0.15) {
      auditFlags.push({
        id: 'stale-pe',
        category: 'Data Sanity',
        severity: 'Info',
        title: 'Live P/E Differs from Filing Snapshot P/E',
        detail: `The company's filing snapshot reported P/E ${reportedPe.toFixed(1)}x at quarter-end price, while at today's LTP the live P/E is ${livePe.toFixed(1)}x.`,
        metric: `${reportedPe.toFixed(1)}x → ${livePe.toFixed(1)}x`,
      });
    }

    if (impliedParValue === 50 || impliedParValue === 10) {
      auditFlags.push({
        id: 'non-100-par',
        category: 'Data Sanity',
        severity: 'Info',
        title: `Non-Standard Par Value Detected (~Rs ${impliedParValue}/share)`,
        detail: `Paid-up capital and BVPS imply a Rs ${impliedParValue} par value instead of NEPSE's standard Rs 100. Compare EPS/BVPS in % or P/E & P/B multiples, not raw Rs per share.`,
        metric: `Par ~Rs ${impliedParValue}`,
      });
    }

    if (sectorGroup === 'Hydropower' && quarter === 'Q1') {
      auditFlags.push({
        id: 'hydro-monsoon',
        category: 'Seasonality',
        severity: 'Warning',
        title: 'Peak Monsoon Seasonality (Q1 × 4 Overstates Full-Year EPS)',
        detail: 'Ashoj-end (Q1) captures Nepal’s wettest peak-generation months. For run-of-river hydro plants, simple Q1 × 4 annualization can overstate full-year earnings by 20–40%. Apply a dry-season haircut in valuation.',
      });
    }

    if (sectorGroup === 'Hydropower' && taxRow?.valueCr === 0 && (netProfitCr ?? 0) > 0) {
      auditFlags.push({
        id: 'tax-holiday',
        category: 'Tax & OCI',
        severity: 'Info',
        title: 'Zero Tax Provision (Tax Holiday Active)',
        detail: 'Confirm remaining years of corporate tax exemption in the annual report. Once expired, net margins compress by statutory corporate tax.',
      });
    }

    if (ociCr !== null && netProfitCr !== null && netProfitCr > 0 && ociCr < -netProfitCr * 0.12) {
      auditFlags.push({
        id: 'oci-drag',
        category: 'Tax & OCI',
        severity: 'Watch',
        title: 'Other Comprehensive Income (OCI) Drag',
        detail: `Mark-to-market / OCI loss of Rs ${Math.abs(ociCr).toFixed(2)} Cr reduced Total Comprehensive Income vs headline Net Profit (Rs ${netProfitCr.toFixed(2)} Cr).`,
        metric: `OCI ${ociCr.toFixed(2)} Cr`,
      });
    }

    if (sectorLower.includes('invest')) {
      const mtmSwing = findLine(tabs, [/increase\)\/?decrease in investments/i, /fair value change/i], 'PROFIT')?.valueCr ?? null;
      const opRev = findLine(tabs, [/^revenue from operation/i, /^total income$/i], 'PROFIT')?.valueCr ?? null;
      if (mtmSwing !== null && Math.abs(mtmSwing) > Math.max(0.5, Math.abs(opRev ?? 0) * 2)) {
        auditFlags.push({
          id: 'mtm-distortion',
          category: 'Earnings Quality',
          severity: 'Warning',
          title: 'Earnings Dominated by Portfolio Revaluation / Inventory Swing',
          detail: `Non-cash / portfolio adjustment (${mtmSwing.toFixed(2)} Cr) dwarfs core operating revenue (${(opRev ?? 0).toFixed(2)} Cr). Value investment firms primarily on NAV & holdings discount, not P/E.`,
        });
      }
    }

    if (sectorGroup === 'Banking' || sectorGroup === 'Microfinance') {
      const npl = findLine(tabs, [/non-performing loan/i, /\bnpl\b/i])?.numericRaw ?? null;
      const car = findLine(tabs, [/capital fund to rwa/i])?.numericRaw ?? null;
      const llpCov = findLine(tabs, [/loan loss provision to total npl/i])?.numericRaw ?? null;
      if (npl !== null && npl >= 5.0) {
        auditFlags.push({
          id: 'npl-crit',
          category: 'Asset Quality',
          severity: 'Critical',
          title: 'NPL Breached 5.0% Regulatory Threshold',
          detail: `NPL of ${npl.toFixed(2)}% constrains dividend payout under NRB supervision and elevates provisioning risk.`,
          metric: `NPL ${npl.toFixed(2)}%`,
        });
      } else if (npl !== null && npl >= 3.5) {
        auditFlags.push({
          id: 'npl-watch',
          category: 'Asset Quality',
          severity: 'Watch',
          title: 'Elevated NPL Requires Credit-Cost Monitoring',
          detail: `NPL sits at ${npl.toFixed(2)}% (watch zone 3.5%–5.0%). Monitor Q2 recovery and impairment charges closely.`,
          metric: `NPL ${npl.toFixed(2)}%`,
        });
      }
      if (car !== null && car < (sectorGroup === 'Microfinance' ? 8.5 : 11.5)) {
        auditFlags.push({
          id: 'car-tight',
          category: 'Capital & Solvency',
          severity: 'Warning',
          title: 'Thin Capital Adequacy Cushion',
          detail: `CAR at ${car.toFixed(2)}% leaves limited headroom above NRB minimum for loan growth or cash dividend distribution.`,
          metric: `CAR ${car.toFixed(2)}%`,
        });
      }
      if (llpCov !== null && llpCov < 100) {
        auditFlags.push({
          id: 'llp-low',
          category: 'Asset Quality',
          severity: 'Watch',
          title: 'Provision Coverage Below 100%',
          detail: `Loan-loss provision covers only ${llpCov.toFixed(1)}% of NPLs, meaning future slippages hit earnings faster.`,
          metric: `PCR ${llpCov.toFixed(1)}%`,
        });
      }
    }

    if (computedCurrentRatio !== null && computedCurrentRatio < 1.0) {
      auditFlags.push({
        id: 'low-cr',
        category: 'Liquidity & Debt',
        severity: 'Warning',
        title: 'Current Ratio Below 1.0x',
        detail: `Short-term liabilities exceed current assets (${computedCurrentRatio.toFixed(2)}x). Check refinancing schedule and cash buffer.`,
        metric: `CR ${computedCurrentRatio.toFixed(2)}x`,
      });
    }

    if (computedDebtToEquity !== null && computedDebtToEquity > 2.0) {
      auditFlags.push({
        id: 'high-de',
        category: 'Liquidity & Debt',
        severity: 'Warning',
        title: 'Elevated Financial Leverage',
        detail: `Debt-to-Equity of ${computedDebtToEquity.toFixed(2)}x magnifies downside sensitivity to interest rates or generation shortfalls.`,
        metric: `D/E ${computedDebtToEquity.toFixed(2)}x`,
      });
    }

    if (interestCoverage !== null && interestCoverage < 1.8) {
      auditFlags.push({
        id: 'low-ic',
        category: 'Liquidity & Debt',
        severity: 'Warning',
        title: 'Tight Interest Coverage',
        detail: `Operating earnings cover interest expense only ${interestCoverage.toFixed(2)}x.`,
        metric: `IC ${interestCoverage.toFixed(2)}x`,
      });
    }

    if (livePe !== null && livePe > 35) {
      auditFlags.push({
        id: 'rich-pe',
        category: 'Valuation',
        severity: 'Watch',
        title: 'Rich Multiple Leaves Little Room for Error',
        detail: `Stock trades at ${livePe.toFixed(1)}x live P/E (${earningsYieldPct?.toFixed(1) ?? '—'}% earnings yield vs ${fdRatePct.toFixed(1)}% FD benchmark).`,
        metric: `${livePe.toFixed(1)}x P/E`,
      });
    }

    auditFlags.push({
      id: 'missing-cf',
      category: 'Disclosure',
      severity: 'Info',
      title: 'Operating Cash Flow & Multi-Quarter History Scope',
      detail: 'Current archived feed carries the latest full quarterly Balance Sheet, P&L, and Key Metrics. Cross-check Cash Flow Statement, Distributable Profit, and contingent liabilities inside the full PDF filing before large allocations.',
    });
  }

  return {
    periodLabel,
    quarter,
    fiscalYear,
    sector,
    sectorGroup,
    annualizationFactor: annFactor,
    tabs,
    sectorKpis,
    dupont,
    valuation,
    auditFlags,
    highlights: {
      revenueCr,
      operatingProfitCr: opProfitCr,
      netProfitCr,
      ociCr,
      totalComprehensiveCr,
      totalAssetsCr,
      totalEquityCr,
      paidUpCapitalCr,
      reservesCr,
      totalDebtCr,
      currentRatio: computedCurrentRatio,
      debtToEquity: computedDebtToEquity,
      interestCoverage,
      netMarginPct,
      ebitdaMarginPct,
      reportedEps,
      bvps,
      roePct: reportedRoe,
      roaPct: reportedRoa,
      computedRoaPct: computedAnnualizedRoaPct,
      impliedParValue,
    },
  };
}
