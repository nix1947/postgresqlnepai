import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyAnnualDocument,
  extractFiscalYearReliable,
  parseMerolaganiAnnualHtml,
} from '../server/annualReport/nepseDiscovery.ts';
import {
  AnnualReportSuiteService,
  parseTrackerCsvRows,
} from '../server/annualReport/annualReportService.ts';
import {
  detectReportingUnit,
  normalizeToRupees,
  parseAnnualFinancialPackage,
  validateAnnualStatements,
} from '../server/annualReport/pdfExtractor.ts';
import {
  computeAnnualRatiosSeries,
  computeAnnualValuation,
  computeCagrPct,
} from '../server/annualReport/analysisEngine.ts';
import {
  ensureAnnualReportDirectories,
  safeAnnualResolve,
} from '../server/annualReport/paths.ts';
import {
  ANNUAL_REPORT_CRON,
  ANNUAL_REPORT_TIMEZONE,
} from '../server/annualReport/annualScheduler.ts';
import {
  evaluateCompanyForScreener,
  filterAndSortScreenerRows,
} from '../server/annualReport/screenerEngine.ts';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';

test('classifyAnnualDocument identifies English & Nepali annual reports and excludes quarterly', () => {
  assert.equal(classifyAnnualDocument('NABIL Annual Report FY 2081/82', 'https://example.com/ar.pdf').isAnnual, true);
  assert.equal(classifyAnnualDocument('Audited Financial Statements 2081-82', 'https://example.com/afs.pdf').reportType, 'Audited Financial Statements');
  assert.equal(classifyAnnualDocument('वार्षिक प्रतिवेदन २०८१/८२', 'https://example.com/np-ar.pdf').isAnnual, true);
  assert.equal(classifyAnnualDocument('वार्षिक वित्तीय विवरण २०८०/८१', 'https://example.com/np-fs.pdf').reportType, 'Annual Financial Statements');
  assert.equal(classifyAnnualDocument('Consolidated Annual Report FY 2081/82', 'https://example.com/car.pdf').isConsolidated, true);

  assert.equal(classifyAnnualDocument('Q1 Unaudited Financial Results 2081/82', 'https://example.com/q1.pdf').isAnnual, false);
  assert.equal(classifyAnnualDocument('Q3 Interim Financial Report 2081/82', 'https://example.com/q3.pdf').isAnnual, false);
  assert.equal(classifyAnnualDocument('त्रैमासिक वित्तीय विवरण २०८१/८२', 'https://example.com/q.pdf').isAnnual, false);
  assert.equal(classifyAnnualDocument('AGM Notice Only', 'https://example.com/notice.pdf').isAnnual, false);
});

test('extractFiscalYearReliable handles English and Devanagari digits and never fabricates FY', () => {
  assert.equal(extractFiscalYearReliable('Annual Report FY 2081/82'), '2081/82');
  assert.equal(extractFiscalYearReliable('Audited Statements 2080-2081'), '2080/81');
  assert.equal(extractFiscalYearReliable('वार्षिक प्रतिवेदन २०८१/८२'), '2081/82');
  assert.equal(extractFiscalYearReliable('Annual Report without any fiscal year'), null);
  assert.equal(extractFiscalYearReliable(''), null);
});

test('detectReportingUnit and normalizeToRupees scale accurately', () => {
  assert.equal(detectReportingUnit('Figures in NPR Crores'), 'crores');
  assert.equal(detectReportingUnit('All amounts Rs. in Lakhs'), 'lakhs');
  assert.equal(detectReportingUnit("NPR '000"), 'thousands');
  assert.equal(detectReportingUnit('Amounts in Rupees'), 'rupees');

  assert.equal(normalizeToRupees(12.5, 'crores'), 125_000_000);
  assert.equal(normalizeToRupees(10, 'lakhs'), 1_000_000);
  assert.equal(normalizeToRupees(50, 'thousands'), 50_000);
  assert.equal(normalizeToRupees(500, 'rupees'), 500);
  assert.equal(normalizeToRupees(null, 'crores'), null);
});

test('parseAnnualFinancialPackage extracts values with unit scaling and validateAnnualStatements checks accounting identities', () => {
  const pages = [
    {
      page: 1,
      text: [
        'Statement of Financial Position (Amounts in NPR Crores)',
        'Total Assets 100.00',
        'Total Liabilities 70.00',
        'Total Equity 30.00',
        'Share Capital 10.00',
      ].join('\n'),
    },
    {
      page: 2,
      text: [
        'Statement of Profit or Loss',
        'Total Revenue 25.00',
        'Profit After Tax 5.00',
        'Earnings Per Share 50.00',
      ].join('\n'),
    },
    {
      page: 3,
      text: [
        'Statement of Cash Flows',
        'Net cash from operating activities 8.00',
        'Net cash from investing activities (3.00)',
        'Net cash from financing activities (2.00)',
        'Cash and cash equivalents at the beginning of the year 10.00',
        'Cash and cash equivalents at the end of the year 13.00',
      ].join('\n'),
    },
  ];

  const pkg = parseAnnualFinancialPackage(pages, 3);
  assert.equal(pkg.reportingUnit, 'crores');
  assert.equal(pkg.balanceSheet.totalAssets, 1_000_000_000);
  assert.equal(pkg.balanceSheet.totalLiabilities, 700_000_000);
  assert.equal(pkg.balanceSheet.totalEquity, 300_000_000);
  assert.equal(pkg.incomeStatement.profitAfterTax, 50_000_000);

  const checks = validateAnnualStatements({
    balanceSheet: pkg.balanceSheet,
    incomeStatement: pkg.incomeStatement,
    cashFlow: pkg.cashFlow,
    changesInEquity: pkg.changesInEquity,
    priorClosingCash: 100_000_000,
  });
  const bsCheck = checks.find((c) => c.checkName === 'balance_sheet_equation');
  assert.ok(bsCheck);
  assert.equal(bsCheck.status, 'valid');

  const cfBad = validateAnnualStatements({
    balanceSheet: { totalAssets: 100_000, totalLiabilities: 60_000, totalEquity: 20_000 },
    incomeStatement: {},
    cashFlow: {},
    changesInEquity: {},
  });
  const badCheck = cfBad.find((c) => c.checkName === 'balance_sheet_equation');
  assert.ok(badCheck);
  assert.equal(badCheck.status, 'error');
});

test('computeAnnualRatiosSeries calculates 3Y/5Y/10Y CAGR and marks BFI/Insurance N/A metrics', () => {
  assert.ok(Math.abs((computeCagrPct(100, 133.1, 3) ?? 0) - 10) < 0.05);
  assert.equal(computeCagrPct(-10, 50, 3), null);

  const series = Array.from({ length: 11 }, (_, idx) => {
    const startYear = 2071 + idx;
    const endShort = String(startYear + 1).slice(-2);
    const scale = 1.1 ** idx;
    return {
      symbol: 'NABIL',
      sectorGroup: 'Banking',
      fiscalYear: `${startYear}/${endShort}`,
      bs: { totalAssets: 1000 * scale, totalEquity: 100 * scale, totalLiabilities: 900 * scale, shareCapital: 50 },
      is: { interestIncome: 100 * scale, revenue: 100 * scale, profitAfterTax: 10 * scale, eps: 20 * scale },
      cf: { operatingCashFlow: 12 * scale },
      marketPrice: 500,
      marketPriceDate: '2026-12-30',
    };
  });

  const ratios = computeAnnualRatiosSeries(series);
  const latest = ratios[ratios.length - 1];
  assert.equal(latest.fiscalYear, '2081/82');
  assert.ok(latest.notApplicableFields.includes('debtToEquity'));
  assert.ok(latest.notApplicableFields.includes('currentRatio'));
  assert.ok(latest.notApplicableFields.includes('quickRatio'));
  assert.ok(latest.notApplicableFields.includes('inventoryTurnover'));
  assert.ok(Math.abs((latest.cagr3yProfitPct ?? 0) - 10) < 0.1);
  assert.ok(Math.abs((latest.cagr5yProfitPct ?? 0) - 10) < 0.1);
  assert.ok(Math.abs((latest.cagr10yProfitPct ?? 0) - 10) < 0.1);
});

test('computeAnnualValuation computes multiples and intrinsic models with explicit marketPriceDate', () => {
  const val = computeAnnualValuation({
    symbol: 'NABIL',
    sectorGroup: 'Banking',
    fiscalYear: '2081/82',
    bs: { totalAssets: 5_000_000_000, totalEquity: 1_000_000_000, totalLiabilities: 4_000_000_000, shareCapital: 500_000_000 },
    is: { revenue: 600_000_000, profitAfterTax: 200_000_000, eps: 40 },
    cf: { operatingCashFlow: 250_000_000, investingCashFlow: -50_000_000 },
    cashDividendPct: 20,
    outstandingShares: 5_000_000,
    marketPrice: 560,
    marketPriceDate: '2026-12-31',
  });

  assert.equal(val.marketPrice, 560);
  assert.equal(val.marketPriceDate, '2026-12-31');
  assert.ok(val.peRatio !== null && Math.abs(val.peRatio - 14) < 0.01);
  assert.ok(val.pbRatio !== null && Math.abs(val.pbRatio - 2.8) < 0.01);
  assert.ok(val.ddmValue !== null && val.ddmValue > 0);
  assert.ok(val.residualIncomeValue !== null && val.residualIncomeValue > 0);
  assert.equal(val.dcfValue, null); // DCF is intentionally N/A for BFIs/Insurance

  const hydroVal = computeAnnualValuation({
    symbol: 'AKPL',
    sectorGroup: 'Hydropower',
    fiscalYear: '2081/82',
    bs: { totalAssets: 2_000_000_000, totalEquity: 1_000_000_000, totalLiabilities: 1_000_000_000, borrowings: 600_000_000, cashAndEquivalents: 100_000_000, shareCapital: 500_000_000 },
    is: { revenue: 400_000_000, ebitda: 250_000_000, profitAfterTax: 120_000_000, eps: 24 },
    cf: { operatingCashFlow: 200_000_000 },
    cashDividendPct: 10,
    outstandingShares: 5_000_000,
    marketPrice: 250,
    marketPriceDate: '2026-12-31',
  });
  assert.ok(hydroVal.dcfValue !== null && hydroVal.dcfValue > 0);
  assert.ok(hydroVal.evToEbitda !== null && hydroVal.evToEbitda > 0);
});

test('safeAnnualResolve rejects path traversal and ensureAnnualReportDirectories creates layout', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-annual-paths-'));
  try {
    const dirs = ensureAnnualReportDirectories(tmpRoot);
    assert.equal(fs.existsSync(dirs.raw), true);
    assert.equal(fs.existsSync(dirs.extracted), true);
    assert.equal(fs.existsSync(dirs.archive), true);
    assert.equal(fs.existsSync(dirs.metadata), true);

    assert.throws(() => safeAnnualResolve(dirs.raw, '../../etc/passwd'));
    const okPath = safeAnnualResolve(dirs.raw, 'NABIL', '2081_82.pdf');
    assert.ok(okPath.startsWith(dirs.raw));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Daily scheduler uses 06:30 AM Asia/Kathmandu cron', () => {
  assert.equal(ANNUAL_REPORT_CRON, '30 6 * * *');
  assert.equal(ANNUAL_REPORT_TIMEZONE, 'Asia/Kathmandu');
});

test('Migration 017 creates all 14 independent tables idempotently without touching quarterly tables', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-annual-db-'));
  const dbFile = path.join(tmpDir, 'test.sqlite');
  try {
    const db = getAppDb(dbFile);
    const tables = db
      .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")
      .map((r) => r.name);

    const expectedAnnualTables = [
      'annual_company_registry',
      'annual_report_documents',
      'annual_report_download_logs',
      'annual_financial_statements',
      'annual_balance_sheet',
      'annual_income_statement',
      'annual_cash_flow',
      'annual_changes_in_equity',
      'annual_financial_notes',
      'annual_financial_ratios',
      'annual_company_valuation',
      'annual_dividend_history',
      'annual_data_validation',
      'annual_monitor_state',
    ];
    for (const tbl of expectedAnnualTables) {
      assert.ok(tables.includes(tbl), `Missing annual table: ${tbl}`);
    }
    // Verify existing quarterly & legacy annual tables remain intact
    assert.ok(tables.includes('quarterly_report_snapshots'));
    assert.ok(tables.includes('undervalued_sniper_watchlist'));
    assert.ok(tables.includes('annual_reports'));
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseMerolaganiAnnualHtml parses annual PDF links and excludes quarterly/unsafe links', () => {
  const html = `
    <table>
      <tr>
        <td><a href="/CompanyDetail.aspx?symbol=API">API</a></td>
        <td>Api Power Annual Report FY 2080/81</td>
        <td>2024-11-15</td>
        <td><a href="/uploads/api_annual_2080_81.pdf">Annual Report 2080/81</a></td>
      </tr>
      <tr>
        <td><a href="/CompanyDetail.aspx?symbol=NABIL">NABIL</a></td>
        <td>Nabil Bank Q1 Unaudited Financial Report 2081/82</td>
        <td>2024-11-10</td>
        <td><a href="/uploads/nabil_q1.pdf">Q1 Report</a></td>
      </tr>
      <tr>
        <td><a href="/CompanyDetail.aspx?symbol=SCB">SCB</a></td>
        <td>Annual Report 2081/82</td>
        <td>2025-01-01</td>
        <td><a href="javascript:alert(1)">Download</a></td>
      </tr>
    </table>
  `;
  const results = parseMerolaganiAnnualHtml(html, 'https://www.merolagani.com/CompanyReports.aspx?type=ANNUAL');
  assert.equal(results.length, 1);
  assert.equal(results[0].symbol, 'API');
  assert.equal(results[0].fiscalYear, '2080/81');
  assert.equal(results[0].publicationDate, '2024-11-15');
  assert.equal(results[0].sourceType, 'merolagani_annual');
  assert.equal(results[0].sourceUrl, 'https://www.merolagani.com/uploads/api_annual_2080_81.pdf');
});

test('parseTrackerCsvRows handles quoted Excel CSV columns and sync guard ignores already-synced FYs', async () => {
  const csv = [
    'SN,Company Name,Symbol,Sector,Fiscal Year,Publication Date,Document Title,Annual Report PDF URL,Source,Verification Status,Remarks',
    '1,"Api Power Company Limited",API,Hydro Power,2080/81,2024-11-15,"Annual Report, FY 2080/81",https://www.apipower.com.np/uploads/notice/1730080833.pdf,Company website,"Link found – verify PDF contents","Verified sample"',
  ].join('\n');
  const parsed = parseTrackerCsvRows(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].symbol, 'API');
  assert.equal(parsed[0]['fiscal year'], '2080/81');
  assert.equal(parsed[0]['document title'], 'Annual Report, FY 2080/81');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-annual-sync-'));
  const dbFile = path.join(tmpDir, 'test.sqlite');
  try {
    const db = getAppDb(dbFile);
    const dirs = ensureAnnualReportDirectories(tmpDir);
    const pdfPath = safeAnnualResolve(dirs.raw, 'API_2080-81.pdf');
    fs.writeFileSync(pdfPath, '%PDF-1.4 dummy test file for sync guard');

    db.run(
      `INSERT INTO annual_report_documents (
        id, symbol, fiscal_year, report_type, title, source_priority, source_type,
        local_path, download_status, extraction_status, validation_status, version, last_checked_at, updated_at
      ) VALUES ('ard_api_test', 'API', '2080/81', 'Annual Report', 'API Annual 2080/81', 3, 'company_official', ?, 'downloaded', 'extracted', 'valid', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      [pdfPath]
    );

    const svc = new AnnualReportSuiteService(db, {} as never, tmpDir);
    assert.equal(svc.isFiscalYearSynced('API', '2080/81'), true);
    assert.equal(svc.isFiscalYearSynced('API', '2081/82'), false);

    // syncMissingForSymbolFy must IGNORE already-synced FY without calling network
    const res = await svc.syncMissingForSymbolFy({
      symbol: 'API',
      fiscalYear: '2080/81',
      pdfUrl: 'https://www.apipower.com.np/uploads/notice/1730080833.pdf',
    });
    assert.equal(res.status, 'already_synced');
    assert.equal(res.skippedAlreadySynced, 1);
    assert.equal(res.newlyDownloaded, 0);

    // CSV export emits exact headers matching user's Excel tracker script
    const exported = svc.exportTrackerCsv();
    assert.ok(exported.startsWith('SN,Company Name,Symbol,Sector,Fiscal Year,Publication Date,Document Title,Annual Report PDF URL,Source,Verification Status,Remarks'));
    assert.ok(exported.includes('API'));
    assert.ok(exported.includes('Verified'));
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('evaluateCompanyForScreener scores multi-year compounders/value and flags extraction anomalies', () => {
  const compounder = evaluateCompanyForScreener({
    symbol: 'COMP',
    companyName: 'Compounder Hydro Ltd',
    sector: 'Hydro Power',
    sectorGroup: 'Hydropower',
    balanceSheets: [
      { fiscalYear: '2078/79', shareCapital: 1_000_000_000, totalEquity: 1_400_000_000, totalAssets: 2_200_000_000, borrowings: 600_000_000, currentAssets: 500_000_000, currentLiabilities: 250_000_000, cashAndEquivalents: 180_000_000 },
      { fiscalYear: '2079/80', shareCapital: 1_000_000_000, totalEquity: 1_650_000_000, totalAssets: 2_450_000_000, borrowings: 550_000_000, currentAssets: 600_000_000, currentLiabilities: 260_000_000, cashAndEquivalents: 240_000_000 },
      { fiscalYear: '2080/81', shareCapital: 1_000_000_000, totalEquity: 1_950_000_000, totalAssets: 2_750_000_000, borrowings: 500_000_000, currentAssets: 700_000_000, currentLiabilities: 270_000_000, cashAndEquivalents: 310_000_000 },
    ],
    incomeStatements: [
      { fiscalYear: '2078/79', revenue: 600_000_000, ebitda: 360_000_000, profitBeforeTax: 260_000_000, profitAfterTax: 200_000_000, financeCosts: 40_000_000, eps: 20 },
      { fiscalYear: '2079/80', revenue: 750_000_000, ebitda: 460_000_000, profitBeforeTax: 340_000_000, profitAfterTax: 265_000_000, financeCosts: 36_000_000, eps: 26.5 },
      { fiscalYear: '2080/81', revenue: 940_000_000, ebitda: 590_000_000, profitBeforeTax: 440_000_000, profitAfterTax: 350_000_000, financeCosts: 30_000_000, eps: 35 },
    ],
    cashFlows: [
      { fiscalYear: '2078/79', operatingCashFlow: 230_000_000 },
      { fiscalYear: '2079/80', operatingCashFlow: 295_000_000 },
      { fiscalYear: '2080/81', operatingCashFlow: 390_000_000 },
    ],
    notes: [{ fiscalYear: '2080/81', auditOpinion: 'Unmodified opinion' }],
    documents: [{ id: 'ard_comp_8081', fiscalYear: '2080/81', downloadStatus: 'downloaded' }],
    dividends: [
      { fiscalYear: '2078/79', bonusPct: 10, cashPct: 5, totalPct: 15 },
      { fiscalYear: '2079/80', bonusPct: 10, cashPct: 10, totalPct: 20 },
      { fiscalYear: '2080/81', bonusPct: 12, cashPct: 12, totalPct: 24 },
    ],
    marketPrice: 280,
    marketPriceDate: '2027-01-01',
  });
  assert.ok(compounder);
  assert.equal(compounder.yearsAvailable, 3);
  assert.ok(compounder.patCagrPct !== null && compounder.patCagrPct > 25);
  assert.ok(compounder.revCagrPct !== null && compounder.revCagrPct > 20);
  assert.ok(compounder.totalScore !== null && compounder.totalScore >= 75);
  assert.ok(compounder.matchedPresets.includes('undervalued'));
  assert.ok(compounder.matchedPresets.includes('growth'));
  assert.ok(compounder.matchedPresets.includes('compounders'));
  assert.ok(compounder.matchedPresets.includes('dividend'));
  assert.ok(compounder.fScore >= 7 && compounder.fScoreMax === 8);

  // Suspect PDF note-ref numbers must be flagged & excluded instead of inflating growth/margins
  const noisy = evaluateCompanyForScreener({
    symbol: 'NOISY',
    companyName: 'Noisy Hydro',
    sector: 'Hydro Power',
    sectorGroup: 'Hydropower',
    balanceSheets: [
      { fiscalYear: '2080/81', shareCapital: 16, totalEquity: 6_337_107_790, totalAssets: 13_300_000_000 },
    ],
    incomeStatements: [
      { fiscalYear: '2080/81', operatingRevenue: 25, profitAfterTax: 450_112_739, eps: 38 },
    ],
    cashFlows: [
      { fiscalYear: '2080/81', operatingCashFlow: 1 },
    ],
    notes: [{ fiscalYear: '2080/81', auditOpinion: 'Present (review opinion)' }],
    documents: [],
    dividends: [],
    marketPrice: null,
    marketPriceDate: null,
  });
  assert.ok(noisy);
  assert.equal(noisy.verdict, 'Data Review');
  assert.equal(noisy.netMarginPct, null);
  assert.equal(noisy.bvps, null);
  assert.equal(noisy.ocfToPat, null);
  assert.ok(noisy.dataQualityFlags.length >= 3);

  const screened = filterAndSortScreenerRows([compounder, noisy], {
    preset: 'growth',
    sortBy: 'totalScore',
    sortDir: 'desc',
  });
  assert.equal(screened.rows.length, 1);
  assert.equal(screened.rows[0].symbol, 'COMP');
  assert.equal(screened.summary.totalCompaniesScreened, 2);
  assert.equal(screened.summary.multiYearCompanies, 1);
  assert.equal(screened.summary.dataReviewCount, 1);
});

test('parseAnnualFinancialPackage skips NFRS Note columns, bracket tags, and footnote headings', () => {
  const pages = [
    {
      page: 1,
      text: [
        'Statement of Financial Position',
        'Fig in NPR',
        'Particulars Notes Current Year Previous Year',
        'Total Non Current Assets 12,725,616,930 11,330,537,271',
        'Total Current Assets 601,018,897 547,303,380',
        'Total Assets 13,326,635,827 11,877,840,651',
        'Equity Share Capital 16 5,786,597,912 4,133,284,212',
        'Other Equity 17 550,509,878 52,592,701',
        'Total Equity 6,337,107,790 4,185,876,912',
        'Non-Current Borrowings 18 5,213,162,093 6,250,604,976',
        'Total Non-Current Liabilities 5,349,085,110 7,098,904,689',
        'Current Borrowings 22 550,404,967 352,704,256',
        'Total Current Liabilities 1,640,442,927 593,059,050',
        'Total Liabilities 6,989,528,037 7,691,963,739',
        'Total Equity and Liabilities 13,326,635,827 11,877,840,651',
      ].join('\n'),
    },
    {
      page: 2,
      text: [
        'Statement of Profit or Loss',
        'Revenue from operations 25 1,248,646,553 446,616,023',
        'Depreciation and Amortisation Expense 29 (334,630,704) (139,321,615)',
        'Finance Costs 32 (493,540,635) (202,941,265)',
        'Profit before staff bonus and tax 578,063,061 48,145,325',
        'Staff Bonus (11,561,261) (962,906)',
        'Profit before tax 566,501,800 47,182,418',
        'Current Tax 33 (1,131,537) (2,943,794)',
        'Deferred Tax 19 (115,257,523) -',
        'Profit for the year 450,112,739 44,238,624',
        'Earning Per Share 38',
        'Basic Earning per share 8.02 0.90',
      ].join('\n'),
    },
    {
      page: 3,
      text: [
        'Statement of Cash Flows',
        'Net Cash Flow From Operating Activities [1] 987,909,965 2,189,373,073',
        'Total Cash Flow From Investing Activities [2] (1,376,069,540) (4,185,354,485)',
        'Total Cash Flow From Financing Activities [3] 379,059,113 1,610,198,455',
        'Net Increase/(Decrease) In Cash & Cash Equivalents [1+2+3] (9,100,462) (385,782,958)',
        'Cash & Cash Equivalents At Beginning of The Year/Period 38,050,667 423,833,625',
        'Cash & Cash Equivalents At End of The Year/Period 28,950,204 38,050,667',
      ].join('\n'),
    },
  ];
  const pkg = parseAnnualFinancialPackage(pages, 3);
  assert.equal(pkg.balanceSheet.shareCapital, 5_786_597_912);
  assert.equal(pkg.balanceSheet.borrowings, 5_763_567_060);
  assert.equal(pkg.balanceSheet.currentAssets, 601_018_897);
  assert.equal(pkg.balanceSheet.nonCurrentAssets, 12_725_616_930);
  assert.equal(pkg.balanceSheet.currentLiabilities, 1_640_442_927);
  assert.equal(pkg.balanceSheet.nonCurrentLiabilities, 5_349_085_110);
  assert.equal(pkg.incomeStatement.revenue, 1_248_646_553);
  assert.equal(pkg.incomeStatement.profitBeforeTax, 566_501_800);
  assert.equal(pkg.incomeStatement.eps, 8.02);
  assert.equal(pkg.cashFlow.operatingCashFlow, 987_909_965);
  assert.equal(pkg.validations.every((v) => v.status === 'valid'), true);
});
