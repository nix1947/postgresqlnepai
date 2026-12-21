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
  bars.push(makeBar(62, 305, 306, 297, 300, 50000));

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
  assert.ok((rsi2Sig.rsi2 ?? 99) <= 18);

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
  // Next 25 sessions ultra-tight coil around 400
  for (let i = 35; i < 60; i++) {
    const p = 400 + (i % 2 === 0 ? 1.5 : -1.5);
    bars.push(makeBar(i, p, p + 2, p - 2, p, 38000));
  }
  // Green release candle off mid-band (inside upper band before chasing)
  bars.push(makeBar(60, 400, 402.8, 399.5, 402.2, 58000));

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
