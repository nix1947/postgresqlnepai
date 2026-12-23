import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNepseNetRrAfterCosts,
  computeUnifiedDecisionVerdict,
  evaluateIntradaySpikeGuard,
  loadUnifiedDecisionDataBundle,
} from '../server/tradeDesk/unifiedDecisionVerdict.ts';
import type { SmartBrokerSymbolGuard } from '../src/types/smartBrokerGuard.ts';
import type { MarketPulseResponse } from '../src/types/marketPulse.ts';

function baseInput() {
  return {
    symbol: 'NABIL',
    tradingDate: '2026-12-23',
    isLiveActive: true,
    confluenceScore: 76,
    changePct: 2.1,
    rvolN: 1.65,
    aboveEma20: true,
    emaAligned: true,
    rsi14: 58,
    entry: 500,
    stopLoss: 475,
    target1: 560,
    suggestedShares: 200,
    nearestResistance: 580,
    fundamentalHasData: true,
    fundamentalVerdict: 'Buy (Undervalued)',
    marginOfSafetyPct: 18,
    roePct: 16.5,
    regulatoryStanding: 'Clean',
    lockInOverhangFlag: false,
    phase5PositiveCount: 1,
    phase5NegativeCount: 0,
  };
}

function makeGuard(overrides: Partial<SmartBrokerSymbolGuard>): SmartBrokerSymbolGuard {
  return {
    symbol: 'NABIL',
    asOfDate: '2026-12-22',
    latestPriceDate: '2026-12-22',
    ltp: 500,
    sessionsAnalyzed: 10,
    scoringMode: 'multi_session_realized',
    totalTurnoverCr: 12.5,
    totalContracts: 420,
    activeBuyBrokers: 30,
    activeSellBrokers: 28,
    selfCrossPct: 1.2,
    pairPingPongPct: 0.8,
    triadCyclePct: 0.5,
    totalCircularPct: 2.5,
    washRiskLevel: 'Low',
    washRiskFlag: false,
    rings: [],
    top5BuyerAvgCost: 492,
    top5UnrealizedPnlPct: 1.6,
    smartAlphaAvgCost: 490,
    smartAlphaUnrealizedPnlPct: 2.0,
    costZoneLabel: 'Profit Cushion',
    supportLowDate: '2026-12-01',
    supportLowPrice: 470,
    supportToLtpFromDate: '2026-12-01',
    supportToLtpSessions: 15,
    supportToLtpBasis: 'exact_swing_low',
    supportToLtpTop5AvgCost: 486,
    supportToLtpTop5PnlPct: 2.8,
    supportToLtpSmartAvgCost: 485,
    supportToLtpSmartPnlPct: 3.1,
    supportToLtpAllAvgCost: 489,
    supportToLtpAllPnlPct: 2.2,
    smartNetValueCr: 1.85,
    neutralNetValueCr: -0.4,
    herdNetValueCr: -1.45,
    smartBuySharePct: 72,
    divergenceLabel: 'Smart Accumulation',
    topAccumulators: [],
    topDistributors: [],
    notes: [],
    ...overrides,
  };
}

test('computeNepseNetRrAfterCosts deducts broker slab, SEBON fee, DP Rs 25x2, and CGT', () => {
  const rr = computeNepseNetRrAfterCosts({
    entry: 500,
    stopLoss: 475,
    target1: 560,
    shares: 200,
    cgtRate: 0.075,
  });
  // Gross R:R is 60 / 25 = 2.40x; net R:R after fees + 7.5% CGT MUST be noticeably lower
  assert.ok(rr.netRrAfterCosts !== null);
  assert.ok(rr.netRrAfterCosts! > 1.7 && rr.netRrAfterCosts! < 2.25, `unexpected net R:R ${rr.netRrAfterCosts}`);
  assert.ok(rr.netRewardPct !== null && rr.netRewardPct < 12);
  assert.ok(rr.netRiskPct !== null && rr.netRiskPct > 5);
  assert.equal(rr.cgtRatePct, 7.5);
});

test('computeNepseNetRrAfterCosts returns null for invalid target or stop', () => {
  const bad = computeNepseNetRrAfterCosts({ entry: 500, stopLoss: 510, target1: 560, shares: 100 });
  assert.equal(bad.netRrAfterCosts, null);
  const bad2 = computeNepseNetRrAfterCosts({ entry: 500, stopLoss: 480, target1: 495, shares: 100 });
  assert.equal(bad2.netRrAfterCosts, null);
});

test('Full 5/5 bullish alignment returns strong BUY without trap downgrade', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    smartBrokerGuard: makeGuard({ divergenceLabel: 'Smart Accumulation', washRiskLevel: 'Low' }),
    mutualFund: {
      schemeCount: 14,
      totalShares: 350000,
      latestMonthKey: '2082-08',
      latestMonthLabel: 'Mangsir 2082/83',
      prevMonthKey: '2082-07',
      momSharesDeltaPct: 8.4,
      momSchemesDelta: 2,
    },
    margin: {
      isEligible: true,
      latestDate: '2026-12-22',
      prevDate: '2026-12-19',
      latestQuantity: 50000,
      latestAmountCr: 2.5,
      avgMarginPrice: 495,
      qtyChangePct: 4.2,
    },
    events: [],
  });
  assert.equal(v.action, 'BUY');
  assert.equal(v.trapDowngraded, false);
  assert.equal(v.dataVotesCount, 5);
  assert.equal(v.bullVotes, 5);
  assert.equal(v.convictionScore, 100);
});

test('Smart Distribution trap automatically downgrades BUY to WAIT with clear reason', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    smartBrokerGuard: makeGuard({
      divergenceLabel: 'Smart Distribution',
      smartNetValueCr: -2.4,
      herdNetValueCr: 2.1,
    }),
  });
  assert.equal(v.rawAction, 'BUY');
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /distributing/i);
});

test('High circular wash risk downgrades BUY to WAIT', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    smartBrokerGuard: makeGuard({
      washRiskLevel: 'High',
      washRiskFlag: true,
      totalCircularPct: 24.5,
      divergenceLabel: 'Mixed Flow',
    }),
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /wash/i);
});

test('Imminent lock-in unlock (<=30d) downgrades BUY to WAIT with countdown warning', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    events: [
      {
        kind: 'LOCK_IN',
        label: 'Lock-in in 14d',
        date: '2027-01-06',
        daysUntil: 14,
        severity: 'danger',
        detail: 'Promoter unlock on 2027-01-06 (20% supply)',
      },
    ],
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /Lock-in in 14d/);
});

test('Margin crowding surge near resistance marks institutional vote BEAR', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    entry: 570,
    nearestResistance: 580,
    margin: {
      isEligible: true,
      latestDate: '2026-12-22',
      prevDate: '2026-12-18',
      latestQuantity: 120000,
      latestAmountCr: 6.8,
      avgMarginPrice: 545,
      qtyChangePct: 38,
    },
  });
  const inst = v.votes.find((x) => x.id === 'institutional');
  assert.equal(inst?.status, 'BEAR');
  assert.match(inst?.summary ?? '', /Margin \+38% near resistance/);
});

test('Thin NEPSE net R:R (<1.2x after fees & CGT) downgrades BUY to WAIT', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    entry: 500,
    stopLoss: 470, // ~34 risk after fees
    target1: 530, // ~23 reward after fees + CGT -> R:R < 1.0
    suggestedShares: 100,
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /Net R:R/i);
});

test('Missing floorsheet, fundamentals, MF, and margin report NO_DATA honestly', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    fundamentalHasData: false,
    marginOfSafetyPct: null,
    roePct: null,
    smartBrokerGuard: null,
    mutualFund: null,
    margin: null,
    events: [],
  });
  assert.equal(v.dataVotesCount, 2); // Technical + Risk & Events only
  assert.equal(v.votes.find((x) => x.id === 'smart_broker')?.status, 'NO_DATA');
  assert.equal(v.votes.find((x) => x.id === 'valuation')?.status, 'NO_DATA');
  assert.equal(v.votes.find((x) => x.id === 'institutional')?.status, 'NO_DATA');
});

test('loadUnifiedDecisionDataBundle reads real SQLite MF & margin tables cleanly', () => {
  const bundle = loadUnifiedDecisionDataBundle('data', '2026-12-23');
  assert.ok(bundle.mfBySymbol.size > 0, 'should load populated mutual_fund_monthly_holdings');
  assert.ok(bundle.marginBySymbol.size > 0, 'should load populated margin_eligible_securities/snapshots');
});

function makePulse(overrides: Partial<MarketPulseResponse> = {}): MarketPulseResponse {
  return {
    generatedAt: '2026-12-23T06:00:00Z',
    tradingDate: '2026-12-23',
    activeSessionMode: 'LIVE',
    requestedSessionMode: 'AUTO',
    isMarketOpenNow: true,
    sessionElapsedPct: 50,
    volumeProjectionFactor: 2,
    historySessions: 30,
    trafficLight: 'RISK_ON',
    trafficLightLabel: 'Risk On',
    recommendedDeployPctRange: '70–90%',
    recommendedCashPctRange: '10–30%',
    actionHeadline: 'Press breakouts in leading sectors',
    score: 78,
    index: {
      value: 2680,
      changePct: 1.4,
      marketAvgChangePct: 1.2,
      return5dPct: 3.1,
      return20dPct: 6.4,
      aboveEma20Pct: 72,
      aboveEma50Pct: 66,
    },
    breadth: {
      totalStocks: 300,
      advancers: 215,
      decliners: 75,
      unchanged: 10,
      breadthPct: 71.7,
      adRatio: 2.87,
      new20dHighs: 34,
      new20dLows: 4,
    },
    liquidity: {
      turnoverCr: 450,
      projectedTurnoverCr: 900,
      avg20dTurnoverCr: 620,
      turnoverRatioVs20d: 1.45,
      label: 'Expanding',
    },
    macro: {
      status: 'SUPPORTIVE',
      cdRatioPct: 72.1,
      interbankRatePct: 2.75,
      asOfDate: '2026-12-23',
      source: 'NRB',
      summary: 'Flush liquidity',
    },
    turnSignals: {
      distributionDays25d: 1,
      distributionAlertLevel: 'NONE',
      ftdDetected: true,
      ftdDate: '2026-12-21',
      ftdNote: 'FTD confirmed',
      topWarning: null,
    },
    hotSectors: [],
    sectors: [
      {
        sector: 'Commercial Banks',
        stockCount: 20,
        advancers: 16,
        decliners: 3,
        unchanged: 1,
        breadthPct: 80,
        avgChangePct: 1.8,
        turnoverCr: 220,
        turnoverSharePct: 32,
        avg20dTurnoverSharePct: 24,
        turnoverSurgeRatio: 1.33,
        rs5dPct: 2.4,
        rs20dPct: 4.5,
        quadrant: 'Leading',
        isHotSector: true,
      },
      {
        sector: 'Hydropower',
        stockCount: 90,
        advancers: 22,
        decliners: 64,
        unchanged: 4,
        breadthPct: 24.4,
        avgChangePct: -1.1,
        turnoverCr: 110,
        turnoverSharePct: 18,
        avg20dTurnoverSharePct: 26,
        turnoverSurgeRatio: 0.69,
        rs5dPct: -3.2,
        rs20dPct: -5.4,
        quadrant: 'Lagging',
        isHotSector: false,
      },
    ],
    caveat: null,
    ...overrides,
  };
}

test('RISK_ON + Leading sector gives 6th vote BULL and full 1.0x sizing multiplier', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    sector: 'Commercial Banks',
    ltp: 500,
    dayHigh: 503,
    dayLow: 491,
    vwap: 497,
    turnoverCr: 6.5,
    marketPulse: makePulse(),
    smartBrokerGuard: makeGuard({ divergenceLabel: 'Smart Accumulation', washRiskLevel: 'Low' }),
  });
  assert.equal(v.action, 'BUY');
  assert.equal(v.trapDowngraded, false);
  assert.equal(v.totalVotes, 6);
  assert.equal(v.marketSizeMultiplier, 1.0);
  assert.equal(v.spikeRisk?.level, 'NONE');
  assert.equal(v.votes.find((x) => x.id === 'market_sector')?.status, 'BULL');
});

test('DEFENSIVE market tape automatically downgrades BUY to WAIT with 0.25x size cap', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    sector: 'Commercial Banks',
    marketPulse: makePulse({
      trafficLight: 'DEFENSIVE',
      recommendedDeployPctRange: '0–15%',
    }),
  });
  assert.equal(v.rawAction, 'BUY');
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.equal(v.marketSizeMultiplier, 0.25);
  assert.match(v.trapReason ?? '', /DEFENSIVE/i);
});

test('Distribution alert HIGH downgrades BUY to WAIT even if traffic light is SELECTIVE', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    sector: 'Commercial Banks',
    marketPulse: makePulse({
      trafficLight: 'SELECTIVE',
      turnSignals: {
        distributionDays25d: 5,
        distributionAlertLevel: 'HIGH',
        ftdDetected: false,
        ftdDate: null,
        ftdNote: null,
        topWarning: '5 distribution days',
      },
    }),
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /Distribution alert HIGH/i);
});

test('Lagging sector in CHOP market downgrades BUY to WAIT', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    sector: 'Hydropower',
    marketPulse: makePulse({
      trafficLight: 'CHOP',
      recommendedDeployPctRange: '15–30%',
    }),
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.match(v.trapReason ?? '', /Lagging/i);
});

test('evaluateIntradaySpikeGuard catches fake spikes, upper-wick rejection, and VWAP fade', () => {
  const thinSpike = evaluateIntradaySpikeGuard({
    changePct: 5.4,
    rvolN: 0.62,
    rsi14: 66,
    ltp: 525,
    dayHigh: 527,
    dayLow: 498,
    vwap: 515,
    turnoverCr: 1.4,
  });
  assert.equal(thinSpike.level, 'HIGH');
  assert.match(thinSpike.summary, /Thin-vol spike/i);

  const wickFade = evaluateIntradaySpikeGuard({
    changePct: 2.6,
    rvolN: 1.3,
    rsi14: 62,
    ltp: 505,
    dayHigh: 525,
    dayLow: 495,
    vwap: 514,
    turnoverCr: 2.2,
  });
  assert.equal(wickFade.level, 'HIGH');
  assert.match(wickFade.summary, /Upper-wick/i);
  assert.match(wickFade.summary, /Below VWAP/i);

  const thinTurn = evaluateIntradaySpikeGuard({
    changePct: 3.4,
    rvolN: 1.1,
    rsi14: 58,
    ltp: 310,
    dayHigh: 311,
    dayLow: 300,
    vwap: 306,
    turnoverCr: 0.18,
  });
  assert.equal(thinTurn.level, 'CAUTION');
  assert.match(thinTurn.summary, /Thin turnover/i);

  const clean = evaluateIntradaySpikeGuard({
    changePct: 2.2,
    rvolN: 1.75,
    rsi14: 58,
    ltp: 510,
    dayHigh: 512,
    dayLow: 498,
    vwap: 505,
    turnoverCr: 5.0,
  });
  assert.equal(clean.level, 'NONE');
});

test('HIGH fake-spike risk automatically downgrades BUY to WAIT', () => {
  const v = computeUnifiedDecisionVerdict({
    ...baseInput(),
    sector: 'Commercial Banks',
    changePct: 5.8,
    rvolN: 0.58,
    ltp: 500,
    dayHigh: 502,
    dayLow: 472,
    vwap: 490,
    turnoverCr: 1.1,
    marketPulse: makePulse(),
  });
  assert.equal(v.rawAction, 'BUY');
  assert.equal(v.action, 'WAIT');
  assert.equal(v.trapDowngraded, true);
  assert.equal(v.spikeRisk?.level, 'HIGH');
  assert.match(v.trapReason ?? '', /Fake-spike/i);
});
