import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEmaSeries,
  evaluateProvenAlgosAt,
  type OhlcBar,
} from '../server/tradeDesk/highWinAlgos.ts';

function makeBar(idx: number, open: number, high: number, low: number, close: number, volume = 50000): OhlcBar {
  const day = String((idx % 28) + 1).padStart(2, '0');
  const month = String(Math.floor(idx / 28) + 1).padStart(2, '0');
  return {
    date: `2026-${month}-${day}`,
    open,
    high,
    low,
    close,
    volume,
    turnover: close * volume, // well above 0.2 Cr minimum when close * volume > 2,000,000
  };
}

test('connors_rsi2 triggers on oversold dip above rising SMA50 and rejects downtrend', () => {
  // Rising uptrend of 60 sessions from 200 -> 320, then 3-day sharp dip
  const bars: OhlcBar[] = [];
  for (let i = 0; i < 60; i++) {
    const p = 200 + i * 2;
    bars.push(makeBar(i, p - 0.5, p + 1.5, p - 1.5, p, 40000));
  }
  bars.push(makeBar(60, 319, 319, 311, 312, 45000));
  bars.push(makeBar(61, 312, 313, 304, 305, 48000));
  // Stabilizing dip candle closing in upper half (closePosPct = 55.6% >= 45%)
  bars.push(makeBar(62, 305, 306, 297, 302, 50000));

  const closes = bars.map((b) => b.close);
  const ema20 = computeEmaSeries(closes, 20);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: ema20,
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const rsi2Sig = sigs.find((s) => s.algoId === 'connors_rsi2');
  assert.ok(rsi2Sig, 'Expected connors_rsi2 to trigger on sharp oversold dip inside rising SMA50');
  assert.ok((rsi2Sig.rsi2 ?? 99) <= 10);

  // Weak close (closePosPct < 45% falling knife) must be rejected
  const knifeBars = [...bars.slice(0, -1), makeBar(62, 305, 306, 297, 298, 50000)];
  assert.equal(
    evaluateProvenAlgosAt({
      bars: knifeBars,
      closes: knifeBars.map((b) => b.close),
      ema20Series: computeEmaSeries(knifeBars.map((b) => b.close), 20),
      idx: knifeBars.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'connors_rsi2'),
    false,
    'connors_rsi2 must reject weak closePosPct < 45% falling knife'
  );

  // Now test a falling downtrend below SMA50 — must NOT trigger connors_rsi2
  const downBars: OhlcBar[] = [];
  for (let i = 0; i < 62; i++) {
    const p = 400 - i * 2;
    downBars.push(makeBar(i, p + 0.5, p + 1.5, p - 1.5, p, 40000));
  }
  const dCloses = downBars.map((b) => b.close);
  const dSigs = evaluateProvenAlgosAt({
    bars: downBars,
    closes: dCloses,
    ema20Series: computeEmaSeries(dCloses, 20),
    idx: downBars.length - 1,
    minAvgTurnCr: 0.2,
  });
  assert.equal(
    dSigs.some((s) => s.algoId === 'connors_rsi2'),
    false,
    'connors_rsi2 must reject downtrend below SMA50'
  );
});

test('avwap_pullback triggers on quiet EMA20 reclaim in intact uptrend', () => {
  const bars: OhlcBar[] = [];
  for (let i = 0; i < 55; i++) {
    const p = 300 + i * 1.5;
    bars.push(makeBar(i, p - 1, p + 2, p - 2, p, 45000));
  }
  // Small pullback toward EMA20 (~367) and green reclaim candle
  bars.push(makeBar(55, 381, 382, 372, 374, 30000));
  bars.push(makeBar(56, 374, 375, 367, 369, 28000));
  bars.push(makeBar(57, 369, 374, 368, 373, 52000));

  const closes = bars.map((b) => b.close);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: computeEmaSeries(closes, 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const pullbackSig = sigs.find((s) => s.algoId === 'avwap_pullback');
  assert.ok(pullbackSig, 'Expected avwap_pullback to trigger on EMA20 green reclaim in uptrend');
  assert.ok(Math.abs(pullbackSig.ema20DistPct ?? 99) <= 2.8);
});

test('bb_squeeze_bounce triggers on compressed Bollinger band green release', () => {
  const bars: OhlcBar[] = [];
  // First 35 sessions volatile so 60D bandwidth history has wide values
  for (let i = 0; i < 35; i++) {
    const p = 400 + (i % 2 === 0 ? 25 : -25);
    bars.push(makeBar(i, p, p + 8, p - 8, p, 40000));
  }
  // Next 25 sessions ultra-tight coil around 400 with quiet down-day / heavier up-day accumulation
  for (let i = 35; i < 60; i++) {
    const isUp = i % 2 === 0;
    const p = 400 + (isUp ? 1.5 : -1.5);
    bars.push(makeBar(i, p, p + 2, p - 2, p, isUp ? 45000 : 28000));
  }
  // Green release candle off mid-band (inside upper band before chasing)
  bars.push(makeBar(60, 400, 402.8, 399.5, 402.2, 62000));

  const closes = bars.map((b) => b.close);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: computeEmaSeries(closes, 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const bbSig = sigs.find((s) => s.algoId === 'bb_squeeze_bounce');
  assert.ok(bbSig, 'Expected bb_squeeze_bounce to trigger on tight volatility squeeze release');
  assert.ok((bbSig.bbWidthPct ?? 99) < 12);

  // Quiet release volume (RVOL < 1.15x) must be rejected
  const lowVolBb = [...bars.slice(0, -1), makeBar(60, 400, 402.8, 399.5, 402.2, 22000)];
  assert.equal(
    evaluateProvenAlgosAt({
      bars: lowVolBb,
      closes: lowVolBb.map((b) => b.close),
      ema20Series: computeEmaSeries(lowVolBb.map((b) => b.close), 20),
      idx: lowVolBb.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'bb_squeeze_bounce'),
    false,
    'bb_squeeze_bounce must reject low-RVOL release'
  );
});

test('wyckoff_spring triggers on undercut and strong reclaim of prior 20D low', () => {
  const bars: OhlcBar[] = [];
  for (let i = 0; i < 40; i++) {
    const p = 500 + Math.sin(i * 0.6) * 8;
    bars.push(makeBar(i, p, p + 4, Math.max(492, p - 4), p, 40000));
  }
  // Today sweeps below 492 prior 20D low, then closes strong near top of bar at 498 on expanding vol
  bars.push(makeBar(40, 494, 499, 486, 498, 62000));

  const closes = bars.map((b) => b.close);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: computeEmaSeries(closes, 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const springSig = sigs.find((s) => s.algoId === 'wyckoff_spring');
  assert.ok(springSig, 'Expected wyckoff_spring to trigger on failed breakdown sweep & reclaim');
  assert.equal(springSig.springLow, 486);
});

import {
  getRecentBreakoutRetestWatch,
} from '../server/tradeDesk/highWinAlgos.ts';
import type { MarketStore } from '../server/marketStore.ts';

function buildReversalBars(overrides?: {
  todayOpen?: number;
  todayHigh?: number;
  todayLow?: number;
  todayClose?: number;
  todayVol?: number;
}): OhlcBar[] {
  const bars: OhlcBar[] = [];
  // 25 sessions steady around 420
  for (let i = 0; i < 25; i++) {
    const p = 420 + (i % 2 === 0 ? 2 : -1);
    bars.push(makeBar(i, p - 1, p + 3, p - 3, p, 40000));
  }
  // 15 sessions pullback from 420 down to 350 (-16.7%) on drying sell volume with strong green accumulation days (U/D20 >= 1.2)
  const pullbackCloses = [415, 408, 400, 392, 384, 376, 368, 360, 355, 352, 358, 354, 361, 357, 363];
  for (let k = 0; k < pullbackCloses.length; k++) {
    const c = pullbackCloses[k];
    const prev = bars[bars.length - 1].close;
    const isUp = c >= prev;
    const v = isUp ? 68000 : 18000;
    bars.push(makeBar(25 + k, isUp ? c - 3 : c + 2, c + 4, c - 4, c, v));
  }
  // Today: higher low (>352), breaks prior 5D high (>365), strong close near top on >=1.8x RVOL
  bars.push(
    makeBar(
      40,
      overrides?.todayOpen ?? 362,
      overrides?.todayHigh ?? 378,
      overrides?.todayLow ?? 361,
      overrides?.todayClose ?? 376,
      overrides?.todayVol ?? 95000
    )
  );
  return bars;
}

test('downtrend_vol_reversal triggers on pullback higher-low 5D reclaim with institutional volume', () => {
  const bars = buildReversalBars();
  const closes = bars.map((b) => b.close);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: computeEmaSeries(closes, 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const rev = sigs.find((s) => s.algoId === 'downtrend_vol_reversal');
  assert.ok(rev, 'Expected downtrend_vol_reversal to trigger on clean volume breakout');
  assert.ok(rev.score >= 58 && rev.score <= 98);
  assert.ok(rev.stopPctGross >= 3.5 && rev.stopPctGross <= 6.5);
});

test('downtrend_vol_reversal rejects low RVOL, >6% chase, and lower-low undercut', () => {
  // Low RVOL (0.9x)
  const lowVol = buildReversalBars({ todayVol: 35000 });
  assert.equal(
    evaluateProvenAlgosAt({
      bars: lowVol,
      closes: lowVol.map((b) => b.close),
      ema20Series: computeEmaSeries(lowVol.map((b) => b.close), 20),
      idx: lowVol.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'downtrend_vol_reversal'),
    false,
    'Must reject reversal when RVOL < 1.8x'
  );

  // Overextended chase (+9.4% > 6% cap)
  const chase = buildReversalBars({ todayOpen: 365, todayHigh: 398, todayLow: 365, todayClose: 397, todayVol: 110000 });
  assert.equal(
    evaluateProvenAlgosAt({
      bars: chase,
      closes: chase.map((b) => b.close),
      ema20Series: computeEmaSeries(chase.map((b) => b.close), 20),
      idx: chase.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'downtrend_vol_reversal'),
    false,
    'Must reject extended >6% chase day'
  );

  // Lower-low undercut (breaks below 10D low)
  const lowerLow = buildReversalBars({ todayLow: 345, todayClose: 376, todayVol: 110000 });
  assert.equal(
    evaluateProvenAlgosAt({
      bars: lowerLow,
      closes: lowerLow.map((b) => b.close),
      ema20Series: computeEmaSeries(lowerLow.map((b) => b.close), 20),
      idx: lowerLow.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'downtrend_vol_reversal'),
    false,
    'Must reject when today makes a lower low below 10D support'
  );
});

test('Live elapsed volume projection reproduces full-day reversal signal without waiting for close', () => {
  // Simulate 12:00 PM NPT (25% elapsed = 4.0x projection): raw volume is only 23,750 (1/4 of 95,000)
  const elapsedRatio = 0.25;
  const projFactor = 1 / elapsedRatio;
  const rawPartialBars = buildReversalBars({ todayVol: 23750 });
  const rawSigs = evaluateProvenAlgosAt({
    bars: rawPartialBars,
    closes: rawPartialBars.map((b) => b.close),
    ema20Series: computeEmaSeries(rawPartialBars.map((b) => b.close), 20),
    idx: rawPartialBars.length - 1,
    minAvgTurnCr: 0.2,
  });
  assert.equal(
    rawSigs.some((s) => s.algoId === 'downtrend_vol_reversal'),
    false,
    'Unscaled 25% intraday volume must falsely drop reversal signal'
  );

  const projectedBars = rawPartialBars.map((b, i) =>
    i === rawPartialBars.length - 1
      ? { ...b, volume: Math.round(b.volume * projFactor), turnover: b.turnover * projFactor }
      : b
  );
  const projSigs = evaluateProvenAlgosAt({
    bars: projectedBars,
    closes: projectedBars.map((b) => b.close),
    ema20Series: computeEmaSeries(projectedBars.map((b) => b.close), 20),
    idx: projectedBars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const projRev = projSigs.find((s) => s.algoId === 'downtrend_vol_reversal');
  assert.ok(projRev, 'Projected intraday volume must catch the live reversal breakout');

  const fullDayBars = buildReversalBars({ todayVol: 95000 });
  const fullRev = evaluateProvenAlgosAt({
    bars: fullDayBars,
    closes: fullDayBars.map((b) => b.close),
    ema20Series: computeEmaSeries(fullDayBars.map((b) => b.close), 20),
    idx: fullDayBars.length - 1,
    minAvgTurnCr: 0.2,
  }).find((s) => s.algoId === 'downtrend_vol_reversal');
  assert.equal(projRev.score, fullRev?.score, 'Projected bar score must match full-day bar parity');
});

test('steady_staircase_vol triggers on 3-4D steady climb with rising volume and rejects flat/low-vol climb', () => {
  const bars: OhlcBar[] = [];
  for (let i = 0; i < 50; i++) {
    const p = 300 + i * 0.4;
    bars.push(makeBar(i, p - 0.5, p + 1.5, p - 1.5, p, 35000));
  }
  // 4 consecutive steady +1.5% climb candles on expanding volume (55k vs 35k base = 1.57x)
  for (let k = 0; k < 4; k++) {
    const prev = bars[bars.length - 1].close;
    const c = Number((prev * 1.015).toFixed(2));
    bars.push(makeBar(50 + k, prev + 0.2, c + 0.6, prev, c, 56000));
  }
  const closes = bars.map((b) => b.close);
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes,
    ema20Series: computeEmaSeries(closes, 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  const climb = sigs.find((s) => s.algoId === 'steady_staircase_vol');
  assert.ok(climb, 'Expected steady_staircase_vol on 4D +1.5%/day rising-volume climb');
  assert.ok(climb.triggerReason.includes('4D steady climb'));

  // Drop volume to quiet 0.5x on streak -> must reject
  const quietBars = bars.map((b, i) => (i >= 50 ? { ...b, volume: 18000, turnover: b.close * 18000 } : b));
  const quietSigs = evaluateProvenAlgosAt({
    bars: quietBars,
    closes: quietBars.map((b) => b.close),
    ema20Series: computeEmaSeries(quietBars.map((b) => b.close), 20),
    idx: quietBars.length - 1,
    minAvgTurnCr: 0.2,
  });
  assert.equal(
    quietSigs.some((s) => s.algoId === 'steady_staircase_vol'),
    false,
    'steady_staircase_vol must reject unconfirmed low-volume drift'
  );
});

test('wyckoff_spring supports yesterday sweep reclaim and rejects weak close below 65%', () => {
  const baseBars: OhlcBar[] = [];
  for (let i = 0; i < 40; i++) {
    const p = 500 + Math.sin(i * 0.6) * 8;
    baseBars.push(makeBar(i, p, p + 4, Math.max(492, p - 4), p, 40000));
  }
  // Yesterday swept below 492, today breaks yesterday high and closes near top
  const twoDay = [
    ...baseBars,
    makeBar(40, 495, 496, 487, 493, 45000),
    makeBar(41, 494, 502, 493, 501, 65000),
  ];
  const sig2 = evaluateProvenAlgosAt({
    bars: twoDay,
    closes: twoDay.map((b) => b.close),
    ema20Series: computeEmaSeries(twoDay.map((b) => b.close), 20),
    idx: twoDay.length - 1,
    minAvgTurnCr: 0.2,
  });
  assert.ok(sig2.some((s) => s.algoId === 'wyckoff_spring'), 'Expected 2-day Wyckoff spring confirmation');

  // Weak close (high wick rejection: closePosPct < 65%)
  const weakClose = [...baseBars, makeBar(40, 493, 506, 486, 495, 65000)];
  assert.equal(
    evaluateProvenAlgosAt({
      bars: weakClose,
      closes: weakClose.map((b) => b.close),
      ema20Series: computeEmaSeries(weakClose.map((b) => b.close), 20),
      idx: weakClose.length - 1,
      minAvgTurnCr: 0.2,
    }).some((s) => s.algoId === 'wyckoff_spring'),
    false,
    'Must reject spring with weak closing position'
  );
});

test('Liquidity gate rejects illiquid micro-turnover stocks across all algos', () => {
  const bars = buildReversalBars({ todayVol: 95000 }).map((b) => ({
    ...b,
    volume: 100,
    turnover: b.close * 100, // ~Rs 37k << Rs 20L
  }));
  const sigs = evaluateProvenAlgosAt({
    bars,
    closes: bars.map((b) => b.close),
    ema20Series: computeEmaSeries(bars.map((b) => b.close), 20),
    idx: bars.length - 1,
    minAvgTurnCr: 0.2,
  });
  assert.equal(sigs.length, 0, 'Illiquid stock must produce zero proven algo signals');
});

test('No-lookahead invariance: appending future bars never mutates historical signals', () => {
  const bars = buildReversalBars();
  const targetIdx = bars.length - 1;
  const before = evaluateProvenAlgosAt({
    bars,
    closes: bars.map((b) => b.close),
    ema20Series: computeEmaSeries(bars.map((b) => b.close), 20),
    idx: targetIdx,
    minAvgTurnCr: 0.2,
  });

  const extended = [
    ...bars,
    makeBar(41, 380, 420, 378, 415, 250000),
    makeBar(42, 415, 450, 390, 395, 310000),
    makeBar(43, 395, 396, 330, 332, 400000),
  ];
  const after = evaluateProvenAlgosAt({
    bars: extended,
    closes: extended.map((b) => b.close),
    ema20Series: computeEmaSeries(extended.map((b) => b.close), 20),
    idx: targetIdx,
    minAvgTurnCr: 0.2,
  });

  assert.deepEqual(after, before, 'Future bars must never leak backward into signal evaluation');
});

test('Degenerate short, zero-volume, and flat bars never throw or produce NaN/Infinity', () => {
  const shortBars = [makeBar(0, 100, 100, 100, 100, 0), makeBar(1, 100, 100, 100, 100, 0)];
  assert.deepEqual(
    evaluateProvenAlgosAt({
      bars: shortBars,
      closes: shortBars.map((b) => b.close),
      ema20Series: computeEmaSeries(shortBars.map((b) => b.close), 20),
      idx: 1,
      minAvgTurnCr: 0.2,
    }),
    []
  );

  const flatBars: OhlcBar[] = [];
  for (let i = 0; i < 45; i++) {
    flatBars.push(makeBar(i, 200, 200, 200, 200, 0));
  }
  const flatSigs = evaluateProvenAlgosAt({
    bars: flatBars,
    closes: flatBars.map((b) => b.close),
    ema20Series: computeEmaSeries(flatBars.map((b) => b.close), 20),
    idx: 44,
    minAvgTurnCr: 0.0,
  });
  for (const s of flatSigs) {
    assert.ok(Number.isFinite(s.score) && Number.isFinite(s.stopPctGross) && Number.isFinite(s.targetPctGross));
  }
});

test('getRecentBreakoutRetestWatch respects asOfDate and excludes future/open session bars', () => {
  // Build 42 bars where reversal triggers at idx 40 (date = 2026-12-21),
  // tight quiet pause holds on 2026-12-22, and a crash occurs on OPEN 2026-12-23
  const revBars = buildReversalBars();
  const realDates: string[] = [];
  for (let i = 0; i < revBars.length; i++) {
    const d = new Date('2026-10-15T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    realDates.push(d.toISOString().slice(0, 10));
  }
  const eodDate = '2026-12-22';
  const openTodayDate = '2026-12-23';
  const allDates = [...realDates, eodDate, openTodayDate];

  const byDate = new Map<string, Array<{
    symbol: string;
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    turnover: number;
    prev_close: number;
    diff_pct: number;
  }>>();

  revBars.forEach((b, i) => {
    const dt = realDates[i];
    const prevC = i > 0 ? revBars[i - 1].close : b.open;
    byDate.set(dt, [
      {
        symbol: 'TEST',
        date: dt,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        turnover: b.turnover,
        prev_close: prevC,
        diff_pct: ((b.close - prevC) / prevC) * 100,
      },
    ]);
  });
  // Quiet pause on EOD 2026-12-22 holding tightly near 376
  byDate.set(eodDate, [
    {
      symbol: 'TEST',
      date: eodDate,
      open: 375,
      high: 377,
      low: 373,
      close: 375,
      volume: 38000,
      turnover: 375 * 38000,
      prev_close: 376,
      diff_pct: -0.27,
    },
  ]);
  // Breakdown crash on OPEN 2026-12-23 (must be ignored when asOfDate = 2026-12-22!)
  byDate.set(openTodayDate, [
    {
      symbol: 'TEST',
      date: openTodayDate,
      open: 374,
      high: 374,
      low: 340,
      close: 341,
      volume: 120000,
      turnover: 341 * 120000,
      prev_close: 375,
      diff_pct: -9.07,
    },
  ]);

  const fakeStore = {
    getDates: () => allDates,
    getDayPrices: (d: string) => byDate.get(d) ?? [],
  } as unknown as MarketStore;

  const asOfEod = getRecentBreakoutRetestWatch(fakeStore, 5, eodDate);
  assert.equal(asOfEod.length, 1, 'Expected TEST on retest watch as of closed EOD 2026-12-22');
  assert.equal(asOfEod[0].symbol, 'TEST');
  assert.equal(asOfEod[0].sessionsAgo, 1);

  const includingCrash = getRecentBreakoutRetestWatch(fakeStore, 5);
  assert.equal(
    includingCrash.length,
    0,
    'Without asOfDate cutoff, 2026-12-23 open crash breaks the retest watch — proving cutoff prevents leakage'
  );
});

