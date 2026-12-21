import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaperJournalCsv,
  computePaperProStats,
  computeRiskPositionSize,
  computeSlTpProgressPct,
} from '../src/utils/paperAnalytics';
import type { PaperTradingState } from '../src/types/liveMarket';

test('computeRiskPositionSize calculates 10-kitta NEPSE lots and caps by available cash', () => {
  const sized = computeRiskPositionSize({
    equityNpr: 1_000_000,
    riskPct: 1, // Rs 10,000 max risk
    entryPrice: 500,
    stopLoss: 450, // Rs 50/share risk => 200 shares
    cashAvailableNpr: 500_000,
    roundLot10: true,
  });
  assert.equal(sized.shares, 200);
  assert.equal(sized.cappedByCash, false);
  assert.ok(sized.buyFeesNpr > 0);
  assert.ok(sized.totalDebitNpr > sized.grossValueNpr);
  assert.ok(sized.maxLossNpr > 10_000); // includes real NEPSE buy/sell fees

  const capped = computeRiskPositionSize({
    equityNpr: 1_000_000,
    riskPct: 2,
    entryPrice: 500,
    stopLoss: 480,
    cashAvailableNpr: 50_000,
    roundLot10: true,
  });
  assert.equal(capped.cappedByCash, true);
  assert.ok(capped.totalDebitNpr <= 50_000);
  assert.equal(capped.shares % 10, 0);
});

test('computePaperProStats computes payoff ratio, expectancy, streaks, open risk, and drawdown curve', () => {
  const state: PaperTradingState = {
    riskConfig: {
      accountCapitalNpr: 1_000_000,
      riskPerTradePct: 1,
      maxDailyLossPct: 3,
      maxSingleStockPct: 20,
      maxSectorExposurePct: 35,
      maxTotalExposurePct: 80,
      minNetRr: 1.5,
      minTurnoverNpr: 500_000,
      slippagePct: 0.25,
      cgtRatePct: 7.5,
      autoCloseOnSlTp: false,
    },
    startingCapitalNpr: 1_000_000,
    cashBalanceNpr: 800_000,
    openPositions: [
      {
        id: 'p1',
        symbol: 'NABIL',
        companyName: 'Nabil Bank',
        sector: 'Commercial Banks',
        setupType: 'Manual',
        confirmationTier: 'Manual',
        openedAt: '2026-12-15T10:00:00Z',
        tradingDate: '2026-12-15',
        shares: 100,
        entryPrice: 500,
        execEntryPrice: 502,
        buyFeesNpr: 225,
        totalBuyCostNpr: 50_225,
        stopLoss: 470,
        invalidationLevel: 465,
        targets: [560],
        notes: '',
        tags: [],
        tPlus2SettleNote: 'T+2',
        liveLtp: 520,
        unrealizedNetPnlNpr: 1500,
        unrealizedNetPnlPct: 3,
        rMultiple: 0.67,
      },
    ],
    closedTrades: [
      {
        id: 'c1',
        symbol: 'EBL',
        companyName: 'Everest Bank',
        sector: 'Commercial Banks',
        setupType: 'Manual',
        confirmationTier: 'Manual',
        openedAt: '2026-12-01T10:00:00Z',
        closedAt: '2026-12-05T10:00:00Z',
        tradingDate: '2026-12-05',
        shares: 100,
        entryPrice: 600,
        execEntryPrice: 602,
        buyFeesNpr: 250,
        totalBuyCostNpr: 60_250,
        exitPrice: 660,
        execExitPrice: 658,
        sellFeesNpr: 260,
        cgtNpr: 410,
        netReceivableNpr: 65_130,
        netPnlNpr: 5000,
        netPnlPct: 8.3,
        rMultiple: 2.0,
        exitReason: 'Target Hit',
        notes: '',
        lessonNotes: 'Clean breakout',
        tags: [],
      },
      {
        id: 'c2',
        symbol: 'GBIME',
        companyName: 'Global IME',
        sector: 'Commercial Banks',
        setupType: 'Manual',
        confirmationTier: 'Manual',
        openedAt: '2026-12-06T10:00:00Z',
        closedAt: '2026-12-08T10:00:00Z',
        tradingDate: '2026-12-08',
        shares: 100,
        entryPrice: 250,
        execEntryPrice: 251,
        buyFeesNpr: 120,
        totalBuyCostNpr: 25_120,
        exitPrice: 230,
        execExitPrice: 229,
        sellFeesNpr: 110,
        cgtNpr: 0,
        netReceivableNpr: 22_790,
        netPnlNpr: -2000,
        netPnlPct: -7.9,
        rMultiple: -1.0,
        exitReason: 'Stop-Loss Hit',
        notes: '',
        lessonNotes: 'Cut fast',
        tags: [],
      },
      {
        id: 'c3',
        symbol: 'TPC',
        companyName: 'Terhathum Power',
        sector: 'Hydropower',
        setupType: 'Manual',
        confirmationTier: 'Manual',
        openedAt: '2026-12-09T10:00:00Z',
        closedAt: '2026-12-12T10:00:00Z',
        tradingDate: '2026-12-12',
        shares: 100,
        entryPrice: 380,
        execEntryPrice: 381,
        buyFeesNpr: 160,
        totalBuyCostNpr: 38_160,
        exitPrice: 420,
        execExitPrice: 419,
        sellFeesNpr: 170,
        cgtNpr: 250,
        netReceivableNpr: 41_480,
        netPnlNpr: 3000,
        netPnlPct: 7.8,
        rMultiple: 1.5,
        exitReason: 'Target Hit',
        notes: '',
        lessonNotes: 'Strong NAS',
        tags: [],
      },
    ],
    equityHistory: [
      { timestamp: '2026-12-01T10:00:00Z', equityNpr: 1_000_000 },
      { timestamp: '2026-12-05T10:00:00Z', equityNpr: 1_005_000 },
      { timestamp: '2026-12-08T10:00:00Z', equityNpr: 1_003_000 },
      { timestamp: '2026-12-12T10:00:00Z', equityNpr: 1_006_000 },
    ],
    metrics: {
      startingCapitalNpr: 1_000_000,
      cashBalanceNpr: 800_000,
      openMarketValueNpr: 52_000,
      totalEquityNpr: 1_007_500,
      realizedPnlNpr: 6000,
      unrealizedPnlNpr: 1500,
      totalReturnPct: 0.75,
      totalExposurePct: 5.2,
      sectorExposurePct: {},
      stockExposurePct: {},
      dailyRealizedLossPct: 0,
      dailyLossLimitBreached: false,
      totalClosedTrades: 3,
      winRatePct: 66.7,
      avgWinNpr: 4000,
      avgLossNpr: -2000,
      avgWinPct: 8.05,
      avgLossPct: -7.9,
      profitFactor: 4,
      maxDrawdownPct: 0.2,
      expectancyNpr: 2000,
      methodPerformance: [],
      bestWorkingMethodId: null,
    },
  };

  const stats = computePaperProStats(state);
  assert.equal(stats.avgWinNpr, 4000);
  assert.equal(stats.avgLossNpr, -2000);
  assert.equal(stats.payoffRatio, 2);
  assert.equal(stats.expectancyNpr, 2000);
  assert.equal(stats.currentStreak.type, 'W');
  assert.equal(stats.currentStreak.count, 1);
  assert.equal(stats.maxWinStreak, 1);
  assert.equal(stats.maxLossStreak, 1);
  assert.equal(stats.openRiskAtStopNpr, 3000);
  assert.equal(stats.equityPoints.length, 4);
  assert.ok(stats.equityPoints[2].drawdownPct < 0);

  assert.equal(computeSlTpProgressPct(500, 450, 550), 50);
  assert.equal(computeSlTpProgressPct(400, 450, 550), 0);
  assert.equal(computeSlTpProgressPct(600, 450, 550), 100);

  const csv = buildPaperJournalCsv(state.closedTrades, state.openPositions);
  assert.ok(csv.includes('OPEN,NABIL'));
  assert.ok(csv.includes('CLOSED,EBL'));
});
