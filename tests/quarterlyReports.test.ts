import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreQuarterlyReportUniverse } from '../server/fundamental/quarterlyReportsEngine.ts';
import type { ScreenedCompanyRow } from '../src/types/fundamental.ts';

function makeCompany(overrides: {
  symbol: string;
  sector?: string;
  sectorGroup?: ScreenedCompanyRow['sectorGroup'];
  quarter?: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Annual';
  ltp: number;
  pe: number;
  pb: number;
  intrinsicValue: number;
  revenueYoyPct: number;
  opProfitYoyPct: number;
  netProfitYoyPct: number;
  epsYoyPct: number;
  roePct: number;
  netMarginPct?: number;
  ocfCr?: number | null;
  netProfitCr?: number;
  nplPct?: number | null;
  nplQoqDeltaPct?: number | null;
  carPct?: number | null;
  hasFundamentalData?: boolean;
}): ScreenedCompanyRow {
  const mos = ((overrides.intrinsicValue - overrides.ltp) / overrides.intrinsicValue) * 100;
  return {
    symbol: overrides.symbol,
    companyName: `${overrides.symbol} Test Ltd`,
    sector: overrides.sector ?? 'Hydropower',
    sectorGroup: overrides.sectorGroup ?? 'Hydropower',
    reportingStatus: 'Published',
    hasFundamentalData: overrides.hasFundamentalData ?? true,
    latestPeriod:
      overrides.hasFundamentalData === false
        ? {
            fiscalYear: null,
            quarter: null,
            periodLabel: 'Pending',
            publicationDate: null,
            collectionDate: null,
            dataSource: 'test',
            validationStatus: 'Incomplete',
            freshnessDays: null,
            dataQualityFlags: [],
          }
        : {
            fiscalYear: '82/83',
            quarter: overrides.quarter ?? 'Q4',
            periodLabel: `FY 82/83 ${overrides.quarter ?? 'Q4'}`,
            publicationDate: '2026-12-10',
            collectionDate: '2026-12-11',
            dataSource: 'test',
            validationStatus: 'Verified',
            freshnessDays: 10,
            dataQualityFlags: [],
          },
    keyMetrics: {
      eps: overrides.ltp / overrides.pe,
      netProfitCr: overrides.netProfitCr ?? 50,
      operatingProfitCr: 75,
      revenueCr: 180,
      netMarginPct: overrides.netMarginPct ?? 27.8,
      operatingMarginPct: 41.7,
      roePct: overrides.roePct,
      roaPct: 8,
      roicPct: 12,
      pe: overrides.pe,
      pb: overrides.pb,
      peg: null,
      bvps: overrides.ltp / overrides.pb,
      debtToEquity: 0.7,
      nplPct: overrides.nplPct ?? null,
      carPct: overrides.carPct ?? null,
      ocfCr: overrides.ocfCr ?? 55,
      fcfCr: 30,
      intrinsicValue: overrides.intrinsicValue,
      intrinsicValueLow: overrides.intrinsicValue * 0.9,
      intrinsicValueHigh: overrides.intrinsicValue * 1.1,
      marginOfSafetyPct: Math.round(mos * 10) / 10,
      earningsYieldPct: 100 / overrides.pe,
      epsQoqPct: overrides.epsYoyPct * 0.3,
      epsYoyPct: overrides.epsYoyPct,
      epsCagr3yPct: 16,
      epsCagr5yPct: null,
      netProfitQoqPct: overrides.netProfitYoyPct * 0.3,
      netProfitYoyPct: overrides.netProfitYoyPct,
      netProfitCagr3yPct: 16,
      operatingProfitQoqPct: overrides.opProfitYoyPct * 0.3,
      operatingProfitYoyPct: overrides.opProfitYoyPct,
      operatingProfitCagr3yPct: 15,
      revenueQoqPct: overrides.revenueYoyPct * 0.3,
      revenueYoyPct: overrides.revenueYoyPct,
      revenueCagr3yPct: 14,
      bvpsYoyPct: 12,
      prevPeriodLabel: null,
      prevEps: null,
      prevNetProfitCr: null,
      prevOperatingProfitCr: null,
      prevRevenueCr: null,
      prevRoePct: null,
      roeQoqDeltaPct: 1.2,
      prevNplPct: null,
      nplQoqDeltaPct: overrides.nplQoqDeltaPct ?? null,
      yoyPeriodLabel: null,
      yoyEps: null,
      yoyNetProfitCr: null,
      yoyOperatingProfitCr: null,
      yoyRevenueCr: null,
      yoyBvps: null,
      latestReportQuarter: overrides.quarter ?? 'Q4',
      latestReportFy: '82/83',
      annualBasisLabel: null,
      annualReportWeightPct: 70,
      interimReportWeightPct: 30,
      interimBasisLabel: null,
    },
    market: {
      ltp: overrides.ltp,
      asOfDate: '2026-12-20',
      dailyChangePct: 0.5,
      turnover: 10_000_000,
    },
    scores: {
      qualityScore: 70,
      growthScore: 70,
      valuationScore: 70,
      stabilityScore: 70,
      overallScore: 70,
      coveragePct: 90,
      investorAvgScore: 70,
      investorPassCount: 6,
      investorTotalCount: 9,
    },
    consensusTag: 'Buy',
    rankingCategory: 'Quality Compounder',
    investorBadges: [],
    verdictSummary: '',
    comingQuarterOutlook: null,
  } as unknown as ScreenedCompanyRow;
}

test('Quarterly Report Analyzer ranks improving undervalued stock above weak expensive peer', () => {
  const rows = [
    makeCompany({
      symbol: 'CHEAP',
      ltp: 320,
      pe: 12,
      pb: 1.6,
      intrinsicValue: 460,
      revenueYoyPct: 34,
      opProfitYoyPct: 40,
      netProfitYoyPct: 45,
      epsYoyPct: 38,
      roePct: 21,
      netMarginPct: 32,
      ocfCr: 62,
      netProfitCr: 50,
    }),
    makeCompany({
      symbol: 'MID',
      ltp: 400,
      pe: 20,
      pb: 2.5,
      intrinsicValue: 390,
      revenueYoyPct: 8,
      opProfitYoyPct: 6,
      netProfitYoyPct: 5,
      epsYoyPct: 4,
      roePct: 12,
      netMarginPct: 18,
      ocfCr: 20,
      netProfitCr: 30,
    }),
    makeCompany({
      symbol: 'WEAK',
      ltp: 580,
      pe: 42,
      pb: 4.9,
      intrinsicValue: 310,
      revenueYoyPct: -14,
      opProfitYoyPct: -22,
      netProfitYoyPct: -28,
      epsYoyPct: -25,
      roePct: 5,
      netMarginPct: 7,
      ocfCr: -8,
      netProfitCr: 15,
    }),
  ];

  const res = scoreQuarterlyReportUniverse(rows, { asOfDate: '2026-12-20', sessionMode: 'EOD' });
  assert.equal(res.summary.totalEvaluated, 3);
  assert.equal(res.rows[0].symbol, 'CHEAP');
  assert.equal(res.rows[0].verdict, 'Undervalued & Improving');
  assert.equal(res.rows[0].sectorPeerBasis, 'sector');
  assert.equal(res.rows[0].sectorPePercentile, 100);
  assert.equal(res.rows[2].symbol, 'WEAK');
  assert.equal(res.rows[2].verdict, 'Weak / Overvalued');
  assert.ok(res.rows[2].watchouts.some((w) => w.includes('Cash Flow negative')));
  assert.ok(res.rows[0].plainSummary.includes('Rev +34% YoY'));
});

test('Quarterly Report Analyzer applies BFI NPL checks and honors live LTP re-marking', () => {
  const rows = [
    makeCompany({
      symbol: 'BNK1',
      sector: 'Commercial Bank',
      sectorGroup: 'Banking',
      ltp: 300,
      pe: 11,
      pb: 1.4,
      intrinsicValue: 400,
      revenueYoyPct: 16,
      opProfitYoyPct: 18,
      netProfitYoyPct: 20,
      epsYoyPct: 18,
      roePct: 15,
      nplPct: 2.1,
      nplQoqDeltaPct: -0.35,
      carPct: 13.5,
    }),
    makeCompany({
      symbol: 'BNK2',
      sector: 'Commercial Bank',
      sectorGroup: 'Banking',
      ltp: 280,
      pe: 16,
      pb: 2.0,
      intrinsicValue: 260,
      revenueYoyPct: 2,
      opProfitYoyPct: -5,
      netProfitYoyPct: -12,
      epsYoyPct: -10,
      roePct: 8,
      nplPct: 4.8,
      nplQoqDeltaPct: 0.75,
      carPct: 10.9,
    }),
    makeCompany({
      symbol: 'BNK3',
      sector: 'Commercial Bank',
      sectorGroup: 'Banking',
      ltp: 320,
      pe: 14,
      pb: 1.7,
      intrinsicValue: 320,
      revenueYoyPct: 7,
      opProfitYoyPct: 6,
      netProfitYoyPct: 5,
      epsYoyPct: 5,
      roePct: 11,
      nplPct: 3.1,
      nplQoqDeltaPct: 0.0,
      carPct: 12.1,
    }),
  ];

  const liveMap = new Map<string, number>([['BNK1', 330]]);
  const res = scoreQuarterlyReportUniverse(rows, {
    asOfDate: '2026-12-21',
    sessionMode: 'LIVE',
    liveLtpBySymbol: liveMap,
  });

  const bnk1 = res.rows.find((r) => r.symbol === 'BNK1')!;
  const bnk2 = res.rows.find((r) => r.symbol === 'BNK2')!;
  assert.equal(bnk1.isLiveLtp, true);
  assert.equal(bnk1.ltp, 330);
  assert.ok(bnk1.strengths.some((s) => s.includes('NPL')));
  assert.ok(bnk2.watchouts.some((w) => w.includes('NPL')));
});

test('Quarterly Report Analyzer excludes companies with no loaded fundamental data honestly', () => {
  const rows = [
    makeCompany({
      symbol: 'NODATA',
      hasFundamentalData: false,
      ltp: 200,
      pe: 10,
      pb: 1,
      intrinsicValue: 200,
      revenueYoyPct: 0,
      opProfitYoyPct: 0,
      netProfitYoyPct: 0,
      epsYoyPct: 0,
      roePct: 0,
    }),
  ];
  const res = scoreQuarterlyReportUniverse(rows);
  assert.equal(res.summary.totalEvaluated, 0);
  assert.equal(res.rows.length, 0);
});
