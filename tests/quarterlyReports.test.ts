import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeBalanceSheetRiskSignal,
  computeBuyZoneAndRiskSignal,
  computeCoreQualitySignal,
  computeDilutionSignal,
  computeDividendCapacitySignal,
  computeInflectionSignal,
  computeOwnHistoricalBand,
  computePeriodGrowthSignal,
  computeReactionAndBrokerSignal,
  computeSectorDrivers,
  computeTtmEpsSignal,
  deleteSniperWatchItem,
  listSniperWatchlist,
  saveQuarterlyReportSnapshots,
  scoreQuarterlyReportUniverse,
  upsertSniperWatchItem,
} from '../server/fundamental/quarterlyReportsEngine.ts';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { FundamentalsRepository } from '../server/db/repositories/fundamentalsRepository.ts';
import type { QuarterlyStatementRecord, ScreenedCompanyRow } from '../src/types/fundamental.ts';
import type { PriceRow } from '../src/types/market.ts';
import type { SmartBrokerSymbolGuard } from '../src/types/smartBrokerGuard.ts';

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

function makeRecord(opts: {
  symbol?: string;
  fy: string;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  sortKey: number;
  pubDate: string;
  revenue: number;
  netProfit: number;
  eps: number;
  bvps?: number;
  margin?: number;
  shareCapital?: number;
  mw?: number;
  interestExpense?: number;
  reportedPe?: number;
  reportedPb?: number;
  costOfFundsPct?: number;
  cdRatioPct?: number;
  retainedEarnings?: number;
}): QuarterlyStatementRecord {
  const m = (value: number | null) => ({ value, unit: '', provenance: 'Reported' as const });
  return {
    id: `${opts.symbol ?? 'TEST'}:${opts.fy}:${opts.quarter}`,
    symbol: opts.symbol ?? 'TEST',
    companyName: 'Test Co',
    sector: 'Hydropower',
    sectorGroup: 'Hydropower',
    fiscalYear: opts.fy,
    quarter: opts.quarter,
    periodLabel: `FY ${opts.fy} ${opts.quarter}`,
    sortKey: opts.sortKey,
    publicationDate: opts.pubDate,
    collectionDate: opts.pubDate,
    dataSource: 'ShareSansar',
    sourceUrl: null,
    validationStatus: 'Verified',
    validationNotes: [],
    dataQualityFlags: [],
    lineItemsCount: 10,
    metrics: {
      eps: m(opts.eps),
      netProfit: m(opts.netProfit),
      revenue: m(opts.revenue),
      operatingProfit: m(opts.netProfit * 1.2),
      ebit: m(null),
      netProfitMarginPct: m(opts.margin ?? 20),
      roePct: m(15),
      roaPct: m(null),
      roicPct: m(null),
      bvps: m(opts.bvps ?? 150),
      netWorth: m(null),
      totalAssets: m(null),
      totalLiabilities: m(null),
      reserves: m(null),
      retainedEarnings: m(opts.retainedEarnings ?? null),
      shareCapital: m(opts.shareCapital ?? 1_000_000_000),
      outstandingShares: m(null),
      totalDebt: m(null),
      cashAndEquivalents: m(null),
      currentAssets: m(null),
      currentLiabilities: m(null),
      debtToEquity: m(null),
      operatingCashFlow: m(null),
      capex: m(null),
      freeCashFlow: m(null),
      ownerEarnings: m(null),
      depreciation: m(null),
      interestExpense: m(opts.interestExpense ?? null),
      reportedPe: m(opts.reportedPe ?? null),
      reportedPb: m(opts.reportedPb ?? null),
      dividendYieldPct: m(null),
      payoutRatioPct: m(null),
      deposits: m(null),
      loans: m(null),
      nplPct: m(null),
      carPct: m(null),
      cdRatioPct: m(opts.cdRatioPct ?? null),
      costOfFundsPct: m(opts.costOfFundsPct ?? null),
      netPremium: m(null),
      claimRatioPct: m(null),
      solvencyRatio: m(null),
      installedCapacityMw: m(opts.mw ?? null),
    },
  };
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
  assert.equal(res.rows[0].coreQuality.flag, 'Core-Driven');
  assert.equal(res.rows[2].symbol, 'WEAK');
  assert.equal(res.rows[2].coreQuality.flag, 'Cash-Flow Alert');
  assert.equal(res.rows[2].verdict, 'Weak / Overvalued');
});

test('Value-Trap Shield flags One-Off Gain risk and Dilution trap accurately', () => {
  const oneOffCo = makeCompany({
    symbol: 'TRAP',
    ltp: 350,
    pe: 12,
    pb: 1.5,
    intrinsicValue: 450,
    revenueYoyPct: 3,
    opProfitYoyPct: 4,
    netProfitYoyPct: 78,
    epsYoyPct: 35,
    roePct: 18,
    ocfCr: 15,
    netProfitCr: 50,
  });
  const cq = computeCoreQualitySignal(oneOffCo);
  assert.equal(cq.flag, 'One-Off Risk');
  assert.ok((cq.oneOffGapPct ?? 0) >= 70);

  const records = [
    makeRecord({ fy: '82/83', quarter: 'Q2', sortKey: 822, pubDate: '2026-01-15', revenue: 1e9, netProfit: 2e8, eps: 10, shareCapital: 1.5e9 }),
    makeRecord({ fy: '81/82', quarter: 'Q2', sortKey: 812, pubDate: '2025-01-15', revenue: 9e8, netProfit: 1.6e8, eps: 11, shareCapital: 1.0e9 }),
  ];
  const dil = computeDilutionSignal(oneOffCo, records);
  assert.equal(dil.status, 'Diluted');
  assert.equal(dil.shareCapitalYoyPct, 50);
});

test('Inflection detector catches turnaround acceleration and consecutive climb', () => {
  const recs = [
    makeRecord({ fy: '82/83', quarter: 'Q3', sortKey: 823, pubDate: '2026-04-15', revenue: 1.5e9, netProfit: 2.5e8, eps: 18, margin: 26 }),
    makeRecord({ fy: '82/83', quarter: 'Q2', sortKey: 822, pubDate: '2026-01-15', revenue: 1.2e9, netProfit: 1.2e8, eps: 11, margin: 20 }),
    makeRecord({ fy: '82/83', quarter: 'Q1', sortKey: 821, pubDate: '2025-10-15', revenue: 1.0e9, netProfit: -5e7, eps: -4, margin: 14 }),
  ];
  const inf = computeInflectionSignal(recs);
  assert.equal(inf.label, 'Turnaround Accelerating');
  assert.equal(inf.turnaroundFromLoss, true);
  assert.equal(inf.revenueStreak, 2);
  assert.equal(inf.epsStreak, 2);
});

test('Sector drivers compute Hydro Rev/MW and Interest/Rev plus BFI Retained/sh and CoF delta', () => {
  const hydroRecs = [
    makeRecord({ fy: '82/83', quarter: 'Q2', sortKey: 822, pubDate: '2026-01-15', revenue: 5e8, netProfit: 1.5e8, eps: 15, mw: 50, interestExpense: 1e8 }),
    makeRecord({ fy: '81/82', quarter: 'Q2', sortKey: 812, pubDate: '2025-01-15', revenue: 4e8, netProfit: 1e8, eps: 10, mw: 50, interestExpense: 1.2e8 }),
  ];
  const hd = computeSectorDrivers('Hydropower', hydroRecs);
  assert.equal(hd.revenuePerMwCr, 1);
  assert.equal(hd.interestToRevenuePct, 20);
  assert.equal(hd.interestToRevenueDeltaPct, -10);

  const bfiRecs = [
    makeRecord({ fy: '82/83', quarter: 'Q2', sortKey: 822, pubDate: '2026-01-15', revenue: 2e9, netProfit: 5e8, eps: 22, shareCapital: 1e9, retainedEarnings: 2e8, costOfFundsPct: 5.2, cdRatioPct: 81 }),
    makeRecord({ fy: '82/83', quarter: 'Q1', sortKey: 821, pubDate: '2025-10-15', revenue: 1.9e9, netProfit: 4.5e8, eps: 20, shareCapital: 1e9, retainedEarnings: 1.5e8, costOfFundsPct: 5.8, cdRatioPct: 82 }),
  ];
  const bd = computeSectorDrivers('Banking', bfiRecs);
  assert.equal(bd.retainedPerShareRs, 20);
  assert.equal(bd.costOfFundsPct, 5.2);
  assert.equal(bd.costOfFundsDeltaPct, -0.6);
});

test('Reaction gap, Smart Broker confluence, and Own Historical Valuation Band work cleanly', () => {
  const co = makeCompany({
    symbol: 'UNCROWD',
    ltp: 300,
    pe: 12,
    pb: 1.5,
    intrinsicValue: 450,
    revenueYoyPct: 30,
    opProfitYoyPct: 35,
    netProfitYoyPct: 40,
    epsYoyPct: 38,
    roePct: 20,
  });
  const history: PriceRow[] = Array.from({ length: 70 }, (_, i) => ({
    date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
    symbol: 'UNCROWD',
    open: 295,
    high: 305,
    low: 290,
    close: 295 + (i > 60 ? 5 : 0),
    volume: 10000,
    turnover: 3000000,
    transactions: 100,
  })) as unknown as PriceRow[];
  const guard = {
    divergenceLabel: 'Smart Accumulation',
    smartNetValueCr: 1.8,
    supportToLtpSmartAvgCost: 290,
    supportToLtpTop5AvgCost: 292,
    washRiskLevel: 'Low',
  } as unknown as SmartBrokerSymbolGuard;

  const rb = computeReactionAndBrokerSignal(co, 300, history, guard);
  assert.equal(rb.uncrowdedSetup, true);
  assert.equal(rb.smartBrokerLabel, 'Smart Accumulation');
  assert.equal(rb.washRiskLevel, 'Low');

  const bandRecs = [
    makeRecord({ fy: '82/83', quarter: 'Q2', sortKey: 822, pubDate: '2026-01-15', revenue: 1e9, netProfit: 2e8, eps: 15, reportedPe: 20, reportedPb: 2.4 }),
    makeRecord({ fy: '81/82', quarter: 'Q4', sortKey: 814, pubDate: '2025-07-15', revenue: 9e8, netProfit: 1.8e8, eps: 14, reportedPe: 24, reportedPb: 2.8 }),
    makeRecord({ fy: '81/82', quarter: 'Q2', sortKey: 812, pubDate: '2025-01-15', revenue: 8e8, netProfit: 1.6e8, eps: 12, reportedPe: 18, reportedPb: 2.2 }),
  ];
  const band = computeOwnHistoricalBand(12, 1.5, bandRecs, history);
  assert.equal(band.status, 'Below Own History');
  assert.equal(band.ownPeMedian, 20);
  assert.equal(band.ownPeDiscountPct, 40);
});

test('Regression: missing Op. Profit, missing Op. Revenue, missing YoY, negative MoS, or NP > Rev anomaly NEVER earn Undervalued & Improving', () => {
  const makeIncomplete = (opts: {
    symbol: string;
    sectorGroup?: ScreenedCompanyRow['sectorGroup'];
    revenueCr: number | null;
    operatingProfitCr: number | null;
    netProfitCr: number;
    ltp: number;
    pe: number;
    pb: number;
    roePct: number;
    mosPct: number;
  }): ScreenedCompanyRow => {
    const base = makeCompany({
      symbol: opts.symbol,
      sectorGroup: opts.sectorGroup ?? 'Hydropower',
      ltp: opts.ltp,
      pe: opts.pe,
      pb: opts.pb,
      intrinsicValue: opts.mosPct < 0 ? opts.ltp * 0.5 : opts.ltp * 1.3,
      revenueYoyPct: 0,
      opProfitYoyPct: 0,
      netProfitYoyPct: 0,
      epsYoyPct: 0,
      roePct: opts.roePct,
      netProfitCr: opts.netProfitCr,
    });
    base.keyMetrics.revenueCr = opts.revenueCr;
    base.keyMetrics.operatingProfitCr = opts.operatingProfitCr;
    base.keyMetrics.revenueYoyPct = null;
    base.keyMetrics.operatingProfitYoyPct = null;
    base.keyMetrics.netProfitYoyPct = null;
    base.keyMetrics.epsYoyPct = null;
    base.keyMetrics.bvpsYoyPct = null;
    base.keyMetrics.ocfCr = null;
    base.keyMetrics.marginOfSafetyPct = opts.mosPct;
    base.keyMetrics.intrinsicValue =
      opts.mosPct === -143.4 ? opts.ltp / (1 - opts.mosPct / 100) : base.keyMetrics.intrinsicValue;
    return base;
  };

  const rows = [
    makeIncomplete({ symbol: 'BNT', sectorGroup: 'Manufacturing', revenueCr: 0.28, operatingProfitCr: 0.04, netProfitCr: 34.76, ltp: 12210, pe: 10.6, pb: 2, roePct: 30.5, mosPct: 24.7 }),
    makeIncomplete({ symbol: 'SHPC', sectorGroup: 'Hydropower', revenueCr: 26.45, operatingProfitCr: null, netProfitCr: 53.08, ltp: 507.1, pe: 8.9, pb: 2, roePct: 37.3, mosPct: 6.6 }),
    makeIncomplete({ symbol: 'PPCL', sectorGroup: 'Hydropower', revenueCr: null, operatingProfitCr: null, netProfitCr: 7.96, ltp: 349, pe: 10.6, pb: 2, roePct: 30.9, mosPct: -2.1 }),
    makeIncomplete({ symbol: 'SNLI', sectorGroup: 'Insurance', revenueCr: 124.65, operatingProfitCr: null, netProfitCr: 24.49, ltp: 417, pe: 22.5, pb: 2.1, roePct: 12.3, mosPct: -143.4 }),
  ];

  const res = scoreQuarterlyReportUniverse(rows, { asOfDate: '2026-12-25', sessionMode: 'EOD' });
  for (const r of res.rows) {
    assert.notEqual(r.verdict, 'Undervalued & Improving', `${r.symbol} must NOT be Undervalued & Improving`);
    assert.ok(r.missingGateReasons.length > 0, `${r.symbol} must explain missing/anomaly gate reason`);
  }
  const bnt = res.rows.find((r) => r.symbol === 'BNT')!;
  assert.equal(bnt.coreQuality.flag, 'Data Anomaly');
  const ppcl = res.rows.find((r) => r.symbol === 'PPCL')!;
  assert.equal(ppcl.verdict, 'Insufficient Data');
  const shpc = res.rows.find((r) => r.symbol === 'SHPC')!;
  assert.equal(shpc.verdict, 'Insufficient Data');
});

test('Paid-Up Capital, Market Cap, and dynamic Low/Mid/High Cap tertiles calculate accurately', () => {
  const rows = [
    makeCompany({ symbol: 'SMALL', ltp: 200, pe: 12, pb: 1.5, intrinsicValue: 260, revenueYoyPct: 12, opProfitYoyPct: 14, netProfitYoyPct: 16, epsYoyPct: 15, roePct: 14 }),
    makeCompany({ symbol: 'MEDIUM', ltp: 300, pe: 15, pb: 1.8, intrinsicValue: 360, revenueYoyPct: 12, opProfitYoyPct: 14, netProfitYoyPct: 16, epsYoyPct: 15, roePct: 14 }),
    makeCompany({ symbol: 'LARGE', ltp: 500, pe: 18, pb: 2.2, intrinsicValue: 580, revenueYoyPct: 12, opProfitYoyPct: 14, netProfitYoyPct: 16, epsYoyPct: 15, roePct: 14 }),
  ];
  const historyBySymbol = new Map<string, QuarterlyStatementRecord[]>([
    ['SMALL', [makeRecord({ symbol: 'SMALL', fy: '82/83', quarter: 'Q4', sortKey: 824, pubDate: '2026-10-01', revenue: 1e8, netProfit: 2e7, eps: 10, shareCapital: 5e8 })]],
    ['MEDIUM', [makeRecord({ symbol: 'MEDIUM', fy: '82/83', quarter: 'Q4', sortKey: 824, pubDate: '2026-10-01', revenue: 5e8, netProfit: 1e8, eps: 15, shareCapital: 2e9 })]],
    ['LARGE', [makeRecord({ symbol: 'LARGE', fy: '82/83', quarter: 'Q4', sortKey: 824, pubDate: '2026-10-01', revenue: 2e9, netProfit: 4e8, eps: 22, shareCapital: 1e10 })]],
  ]);
  const res = scoreQuarterlyReportUniverse(rows, { historyBySymbol });
  const sm = res.rows.find((r) => r.symbol === 'SMALL')!;
  const md = res.rows.find((r) => r.symbol === 'MEDIUM')!;
  const lg = res.rows.find((r) => r.symbol === 'LARGE')!;

  assert.equal(sm.paidUpCapitalCr, 50);
  assert.equal(sm.marketCapCr, 100);
  assert.equal(sm.capCategory, 'Low Cap');
  assert.equal(md.paidUpCapitalCr, 200);
  assert.equal(md.marketCapCr, 600);
  assert.equal(md.capCategory, 'Mid Cap');
  assert.equal(lg.paidUpCapitalCr, 1000);
  assert.equal(lg.marketCapCr, 5000);
  assert.equal(lg.capCategory, 'High Cap');
  assert.ok(res.summary.capThresholds !== null);
});

test('Balance Sheet & P&L statement columns and fiscalYears populate cleanly', () => {
  const rows = [
    makeCompany({ symbol: 'BSCO', ltp: 400, pe: 16, pb: 2, intrinsicValue: 480, revenueYoyPct: 20, opProfitYoyPct: 22, netProfitYoyPct: 25, epsYoyPct: 20, roePct: 16 }),
  ];
  const rec = makeRecord({ symbol: 'BSCO', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 1e9, netProfit: 2e8, eps: 25, shareCapital: 1e9 });
  rec.metrics.netWorth.value = 2.5e9;
  rec.metrics.totalAssets.value = 6e9;
  rec.metrics.totalLiabilities.value = 3.5e9;
  rec.metrics.reserves.value = 1.2e9;
  rec.metrics.currentAssets.value = 1.8e9;
  rec.metrics.currentLiabilities.value = 0.9e9;
  rec.metrics.cashAndEquivalents.value = 4e8;
  rec.metrics.ebit.value = 3e8;
  rec.metrics.depreciation.value = 5e7;
  rec.metrics.capex.value = 8e7;

  const res = scoreQuarterlyReportUniverse(rows, {
    historyBySymbol: new Map([['BSCO', [rec]]]),
    availableFiscalYears: ['2082/83', '2081/82'],
  });
  const r = res.rows[0];
  assert.equal(r.netWorthCr, 250);
  assert.equal(r.totalAssetsCr, 600);
  assert.equal(r.totalLiabilitiesCr, 350);
  assert.equal(r.reservesCr, 120);
  assert.equal(r.cashCr, 40);
  assert.equal(r.currentRatio, 2);
  assert.equal(r.ebitCr, 30);
  assert.equal(r.depreciationCr, 5);
  assert.equal(r.capexCr, 8);
  assert.deepEqual(res.summary.fiscalYears, ['2082/83', '2081/82']);
});

test('Early BS/PL archetypes detect Operating Leverage, Reserve Compounder, Quality Low-Band, and Cash Fortress cleanly', () => {
  // 1) Hydro ramp-up / operating leverage (high depreciation masks cash EBITDA, safe interest coverage, cheap valuation)
  const hydro = makeCompany({
    symbol: 'HYD_EARLY',
    sectorGroup: 'Hydropower',
    ltp: 320,
    pe: 18,
    pb: 1.6,
    intrinsicValue: 440,
    revenueYoyPct: 22,
    opProfitYoyPct: 24,
    netProfitYoyPct: 18,
    epsYoyPct: 18,
    roePct: 14,
    netProfitCr: 15,
    ocfCr: 30,
  });
  hydro.keyMetrics.debtToEquity = 1.1;
  hydro.keyMetrics.fcfCr = 20;
  const hydroRec = makeRecord({ symbol: 'HYD_EARLY', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 1e9, netProfit: 1.5e8, eps: 18, shareCapital: 8e8 });
  hydroRec.metrics.ebit.value = 3.5e8;
  hydroRec.metrics.depreciation.value = 1.5e8; // EBITDA = 50 Cr vs NP 15 Cr
  hydroRec.metrics.interestExpense.value = 1.2e8; // Int cov = 2.92x
  hydroRec.metrics.netWorth.value = 1.2e9;
  hydroRec.metrics.totalDebt.value = 1.32e9;
  hydroRec.metrics.cashAndEquivalents.value = 2e8;
  hydroRec.metrics.freeCashFlow.value = 2e8;
  hydroRec.metrics.currentAssets.value = 4e8;
  hydroRec.metrics.currentLiabilities.value = 2e8;

  // 2) Reserve & BVPS compounder (high reserves vs paid-up, positive retained, low debt, cheap P/B & MoS)
  const comp = makeCompany({
    symbol: 'COMP_EARLY',
    sectorGroup: 'Other',
    ltp: 450,
    pe: 13,
    pb: 1.3,
    intrinsicValue: 620,
    revenueYoyPct: 16,
    opProfitYoyPct: 18,
    netProfitYoyPct: 20,
    epsYoyPct: 20,
    roePct: 18,
    netProfitCr: 22,
    ocfCr: 24,
  });
  comp.keyMetrics.bvpsYoyPct = 14;
  comp.keyMetrics.debtToEquity = 0.25;
  comp.keyMetrics.fcfCr = 18;
  const compRec = makeRecord({ symbol: 'COMP_EARLY', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 8e8, netProfit: 2.2e8, eps: 35, shareCapital: 5e8 });
  compRec.metrics.reserves.value = 6e8; // 1.2x paid-up
  compRec.metrics.retainedEarnings.value = 2.5e8; // 50% of paid-up
  compRec.metrics.totalDebt.value = 1e8;
  compRec.metrics.cashAndEquivalents.value = 2.2e8; // net cash
  compRec.metrics.netWorth.value = 1.35e9;
  compRec.metrics.freeCashFlow.value = 1.8e8;
  compRec.metrics.currentAssets.value = 5e8;
  compRec.metrics.currentLiabilities.value = 2e8;

  // 3) Quality BFI at low band (low NPL, strong CAR, disciplined CD, retained buffer, dividend yield, good MoS)
  const bank = makeCompany({
    symbol: 'BANK_EARLY',
    sectorGroup: 'Banking',
    ltp: 380,
    pe: 11,
    pb: 1.4,
    intrinsicValue: 520,
    revenueYoyPct: 10,
    opProfitYoyPct: 12,
    netProfitYoyPct: 14,
    epsYoyPct: 14,
    roePct: 15,
    nplPct: 1.1,
    carPct: 13.8,
  });
  bank.keyMetrics.nplQoqDeltaPct = -0.15;
  const bankRec = makeRecord({ symbol: 'BANK_EARLY', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 4e9, netProfit: 2.2e9, eps: 34, shareCapital: 6e9 });
  bankRec.metrics.reserves.value = 5e9;
  bankRec.metrics.retainedEarnings.value = 1.8e9;
  bankRec.metrics.cdRatioPct.value = 78.5;
  bankRec.metrics.nplPct.value = 1.1;
  bankRec.metrics.carPct.value = 13.8;
  bankRec.metrics.dividendYieldPct.value = 4.2;
  bankRec.metrics.payoutRatioPct.value = 60;

  // 4) Anomalous row (NP > 1.15 * Rev) must NOT earn any Strong archetype
  const anom = makeCompany({
    symbol: 'ANOM_CO',
    sectorGroup: 'Manufacturing',
    ltp: 1000,
    pe: 8,
    pb: 1.1,
    intrinsicValue: 1500,
    revenueYoyPct: 20,
    opProfitYoyPct: 20,
    netProfitYoyPct: 20,
    epsYoyPct: 20,
    roePct: 30,
    netProfitCr: 40,
  });
  anom.keyMetrics.revenueCr = 2;
  const anomRec = makeRecord({ symbol: 'ANOM_CO', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 2e7, netProfit: 4e8, eps: 50, shareCapital: 5e8 });
  anomRec.metrics.reserves.value = 6e8;
  anomRec.metrics.retainedEarnings.value = 2e8;
  anomRec.metrics.debtToEquity.value = 0.2;

  const res = scoreQuarterlyReportUniverse([hydro, comp, bank, anom], {
    historyBySymbol: new Map([
      ['HYD_EARLY', [hydroRec]],
      ['COMP_EARLY', [compRec]],
      ['BANK_EARLY', [bankRec]],
      ['ANOM_CO', [anomRec]],
    ]),
    benchmarkFdRatePct: 6.5,
  });

  const rHydro = res.rows.find((r) => r.symbol === 'HYD_EARLY')!;
  const rComp = res.rows.find((r) => r.symbol === 'COMP_EARLY')!;
  const rBank = res.rows.find((r) => r.symbol === 'BANK_EARLY')!;
  const rAnom = res.rows.find((r) => r.symbol === 'ANOM_CO')!;

  assert.equal(rHydro.derivedRatios.ebitdaCr, 50);
  assert.equal(rHydro.derivedRatios.interestCoverage, 2.92);
  assert.equal(
    rHydro.earlySignals.find((s) => s.id === 'operating_leverage')?.status,
    'Strong'
  );
  assert.equal(
    rHydro.earlySignals.find((s) => s.id === 'cash_flow_fortress')?.status,
    'Strong'
  );

  assert.equal(rComp.derivedRatios.reserveToCapitalRatio, 1.2);
  assert.equal(rComp.derivedRatios.netDebtCr, -12);
  assert.equal(
    rComp.earlySignals.find((s) => s.id === 'reserve_compounder')?.status,
    'Strong'
  );
  assert.ok(rComp.earlySignalCount >= 2);

  assert.equal(
    rBank.earlySignals.find((s) => s.id === 'quality_low_band')?.status,
    'Strong'
  );

  assert.equal(rAnom.coreQuality.flag, 'Data Anomaly');
  assert.equal(rAnom.earlySignalCount, 0);
  assert.ok(res.summary.earlySetupCount >= 3);
  assert.ok(res.summary.archetypeCounts.operating_leverage >= 1);
  assert.ok(res.summary.archetypeCounts.reserve_compounder >= 1);
  assert.ok(res.summary.archetypeCounts.quality_low_band >= 1);
});

test('Buy-Zone, 52W Drawdown, Falling-Knife Guard, and Trap block work cleanly', () => {
  // Base / stabilizing history: rose to 520 earlier, pulled back and moved sideways around 380-400
  const baseBars: PriceRow[] = [];
  for (let i = 0; i < 130; i++) {
    const close = i < 40 ? 480 + (i % 5) * 10 : i < 80 ? 440 - (i - 40) * 1.5 : 385 + (i % 4) * 3;
    baseBars.push({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, close } as unknown as PriceRow);
  }

  const sniper = computeBuyZoneAndRiskSignal({
    ltp: 390,
    intrinsicValue: 520, // MoS 15% anchor = 442
    marginOfSafetyPct: 25,
    eps: 25,
    ownValuationBand: {
      status: 'Below Own History',
      sampleCount: 4,
      ownPeMedian: 18,
      ownPeMin: 14,
      ownPeMax: 24,
      ownPeDiscountPct: 14,
      ownPbMedian: 2.0,
      ownPbDiscountPct: 10,
      note: 'Below own median',
    },
    reactionBroker: {
      priceRet30dPct: 1.5,
      priceRet60dPct: -3,
      priceRet90dPct: -12,
      reactionGapPct: 22,
      uncrowdedSetup: true,
      smartBrokerLabel: 'Smart Accumulation',
      smartNetValueCr: 1.5,
      supportToLtpSmartAvgCost: 395,
      supportToLtpTop5AvgCost: 392,
      distanceFromSupCostPct: -1.3,
      washRiskLevel: 'Low',
      note: 'Accumulating',
    },
    coreQuality: { flag: 'Core-Driven', oneOffGapPct: 2, ocfToProfitRatio: 1.1, note: 'Clean' },
    verdict: 'Undervalued & Improving',
    earlySignalCount: 2,
    priceHistory: baseBars,
  });

  assert.equal(sniper.status, 'In Buy Zone');
  assert.equal(sniper.trendState, 'Base / Stabilizing');
  assert.equal(sniper.actionTag, 'SNIPER BUY ZONE');
  assert.ok(sniper.drawdown52wPct !== null && sniper.drawdown52wPct < 0);
  assert.ok(sniper.anchorsUsed.length >= 3);

  // Sharp falling-knife history: steep continuous selloff below SMA20/SMA50
  const knifeBars: PriceRow[] = [];
  for (let i = 0; i < 80; i++) {
    const close = i < 40 ? 500 : 500 - (i - 40) * 4; // ends at 344
    knifeBars.push({ date: `2026-02-${String((i % 28) + 1).padStart(2, '0')}`, close } as unknown as PriceRow);
  }
  const knife = computeBuyZoneAndRiskSignal({
    ltp: 330,
    intrinsicValue: 500,
    marginOfSafetyPct: 34,
    eps: 25,
    ownValuationBand: {
      status: 'Below Own History',
      sampleCount: 4,
      ownPeMedian: 18,
      ownPeMin: 14,
      ownPeMax: 24,
      ownPeDiscountPct: 20,
      ownPbMedian: null,
      ownPbDiscountPct: null,
      note: 'Below',
    },
    reactionBroker: {
      priceRet30dPct: -18,
      priceRet60dPct: -25,
      priceRet90dPct: -30,
      reactionGapPct: 20,
      uncrowdedSetup: false,
      smartBrokerLabel: null,
      smartNetValueCr: null,
      supportToLtpSmartAvgCost: null,
      supportToLtpTop5AvgCost: null,
      distanceFromSupCostPct: null,
      washRiskLevel: null,
      note: 'Sharp drop',
    },
    coreQuality: { flag: 'Core-Driven', oneOffGapPct: 1, ocfToProfitRatio: 1.0, note: 'Clean' },
    verdict: 'Undervalued & Improving',
    earlySignalCount: 1,
    priceHistory: knifeBars,
  });

  assert.equal(knife.trendState, 'Falling Knife');
  assert.equal(knife.actionTag, 'DIP WATCH');

  // Anomaly row must be blocked from Buy Zone
  const blocked = computeBuyZoneAndRiskSignal({
    ltp: 300,
    intrinsicValue: 600,
    marginOfSafetyPct: 50,
    eps: 25,
    ownValuationBand: sniper.anchorsUsed.length ? { status: 'Below Own History', sampleCount: 3, ownPeMedian: 20, ownPeMin: 15, ownPeMax: 25, ownPeDiscountPct: 20, ownPbMedian: null, ownPbDiscountPct: null, note: '' } : { status: 'Insufficient History', sampleCount: 0, ownPeMedian: null, ownPeMin: null, ownPeMax: null, ownPeDiscountPct: null, ownPbMedian: null, ownPbDiscountPct: null, note: '' },
    reactionBroker: sniper.anchorsUsed.length ? { priceRet30dPct: 0, priceRet60dPct: 0, priceRet90dPct: 0, reactionGapPct: 0, uncrowdedSetup: false, smartBrokerLabel: null, smartNetValueCr: null, supportToLtpSmartAvgCost: null, supportToLtpTop5AvgCost: null, distanceFromSupCostPct: null, washRiskLevel: null, note: '' } : { priceRet30dPct: null, priceRet60dPct: null, priceRet90dPct: null, reactionGapPct: null, uncrowdedSetup: false, smartBrokerLabel: null, smartNetValueCr: null, supportToLtpSmartAvgCost: null, supportToLtpTop5AvgCost: null, distanceFromSupCostPct: null, washRiskLevel: null, note: '' },
    coreQuality: { flag: 'Data Anomaly', oneOffGapPct: null, ocfToProfitRatio: null, note: 'NP > Rev' },
    verdict: 'Fair / Mixed',
    earlySignalCount: 0,
    priceHistory: baseBars,
  });
  assert.equal(blocked.status, 'Blocked (Trap)');
  assert.equal(blocked.actionTag, 'WAIT');
});

test('Migration 014 persists extended snapshot columns and Sniper Watchlist CRUD round-trips', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-sniper-test-'));
  try {
    const comp = makeCompany({
      symbol: 'SNIPERCO',
      sectorGroup: 'Hydropower',
      ltp: 350,
      pe: 14,
      pb: 1.5,
      intrinsicValue: 480,
      revenueYoyPct: 20,
      opProfitYoyPct: 22,
      netProfitYoyPct: 25,
      epsYoyPct: 22,
      roePct: 16,
      netProfitCr: 15,
      ocfCr: 22,
    });
    const rec = makeRecord({ symbol: 'SNIPERCO', fy: '2082/83', quarter: 'Q4', sortKey: 20824, pubDate: '2026-08-01', revenue: 6e8, netProfit: 1.5e8, eps: 25, shareCapital: 6e8 });
    rec.metrics.ebit.value = 2.8e8;
    rec.metrics.depreciation.value = 1e8;
    rec.metrics.interestExpense.value = 8e7;
    const digest = scoreQuarterlyReportUniverse([comp], {
      asOfDate: '2026-12-25',
      sessionMode: 'EOD',
      historyBySymbol: new Map([['SNIPERCO', [rec]]]),
    });

    const saved = saveQuarterlyReportSnapshots(tmpDir, digest, '2026-12-25');
    assert.equal(saved.savedCount, 1);

    const db = getAppDb(tmpDir);
    const snapRow = db.get<{
      symbol: string;
      ebitda_cr: number | null;
      buy_zone_status: string | null;
      paid_up_capital_cr: number | null;
    }>(`SELECT symbol, ebitda_cr, buy_zone_status, paid_up_capital_cr FROM quarterly_report_snapshots WHERE symbol = ?`, ['SNIPERCO']);
    assert.equal(snapRow?.symbol, 'SNIPERCO');
    assert.equal(snapRow?.ebitda_cr, 38);
    assert.equal(snapRow?.paid_up_capital_cr, 60);
    assert.ok(snapRow?.buy_zone_status);

    upsertSniperWatchItem(tmpDir, {
      symbol: 'SNIPERCO',
      targetBuyPrice: 360,
      thesisNote: 'Low price hydro ramp-up',
      primaryArchetype: 'Op. Leverage',
      earlySignalScore: 82,
      alertEnabled: true,
    });
    const list = listSniperWatchlist(tmpDir, digest.rows);
    assert.equal(list.length, 1);
    assert.equal(list[0].triggered, true); // LTP 350 <= target 360
    assert.equal(list[0].symbol, 'SNIPERCO');

    const removed = deleteSniperWatchItem(tmpDir, 'SNIPERCO');
    assert.equal(removed, true);
    assert.equal(listSniperWatchlist(tmpDir).length, 0);
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Negative reserve + high debt (UPPER-like) is blocked from strong verdict, early setups, buy zone, and dividend', () => {
  const upperLike = makeCompany({
    symbol: 'UPPER_TEST',
    sectorGroup: 'Hydropower',
    quarter: 'Q1',
    ltp: 186.8,
    pe: 6.0,
    pb: 1.8,
    intrinsicValue: 267,
    revenueYoyPct: 35,
    opProfitYoyPct: 40,
    netProfitYoyPct: 50,
    epsYoyPct: 45,
    roePct: 59.8,
    netMarginPct: 42,
    ocfCr: 180,
    netProfitCr: 165,
  });
  upperLike.keyMetrics.debtToEquity = 3.2;

  const rec = makeRecord({
    symbol: 'UPPER_TEST',
    fy: '2083/84',
    quarter: 'Q1',
    sortKey: 20831,
    pubDate: '2026-11-10',
    revenue: 3.94e9,
    netProfit: 1.65e9,
    eps: 31.27,
    shareCapital: 5.29e9,
  });
  rec.metrics.reserves.value = -5e8; // -50 Cr negative reserve
  rec.metrics.retainedEarnings.value = -3e8; // -30 Cr negative retained
  rec.metrics.debtToEquity.value = 3.2;
  rec.metrics.ebit.value = 1.8e8;
  rec.metrics.interestExpense.value = 2.0e8; // Int. coverage = 0.9x < 1.2x

  const res = scoreQuarterlyReportUniverse([upperLike], {
    asOfDate: '2026-12-25',
    sessionMode: 'EOD',
    historyBySymbol: new Map([['UPPER_TEST', [rec]]]),
  });

  const row = res.rows[0];
  assert.equal(row.balanceSheetRisk.flag, 'Severe Risk');
  assert.equal(row.balanceSheetRisk.isHardRisk, true);
  assert.equal(row.balanceSheetRisk.hasNegativeReserve, true);
  assert.equal(row.balanceSheetRisk.hasHighDebt, true);
  assert.equal(row.balanceSheetRisk.hasWeakCoverage, true);
  assert.notEqual(row.verdict, 'Undervalued & Improving');
  assert.equal(row.earlySignalCount, 0);
  assert.equal(row.buyZone.status, 'Blocked (Trap)');
  assert.equal(row.buyZone.actionTag, 'WAIT');
  assert.equal(row.dividendCapacity.status, 'Blocked');
  assert.equal(row.dividendCapacity.estDividendPct, 0);
  assert.equal(row.decision, 'AVOID');

  assert.equal(res.summary.avoidRiskCount, 1);
  assert.equal(res.summary.negReserveCount, 1);
  assert.equal(res.summary.debtStressCount, 1);
  assert.equal(res.summary.highDivCapacityCount, 0);
});

test('Dividend capacity computes RE + remaining FY NP without double-counting and blocks on negative reserve', () => {
  const healthyRisk = computeBalanceSheetRiskSignal({
    sectorGroup: 'Hydropower',
    paidUpCapitalCr: 100,
    reservesCr: 30,
    retainedEarningsCr: 20,
    netWorthCr: 150,
    debtToEquity: 0.6,
    interestCoverage: 4.5,
    netDebtToEquity: 0.4,
    currentRatio: 1.8,
    nplPct: null,
    carPct: null,
    cdRatioPct: null,
    solvencyRatio: null,
  });
  assert.equal(healthyRisk.flag, 'Healthy');
  assert.equal(healthyRisk.isHardRisk, false);

  // Q2: paidUp=100 Cr, RE=20 Cr, YTD NP=10 Cr -> annNp=20 Cr, remNp=20*0.5=10 Cr -> pool=30 Cr (30%), non-BFI 0.6 => 18%
  const q2Div = computeDividendCapacitySignal({
    sectorGroup: 'Hydropower',
    quarter: 'Q2',
    paidUpCapitalCr: 100,
    retainedEarningsCr: 20,
    reservesCr: 30,
    netWorthCr: 150,
    netProfitCr: 10,
    payoutRatioPct: null,
    debtToEquity: 0.6,
    ltp: 300,
    balanceSheetRisk: healthyRisk,
  });
  assert.equal(q2Div.basis, 're_plus_rem_np');
  assert.equal(q2Div.rePlusNpToCapPct, 30);
  assert.equal(q2Div.distributablePoolPct, 30);
  assert.equal(q2Div.estDividendPct, 18);
  assert.equal(q2Div.impliedYieldPct, 6);
  assert.equal(q2Div.status, 'Strong (≥15%)');

  // Negative reserve hard-blocks dividend estimate to 0%, but formula column stays visible
  const blockedDiv = computeDividendCapacitySignal({
    sectorGroup: 'Hydropower',
    quarter: 'Q2',
    paidUpCapitalCr: 100,
    retainedEarningsCr: 10,
    reservesCr: -15,
    netWorthCr: 95,
    netProfitCr: 12,
    payoutRatioPct: null,
    debtToEquity: 0.8,
    ltp: 200,
    balanceSheetRisk: healthyRisk,
  });
  assert.equal(blockedDiv.status, 'Blocked');
  assert.equal(blockedDiv.estDividendPct, 0);
  assert.equal(blockedDiv.rePlusNpToCapPct, 22);

  // BFI Q1 (EBL-like): RE already includes Q1 NP -> true RE/Paid = 26.9% (NOT double-counted 35.6%)
  // Remaining 3Q NP (125.27 * 3 = 375.81) * 0.79 (20% Gen Res + 1% CSR) = 296.89 -> FY pool = (387.09 + 296.89) / 1440.74 = 47.5%
  const bfiQ1 = computeDividendCapacitySignal({
    sectorGroup: 'Banking',
    quarter: 'Q1',
    paidUpCapitalCr: 1440.74,
    retainedEarningsCr: 387.09,
    reservesCr: 1649.47,
    netWorthCr: 3477.3,
    netProfitCr: 125.27,
    payoutRatioPct: null,
    debtToEquity: null,
    ltp: 713.9,
    balanceSheetRisk: healthyRisk,
  });
  assert.equal(bfiQ1.retainedToCapPct, 26.9);
  assert.equal(bfiQ1.rePlusRemNpToCapPct, 47.5);
  assert.equal(bfiQ1.distributablePoolPct, 47.5);
  assert.equal(bfiQ1.estDividendPct, 30.9); // 47.5 * 0.65

  // Q4: remaining FY NP is 0 -> rePlusRemNpToCapPct === retainedToCapPct (no double-counting FY profit)
  const bfiQ4 = computeDividendCapacitySignal({
    sectorGroup: 'Banking',
    quarter: 'Q4',
    paidUpCapitalCr: 1372.14,
    retainedEarningsCr: 550.42,
    reservesCr: 1572.78,
    netWorthCr: 3495.34,
    netProfitCr: 506.99,
    payoutRatioPct: null,
    debtToEquity: null,
    ltp: 700,
    balanceSheetRisk: healthyRisk,
  });
  assert.equal(bfiQ4.retainedToCapPct, 40.1);
  assert.equal(bfiQ4.rePlusRemNpToCapPct, 40.1);
  assert.equal(bfiQ4.distributablePoolPct, 40.1);

  // Loss-making Q1 with positive RE: remaining projected loss (-30 Cr) erodes RE (10 Cr) -> blocked to 0%
  const lossErosion = computeDividendCapacitySignal({
    sectorGroup: 'Hydropower',
    quarter: 'Q1',
    paidUpCapitalCr: 100,
    retainedEarningsCr: 10,
    reservesCr: 50,
    netWorthCr: 160,
    netProfitCr: -10,
    payoutRatioPct: null,
    debtToEquity: 0.5,
    ltp: 200,
    balanceSheetRisk: healthyRisk,
  });
  assert.equal(lossErosion.rePlusRemNpToCapPct, -20);
  assert.equal(lossErosion.distributablePoolPct, 0);
  assert.equal(lossErosion.estDividendPct, 0);

  // Summary counts aggregate highDivCapacityCount and avgEstDividendPct
  const divCo = makeCompany({
    symbol: 'DIVCO',
    sectorGroup: 'Hydropower',
    quarter: 'Q2',
    ltp: 300,
    pe: 15,
    pb: 1.5,
    intrinsicValue: 400,
    revenueYoyPct: 18,
    opProfitYoyPct: 20,
    netProfitYoyPct: 22,
    epsYoyPct: 20,
    roePct: 18,
    netProfitCr: 10,
    ocfCr: 14,
  });
  const divRec = makeRecord({
    symbol: 'DIVCO',
    fy: '2082/83',
    quarter: 'Q2',
    sortKey: 20822,
    pubDate: '2026-02-01',
    revenue: 5e8,
    netProfit: 1e8,
    eps: 20,
    shareCapital: 1e9,
    retainedEarnings: 2e8,
  });
  divRec.metrics.reserves.value = 3e8;
  divRec.metrics.netWorth.value = 1.5e9;
  const digest = scoreQuarterlyReportUniverse([divCo], {
    asOfDate: '2026-12-25',
    sessionMode: 'EOD',
    historyBySymbol: new Map([['DIVCO', [divRec]]]),
  });
  assert.equal(digest.summary.highDivCapacityCount, 1);
  assert.equal(digest.summary.avgEstDividendPct, 18);
});

test('computePeriodGrowthSignal computes standalone-quarter YTD-adjusted QoQ, YoY, BS QoQ/YoY, and Turnaround honestly', () => {
  // Q1 82/83 YTD = 10 Cr rev, 2 Cr NP
  // Q2 82/83 YTD = 22 Cr rev (standalone Q2 = 12 Cr -> +20% QoQ, NOT raw +120%), 5 Cr NP (standalone Q2 = 3 Cr -> +50% QoQ)
  // Q2 81/82 YTD = 18 Cr rev -> YoY = +22.2%, -1 Cr NP -> Turnaround YoY
  const q2Cur = makeRecord({
    symbol: 'GRCO',
    fy: '2082/83',
    quarter: 'Q2',
    sortKey: 20822,
    pubDate: '2026-02-01',
    revenue: 2.2e8,
    netProfit: 5e7,
    eps: 20,
    bvps: 180,
    retainedEarnings: 3e8,
  });
  q2Cur.metrics.reserves.value = 5e8;
  q2Cur.metrics.roePct.value = 16;

  const q1Cur = makeRecord({
    symbol: 'GRCO',
    fy: '2082/83',
    quarter: 'Q1',
    sortKey: 20821,
    pubDate: '2025-11-01',
    revenue: 1.0e8,
    netProfit: 2e7,
    eps: 16,
    bvps: 165,
    retainedEarnings: 2.5e8,
  });
  q1Cur.metrics.reserves.value = 4.5e8;
  q1Cur.metrics.roePct.value = 14;

  const q2PrevYr = makeRecord({
    symbol: 'GRCO',
    fy: '2081/82',
    quarter: 'Q2',
    sortKey: 20812,
    pubDate: '2025-02-01',
    revenue: 1.8e8,
    netProfit: -1e7,
    eps: -4,
    bvps: 150,
    retainedEarnings: 1.5e8,
  });
  q2PrevYr.metrics.reserves.value = 4.0e8;
  q2PrevYr.metrics.roePct.value = -2;

  const pg = computePeriodGrowthSignal([q2Cur, q1Cur, q2PrevYr]);
  assert.equal(pg.qoqBasis, 'standalone');
  assert.equal(pg.prevPeriodLabel, 'FY 2082/83 Q1');
  assert.equal(pg.yoyPeriodLabel, 'FY 2081/82 Q2');
  // Standalone revenue Q2 = 22 - 10 = 12 Cr vs Q1 = 10 Cr => +20% (raw filing would falsely be +120%)
  assert.equal(pg.revenue.qoqPct, 20);
  assert.equal(pg.revenue.rawFilingQoqPct, 120);
  assert.equal(pg.revenue.yoyPct, 22.2);
  // Standalone NP Q2 = 5 - 2 = 3 Cr vs Q1 = 2 Cr => +50%
  assert.equal(pg.netProfit.qoqPct, 50);
  assert.equal(pg.netProfit.turnaroundYoy, true);
  assert.equal(pg.momentum, 'Turnaround');
  // EPS compared directly (annualized-to-annualized in NEPSE)
  assert.equal(pg.eps.qoqPct, 25);
  // Balance sheet stocks compared filing-to-filing
  assert.equal(pg.reserves.qoqPct, 11.1);
  assert.equal(pg.reserves.yoyPct, 25);
  assert.equal(pg.retainedEarnings.qoqPct, 20);
  assert.equal(pg.bvps.yoyPct, 20);
  assert.equal(pg.roePct.qoqDelta, 2);

  // Missing same-FY Q1 falls back honestly to raw_filing
  const fallbackPg = computePeriodGrowthSignal([q2Cur, q2PrevYr]);
  assert.equal(fallbackPg.qoqBasis, 'raw_filing');
});

test('computeTtmEpsSignal uses 12M/4Q-TTM EPS for P/E and keeps raw Q1/Q2/Q3 EPS separate', () => {
  const q1Ann = makeRecord({
    symbol: 'Q1ANN',
    fy: '2083/84',
    quarter: 'Q1',
    sortKey: 20831,
    pubDate: '2026-11-01',
    revenue: 1e8,
    netProfit: 3e7, // 3 Cr Q1 YTD -> 3/0.4 = 7.50 raw
    eps: 30, // reported annualized (7.50 * 4)
    shareCapital: 4e8,
  });
  q1Ann.metrics.outstandingShares.value = 4_000_000;

  const q1Prev = makeRecord({
    symbol: 'Q1ANN',
    fy: '2082/83',
    quarter: 'Q1',
    sortKey: 20821,
    pubDate: '2025-11-01',
    revenue: 9e7,
    netProfit: 2e7, // 2 Cr prev Q1 YTD
    eps: 20,
    shareCapital: 4e8,
  });
  q1Prev.metrics.outstandingShares.value = 4_000_000;

  const q4Prev = makeRecord({
    symbol: 'Q1ANN',
    fy: '2082/83',
    quarter: 'Q4',
    sortKey: 20824,
    pubDate: '2026-08-01',
    revenue: 4e8,
    netProfit: 1e8, // 10 Cr prev FY -> 4Q TTM NP = 3 + 10 - 2 = 11 Cr -> EPS 27.50
    eps: 25,
    shareCapital: 4e8,
  });
  q4Prev.metrics.outstandingShares.value = 4_000_000;

  const q1AlreadyRaw = makeRecord({
    symbol: 'Q1RAW',
    fy: '2083/84',
    quarter: 'Q1',
    sortKey: 20831,
    pubDate: '2026-11-01',
    revenue: 1e8,
    netProfit: 8.55e7, // 8.55 Cr
    eps: 8.55, // already raw (NOT annualized!)
    shareCapital: 1e9,
  });
  q1AlreadyRaw.metrics.outstandingShares.value = 10_000_000;

  const q2Ann = makeRecord({
    symbol: 'Q2ANN',
    fy: '2083/84',
    quarter: 'Q2',
    sortKey: 20832,
    pubDate: '2027-02-01',
    revenue: 2e8,
    netProfit: 1e8, // 10 Cr YTD -> 10/1 = 10 raw
    eps: 20, // annualized (10 * 2)
    shareCapital: 1e9,
  });
  q2Ann.metrics.outstandingShares.value = 10_000_000;

  const q3Ann = makeRecord({
    symbol: 'Q3ANN',
    fy: '2083/84',
    quarter: 'Q3',
    sortKey: 20833,
    pubDate: '2027-05-01',
    revenue: 3e8,
    netProfit: 1.5e8, // 15 Cr YTD -> 15/1 = 15 raw
    eps: 20, // annualized (15 * 4/3)
    shareCapital: 1e9,
  });
  q3Ann.metrics.outstandingShares.value = 10_000_000;

  const q4 = makeRecord({
    symbol: 'Q4CO',
    fy: '2082/83',
    quarter: 'Q4',
    sortKey: 20824,
    pubDate: '2026-08-01',
    revenue: 4e8,
    netProfit: 1e8,
    eps: 25,
    shareCapital: 4e8,
  });

  // 1) Reported TTM wins first while keeping raw Q1 EPS separate
  const rRep = computeTtmEpsSignal([q1Ann], q1Ann, 30, { epsTtm: 32.5, period: 'Q1 FY 2083/84' });
  assert.equal(rRep.epsSource, 'reported_ttm');
  assert.equal(rRep.epsEffective, 32.5);
  assert.equal(rRep.epsTtm, 32.5);
  assert.equal(rRep.epsRawQuarter, 7.5);
  assert.equal(rRep.epsSourceLabel, 'TTM (Rep.)');

  // 2) Full 4Q rolling TTM from ShareSansar history (3 + 10 - 2 = 11 Cr / 0.4 Cr shares = 27.50)
  const rTtm4q = computeTtmEpsSignal([q1Ann, q4Prev, q1Prev], q1Ann, 30, null);
  assert.equal(rTtm4q.epsSource, 'computed_ttm');
  assert.equal(rTtm4q.epsEffective, 27.5);
  assert.equal(rTtm4q.epsTtm, 27.5);
  assert.equal(rTtm4q.epsRawQuarter, 7.5);
  assert.equal(rTtm4q.epsAnnualized, 30);
  assert.equal(rTtm4q.epsSourceLabel, '4Q TTM');

  // 3) Single Q1 annualized falls back to 12M annualized for P/E (NOT raw 7.5 -> 4x P/E)
  const r1Fallback = computeTtmEpsSignal([q1Ann], q1Ann, 30, null);
  assert.equal(r1Fallback.epsSource, 'annualized_fallback');
  assert.equal(r1Fallback.epsEffective, 30);
  assert.equal(r1Fallback.epsTtm, null);
  assert.equal(r1Fallback.epsRawQuarter, 7.5);
  assert.equal(r1Fallback.epsAnnualized, 30);
  assert.equal(r1Fallback.epsSourceLabel, 'Ann. (1Q)');

  // 4) Q1 already-raw keeps epsRawQuarter = 8.55 (NOT divided by 4!) and annualizes for 12M fallback
  const r1Raw = computeTtmEpsSignal([q1AlreadyRaw], q1AlreadyRaw, 8.55, null);
  assert.equal(r1Raw.epsSource, 'annualized_fallback');
  assert.equal(r1Raw.epsRawQuarter, 8.55);
  assert.equal(r1Raw.epsAnnualized, 34.2);
  assert.equal(r1Raw.epsEffective, 34.2);
  assert.equal(r1Raw.epsTtm, null);

  // 5) Q2 & Q3 annualized keep YTD raw separately and 12M annualized as active fallback
  const r2 = computeTtmEpsSignal([q2Ann], q2Ann, 20, null);
  assert.equal(r2.epsRawQuarter, 10);
  assert.equal(r2.epsEffective, 20);
  const r3 = computeTtmEpsSignal([q3Ann], q3Ann, 20, null);
  assert.equal(r3.epsRawQuarter, 15);
  assert.equal(r3.epsEffective, 20);

  // 6) Q4 uses 12M filing as TTM
  const r4Fy = computeTtmEpsSignal([q4], q4, 25, null);
  assert.equal(r4Fy.epsSource, 'annual_filing');
  assert.equal(r4Fy.epsTtm, 25);
  assert.equal(r4Fy.epsRawQuarter, null);
  assert.equal(r4Fy.epsSourceLabel, 'Q4 TTM (12M)');

  // 7) Scoring uses 4Q TTM P/E when history exists, annualized fallback on single Q1, and Q4 12M on Q4
  const cTtm = makeCompany({
    symbol: 'Q1ANN',
    sectorGroup: 'Hydropower',
    quarter: 'Q1',
    ltp: 275,
    pe: 9.17,
    pb: 1.5,
    intrinsicValue: 350,
    revenueYoyPct: 10,
    opProfitYoyPct: 10,
    netProfitYoyPct: 10,
    epsYoyPct: 10,
    roePct: 12,
  });
  cTtm.keyMetrics.eps = 30;
  const cSingle = makeCompany({
    symbol: 'Q2ANN',
    sectorGroup: 'Hydropower',
    quarter: 'Q2',
    ltp: 150,
    pe: 7.5,
    pb: 1.5,
    intrinsicValue: 200,
    revenueYoyPct: 10,
    opProfitYoyPct: 10,
    netProfitYoyPct: 10,
    epsYoyPct: 10,
    roePct: 12,
  });
  cSingle.keyMetrics.eps = 20;
  const c4 = makeCompany({
    symbol: 'Q4CO',
    sectorGroup: 'Hydropower',
    quarter: 'Q4',
    ltp: 250,
    pe: 10,
    pb: 1.5,
    intrinsicValue: 300,
    revenueYoyPct: 10,
    opProfitYoyPct: 10,
    netProfitYoyPct: 10,
    epsYoyPct: 10,
    roePct: 14,
  });
  c4.keyMetrics.eps = 25;

  const digest = scoreQuarterlyReportUniverse([cTtm, cSingle, c4], {
    asOfDate: '2026-12-25',
    sessionMode: 'EOD',
    historyBySymbol: new Map([
      ['Q1ANN', [q1Ann, q4Prev, q1Prev]],
      ['Q2ANN', [q2Ann]],
      ['Q4CO', [q4]],
    ]),
  });
  const rowTtm = digest.rows.find((r) => r.symbol === 'Q1ANN')!;
  const rowSingle = digest.rows.find((r) => r.symbol === 'Q2ANN')!;
  const rowQ4 = digest.rows.find((r) => r.symbol === 'Q4CO')!;
  assert.equal(rowTtm.eps, 27.5);
  assert.equal(rowTtm.epsRawQuarter, 7.5);
  assert.equal(rowTtm.pe, 10); // 275 / 27.5 (4Q TTM!)
  assert.equal(rowTtm.peTtm, 10);
  assert.equal(rowSingle.eps, 20);
  assert.equal(rowSingle.epsRawQuarter, 10);
  assert.equal(rowSingle.pe, 7.5); // 150 / 20 (12M annualized fallback, NOT 150/10!)
  assert.equal(rowSingle.peTtm, null);
  assert.equal(rowQ4.eps, 25);
  assert.equal(rowQ4.epsTtm, 25);
  assert.equal(rowQ4.pe, 10);
  assert.equal(rowQ4.peTtm, 10);
  assert.equal(digest.summary.epsTtmCoverageCount, 2);
  assert.equal(digest.summary.epsAnnualizedFallbackCount, 1);
});

test('Data Anomaly Shield blocks CIT scale anomaly, ADBL NP/EPS sign mismatch, and ENL Rev=0 profit', () => {
  const adbl = makeCompany({
    symbol: 'ADBL_T',
    sectorGroup: 'Banking',
    quarter: 'Q1',
    ltp: 320,
    pe: 15,
    pb: 1.4,
    intrinsicValue: 400,
    revenueYoyPct: 5,
    opProfitYoyPct: 5,
    netProfitYoyPct: 5,
    epsYoyPct: 5,
    roePct: -0.5,
    netProfitCr: 10.92,
  });
  adbl.keyMetrics.eps = -1.51;
  assert.equal(computeCoreQualitySignal(adbl).flag, 'Data Anomaly');

  const enl = makeCompany({
    symbol: 'ENL_T',
    sectorGroup: 'Other',
    quarter: 'Q1',
    ltp: 200,
    pe: 15,
    pb: 1.5,
    intrinsicValue: 250,
    revenueYoyPct: 0,
    opProfitYoyPct: 0,
    netProfitYoyPct: 0,
    epsYoyPct: 0,
    roePct: 5,
    netProfitCr: 1.21,
  });
  enl.keyMetrics.revenueCr = 0;
  enl.keyMetrics.eps = 2.19;
  assert.equal(computeCoreQualitySignal(enl).flag, 'Data Anomaly');

  const cit = makeCompany({
    symbol: 'CIT_T',
    sectorGroup: 'Other',
    quarter: 'Q1',
    ltp: 1700,
    pe: 15,
    pb: 0.31,
    intrinsicValue: 2800,
    revenueYoyPct: 0,
    opProfitYoyPct: 0,
    netProfitYoyPct: 0,
    epsYoyPct: 0,
    roePct: 2,
    netProfitCr: 0.32,
  });
  cit.keyMetrics.revenueCr = null;
  cit.keyMetrics.bvps = 5441.19;
  assert.equal(computeCoreQualitySignal(cit, { reservesCr: 363, paidUpCapitalCr: 6.8 }).flag, 'Data Anomaly');
});

test('Migration 015 populates normalized quarterly metrics (RE/Paid-Up %, raw Q EPS, 4Q TTM EPS) cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-mig015-'));
  try {
    const db = getAppDb(tmpDir);
    const q1Cur = makeRecord({
      symbol: 'EBLT',
      fy: '2083/84',
      quarter: 'Q1',
      sortKey: 20831,
      pubDate: '2026-11-01',
      revenue: 2e9,
      netProfit: 1.2527e9,
      eps: 34.78,
      shareCapital: 1.44074e10,
      retainedEarnings: 3.8709e9,
    });
    q1Cur.metrics.outstandingShares.value = 144_074_000;
    const q4Prev = makeRecord({
      symbol: 'EBLT',
      fy: '2082/83',
      quarter: 'Q4',
      sortKey: 20824,
      pubDate: '2026-08-01',
      revenue: 8e9,
      netProfit: 5.0699e9,
      eps: 36.95,
      shareCapital: 1.37214e10,
      retainedEarnings: 5.5042e9,
    });
    q4Prev.metrics.outstandingShares.value = 137_214_000;
    const q1Prev = makeRecord({
      symbol: 'EBLT',
      fy: '2082/83',
      quarter: 'Q1',
      sortKey: 20821,
      pubDate: '2025-11-01',
      revenue: 1.8e9,
      netProfit: 1.1793e9,
      eps: 36.44,
      shareCapital: 1.29447e10,
      retainedEarnings: 5.496e9,
    });
    q1Prev.metrics.outstandingShares.value = 129_447_000;

    const repo = new FundamentalsRepository(db);
    repo.upsertLedger({
      symbol: 'EBLT',
      companyName: 'Everest Bank Test',
      sector: 'Commercial Banks',
      sectorGroup: 'Banking',
      updatedAt: new Date().toISOString(),
      records: [q1Cur, q4Prev, q1Prev],
      officialSources: [],
    });

    const rows = repo.listNormalizedQuarterlyMetrics({ symbol: 'EBLT' });
    assert.equal(rows.length, 3);
    const latest = rows[0]!;
    assert.equal(latest.quarter, 'Q1');
    assert.equal(latest.reToPaidUpPct, 26.9); // 387.09 / 1440.74 * 100 (no double-count!)
    assert.equal(latest.epsRawQuarter, 8.7); // 34.78 / 4
    assert.equal(latest.epsTtm, 35.7); // (125.27 + 506.99 - 117.93) / 144.074M
    assert.equal(latest.shareCapital, 1.44074e10);
    assert.equal(latest.retainedEarnings, 3.8709e9);
    assert.ok(latest.updatedAt);

    const latestOnly = repo.listNormalizedQuarterlyMetrics({ latestOnly: true, minRePct: 20 });
    assert.equal(latestOnly.length, 1);
    assert.equal(latestOnly[0]!.symbol, 'EBLT');

    const snapCols = db.query<{ name: string }>('PRAGMA table_info(quarterly_report_snapshots)').map((c) => c.name);
    for (const expected of ['retained_earnings_cr', 're_to_paid_up_pct', 're_plus_rem_np_pct', 'eps_ttm', 'eps_raw_quarter', 'pe_ttm']) {
      assert.ok(snapCols.includes(expected), `Missing column ${expected} in quarterly_report_snapshots`);
    }
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
