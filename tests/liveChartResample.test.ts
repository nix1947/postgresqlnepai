import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { StockIntradayPoint } from '../src/types/liveMarket';
import {
  isCandleTimeframe,
  isIntradayTimeframe,
  resampleDailyBars,
  resampleIntradayTicks,
  toHeikinAshiCandles,
} from '../src/utils/liveChartResample';

function makeTick(
  timestamp: string,
  timeLabel: string,
  ltp: number,
  volumeDelta = 0
): StockIntradayPoint {
  return {
    timestamp,
    timeLabel,
    ltp,
    high: ltp,
    low: ltp,
    volume: volumeDelta,
    turnover: ltp * volumeDelta,
    volumeDelta,
    turnoverDelta: ltp * volumeDelta,
    changePct: 0,
  };
}

describe('liveChartResample helpers', () => {
  it('classifies candle and intraday timeframes accurately', () => {
    assert.equal(isCandleTimeframe('5m'), true);
    assert.equal(isCandleTimeframe('15m'), true);
    assert.equal(isCandleTimeframe('1h'), true);
    assert.equal(isCandleTimeframe('1D'), true);
    assert.equal(isCandleTimeframe('1W'), true);
    assert.equal(isCandleTimeframe('1M'), true);
    assert.equal(isCandleTimeframe('intraday'), false);
    assert.equal(isCandleTimeframe('nepse'), false);

    assert.equal(isIntradayTimeframe('intraday'), true);
    assert.equal(isIntradayTimeframe('5m'), true);
    assert.equal(isIntradayTimeframe('15m'), true);
    assert.equal(isIntradayTimeframe('1h'), true);
    assert.equal(isIntradayTimeframe('1D'), false);
    assert.equal(isIntradayTimeframe('1W'), false);
    assert.equal(isIntradayTimeframe('1M'), false);
    assert.equal(isIntradayTimeframe('nepse'), false);
  });

  it('resamples intraday ticks into exact 5m, 15m, and 1h OHLCV candles', () => {
    const ticks: StockIntradayPoint[] = [
      makeTick('2027-01-01T13:28:02Z', '13:28:02', 560, 100),
      makeTick('2027-01-01T13:29:15Z', '13:29:15', 566, 250),
      makeTick('2027-01-01T13:29:50Z', '13:29:50', 558, 50),
      makeTick('2027-01-01T13:30:10Z', '13:30:10', 562, 120),
      makeTick('2027-01-01T13:34:59Z', '13:34:59', 568, 80),
      makeTick('2027-01-01T14:05:00Z', '14:05:00', 570, 300),
      makeTick('2027-01-01T14:06:00Z', '14:06:00', 0, 999), // invalid ltp ignored
    ];

    const bars5m = resampleIntradayTicks(ticks, 5);
    assert.equal(bars5m.length, 3);
    assert.equal(bars5m[0].label, '13:25');
    assert.deepEqual(
      { o: bars5m[0].open, h: bars5m[0].high, l: bars5m[0].low, c: bars5m[0].close, v: bars5m[0].volume },
      { o: 560, h: 566, l: 558, c: 558, v: 400 }
    );
    assert.equal(bars5m[1].label, '13:30');
    assert.deepEqual(
      { o: bars5m[1].open, h: bars5m[1].high, l: bars5m[1].low, c: bars5m[1].close, v: bars5m[1].volume },
      { o: 562, h: 568, l: 562, c: 568, v: 200 }
    );
    assert.equal(bars5m[2].label, '14:05');
    assert.equal(bars5m[2].volume, 300);

    const bars15m = resampleIntradayTicks(ticks, 15);
    assert.equal(bars15m.length, 3);
    assert.equal(bars15m[0].label, '13:15');
    assert.equal(bars15m[1].label, '13:30');
    assert.equal(bars15m[2].label, '14:00');

    const bars1h = resampleIntradayTicks(ticks, 60);
    assert.equal(bars1h.length, 2);
    assert.equal(bars1h[0].label, '13:00');
    assert.deepEqual(
      { o: bars1h[0].open, h: bars1h[0].high, l: bars1h[0].low, c: bars1h[0].close, v: bars1h[0].volume },
      { o: 560, h: 568, l: 558, c: 568, v: 600 }
    );
    assert.equal(bars1h[1].label, '14:00');
    assert.equal(bars1h[1].volume, 300);
  });

  it('keeps multi-day intraday ticks separate and sorted chronologically', () => {
    const ticks: StockIntradayPoint[] = [
      makeTick('2027-01-02T11:01:00Z', '11:01:00', 605, 50),
      makeTick('2027-01-01T14:55:00Z', '14:55:00', 600, 100),
    ];
    const bars = resampleIntradayTicks(ticks, 5);
    assert.equal(bars.length, 2);
    assert.equal(bars[0].close, 600);
    assert.equal(bars[1].close, 605);
    assert.ok(Number(bars[0].time) < Number(bars[1].time));
  });

  it('returns empty array for empty or invalid tick inputs', () => {
    assert.deepEqual(resampleIntradayTicks([], 5), []);
    assert.deepEqual(
      resampleIntradayTicks([makeTick('2027-01-01T11:00:00Z', '11:00', -10, 5)], 5),
      []
    );
  });

  it('resamples daily bars into 1D, Monday-aligned 1W, and 1M with deduplication', () => {
    const daily = [
      // Week 1 (Mon 2027-01-04 .. Fri 2027-01-08)
      { date: '2027-01-06', open: 105, high: 112, low: 104, close: 110, volume: 200 },
      { date: '2027-01-04', open: 100, high: 106, low: 98, close: 105, volume: 100 },
      { date: '2027-01-04', open: 999, high: 999, low: 1, close: 999, volume: 999 }, // duplicate ignored
      { date: '2027-01-08', open: 110, high: 115, low: 108, close: 113, volume: 150 },
      // Week 2 (Mon 2027-01-11)
      { date: '2027-01-11', open: 113, high: 120, low: 112, close: 118, volume: 300 },
      // Next month (2027-02-01)
      { date: '2027-02-01', open: 118, high: 125, low: 116, close: 122, volume: 400 },
    ];

    const d = resampleDailyBars(daily, '1D');
    assert.equal(d.length, 5);
    assert.equal(d[0].label, '2027-01-04');
    assert.equal(d[0].open, 100);

    const w = resampleDailyBars(daily, '1W');
    assert.equal(w.length, 3);
    assert.equal(w[0].label, '2027-01-08');
    assert.deepEqual(
      { o: w[0].open, h: w[0].high, l: w[0].low, c: w[0].close, v: w[0].volume },
      { o: 100, h: 115, l: 98, c: 113, v: 450 }
    );
    assert.equal(w[1].label, '2027-01-11');
    assert.equal(w[2].label, '2027-02-01');

    const m = resampleDailyBars(daily, '1M');
    assert.equal(m.length, 2);
    assert.equal(m[0].label, '2027-01-11');
    assert.deepEqual(
      { o: m[0].open, h: m[0].high, l: m[0].low, c: m[0].close, v: m[0].volume },
      { o: 100, h: 120, l: 98, c: 118, v: 750 }
    );
    assert.equal(m[1].label, '2027-02-01');
  });

  it('computes exact Heikin-Ashi candles', () => {
    const ha = toHeikinAshiCandles([
      { time: '2027-01-04', open: 100, high: 110, low: 95, close: 105 },
      { time: '2027-01-05', open: 106, high: 120, low: 104, close: 118 },
    ]);
    assert.equal(ha.length, 2);
    assert.deepEqual(ha[0], {
      time: '2027-01-04',
      open: 102.5,
      high: 110,
      low: 95,
      close: 102.5,
    });
    assert.deepEqual(ha[1], {
      time: '2027-01-05',
      open: 102.5,
      high: 120,
      low: 102.5,
      close: 112,
    });
  });
});
