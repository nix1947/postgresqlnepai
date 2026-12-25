import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePercentileRank,
  computePriceBaseStats,
  scoreEarlyCompounderUniverse,
} from '../server/fundamental/earlyCompounderEngine.ts';
import { mergeLivePriceRow } from '../server/analyzer/index.ts';
import { applyLiveLtpToGuard } from '../server/floorSheet/smartBrokerTrapEngine.ts';
import type { ScreenedCompanyRow } from '../src/types/fundamental.ts';
import type { SmartBrokerSymbolGuard } from '../src/types/smartBrokerGuard.ts';
import type { PriceRow } from '../src/types/market.ts';

function makeMockRow(overrides: {
  symbol: string;
  sector?: string;
  sectorGroup?: ScreenedCompanyRow['sectorGroup'];
  ltp: number;
  pe: number;
  pb: number;
  roePct: number;
  epsYoyPct: number;
  epsQoqPct: number;
  netProfitYoyPct?: number;
  bvpsYoyPct?: number;
  revenueYoyPct?: number;
  operatingProfitYoyPct?: number;
  debtToEquity?: number | null;
  nplPct?: number | null;
  carPct?: number | null;
  turnover?: number;
}): ScreenedCompanyRow {
  return {
    symbol: overrides.symbol,
    companyName: `${overrides.symbol} Test Co`,
    sector: overrides.sector ?? 'Hydropower',
    sectorGroup: overrides.sectorGroup ?? 'Hydropower',
    reportingStatus: 'Published',
    hasFundamentalData: true,
    latestPeriod: {
      fiscalYear: '82/83',
      quarter: 'Q2',
      periodLabel: 'FY 82/83 Q2',
      publicationDate: '2026-12-01',
      collectionDate: '2026-12-02',
      dataSource: 'test',
      validationStatus: 'Verified',
      freshnessDays: 10,
      dataQualityFlags: [],
    },
    keyMetrics: {
      eps: overrides.ltp / overrides.pe,
      netProfitCr: 45,
      operatingProfitCr: 60,
      revenueCr: 150,
      netMarginPct: 30,
      operatingMarginPct: 40,
      roePct: overrides.roePct,
      roaPct: 8,
      roicPct: 12,
      pe: overrides.pe,
      pb: overrides.pb,
      peg: null,
      bvps: overrides.ltp / overrides.pb,
      debtToEquity: overrides.debtToEquity ?? 0.6,
      nplPct: overrides.nplPct ?? null,
      carPct: overrides.carPct ?? null,
      ocfCr: 50,
      fcfCr: 30,
      intrinsicValue: overrides.ltp * 1.3,
      intrinsicValueLow: overrides.ltp * 1.1,
      intrinsicValueHigh: overrides.ltp * 1.5,
      marginOfSafetyPct: 20,
      earningsYieldPct: 100 / overrides.pe,
      epsQoqPct: overrides.epsQoqPct,
      epsYoyPct: overrides.epsYoyPct,
      epsCagr3yPct: 18,
      epsCagr5yPct: null,
      netProfitQoqPct: overrides.epsQoqPct,
      netProfitYoyPct: overrides.netProfitYoyPct ?? overrides.epsYoyPct,
      netProfitCagr3yPct: 18,
      operatingProfitQoqPct: overrides.epsQoqPct,
      operatingProfitYoyPct: overrides.operatingProfitYoyPct ?? overrides.epsYoyPct,
      operatingProfitCagr3yPct: 16,
      revenueQoqPct: 8,
      revenueYoyPct: overrides.revenueYoyPct ?? 14,
      revenueCagr3yPct: 14,
      bvpsYoyPct: overrides.bvpsYoyPct ?? 12,
      prevPeriodLabel: null,
      prevEps: null,
      prevNetProfitCr: null,
      prevOperatingProfitCr: null,
      prevRevenueCr: null,
      prevRoePct: null,
      roeQoqDeltaPct: 1.5,
      prevNplPct: null,
      nplQoqDeltaPct: null,
      yoyPeriodLabel: null,
      yoyEps: null,
      yoyNetProfitCr: null,
      yoyOperatingProfitCr: null,
      yoyRevenueCr: null,
      epsVsQ4Avg3yPct: 22,
      netProfitVsQ4Avg3yPct: 22,
      operatingProfitVsQ4Avg3yPct: 18,
      revenueVsQ4Avg3yPct: 15,
      roeVsQ4Avg3yDelta: 2,
      q4AvgEps3y: null,
      q4AvgNetProfitCr3y: null,
      q4AvgOperatingProfitCr3y: null,
      q4AvgRevenueCr3y: null,
      q4AvgRoePct3y: null,
      q4AnnualizedOpProfitCr: null,
      q4AnnualizedNetProfitCr: null,
      q4AnnualizedRevenueCr: null,
      q4AvgYearsCount: 3,
      periodsAvailable: 6,
      earningsQuality: {} as ScreenedCompanyRow['keyMetrics']['earningsQuality'],
      trends: { periods: [], eps: [], revenueCr: [], netProfitCr: [], operatingProfitCr: [] },
    },
    market: {
      date: '2026-12-22',
      ltp: overrides.ltp,
      changePct: 0.4,
      turnover: overrides.turnover ?? 15_000_000,
      volume: 30_000,
      avgTurnoverN: 14_000_000,
      turnoverMultN: 1.1,
      periodReturnNPct: 1.2,
      vsD120Pct: 1.0,
      vsD180Pct: 2.0,
      w52High: overrides.ltp * 1.15,
      w52Low: overrides.ltp * 0.9,
      gap52hPct: -13,
      momentumScore: 55,
      liquidityTier: 'Moderate',
    },
    scores: {} as ScreenedCompanyRow['scores'],
    investorScores: {} as ScreenedCompanyRow['investorScores'],
    passedInvestorCount: 0,
    passedInvestors: [],
    consensusMatches: [],
    rankingQualifiers: [],
    greenblatt: {} as ScreenedCompanyRow['greenblatt'],
    reportWeighting: {} as ScreenedCompanyRow['reportWeighting'],
    recommendation: {} as ScreenedCompanyRow['recommendation'],
    comingQuarterOutlook: {} as ScreenedCompanyRow['comingQuarterOutlook'],
  };
}

function makeGuard(sym: string, overrides: Partial<SmartBrokerSymbolGuard>): SmartBrokerSymbolGuard {
  return {
    symbol: sym,
    asOfDate: '2026-12-22',
    latestPriceDate: '2026-12-22',
    ltp: 400,
    sessionsAnalyzed: 10,
    scoringMode: 'multi_session_realized',
    totalTurnoverCr: 5,
    totalContracts: 200,
    activeBuyBrokers: 20,
    activeSellBrokers: 20,
    selfCrossPct: 1,
    pairPingPongPct: 2,
    triadCyclePct: 0,
    totalCircularPct: 3,
    washRiskLevel: 'Low',
    washRiskFlag: false,
    rings: [],
    top5BuyerAvgCost: 398,
    top5UnrealizedPnlPct: 0.5,
    smartAlphaAvgCost: 397,
    smartAlphaUnrealizedPnlPct: 0.75,
    costZoneLabel: 'Near Cost Basis',
    supportLowDate: '2026-11-15',
    supportLowPrice: 382,
    supportToLtpFromDate: '2026-11-15',
    supportToLtpSessions: 10,
    supportToLtpBasis: 'exact_swing_low',
    supportToLtpTop5AvgCost: 395,
    supportToLtpTop5PnlPct: 1.27,
    supportToLtpSmartAvgCost: 394,
    supportToLtpSmartPnlPct: 1.52,
    supportToLtpAllAvgCost: 396,
    supportToLtpAllPnlPct: 1.01,
    smartNetValueCr: 1.2,
    neutralNetValueCr: 0.1,
    herdNetValueCr: -1.3,
    smartBuySharePct: 80,
    divergenceLabel: 'Smart Accumulation',
    topAccumulators: [],
    topDistributors: [],
    notes: [],
    ...overrides,
  };
}

test('computePercentileRank ranks cheapest peer at 100 when lowerIsBetter', () => {
  const pes = [12, 20, 35, 50];
  assert.equal(computePercentileRank(pes, 12, true), 100);
  assert.equal(computePercentileRank(pes, 50, true), 0);
  assert.equal(computePercentileRank([12], 12, true), null);
});

test('computePriceBaseStats detects tight flat base vs extended surge', () => {
  const flatBars = Array.from({ length: 100 }, (_, i) => ({
    high: i > 75 ? 406 : 412,
    low: i > 75 ? 398 : 390,
    close: 400 + (i % 3),
  }));
  const stats = computePriceBaseStats(flatBars);
  assert.ok(stats.ret60dPct !== null && Math.abs(stats.ret60dPct) <= 2);
  assert.ok(stats.rangeContractionRatio !== null && stats.rangeContractionRatio < 0.7);
});

test('Early Compounder scorer ranks flat, sector-cheap, smart-accumulated compounder above extended expensive peer', () => {
  const early = makeMockRow({
    symbol: 'ALPHA',
    ltp: 400,
    pe: 14,
    pb: 1.8,
    roePct: 18,
    epsYoyPct: 38,
    epsQoqPct: 14,
    revenueYoyPct: 24,
    operatingProfitYoyPct: 40,
    debtToEquity: 0.4,
    turnover: 8_000_000,
  });
  const mid = makeMockRow({
    symbol: 'MIDCO',
    ltp: 500,
    pe: 28,
    pb: 3.1,
    roePct: 12,
    epsYoyPct: 10,
    epsQoqPct: 3,
    debtToEquity: 0.9,
    turnover: 25_000_000,
  });
  const extended = makeMockRow({
    symbol: 'CHASE',
    ltp: 900,
    pe: 52,
    pb: 6.5,
    roePct: 9,
    epsYoyPct: 4,
    epsQoqPct: -2,
    debtToEquity: 1.6,
    turnover: 90_000_000,
  });

  const resp = scoreEarlyCompounderUniverse({
    rows: [early, mid, extended],
    benchmarkFdRatePct: 6.5,
    sessionMode: 'EOD',
    asOfDate: '2026-12-22',
    priceStatsBySymbol: new Map([
      ['ALPHA', { ret60dPct: 2.0, ret120dPct: 5.0, rangeContractionRatio: 0.65 }],
      ['MIDCO', { ret60dPct: 15.0, ret120dPct: 22.0, rangeContractionRatio: 1.0 }],
      ['CHASE', { ret60dPct: 62.0, ret120dPct: 95.0, rangeContractionRatio: 1.4 }],
    ]),
    kbMap: new Map(),
    brokerGuardBySymbol: new Map([
      ['ALPHA', makeGuard('ALPHA', { divergenceLabel: 'Smart Accumulation', washRiskLevel: 'Low' })],
      ['MIDCO', makeGuard('MIDCO', { divergenceLabel: 'Mixed Flow', washRiskLevel: 'Elevated' })],
      ['CHASE', makeGuard('CHASE', { divergenceLabel: 'Herd Chasing', washRiskLevel: 'High', totalCircularPct: 35 })],
    ]),
    validationSummary: {
      status: 'empty',
      totalSnapshots: 0,
      distinctDates: 0,
      earliestDate: null,
      latestDate: null,
      buckets: [],
      note: 'empty',
    },
  });

  assert.equal(resp.candidates[0].symbol, 'ALPHA');
  assert.equal(resp.candidates[0].stage, 'Pre-Rerating Setup');
  assert.equal(resp.candidates[0].peerBasis, 'sector');
  assert.equal(resp.candidates[2].symbol, 'CHASE');
  assert.equal(resp.candidates[2].stage, 'Extended / Wait');
  assert.ok(resp.candidates[0].score > resp.candidates[2].score + 30);
});

test('mergeLivePriceRow overlays today forming bar without mutating EOD history', () => {
  const hist: PriceRow[] = [
    {
      date: '2026-12-24',
      symbol: 'NABIL',
      name: 'Nabil Bank',
      conf: null,
      open: 540,
      high: 548,
      low: 538,
      close: 545,
      ltp: 545,
      close_ltp: 0,
      close_ltp_pct: 0,
      vwap: 544,
      volume: 10000,
      prev_close: 540,
      turnover: 5_440_000,
      trans: 100,
      diff: 5,
      price_range: 10,
      diff_pct: 0.9,
      range_pct: 1.8,
      vwap_pct: 0.2,
      d120: 520,
      d180: 510,
      w52_high: 600,
      w52_low: 480,
    },
  ];
  const { rows, applied } = mergeLivePriceRow(hist, {
    date: '2026-12-25',
    symbol: 'NABIL',
    open: 546,
    high: 558,
    low: 545,
    ltp: 556,
    volume: 4200,
    turnover: 2_320_000,
  });
  assert.equal(applied, true);
  assert.equal(rows.length, 2);
  assert.equal(hist.length, 1); // original untouched
  assert.equal(rows[1].date, '2026-12-25');
  assert.equal(rows[1].close, 556);
});

test('applyLiveLtpToGuard re-marks unrealized PnL% to live LTP cleanly', () => {
  const base = makeGuard('NABIL', {
    ltp: 400,
    top5BuyerAvgCost: 400,
    top5UnrealizedPnlPct: 0,
    supportToLtpTop5AvgCost: 390,
    supportToLtpTop5PnlPct: 2.56,
    costZoneLabel: 'Near Cost Basis',
  });
  const live = applyLiveLtpToGuard(base, 420, { sessionMode: 'LIVE', liveTradingDate: '2026-12-25' });
  assert.equal(live.isLiveLtp, true);
  assert.equal(live.top5UnrealizedPnlPct, 5);
  assert.equal(live.supportToLtpTop5PnlPct, 7.69);
  assert.equal(live.costZoneLabel, 'Profit Cushion');
  assert.equal(base.ltp, 400); // cached EOD base untouched
});
