import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEquityDossierAnalysis,
  buildParsedStatementTabs,
} from '../src/utils/stockDossierEngine';
import type { ExplorerOverviewResponse } from '../src/types/fundamental';

function makeExplorer(overrides: Partial<ExplorerOverviewResponse> & {
  sector: string;
  sectorGroup: 'Banking' | 'Microfinance' | 'Insurance' | 'Hydropower' | 'Manufacturing' | 'Other';
  quarter?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  rawLineItems: Array<{ tab: string; section: string; particulars: string; rawValue: string; numericValue: number | null }>;
  avgPe?: number | null;
  avgPb?: number | null;
}): ExplorerOverviewResponse {
  return {
    symbol: 'TEST',
    companyName: 'Test Company Ltd',
    sector: overrides.sector,
    sectorBenchmark: {
      rankInSector: 3,
      rankedTotal: 20,
      averages: {
        sector: overrides.sector,
        sectorGroup: overrides.sectorGroup,
        peerCountWithFundamentals: 20,
        totalSectorPeers: 20,
        avgOverallScore: 55,
        avgEps: 20,
        avgRoePct: 12,
        avgPe: overrides.avgPe ?? 18,
        avgPb: overrides.avgPb ?? 2.2,
        avgNetMarginPct: 20,
        avgMosPct: -20,
        avgNplPct: 3.1,
      },
      topPeers: [],
    },
    fundamental: {
      summary: {
        latestPeriod: {
          periodLabel: `${overrides.quarter ?? 'Q1'} FY 2083/84`,
          fiscalYear: '2083/84',
          quarter: overrides.quarter ?? 'Q1',
          validationStatus: 'Verified',
        },
        keyMetrics: {
          eps: null,
          roePct: null,
          pe: null,
          pb: null,
          bvps: null,
          intrinsicValue: null,
          marginOfSafetyPct: null,
          earningsYieldPct: null,
          netProfitCr: null,
          operatingProfitCr: null,
          nplPct: null,
          debtToEquity: null,
        },
      } as never,
      growth: {
        q4Benchmark: { basisLabel: 'Q4', historyPoints: [] },
        earningsQuality: { hasNonOperatingCaution: false, cautionMessage: null },
      } as never,
      statements: [
        {
          id: 'TEST:2083/84:Q1',
          symbol: 'TEST',
          companyName: 'Test Company Ltd',
          sector: overrides.sector,
          sectorGroup: overrides.sectorGroup,
          fiscalYear: '2083/84',
          quarter: overrides.quarter ?? 'Q1',
          periodLabel: `${overrides.quarter ?? 'Q1'} FY 2083/84`,
          sortKey: 20831,
          publicationDate: null,
          collectionDate: '2026-12-18',
          dataSource: 'ShareSansar',
          sourceUrl: null,
          validationStatus: 'Verified',
          validationNotes: [],
          dataQualityFlags: [],
          metrics: {} as never,
          lineItemsCount: overrides.rawLineItems.length,
          rawLineItems: overrides.rawLineItems,
        },
      ],
    } as never,
    technical: null as never,
    decisionPlaybook: {
      actionPosture: 'Watch',
      confluenceScore: 60,
      summaryHeadline: 'Test',
      pillars: [],
      bullPoints: [],
      riskPoints: [],
      executionGuidance: 'Wait',
      fdSpreadPct: -1,
      benchmarkFdRatePct: 6.5,
    },
    kbEntry: null,
  } as unknown as ExplorerOverviewResponse;
}

test('detects Rs 000 scaling consistently and catches SAHAS ROA anomaly + monsoon seasonality', () => {
  const exp = makeExplorer({
    sector: 'Hydropower',
    sectorGroup: 'Hydropower',
    quarter: 'Q1',
    rawLineItems: [
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Application of Fund/Assets', rawValue: '17,451,962.30', numericValue: 17451962300 },
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Paid Up Capital', rawValue: '4,573,800.00', numericValue: 4573800000 },
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Reserve & Surplus', rawValue: '4,285,950.46', numericValue: 4285950460 },
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Loans & Long-Term Liabilities', rawValue: '8,592,211.84', numericValue: 8592211840 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Operating Income', rawValue: '960,446.89', numericValue: 960446890 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Income from Sales of Electricity', rawValue: '953,823.36', numericValue: 953823360 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Operating Expenses', rawValue: '70,894.63', numericValue: 70894630 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Depreciation', rawValue: '161,451.68', numericValue: 161451680 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Financial Expenses', rawValue: '116,599.71', numericValue: 116599710 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Provision for Tax', rawValue: '0.00', numericValue: 0 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Net Profit', rawValue: '599,147.32', numericValue: 599147320 },
      { tab: 'KEY RATIOS', section: 'General', particulars: 'Networth Per Share', rawValue: '193.71', numericValue: 193.71 },
      { tab: 'KEY RATIOS', section: 'General', particulars: 'Earnings Per Share (EPS Annualized -Rs.)', rawValue: '52.40', numericValue: 52.4 },
      { tab: 'KEY RATIOS', section: 'General', particulars: 'Return on Assets (ROA %)', rawValue: '136.47', numericValue: 136.47 },
      { tab: 'KEY RATIOS', section: 'General', particulars: 'Return on Equity (ROE %)', rawValue: '27.05', numericValue: 27.05 },
    ],
  });

  const dossier = buildEquityDossierAnalysis({ explorer: exp, masterRow: null, ltp: 764.2 });
  assert.ok(Math.abs((dossier.highlights.netProfitCr ?? 0) - 59.9147) < 0.01);
  assert.ok(Math.abs((dossier.highlights.computedRoaPct ?? 0) - 13.73) < 0.1);
  assert.ok(dossier.auditFlags.some((f) => f.id === 'roa-anomaly'));
  assert.ok(dossier.auditFlags.some((f) => f.id === 'hydro-monsoon'));
  assert.ok(dossier.auditFlags.some((f) => f.id === 'tax-holiday'));
  assert.ok(dossier.sectorKpis.some((k) => k.key === 'ebitda'));
  assert.ok(dossier.valuation.peScenarios.length === 4);
});

test('fixes unscaled P&L numericValue (HATHY case) and flags non-100 par value + MTM distortion', () => {
  const raw = [
    { tab: 'BALANCE SHEET', section: 'General', particulars: 'Total Assets', rawValue: '3,145,892.56', numericValue: 3145892560 },
    { tab: 'BALANCE SHEET', section: 'General', particulars: 'Share Capital', rawValue: '1,585,584.00', numericValue: 1585584000 },
    { tab: 'BALANCE SHEET', section: 'General', particulars: 'Total Equities', rawValue: '2,287,017.90', numericValue: 2287017900 },
    { tab: 'BALANCE SHEET', section: 'General', particulars: 'Investment in Securities', rawValue: '2,502,810.45', numericValue: 2502810450 },
    // Intentionally unscaled numericValue (reproduces live HATHY payload quirk)
    { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Revenue from Operation', rawValue: '10,101.10', numericValue: 10101.1 },
    { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: '(Increase)/Decrease in Investments', rawValue: '-277,739.12', numericValue: -277739120 },
    { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Profit for the Year', rawValue: '44,679.34', numericValue: 44679340 },
    { tab: 'KEY RATIOS', section: 'General', particulars: 'Annualized Earning Per Share (in Rs.)', rawValue: '5.64', numericValue: 5.64 },
    { tab: 'KEY RATIOS', section: 'General', particulars: 'Net Worth Per Share (in Rs.)', rawValue: '72.12', numericValue: 72.12 },
  ];

  const tabs = buildParsedStatementTabs(raw);
  const pl = tabs.find((t) => t.tab.includes('PROFIT'));
  const revRow = pl?.rows.find((r) => r.particulars === 'Revenue from Operation');
  assert.ok(revRow && Math.abs((revRow.valueCr ?? 0) - 1.0101) < 0.01);

  const exp = makeExplorer({
    sector: 'Investment',
    sectorGroup: 'Other',
    rawLineItems: raw,
  });
  const dossier = buildEquityDossierAnalysis({ explorer: exp, masterRow: null, ltp: 415.7 });
  assert.equal(dossier.highlights.impliedParValue, 50);
  assert.ok(dossier.auditFlags.some((f) => f.id === 'non-100-par'));
  assert.ok(dossier.auditFlags.some((f) => f.id === 'mtm-distortion'));
});

test('extracts Banking NRB KPIs and OCI drag for commercial banks', () => {
  const exp = makeExplorer({
    sector: 'Commercial Banks',
    sectorGroup: 'Banking',
    rawLineItems: [
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Total Assets', rawValue: '390,000,000.00', numericValue: 390000000000 },
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Share Capital', rawValue: '16,273,927.00', numericValue: 16273927000 },
      { tab: 'BALANCE SHEET', section: 'General', particulars: 'Total Equity', rawValue: '35,983,804.87', numericValue: 35983804870 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Total operating income', rawValue: '4,800,000.00', numericValue: 4800000000 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Profit for the period', rawValue: '851,565.86', numericValue: 851565860 },
      { tab: 'PROFIT & LOSS ACCOUNT', section: 'General', particulars: 'Other Comprehensive Income For The Period, Net Of Income Tax', rawValue: '-159,879.68', numericValue: -159879680 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Capital fund to RWA', rawValue: '12.29', numericValue: 12.29 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Non-Performing loan(NPL) to Total Loan', rawValue: '3.70', numericValue: 3.7 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Total Loan loss provision to Total NPL', rawValue: '104.09', numericValue: 104.09 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Credit to Deposit Ratio', rawValue: '75.29', numericValue: 75.29 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Basic Earnings Per Share(Annualized EPS)', rawValue: '13.83', numericValue: 13.83 },
      { tab: 'KEY METRICS', section: 'General', particulars: 'Net Worth Per Share', rawValue: '199.61', numericValue: 199.61 },
    ],
  });
  const dossier = buildEquityDossierAnalysis({ explorer: exp, masterRow: null, ltp: 435.5 });
  assert.ok(dossier.sectorKpis.some((k) => k.key === 'car'));
  assert.ok(dossier.sectorKpis.some((k) => k.key === 'npl'));
  assert.ok(dossier.auditFlags.some((f) => f.id === 'npl-watch'));
  assert.ok(dossier.auditFlags.some((f) => f.id === 'oci-drag'));
});
