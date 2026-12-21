import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_AGENT_MODEL,
  AiAgentError,
  InvestingAgentsService,
  mapGeminiError,
} from '../server/ai/investingAgentsService.ts';
import type { MasterScreenerResponse, MasterScreenerRow } from '../src/types/fundamental.ts';
import type { PriceRow } from '../src/types/market.ts';

function makeRow(symbol: string, overrides: Partial<MasterScreenerRow> = {}): MasterScreenerRow {
  return {
    symbol,
    companyName: `${symbol} Ltd.`,
    sector: 'Commercial Banks',
    sectorGroup: 'Banking',
    ltp: 720,
    changePct: 2.1,
    hasFundamentalData: true,
    hasAnnualReport: true,
    annualPeriodLabel: '2081/82',
    masterScore: 78,
    technical: {
      technicalScore: 74,
      trendState: 'Strong Uptrend',
      rsi14: 61,
      ema20: 695,
      aboveEma20: true,
      vsD120Pct: 8.5,
      vsD180Pct: 10.2,
      goldenCross: true,
      vwapPct: 1.1,
      gap52hPct: -4.2,
      pos52wPct: 82,
      breakout20d: true,
      return5dPct: 4.1,
      return20dPct: 7.9,
      signals: ['20D Breakout'],
    },
    liquidity: {
      playerInterestScore: 80,
      latestTurnoverCr: 12.5,
      avgTurnover20Cr: 8.2,
      turnoverSpikeMult: 1.52,
      latestVolume: 180000,
      avgVolume20: 120000,
      volumeSpikeMult: 1.5,
      avgTicketNpr: 45000,
      playerTier: 'Institutional / HNI Flow',
      upDownVolRatio: 1.4,
      accumulationFlag: true,
      turnoverRank: 3,
    },
    tenX: {
      tenXScore: 55,
      tier: 'Steady Compounder',
      marketCapCr: 8500,
      bull5yPrice: 1400,
      bull5yMultiple: 1.9,
      bull5yCagrPct: 14,
      catalysts: [],
    },
    valuation: {
      compositeFairValue: 860,
      marginOfSafetyPct: 16.3,
      pricingVerdict: 'Undervalued / Attractive',
      inBuyZone: true,
      buyZonePrice: 730,
      pe: 14.5,
      pb: 2.1,
      peg: 0.9,
      earningsYieldPct: 6.9,
      fdSpreadPct: 0.9,
      valuationHealthScore: 81,
      healthBand: 'Fortress Value',
      safetyScore: 84,
      growthScore: 68,
    },
    fundamentals: {
      overallScore: 82,
      qualityScore: 85,
      passedInvestorCount: 7,
      verdict: 'STRONG BUY',
      roePct: 15.8,
      netMarginPct: 24.5,
      reserveToCapitalRatio: 1.4,
      reservesCr: 1500,
      nplPct: 0.65,
      debtToEquity: null,
      carPct: 13.8,
      creditRatingLabel: 'A',
      regulatoryStanding: 'Clean',
      lockInOverhangFlag: false,
    },
    dividends: {
      latestDpsRs: 18,
      latestBonusPct: 10,
      latestCashPct: 8,
      dividendYieldPct: 4.5,
      avgDps3yRs: 16,
      payoutRatioPct: 55,
      latestFiscalYear: '2081/82',
      latestBookClosureDate: null,
      recordsCount: 5,
    },
    earnings: {
      eps: 49.6,
      bvps: 342,
      epsYoyPct: 12.4,
      epsCagr3yPct: 11.2,
      revenueGrowthPct: 9.8,
      netProfitYoyPct: 13.1,
      epsVsQ4Avg3yPct: 8,
      operatingProfitVsQ4Avg3yPct: 7,
      netProfitVsQ4Avg3yPct: 9,
      revenueVsQ4Avg3yPct: 6,
      q4AvgEps3y: 44,
      q4AvgOperatingProfitCr3y: 500,
      q4AvgNetProfitCr3y: 380,
      q4AvgRevenueCr3y: 1200,
      q4AvgYearsCount: 3,
      earningsMomentumScore: 76,
    },
    gems: {
      hiddenGemScore: 72,
      convictionTier: 'Tier 1 Gem',
      archetypes: [],
      whyGem: ['Strong reserves & low NPL'],
    },
    comingQuarterOutlook: {
      quarterLabel: 'Q2',
      direction: 'Bullish',
      summary: 'Steady loan growth',
    } as unknown as MasterScreenerRow['comingQuarterOutlook'],
    mutualFund: {
      symbol,
      latestMonthKey: '2082-07',
      latestMonthLabel: 'Kartik 2082',
      fundsHoldingCount: 47,
      totalSchemesInMonth: 61,
      totalShares: 3100000,
      totalValueCr: 229.45,
      holdingRank: 3,
      holdRankByCount: 3,
      holdRankByValue: 1,
      holdRankByQty: 4,
      isTopHolding: true,
      isTopHoldingByValue: true,
      isTopHoldingByQty: false,
      topHoldingLabel: 'MF #1 Value',
      valueTopLabel: 'MF #1 Value',
      qtyTopLabel: null,
      countTopLabel: null,
      netFlowShares: 42000,
      netFlowValueCr: 3.1,
      flowDirection: 'Strong Accumulation',
      monthFavScore: 78,
      isMonthFav: true,
      isTop1Bought: true,
      isTop1Sold: false,
      monthFavLabel: 'MF Month Fav',
      avgCostPrice: null,
      costPriceSource: 'unavailable',
      unrealizedPnlPct: null,
      brokerVwap: 713.3,
      brokerAvgNas: 28.4,
      brokerNetTop5FlowCr: 5.2,
      confluenceLabel: 'MF + Broker Align',
      confluenceScore: 64,
      topHolderSchemes: [
        {
          schemeSymbol: 'SIGS2',
          schemeName: 'Siddhartha Investment Growth Scheme 2',
          shares: 180000,
          valueCr: 12.9,
          avgCostPrice: null,
        },
      ],
    },
    actionTags: ['MF #1 Value', '20D Breakout'],
    ...overrides,
  };
}

function createService() {
  const rows = [
    makeRow('EBL'),
    makeRow('RISK', {
      sector: 'Hydropower',
      ltp: 410,
      valuation: {
        ...makeRow('EBL').valuation,
        pe: 120,
        marginOfSafetyPct: -35,
        pricingVerdict: 'Richly Priced',
      },
      fundamentals: {
        ...makeRow('EBL').fundamentals,
        lockInOverhangFlag: true,
        regulatoryStanding: 'Alert',
        qualityScore: 30,
      },
    }),
  ];

  const screener: MasterScreenerResponse = {
    generatedAt: '2026-12-18T00:00:00.000Z',
    marketDate: '2026-12-18',
    annualWeightPct: 70,
    benchmarkFdRatePct: 6,
    totalSymbols: rows.length,
    presetCounts: {} as MasterScreenerResponse['presetCounts'],
    sectors: ['Commercial Banks', 'Hydropower'],
    sectorGroups: ['Banking', 'Hydropower'],
    rows,
  };

  const bars: PriceRow[] = Array.from({ length: 25 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    symbol: 'EBL',
    name: 'Everest Bank',
    conf: 50,
    open: 680 + i,
    high: 690 + i,
    low: 675 + i,
    close: 685 + i,
    ltp: 685 + i,
    close_ltp: 0,
    close_ltp_pct: 0,
    vwap: 684 + i,
    volume: 100000 + i * 2000,
    prev_close: 684 + i,
    turnover: (685 + i) * (100000 + i * 2000),
    trans: 500,
    diff: 1,
    price_range: 15,
    diff_pct: 0.2,
    range_pct: 2.1,
    vwap_pct: 0.1,
    d120: 650,
    d180: 640,
    w52_high: 750,
  })) as PriceRow[];

  const mockDb = {
    get: () => ({ sessions: 12, min_date: '2026-12-07', max_date: '2026-12-18' }),
    query: (sql: string) => {
      if (sql.includes('SELECT DISTINCT trading_date')) {
        return [{ trading_date: '2026-12-18' }];
      }
      if (sql.includes('GROUP BY symbol')) {
        return [
          {
            symbol: 'EBL',
            sessions: 10,
            avg_nas: 28.4,
            avg_bsi: 0.61,
            avg_drs: 18.2,
            avg_uas: 11.0,
            total_top5_flow: 52000000,
            total_value: 350000000,
            total_qty: 490677,
            avg_top5_buy_pct: 52.3,
            avg_top5_sell_pct: 38.4,
            self_match_value: 1200000,
            large_block_pct: 24.5,
            latest_date: '2026-12-18',
          },
        ];
      }
      return [
        {
          trading_date: '2026-12-18',
          ltp: 720,
          change_pct: 2.1,
          total_qty: 50000,
          total_value: 36000000,
          nas: 29,
          drs: 17,
          bsi: 0.62,
          net_top5_flow_value: 8000000,
          top5_buyer_pct: 54,
          top5_seller_pct: 39,
        },
      ];
    },
  };

  const mockStore = {
    getDates: () => ['2026-12-17', '2026-12-18'],
    getSymbolHistory: () => bars,
  };

  const mockMf = {
    buildMutualFundAnalytics: () => ({
      targetMonthLabel: 'Kartik 2082',
      hasHistoricalComparison: false,
      brokerWindow: { startDate: '2026-12-07', endDate: '2026-12-18', sessionsCount: 10 },
      summary: {
        schemesTracked: 61,
        uniqueScriptsHeld: 283,
        totalEquityValueCr: 6851.04,
        confluenceAlignedCount: 96,
        top1Bought: null,
        top1Sold: null,
      },
      topHoldings: [
        {
          stockSymbol: 'EBL',
          sector: 'Commercial Banks',
          totalValueCr: 229.45,
          fundsHoldingCount: 47,
          totalShares: 3100000,
          confluenceLabel: 'MF + Broker Align',
          brokerVwap: 713.3,
          brokerNetTop5FlowCr: 5.2,
        },
      ],
      sectorBreakdown: [
        {
          sector: 'Commercial Banks',
          equityValueCr: 1693.4,
          portfolioWeightPct: 24.7,
          scriptsCount: 19,
          brokerNetTop5FlowCr: 13.95,
        },
      ],
    }),
    getStockMutualFundDetail: () => ({
      signal: rows[0].mutualFund,
    }),
  };

  return new InvestingAgentsService({
    db: mockDb as never,
    store: mockStore as never,
    mutualFundService: mockMf as never,
    getMasterScreener: () => screener,
  });
}

test('getStatus reports unconfigured honestly when GEMINI_API_KEY is missing', () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const svc = createService();
    const status = svc.getStatus();
    assert.equal(status.configured, false);
    assert.equal(status.model, AI_AGENT_MODEL);
    assert.equal(status.dataCoverage.mutualFundSchemes, 61);
    assert.equal(status.dataCoverage.floorSheetSessions, 12);
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test('runTurn rejects with 503 when GEMINI_API_KEY is absent', async () => {
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const svc = createService();
    await assert.rejects(
      () => svc.runTurn({ persona: 'trader', message: 'Analyze EBL' }),
      (err: unknown) => err instanceof AiAgentError && err.statusCode === 503
    );
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test('live agent tools return grounded screener, MF, floor sheet, and OHLCV data', () => {
  const svc = createService();

  const snap = svc.executeTool('get_stock_360_snapshot', { symbol: 'ebl' });
  const snapData = snap.result as {
    screenerSnapshot: { symbol: string; mutualFund: { rankByValue: number; totalValueCr: number } };
    floorSheet10Session: { avgNas: number; totalTop5NetFlowCr: number };
  };
  assert.equal(snapData.screenerSnapshot.symbol, 'EBL');
  assert.equal(snapData.screenerSnapshot.mutualFund.rankByValue, 1);
  assert.equal(snapData.floorSheet10Session.avgNas, 28.4);
  assert.equal(snapData.floorSheet10Session.totalTop5NetFlowCr, 5.2);

  const screen = svc.executeTool('screen_market_candidates', { mode: 'value_gems', limit: 5 });
  const screenData = screen.result as { candidates: Array<{ symbol: string }> };
  assert.equal(screenData.candidates[0].symbol, 'EBL');
  assert.ok(!screenData.candidates.some((c) => c.symbol === 'RISK'));

  const riskScreen = svc.executeTool('screen_market_candidates', { mode: 'high_risk_avoid' });
  const riskData = riskScreen.result as { candidates: Array<{ symbol: string }> };
  assert.equal(riskData.candidates[0].symbol, 'RISK');

  const mf = svc.executeTool('get_mutual_fund_and_broker_overview', {});
  const mfData = mf.result as { schemesTracked: number; totalEquityValueCr: number };
  assert.equal(mfData.schemesTracked, 61);
  assert.equal(mfData.totalEquityValueCr, 6851.04);

  const trend = svc.executeTool('get_price_trend_metrics', { symbol: 'EBL' });
  const trendData = trend.result as { latestClose: number; sma20: number; rsi14: number };
  assert.equal(trendData.latestClose, 709);
  assert.ok(trendData.sma20 > 690);
  assert.equal(trendData.rsi14, 100);
});

test('mapGeminiError maps quota/auth/bad-request statuses cleanly', () => {
  assert.equal(mapGeminiError({ status: 429, message: 'Quota exceeded' }).statusCode, 429);
  assert.equal(mapGeminiError({ status: 403, message: 'API key invalid' }).statusCode, 403);
  assert.equal(mapGeminiError({ status: 400, message: 'Bad schema' }).statusCode, 400);
});
