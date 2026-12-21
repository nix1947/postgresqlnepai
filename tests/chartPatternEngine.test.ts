import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeSymbolPatternsFromRows,
  buildExecutionGateForDetail,
  buildTradeDeskOverlayForSymbol,
  getSurpriseSetupResponse,
  pickSurpriseSuggestion,
  scanUniverseChartPatterns,
} from '../server/analyzer/chartPatternEngine.ts';
import { IntradayStore } from '../server/live/intradayStore.ts';
import { PaperTradingStore } from '../server/live/paperTradingStore.ts';
import { MarketStore } from '../server/marketStore.ts';
import type { PatternUniverseSuggestion } from '../src/types/chartPatterns.ts';
import type { PriceRow } from '../src/types/market.ts';
import type { TradeDeskRecommendation, TradeDeskResponse } from '../src/types/tradeDesk.ts';

function buildDailySeries(
  symbol: string,
  closes: number[],
  volumes?: number[],
  startDate = '2025-06-01'
): PriceRow[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  const rows: PriceRow[] = [];
  const dt = new Date(start);

  for (let i = 0; i < closes.length; i++) {
    // Skip NEPSE Fri/Sat weekend days so weekly & monthly aggregation behave realistically
    while (dt.getUTCDay() === 5 || dt.getUTCDay() === 6) {
      dt.setUTCDate(dt.getUTCDate() + 1);
    }
    const prevClose = i > 0 ? closes[i - 1] : closes[0];
    const close = closes[i];
    const open = i === 0 ? close * 0.995 : (prevClose + close) / 2;
    const high = Math.max(open, close) + Math.max(1.2, close * 0.01);
    const low = Math.min(open, close) - Math.max(1.2, close * 0.01);
    const volume = volumes?.[i] ?? 35_000;

    rows.push({
      symbol,
      name: `${symbol} Hydropower Ltd`,
      conf: null,
      date: dt.toISOString().slice(0, 10),
      open: Number(open.toFixed(1)),
      high: Number(high.toFixed(1)),
      low: Number(low.toFixed(1)),
      close: Number(close.toFixed(1)),
      ltp: Number(close.toFixed(1)),
      close_ltp: Number(close.toFixed(1)),
      close_ltp_pct: 0,
      volume,
      turnover: Math.round(close * volume),
      trans: 210,
      prev_close: Number(prevClose.toFixed(1)),
      diff: Number((close - prevClose).toFixed(2)),
      price_range: Number((high - low).toFixed(2)),
      diff_pct: Number((((close - prevClose) / Math.max(0.1, prevClose)) * 100).toFixed(2)),
      range_pct: Number((((high - low) / Math.max(0.1, low)) * 100).toFixed(2)),
      vwap: Number(((high + low + close) / 3).toFixed(2)),
      vwap_pct: 0,
      w52_high: Math.max(...closes.slice(0, i + 1)) + 15,
      w52_low: Math.min(...closes.slice(0, i + 1)) - 15,
      d120: null,
      d180: null,
    });

    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return rows;
}

function makeMockTdRec(symbol: string, overrides: Partial<TradeDeskRecommendation> = {}): TradeDeskRecommendation {
  return {
    symbol,
    companyName: `${symbol} Ltd`,
    sector: 'Hydropower',
    ltp: 540,
    changePct: 3.1,
    turnoverCr: 4.5,
    setupLabel: 'High-Conviction Breakout',
    methodId: 'breakout_momentum',
    methodLabel: 'Breakout Momentum',
    confluenceScore: 84,
    confidencePct: 79,
    positionalAlgoScore: 81,
    expectedHoldingPeriod: '10–25 trading days',
    idealEntry: 538,
    entryZoneLow: 532,
    entryZoneHigh: 542,
    stopLoss: 505,
    targets: [590, 635],
    reasons: ['Price cleared neckline on 1.9x volume'],
    strategyMatches: ['vcp_contraction', 'base_breakout'],
    floorSheetEdge: {
      nas: 67,
      netTop5FlowCr: 2.8,
      cai: 0.31,
      cdi: 0.09,
    },
    fundamental: {
      fundamentalStrong: true,
      verdict: 'Undervalued',
      marginOfSafetyPct: 18.5,
      masterScore: 76,
    },
    ...overrides,
  } as TradeDeskRecommendation;
}

test('analyzeSymbolPatternsFromRows builds 1D, 1W, 1M summaries and valid long entry geometry', () => {
  // Construct 145 daily bars: gentle climb -> Cup & Handle / Box base -> breakout surge on volume
  const closes: number[] = [];
  const vols: number[] = [];

  // Phase 1: 75 bars gradual uptrend across multiple months (420 -> 510)
  for (let i = 0; i < 75; i++) {
    closes.push(420 + (i / 75) * 90 + Math.sin(i * 0.45) * 4);
    vols.push(28_000);
  }
  // Phase 2: Cup bottom & recovery (30 bars dipping 510 -> 455 -> 512)
  for (let i = 0; i < 30; i++) {
    const t = i / 29;
    const cup = 512 - Math.sin(t * Math.PI) * 57;
    closes.push(cup);
    vols.push(22_000);
  }
  // Phase 3: Tight handle / VCP coil (12 bars around 498-509, contracting range & low vol)
  for (let i = 0; i < 12; i++) {
    closes.push(502 + (i % 2 === 0 ? 3 : -2));
    vols.push(14_000);
  }
  // Phase 4: Breakout trigger bars pushing above rim 515 on expanding volume
  closes.push(510, 514, 519, 524);
  vols.push(42_000, 56_000, 74_000, 82_000);

  const rows = buildDailySeries('PATTEST', closes, vols);
  const detail = analyzeSymbolPatternsFromRows({
    symbol: 'PATTEST',
    dailyRows: rows,
  });

  assert.ok(detail, 'Expected pattern detail result');
  assert.equal(detail.symbol, 'PATTEST');
  assert.ok(detail.barsByTimeframe['1D'].length >= 100);
  assert.ok(detail.barsByTimeframe['1W'].length >= 15);
  assert.ok(detail.barsByTimeframe['1M'].length >= 4);
  assert.ok(detail.allPatterns.length >= 1, 'Expected at least one detected pattern candidate');

  for (const pat of detail.allPatterns) {
    if (pat.direction === 'bullish') {
      assert.ok(pat.geometry.entryZoneLow <= pat.geometry.idealEntry);
      assert.ok(pat.geometry.idealEntry <= pat.geometry.entryZoneHigh);
      assert.ok(pat.geometry.stopLoss < pat.geometry.idealEntry);
      assert.ok(pat.geometry.target1 > pat.geometry.idealEntry);
      assert.ok(pat.geometry.target2 >= pat.geometry.target1);
      assert.ok(pat.netRrT1 > 0);
    }
  }
  assert.ok(detail.mtf.mtfScore >= 15 && detail.mtf.mtfScore <= 98);
});

test('buildTradeDeskOverlayForSymbol surfaces matched Trade Desk algorithms and Floor Sheet metrics', () => {
  const mockTradeDesk = {
    todaysTradingScripts: [makeMockTdRec('HIDCL')],
    tripleLockTop5Breakouts: [makeMockTdRec('HIDCL')],
    accumToExplosiveBreakouts: [makeMockTdRec('HIDCL')],
    downtrendReversalBreakouts: [],
    precisionTop5Breakouts: [],
    smartDeployerBasket: [],
    positionalTrendPicks: [],
    concentratedVolumeBuys: [],
  } as unknown as TradeDeskResponse;

  const overlay = buildTradeDeskOverlayForSymbol('HIDCL', mockTradeDesk);
  assert.equal(overlay.inTripleLock, true);
  assert.equal(overlay.inAccumExplosive, true);
  assert.ok(overlay.matchedAlgorithms.includes('Triple-Lock Win Maximizer'));
  assert.ok(overlay.matchedAlgorithms.includes('Accum → Explosive'));
  assert.ok(overlay.matchedAlgorithms.includes('Floor Sheet Accumulation'));
  assert.ok(overlay.matchedAlgorithms.includes('Fundamentally Strong'));
  assert.equal(overlay.confluenceScore, 84);
  assert.equal(overlay.floorSheetNas, 67);
});

test('pickSurpriseSuggestion prioritizes unseen bullish MTF candidates and avoids immediate repeats', () => {
  const makeSuggestion = (symbol: string, rank: number, rr: number): PatternUniverseSuggestion => ({
    symbol,
    companyName: `${symbol} Ltd`,
    sector: 'Hydropower',
    asOfDate: '2026-04-01',
    ltp: 520,
    changePct: 2.4,
    turnoverCr: 3.1,
    timeframeMatched: '1D',
    primaryPattern: 'Cup & Handle',
    stage: 'At Trigger / Coil',
    direction: 'bullish',
    confidenceScore: rank,
    mtfScore: 80,
    tradeDeskScore: 82,
    combinedRankScore: rank,
    entryZoneLow: 515,
    entryZoneHigh: 526,
    idealEntry: 520,
    stopLoss: 492,
    target1: 580,
    target2: 620,
    netRrT1: rr,
    netRrT2: rr * 1.5,
    distToTriggerPct: 0.8,
    monthlyBias: 'Bullish',
    weeklyBias: 'Bullish',
    dailyBias: 'Bullish',
    matchedAlgorithms: ['Triple-Lock Win Maximizer'],
    entrySummary: 'Test entry summary',
    surpriseReason: 'Test surprise reason',
  });

  const pool = [
    makeSuggestion('SYMA', 89, 2.6),
    makeSuggestion('SYMB', 86, 2.5),
    makeSuggestion('SYMC', 83, 2.4),
  ];

  const first = pickSurpriseSuggestion(pool, [], 0);
  assert.ok(first);
  const second = pickSurpriseSuggestion(pool, [first.symbol], 0);
  assert.ok(second);
  assert.notEqual(second.symbol, first.symbol);
});

test('scanUniverseChartPatterns and getSurpriseSetupResponse work cleanly on MarketStore', () => {
  const store = new MarketStore(path.resolve(process.cwd(), 'data'));
  const scan = scanUniverseChartPatterns({
    store,
    timeframe: 'MTF',
    equityOnly: true,
    limit: 25,
  });

  assert.ok(scan.timeframe === 'MTF');
  assert.ok(Array.isArray(scan.suggestions));
  assert.ok(scan.suggestions.length <= 25);

  const surprise = getSurpriseSetupResponse({
    store,
    timeframe: 'MTF',
    excludeSymbols: scan.surprisePick ? [scan.surprisePick.symbol] : [],
    seed: 1,
    equityOnly: true,
  });
  if (scan.suggestions.length > 0) {
    assert.ok(surprise.suggestion !== null);
    assert.ok(surprise.detail !== null);
  }
});

test('buildExecutionGateForDetail detects GO setups and blocks +10% upper-circuit chases with AVOID', () => {
  const closes: number[] = [];
  const vols: number[] = [];
  for (let i = 0; i < 90; i++) {
    closes.push(430 + i * 0.8 + Math.sin(i * 0.4) * 3);
    vols.push(32_000);
  }
  for (let i = 0; i < 12; i++) {
    closes.push(502 + (i % 2 === 0 ? 3 : -2));
    vols.push(15_000);
  }
  closes.push(508, 513, 518, 522);
  vols.push(48_000, 62_000, 74_000, 82_000);

  const rows = buildDailySeries('GATETEST', closes, vols);
  const mockTradeDesk = {
    marketGate: {
      gateStatus: 'RISK_ON_OPEN',
      gateSummary: 'Broad breadth bullish',
    },
    todaysTradingScripts: [makeMockTdRec('GATETEST')],
    tripleLockTop5Breakouts: [makeMockTdRec('GATETEST')],
  } as unknown as TradeDeskResponse;

  const detail = analyzeSymbolPatternsFromRows({
    symbol: 'GATETEST',
    dailyRows: rows,
    tradeDesk: mockTradeDesk,
  });
  assert.ok(detail);

  const goGate = buildExecutionGateForDetail({
    detail,
    tradeDesk: mockTradeDesk,
    symbolBacktest: {
      strategyName: 'Triple Lock',
      totalTrades: 6,
      winRatePct: 66.7,
      beatNepseWinRatePct: 66.7,
      profitFactor: 2.1,
      avgAlphaVsNepsePct: 3.4,
    },
  });
  assert.equal(goGate.verdict, 'GO');
  assert.equal(goGate.nearUpperCircuit, false);
  assert.equal(goGate.checks.length, 6);
  assert.ok(goGate.historicalEdge && goGate.historicalEdge.winRatePct === 66.7);

  // Near +10% upper circuit lock -> AVOID
  const circuitDetail = {
    ...detail,
    prevClose: 500,
    ltp: 549.5,
  };
  const avoidGate = buildExecutionGateForDetail({
    detail: circuitDetail,
    tradeDesk: mockTradeDesk,
  });
  assert.equal(avoidGate.nearUpperCircuit, true);
  assert.equal(avoidGate.verdict, 'AVOID');
});

test('PaperTradingStore.partialClosePosition scales out 50% and ratchets SL to fee-adjusted breakeven', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-paper-scale-'));
  try {
    const intradayStore = new IntradayStore(tmpDir);
    const paperStore = new PaperTradingStore(intradayStore);

    const bought = paperStore.executeBuy(
      {
        symbol: 'NMB',
        companyName: 'NMB Bank Ltd',
        sector: 'Commercial Banks',
        shares: 100,
        entryPrice: 500,
        prevClose: 495,
        stopLoss: 470,
        targets: [560, 610],
        methodId: 'breakout_momentum',
        methodLabel: '1D Cup & Handle',
      },
      []
    );
    assert.equal(bought.position.shares, 100);

    const scaled = paperStore.partialClosePosition(
      bought.position.id,
      {
        closePct: 50,
        exitPrice: 560,
        moveSlToBreakeven: true,
      },
      []
    );

    assert.equal(scaled.closed.shares, 50);
    assert.ok(scaled.closed.netPnlNpr > 0, 'Expected positive realized profit on scale-out');
    assert.ok(scaled.remainingPosition !== null, 'Expected 50 remaining shares open');
    assert.equal(scaled.remainingPosition.shares, 50);
    assert.ok(
      scaled.remainingPosition.stopLoss >= 500,
      'Expected remaining position SL ratcheted to >= entry breakeven'
    );
    assert.ok(scaled.remainingPosition.tags.includes('BE Protected'));
    assert.ok(scaled.remainingPosition.tags.includes('Scaled Out'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
