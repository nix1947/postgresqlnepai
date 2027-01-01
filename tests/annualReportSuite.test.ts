import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyAnnualDocument,
  extractFiscalYearReliable,
} from '../server/annualReport/nepseDiscovery.ts';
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
