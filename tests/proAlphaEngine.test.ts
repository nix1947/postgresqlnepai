import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FloorSheetStore, normalizeAndValidateFloorSheetRows } from '../server/floorSheet/floorSheetStore.ts';
import { IntradayStore } from '../server/live/intradayStore.ts';
import { PaperTradingStore } from '../server/live/paperTradingStore.ts';
import { MarketStore } from '../server/marketStore.ts';
import { buildProAlphaOverview } from '../server/tradeDesk/proAlphaEngine.ts';
import type { LiveStockQuantum } from '../src/types/liveMarket.ts';
import type { PriceRow } from '../src/types/market.ts';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-pro-alpha-test-'));
}

function makePriceRow(
  date: string,
  symbol: string,
  overrides: Partial<PriceRow> = {}
): PriceRow {
  return {
    date,
    symbol,
    name: `${symbol} Limited`,
    conf: 1,
    open: 500,
    high: 510,
    low: 495,
    close: 505,
    ltp: 505,
    close_ltp: 0,
    close_ltp_pct: 0,
    vwap: 503,
    volume: 60_000,
    prev_close: 500,
    turnover: 30_000_000,
    trans: 280,
    diff: 5,
    price_range: 15,
    diff_pct: 1.0,
    range_pct: 3.0,
    vwap_pct: 0.4,
    d120: null,
    d180: null,
    w52_high: 620,
    w52_low: 420,
    ...overrides,
  };
}

test('buildProAlphaOverview detects Preservation regime, self-cross wash prints, stealth 60s iceberg sweeps, and ATR vol-parity sizing', () => {
  const tmpDir = makeTempDir();
  try {
    const marketStore = new MarketStore(tmpDir);
    const floorSheetStore = new FloorSheetStore(tmpDir);

    // Seed 24 trading days: LEAD climbs strongly above 20DMA, WASH & WEAK1/WEAK2 slide below 20DMA
    const dates: string[] = [];
    for (let i = 1; i <= 24; i++) {
      dates.push(`2026-11-${String(i).padStart(2, '0')}`);
    }

    dates.forEach((d, idx) => {
      const leadPx = 450 + idx * 4;
      const weak1Px = 520 - idx * 3;
      const weak2Px = 410 - idx * 2;
      const washPx = 325 - idx;
      marketStore.saveDayRows(d, [
        makePriceRow(d, 'LEAD', {
          name: 'LEAD Hydropower Limited',
          open: leadPx - 3,
          high: leadPx + 4,
          low: leadPx - 4,
          close: idx === 23 ? leadPx + 3.5 : leadPx,
          ltp: idx === 23 ? leadPx + 3.5 : leadPx,
          prev_close: idx === 0 ? 448 : 450 + (idx - 1) * 4,
          diff_pct: idx === 23 ? 1.6 : 0.9,
          volume: idx === 23 ? 155_000 : 85_000,
          turnover: idx === 23 ? 84_000_000 : 45_000_000,
          w52_high: 560,
        }),
        makePriceRow(d, 'WASH', {
          name: 'WASH Development Bank Limited',
          open: washPx,
          high: washPx + 4,
          low: washPx - 2,
          close: washPx,
          ltp: washPx,
          prev_close: washPx,
          diff_pct: 0,
          volume: 90_000,
          turnover: 27_000_000,
          w52_high: 400,
        }),
        makePriceRow(d, 'WEAK1', {
          name: 'WEAK1 Microfinance',
          close: weak1Px,
          ltp: weak1Px,
          prev_close: weak1Px + 3,
          diff_pct: -0.6,
          volume: 20_000,
          turnover: 9_000_000,
          w52_high: 600,
        }),
        makePriceRow(d, 'WEAK2', {
          name: 'WEAK2 Finance',
          close: weak2Px,
          ltp: weak2Px,
          prev_close: weak2Px + 2,
          diff_pct: -0.5,
          volume: 25_000,
          turnover: 10_000_000,
          w52_high: 500,
        }),
      ]);
    });

    // Seed 2 floorsheet sessions: prior session for broker attribution + latest session with stealth bursts & wash prints
    const prevDate = dates[dates.length - 3];
    const latestDate = dates[dates.length - 1];

    // On prevDate, broker 70 accumulates LEAD (which rises afterward), broker 17 buys WEAK1 (which drops)
    const prevContracts = [];
    for (let i = 0; i < 8; i++) {
      prevContracts.push({
        contractId: `${prevDate}-L-${i}`,
        symbol: 'LEAD',
        buyerBrokerId: '70',
        sellerBrokerId: String(11 + i),
        quantity: 600,
        rate: 530,
        amount: 600 * 530,
        tradingDate: prevDate,
        tradedAt: `${prevDate}T14:40:${String(10 + i).padStart(2, '0')}.000`,
      });
      prevContracts.push({
        contractId: `${prevDate}-W-${i}`,
        symbol: 'WEAK1',
        buyerBrokerId: '17',
        sellerBrokerId: String(21 + i),
        quantity: 600,
        rate: 465,
        amount: 600 * 465,
        tradingDate: prevDate,
        tradedAt: `${prevDate}T11:20:${String(10 + i).padStart(2, '0')}.000`,
      });
    }
    floorSheetStore.saveSession(
      normalizeAndValidateFloorSheetRows(prevContracts, {
        tradingDate: prevDate,
        source: 'NEPSE Official',
        sourceUrl: null,
      })
    );

    // On latestDate: LEAD has 6 stealth fills inside 30s at 14:45+ by Broker 70; WASH has 80% same-broker self-cross (42 -> 42)
    const latestContracts = [];
    for (let i = 0; i < 6; i++) {
      latestContracts.push({
        contractId: `${latestDate}-LS-${i}`,
        symbol: 'LEAD',
        buyerBrokerId: '70',
        sellerBrokerId: String(12 + i),
        quantity: 3500,
        rate: 541 + (i % 2),
        amount: 3500 * (541 + (i % 2)),
        tradingDate: latestDate,
        tradedAt: `${latestDate}T14:45:${String(5 + i * 4).padStart(2, '0')}.000`,
      });
    }
    for (let i = 0; i < 5; i++) {
      latestContracts.push({
        contractId: `${latestDate}-WC-${i}`,
        symbol: 'WASH',
        buyerBrokerId: '42',
        sellerBrokerId: '42',
        quantity: 12_000,
        rate: 302,
        amount: 12_000 * 302,
        tradingDate: latestDate,
        tradedAt: `${latestDate}T13:15:${String(10 + i).padStart(2, '0')}.000`,
      });
    }
    latestContracts.push({
      contractId: `${latestDate}-WR-1`,
      symbol: 'WASH',
      buyerBrokerId: '15',
      sellerBrokerId: '18',
      quantity: 3_000,
      rate: 302,
      amount: 3_000 * 302,
      tradingDate: latestDate,
      tradedAt: `${latestDate}T14:10:00.000`,
    });

    floorSheetStore.saveSession(
      normalizeAndValidateFloorSheetRows(latestContracts, {
        tradingDate: latestDate,
        source: 'NEPSE Official',
        sourceUrl: null,
      })
    );

    const overview = buildProAlphaOverview({
      marketStore,
      floorSheetStore,
      equityOnly: false,
      capitalNpr: 1_000_000,
      concentrationSlots: 3,
      allocationStyle: 'concentrated',
      openPositions: [
        {
          id: 'pos-lead',
          symbol: 'LEAD',
          companyName: 'LEAD Hydropower Limited',
          sector: 'Hydropower',
          setupType: 'Early Breakout',
          confirmationTier: 'Confirmed',
          methodId: 'concentrated_volume',
          methodLabel: 'Concentrated Volume',
          openedAt: '2026-11-20T09:00:00.000Z',
          tradingDate: '2026-11-20',
          shares: 200,
          entryPrice: 515,
          execEntryPrice: 517,
          buyFeesNpr: 400,
          totalBuyCostNpr: 103400,
          stopLoss: 495,
          invalidationLevel: 490,
          targets: [560, 590],
          notes: '',
          tags: [],
          tPlus2SettleNote: '',
          liveLtp: 545.5,
          unrealizedNetPnlPct: 5.92,
          unrealizedNetPnlNpr: 6100,
        },
        {
          id: 'pos-wash',
          symbol: 'WASH',
          companyName: 'WASH Development Bank Limited',
          sector: 'Development Banks',
          setupType: 'Manual',
          confirmationTier: 'Manual',
          methodId: 'manual',
          methodLabel: 'Manual',
          openedAt: '2026-11-20T09:00:00.000Z',
          tradingDate: '2026-11-20',
          shares: 300,
          entryPrice: 318,
          execEntryPrice: 319,
          buyFeesNpr: 400,
          totalBuyCostNpr: 95800,
          stopLoss: 295,
          invalidationLevel: 292,
          targets: [340],
          notes: '',
          tags: [],
          tPlus2SettleNote: '',
          liveLtp: 302,
          unrealizedNetPnlPct: -5.03,
          unrealizedNetPnlNpr: -4800,
        },
      ],
    });

    assert.equal(overview.regime.asOfDate, latestDate);
    assert.equal(overview.regime.regimeId, 'PRESERVATION');
    assert.ok(overview.regime.recommendedMaxExposurePct <= 40);

    // WASH must be flagged in washAlerts with >= 75% self-cross and excluded from setups
    const washAlert = overview.washAlerts.find((w) => w.symbol === 'WASH');
    assert.ok(washAlert, 'Expected WASH to appear in washAlerts');
    assert.ok(washAlert.selfCrossPct >= 75);
    assert.equal(overview.setups.some((s) => s.symbol === 'WASH'), false);

    // LEAD must appear in stealthSignals and top setups with valid ATR stops & shares
    const leadStealth = overview.stealthSignals.find((s) => s.symbol === 'LEAD');
    assert.ok(leadStealth, 'Expected LEAD in stealthSignals');
    assert.ok(leadStealth.stealthBurstCount >= 1);
    assert.equal(leadStealth.closedAboveLateVwap, true);

    const leadSetup = overview.setups.find((s) => s.symbol === 'LEAD');
    assert.ok(leadSetup, 'Expected LEAD in top setups');
    assert.ok(leadSetup.stopLoss < leadSetup.entryPrice);
    assert.ok(leadSetup.target1 > leadSetup.breakevenFeePrice);
    assert.ok(leadSetup.netRrT1 >= 1.8);
    assert.ok(leadSetup.recommendedShares >= 10 && leadSetup.recommendedShares % 10 === 0);
    assert.ok(leadSetup.volumeConvictionScore >= 45);

    // Concentration Deploy & 3-tranche pyramid checks
    assert.equal(overview.concentrationSlots, 3);
    assert.equal(overview.allocationStyle, 'concentrated');
    assert.equal(overview.concentrationPlan.targetTotalEquityPct, 65);
    assert.ok(overview.concentrationPlan.picks.length >= 1);
    const coreLead = overview.concentrationPlan.picks.find((p) => p.setup.symbol === 'LEAD');
    assert.ok(coreLead, 'Expected LEAD in concentrated core picks');
    assert.equal(coreLead.tranches.length, 3);
    const [t1, t2, t3] = coreLead.tranches;
    assert.equal(t1.shares + t2.shares + t3.shares, coreLead.fullTargetShares);
    assert.ok(t1.stopAfterFill < coreLead.setup.entryPrice);
    assert.ok(t2.stopAfterFill >= coreLead.setup.entryPrice);
    assert.ok(t3.stopAfterFill > t2.stopAfterFill);
    assert.ok(coreLead.rewardToPilotRiskRatio >= 1.5);
    assert.equal(coreLead.setup.volumeGatePassed, true);
    assert.equal(typeof overview.concentrationPlan.volumeGateActive, 'boolean');
    assert.equal(overview.concentrationPlan.maxPerSectorCount, 2);
    assert.ok(overview.walkForwardBacktest, 'Expected walk-forward backtest on 24 sessions');
    assert.equal(overview.walkForwardBacktest?.sessionsEvaluated, 24);
    assert.ok((overview.walkForwardBacktest?.equityCurve.length ?? 0) >= 2);

    // Held Position Press-or-Cut Advisor checks
    const leadAdvice = overview.positionActions.find((a) => a.symbol === 'LEAD');
    assert.ok(leadAdvice, 'Expected LEAD position advice');
    assert.equal(leadAdvice.verdict, 'PYRAMID ADD');
    assert.ok(leadAdvice.suggestedAddShares >= 10);
    assert.ok(leadAdvice.recommendedNewStopLoss > leadAdvice.currentStopLoss);

    const washAdvice = overview.positionActions.find((a) => a.symbol === 'WASH');
    assert.ok(washAdvice, 'Expected WASH position advice');
    assert.equal(washAdvice.verdict, 'CUT / ROTATE TO LEADER');
    assert.equal(washAdvice.rotateCandidateSymbol, 'LEAD');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Concentration Deploy penalizes high-P/E low-ROE fundamental traps below quality volume leaders', () => {
  const tmpDir = makeTempDir();
  try {
    const marketStore = new MarketStore(tmpDir);
    const floorSheetStore = new FloorSheetStore(tmpDir);

    const dates: string[] = [];
    for (let i = 1; i <= 24; i++) {
      dates.push(`2026-12-${String(i).padStart(2, '0')}`);
    }

    dates.forEach((d, idx) => {
      const cleanPx = 400 + idx * 4;
      const trapPx = 600 + idx * 4;
      marketStore.saveDayRows(d, [
        makePriceRow(d, 'CLEAN', {
          name: 'CLEAN Hydropower Limited',
          open: cleanPx - 3,
          high: cleanPx + 4,
          low: cleanPx - 4,
          close: cleanPx,
          ltp: cleanPx,
          prev_close: cleanPx - 4,
          diff_pct: 1.0,
          volume: 90_000,
          turnover: idx === 23 ? 80_000_000 : 35_000_000,
          w52_high: 510,
        }),
        makePriceRow(d, 'TRAP', {
          name: 'TRAP Hydropower Limited',
          open: trapPx - 3,
          high: trapPx + 4,
          low: trapPx - 4,
          close: trapPx,
          ltp: trapPx,
          prev_close: trapPx - 4,
          diff_pct: 1.0,
          volume: 85_000,
          turnover: idx === 23 ? 75_000_000 : 35_000_000,
          w52_high: 710,
        }),
      ]);
    });

    const masterScreener = {
      generatedAt: new Date().toISOString(),
      marketDate: dates[dates.length - 1],
      annualWeightPct: 70,
      benchmarkFdRatePct: 6.5,
      totalSymbols: 2,
      rows: [
        {
          symbol: 'CLEAN',
          companyName: 'CLEAN Hydropower Limited',
          sector: 'Hydropower',
          ltp: 492,
          changePct: 1.0,
          hasFundamentalData: true,
          masterScore: 78,
          valuation: {
            pe: 18,
            pb: 2.2,
            marginOfSafetyPct: 18,
            fdSpreadPct: 8,
          },
          fundamentals: {
            roePct: 19,
            lockInOverhangFlag: false,
          },
          earnings: {
            eps: 27,
          },
          comingQuarterOutlook: { direction: 'Moderate Upside' },
          actionTags: ['Strong Qtr Beat'],
        },
        {
          symbol: 'TRAP',
          companyName: 'TRAP Hydropower Limited',
          sector: 'Hydropower',
          ltp: 692,
          changePct: 1.0,
          hasFundamentalData: true,
          masterScore: 28,
          valuation: {
            pe: 118,
            pb: 9.5,
            marginOfSafetyPct: -45,
            fdSpreadPct: -3.5,
          },
          fundamentals: {
            roePct: 4.1,
            lockInOverhangFlag: false,
          },
          earnings: {
            eps: 5.8,
          },
          comingQuarterOutlook: { direction: 'Flat / Neutral' },
        },
      ],
    } as any;

    const overview = buildProAlphaOverview({
      marketStore,
      floorSheetStore,
      masterScreener,
      equityOnly: false,
      capitalNpr: 1_000_000,
      concentrationSlots: 3,
      allocationStyle: 'concentrated',
    });

    const cleanSetup = overview.setups.find((s) => s.symbol === 'CLEAN');
    const trapSetup = overview.setups.find((s) => s.symbol === 'TRAP');
    assert.ok(cleanSetup, 'Expected CLEAN setup');
    assert.ok(cleanSetup.catalystNote?.includes('Moderate Upside'));
    assert.ok(!trapSetup || cleanSetup.proScore > trapSetup.proScore + 15);
    assert.equal(overview.concentrationPlan.picks[0]?.setup.symbol, 'CLEAN');
    const expectedSectorCap = overview.regime.regimeId === 'EXPANSION' ? 3 : 2;
    assert.equal(overview.concentrationPlan.maxPerSectorCount, expectedSectorCap);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PaperTradingStore.evaluatePyramidsAgainstLive auto-fills armed T2 on volume trigger, ratchets stop-loss, and blocks +10% circuit lock', () => {
  const tmpDir = makeTempDir();
  try {
    const intradayStore = new IntradayStore(tmpDir);
    const paperStore = new PaperTradingStore(intradayStore);
    paperStore.updateConfig({ accountCapitalNpr: 1_000_000, slippagePct: 0 });

    const { position } = paperStore.executeBuy({
      symbol: 'PYRA',
      companyName: 'PYRA Hydropower Limited',
      sector: 'Hydropower',
      shares: 100,
      entryPrice: 500,
      prevClose: 495,
      stopLoss: 475,
      targets: [560, 610],
      setupType: 'Early Breakout',
      confirmationTier: 'Confirmed',
      methodId: 'concentrated_volume',
      methodLabel: 'Concentrated Volume',
      pyramidPlan: [
        {
          trancheNumber: 2,
          label: 'T2 Confirmation Add',
          shares: 50,
          triggerPrice: 520,
          stopAfterFill: 506,
          minRto: 1.15,
          status: 'armed',
        },
        {
          trancheNumber: 3,
          label: 'T3 Press Winner',
          shares: 50,
          triggerPrice: 550,
          stopAfterFill: 530,
          minRto: 1.15,
          status: 'armed',
        },
      ],
    });

    assert.equal(position.shares, 100);
    assert.equal(position.pyramidPlan?.length, 2);

    const makeLiveTick = (ltp: number, prevClose: number, rto: number): LiveStockQuantum =>
      ({
        symbol: 'PYRA',
        companyName: 'PYRA Hydropower Limited',
        sector: 'Hydropower',
        ltp,
        open: prevClose,
        high: ltp,
        low: prevClose,
        prevClose,
        absChange: ltp - prevClose,
        changePct: ((ltp - prevClose) / prevClose) * 100,
        volume: 100_000,
        turnover: 50_000_000,
        transactions: 400,
        lastTradedVolume: 100,
        vwap: ltp - 1,
        lastUpdatedTime: null,
        rvol: rto,
        rto,
        turnoverSpikeRatio1d: rto,
      }) as LiveStockQuantum;

    // 1. Quiet volume tick above trigger must NOT fill T2
    const quietEvents = paperStore.evaluatePyramidsAgainstLive([makeLiveTick(524, 515, 0.7)]);
    assert.equal(quietEvents.length, 0);

    // 2. High-volume tick at +10% upper circuit must NOT chase into circuit lock
    const circuitEvents = paperStore.evaluatePyramidsAgainstLive([makeLiveTick(550, 500, 2.0)]);
    assert.equal(circuitEvents.length, 0);

    // 3. Valid live tick (ltp 524, prevClose 510 -> ~2.7%, rto 1.6x) must auto-fill T2 and leave T3 armed
    const filled = paperStore.evaluatePyramidsAgainstLive([makeLiveTick(524, 510, 1.6)]);
    assert.equal(filled.length, 1);
    assert.equal(filled[0].trancheNumber, 2);
    assert.equal(filled[0].sharesAdded, 50);
    assert.equal(filled[0].newStopLoss, 506);

    const state = paperStore.getState([makeLiveTick(524, 510, 1.6)]);
    const updatedPos = state.openPositions.find((p) => p.symbol === 'PYRA');
    assert.ok(updatedPos);
    assert.equal(updatedPos.shares, 150);
    assert.equal(updatedPos.stopLoss, 506);
    assert.equal(updatedPos.pyramidPlan?.[0].status, 'filled');
    assert.equal(updatedPos.pyramidPlan?.[1].status, 'armed');
    assert.ok(state.cashBalanceNpr < 1_000_000 - 100 * 500 - 50 * 520);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

