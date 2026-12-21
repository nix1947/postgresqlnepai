import test from 'node:test';
import assert from 'node:assert/strict';
import type { MasterScreenerResponse, MasterScreenerRow } from '../src/types/fundamental';
import {
  buildEarlyFinderReport,
  computeSectorMedians,
  evaluateStockEarlyFinding,
  type FloorSheetSymbolStats,
} from '../server/ai/earlyFinderEngine';

function makeRow(overrides: {
  symbol: string;
  sector?: string;
  ltp?: number;
  eps?: number | null;
  bvps?: number | null;
  pe?: number | null;
  pb?: number | null;
  roePct?: number | null;
  epsYoyPct?: number | null;
  reserveToCapitalRatio?: number | null;
  accumulatedLossFlag?: boolean;
  hasFundamentalData?: boolean;
  hasAnnualReport?: boolean;
  lockInOverhangFlag?: boolean;
  regulatoryStanding?: 'Clean' | 'Positive' | 'Watch' | 'Alert' | 'Unknown';
  avgTurnover20Cr?: number;
  return20dPct?: number | null;
  pos52wPct?: number | null;
  marginOfSafetyPct?: number | null;
  inBuyZone?: boolean;
  fdSpreadPct?: number | null;
  latestBonusPct?: number | null;
  latestCashPct?: number | null;
  cashYieldPct?: number | null;
  dividendYieldPct?: number | null;
  mfValueCr?: number | null;
  mfRankByValue?: number | null;
  mfConfluence?:
    | 'Strong Bullish'
    | 'MF + Broker Align'
    | 'Divergence (Broker Selling)'
    | 'Broker Accumulating'
    | 'Neutral'
    | 'No Floor Sheet';
}): MasterScreenerRow {
  const ltp = overrides.ltp ?? 400;
  return {
    symbol: overrides.symbol,
    companyName: `${overrides.symbol} Ltd`,
    sector: overrides.sector ?? 'Commercial Banks',
    sectorGroup: 'Banking',
    ltp,
    changePct: 0.4,
    hasFundamentalData: overrides.hasFundamentalData ?? true,
    hasAnnualReport: overrides.hasAnnualReport ?? true,
    annualPeriodLabel: '2081/82',
    masterScore: 65,
    technical: {
      technicalScore: 60,
      trendState: 'Base / Accumulation',
      rsi14: 52,
      ema20: ltp,
      aboveEma20: true,
      vsD120Pct: 1,
      vsD180Pct: 2,
      goldenCross: false,
      vwapPct: 0,
      gap52hPct: -12,
      pos52wPct: overrides.pos52wPct ?? 42,
      breakout20d: false,
      return5dPct: 1,
      return20dPct: overrides.return20dPct ?? 2.5,
      signals: [],
    },
    liquidity: {
      playerInterestScore: 65,
      latestTurnoverCr: 2.5,
      avgTurnover20Cr: overrides.avgTurnover20Cr ?? 2.0,
      turnoverSpikeMult: 1.2,
      latestVolume: 50000,
      avgVolume20: 45000,
      volumeSpikeMult: 1.1,
      avgTicketNpr: 120000,
      playerTier: 'Active High Liquidity',
      upDownVolRatio: 1.25,
      accumulationFlag: true,
      turnoverRank: 15,
    },
    tenX: {
      tenXScore: 55,
      tier: 'Steady Compounder',
      marketCapCr: 2000,
      floatMarketCapCr: 1000,
      paidUpCapitalCr: 1000,
      roePct: overrides.roePct ?? 14,
      epsCagr3yPct: 15,
      netProfitCagr3yPct: 15,
      revenueGrowthPct: 10,
      reinvestmentScore: 60,
      sizeScore: 60,
      growthScore: 65,
      profitabilityScore: 65,
      moatScore: 60,
      catalystScore: 60,
      reasonTags: [],
    },
    earnings: {
      eps: overrides.eps !== undefined ? overrides.eps : 25,
      epsPrevious: 20,
      epsYoyPct: overrides.epsYoyPct !== undefined ? overrides.epsYoyPct : 25,
      epsCagr3yPct: 14,
      bvps: overrides.bvps !== undefined ? overrides.bvps : 180,
      netProfitCr: 250,
      netProfitYoyPct: 22,
      netProfitCagr3yPct: 15,
      revenueCr: 800,
      revenueGrowthPct: 12,
      earningsMomentumScore: 70,
      earningsGrade: 'A',
      earningsSource: 'Annual',
    },
    comingQuarterOutlook: {
      direction: 'Blow Up',
      confidence: 70,
      score: 75,
      headline: 'Strong momentum',
      drivers: [],
      risks: [],
    },
    valuation: {
      pe: overrides.pe !== undefined ? overrides.pe : 12,
      pb: overrides.pb !== undefined ? overrides.pb : 1.5,
      peg: 0.8,
      ps: null,
      earningsYieldPct: 8.33,
      fdSpreadPct: overrides.fdSpreadPct ?? 2.33,
      grahamNumber: 320,
      peFairValue: 480,
      pbFairValue: 460,
      ddmFairValue: null,
      compositeFairValue: 470,
      marginOfSafetyPct: overrides.marginOfSafetyPct ?? 15,
      buyZonePrice: 420,
      inBuyZone: overrides.inBuyZone ?? true,
      pricingVerdict: 'Undervalued',
      safetyScore: 72,
      growthScore: 70,
      valuationHealthScore: 78,
    },
    fundamentals: {
      overallScore: 74,
      qualityScore: 76,
      verdict: 'Strong',
      passedInvestorCount: 4,
      roePct: overrides.roePct ?? 14,
      roaPct: 1.5,
      netMarginPct: 18,
      debtToEquity: null,
      nplPct: 2.1,
      carPct: 13.5,
      totalReservesCr: 700,
      reservesCr: 700,
      reserveToCapitalRatio: overrides.reserveToCapitalRatio ?? 0.9,
      accumulatedLossFlag: overrides.accumulatedLossFlag ?? false,
      regulatoryStanding: overrides.regulatoryStanding ?? 'Clean',
      lockInOverhangFlag: overrides.lockInOverhangFlag ?? false,
      sectorRank: 3,
      totalInSector: 20,
    } as unknown as MasterScreenerRow['fundamentals'],
    dividends: {
      latestDpsRs: 15,
      latestBonusPct: overrides.latestBonusPct ?? 10,
      latestCashPct: overrides.latestCashPct ?? 5,
      dividendYieldPct: overrides.dividendYieldPct ?? 3.75,
      cashYieldPct: overrides.cashYieldPct ?? 1.25,
      avgDps3yRs: 14,
      payoutRatioPct: 55,
      latestFiscalYear: '2081/82',
      yearsTracked: 5,
      consecutiveYears: 5,
    } as unknown as MasterScreenerRow['dividends'],
    gems: {
      hiddenGemScore: 72,
      convictionTier: 'High',
      archetypes: ['Undervalued Leader'],
      whyGem: ['Strong reserves and low P/E'],
    } as unknown as MasterScreenerRow['gems'],
    mutualFund:
      overrides.mfValueCr !== undefined && overrides.mfValueCr !== null
        ? ({
            latestMonthLabel: 'Kartik 2082/83',
            fundsHoldingCount: 22,
            totalSchemesInMonth: 61,
            totalShares: 500000,
            totalValueCr: overrides.mfValueCr,
            holdRankByValue: overrides.mfRankByValue ?? 5,
            holdRankByQty: 8,
            holdRankByCount: 10,
            monthFavScore: 80,
            monthFavLabel: 'Fav',
            isMonthFav: true,
            netFlowShares: 50000,
            netFlowValueCr: 2,
            flowDirection: 'Accumulating',
            avgCostPrice: null,
            costPriceSource: 'unavailable',
            brokerVwap: 398,
            brokerAvgNas: 28,
            brokerNetTop5FlowCr: 3.1,
            confluenceLabel: overrides.mfConfluence ?? 'MF + Broker Align',
            confluenceScore: 82,
          } as unknown as MasterScreenerRow['mutualFund'])
        : undefined,
    actionTags: [],
    catalysts: [],
    risks: [],
    scoreBreakdown: {
      fundamental: 75,
      valuation: 78,
      technical: 60,
      liquidity: 65,
      earnings: 70,
    },
  } as unknown as MasterScreenerRow;
}

test('computeSectorMedians ignores negative and extreme outlier multiples', () => {
  const rows = [
    makeRow({ symbol: 'BANK1', pe: 12, pb: 1.5, roePct: 14 }),
    makeRow({ symbol: 'BANK2', pe: 16, pb: 2.0, roePct: 16 }),
    makeRow({ symbol: 'BANK3', pe: 20, pb: 2.5, roePct: 18 }),
    makeRow({ symbol: 'BAD_NEG', pe: -5, pb: -1, roePct: -120 }),
    makeRow({ symbol: 'BAD_HIGH', pe: 400, pb: 60, roePct: 220 }),
  ];

  const med = computeSectorMedians(rows).get('Commercial Banks');
  assert.ok(med);
  assert.equal(med.medianPe, 16);
  assert.equal(med.medianPb, 2.0);
  assert.equal(med.medianRoePct, 16);
});

test('evaluateStockEarlyFinding flags accumulated losses, bonus-only dividend, wash trading, and negative EPS', () => {
  const distressed = makeRow({
    symbol: 'RISK',
    eps: -4.2,
    bvps: 65,
    pe: null,
    pb: 3.5,
    roePct: -6,
    epsYoyPct: -30,
    accumulatedLossFlag: true,
    reserveToCapitalRatio: -0.25,
    hasAnnualReport: false,
    avgTurnover20Cr: 0.12,
    latestBonusPct: 12,
    latestCashPct: 0,
    cashYieldPct: 0,
    marginOfSafetyPct: -40,
    inBuyZone: false,
    fdSpreadPct: -5,
    mfValueCr: 10,
    mfConfluence: 'Divergence (Broker Selling)',
  });
  const fs: FloorSheetSymbolStats = {
    symbol: 'RISK',
    sessions: 10,
    avgNas: -22,
    avgBsi: 0.7,
    avgDrs: 72,
    totalTop5NetFlowCr: -2.4,
    totalValueCr: 1.2,
    selfMatchPct: 14.5,
    brokerVwap: 220,
  };

  const res = evaluateStockEarlyFinding(
    distressed,
    {
      sector: 'Commercial Banks',
      sampleSize: 10,
      medianPe: 16,
      medianPb: 2.0,
      medianRoePct: 14,
      medianEps: 20,
      medianDividendYieldPct: 4,
    },
    fs
  );

  assert.equal(res.archetype, 'Avoid / Trap');
  assert.ok(res.dataAudit.confidenceScore < 60, `expected low confidence, got ${res.dataAudit.confidenceScore}`);
  assert.ok(res.dataAudit.warnings.some((w) => /accumulated loss/i.test(w)));
  assert.ok(res.dataAudit.warnings.some((w) => /Negative\/zero EPS/i.test(w)));
  assert.ok(res.dataAudit.warnings.some((w) => /100% bonus/i.test(w)));
  assert.ok(res.dataAudit.warnings.some((w) => /self-match/i.test(w)));
});

test('evaluateStockEarlyFinding identifies MF+Broker Early Base and buildEarlyFinderReport pushes Avoid / Trap to bottom', () => {
  const gem = makeRow({
    symbol: 'GEM1',
    pe: 11,
    pb: 1.4,
    roePct: 18,
    return20dPct: 3,
    pos52wPct: 40,
    mfValueCr: 45,
    mfRankByValue: 4,
    mfConfluence: 'Strong Bullish',
  });
  const trap = makeRow({
    symbol: 'TRAP',
    lockInOverhangFlag: true,
    regulatoryStanding: 'Alert',
    pe: 35,
    pb: 4,
    eps: 2,
    accumulatedLossFlag: true,
  });
  const screener: MasterScreenerResponse = {
    marketDate: '2026-12-18',
    benchmarkFdRatePct: 6,
    annualWeightPct: 70,
    equityOnly: true,
    rows: [trap, gem],
  } as unknown as MasterScreenerResponse;

  const fsMap = new Map<string, FloorSheetSymbolStats>([
    [
      'GEM1',
      {
        symbol: 'GEM1',
        sessions: 10,
        avgNas: 32,
        avgBsi: 1.45,
        avgDrs: 20,
        totalTop5NetFlowCr: 3.5,
        totalValueCr: 25,
        selfMatchPct: 1.2,
        brokerVwap: 396,
      },
    ],
  ]);

  const report = buildEarlyFinderReport(screener, fsMap, { limit: 10 });
  assert.equal(report.candidates[0]?.symbol, 'GEM1');
  assert.equal(report.candidates[0]?.archetype, 'MF+Broker Early Base');
  assert.equal(report.candidates[1]?.symbol, 'TRAP');
  assert.equal(report.candidates[1]?.archetype, 'Avoid / Trap');

  const onlyEarlyBase = buildEarlyFinderReport(screener, fsMap, {
    archetype: 'MF+Broker Early Base',
  });
  assert.equal(onlyEarlyBase.candidates.length, 1);
  assert.equal(onlyEarlyBase.candidates[0]?.symbol, 'GEM1');
});
