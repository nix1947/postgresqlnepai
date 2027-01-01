import type { CandlestickData, Time } from 'lightweight-charts';
import type { StockIntradayPoint } from '../types/liveMarket';

export type LiveChartTimeframe = 'intraday' | '5m' | '15m' | '1h' | '1D' | '1W' | '1M' | 'nepse';
export type LiveChartStyle = 'candles' | 'hollow' | 'heikin' | 'bars' | 'area' | 'line';

export interface OhlcvCandle {
  time: Time;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DailyBarLite {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export const LIVE_TIMEFRAME_OPTIONS: ReadonlyArray<{
  id: LiveChartTimeframe;
  label: string;
  hint: string;
}> = [
  { id: 'intraday', label: 'LIVE', hint: 'Raw live intraday ticks' },
  { id: '5m', label: '5m', hint: '5-minute OHLC candles from live ticks' },
  { id: '15m', label: '15m', hint: '15-minute OHLC candles from live ticks' },
  { id: '1h', label: '1h', hint: '1-hour OHLC candles from live ticks' },
  { id: '1D', label: '1D', hint: 'Daily OHLC candles' },
  { id: '1W', label: '1W', hint: 'Weekly OHLC candles (Mon–Fri)' },
  { id: '1M', label: '1M', hint: 'Monthly OHLC candles' },
  { id: 'nepse', label: 'NEPSE', hint: 'Live NEPSE index tape' },
];

export const LIVE_CHART_STYLE_OPTIONS: ReadonlyArray<{
  id: LiveChartStyle;
  label: string;
  hint: string;
}> = [
  { id: 'candles', label: 'Candles', hint: 'Standard OHLC candlesticks' },
  { id: 'hollow', label: 'Hollow', hint: 'Hollow green up / filled red down candles' },
  { id: 'heikin', label: 'Heikin-Ashi', hint: 'Smoothed trend candles (reduces noise)' },
  { id: 'bars', label: 'Bars', hint: 'Classic OHLC bar chart' },
  { id: 'area', label: 'Area', hint: 'Filled closing-price area chart' },
  { id: 'line', label: 'Line', hint: 'Clean closing-price line chart' },
];

export function isCandleTimeframe(tf: LiveChartTimeframe): boolean {
  return tf === '5m' || tf === '15m' || tf === '1h' || tf === '1D' || tf === '1W' || tf === '1M';
}

export function isIntradayTimeframe(tf: LiveChartTimeframe): boolean {
  return tf === 'intraday' || tf === '5m' || tf === '15m' || tf === '1h';
}

function parseClockMinutes(pt: StockIntradayPoint, fallbackIdx: number): {
  dayKey: string;
  totalMinutes: number;
  labelPrefix: string;
} {
  const dayKey =
    pt.timestamp && /^\d{4}-\d{2}-\d{2}/.test(pt.timestamp)
      ? pt.timestamp.slice(0, 10)
      : '2025-01-01';
  const parts = String(pt.timeLabel || '')
    .split(':')
    .map((x) => Number(x));
  if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    const hh = Math.max(0, Math.min(23, Math.floor(parts[0])));
    const mm = Math.max(0, Math.min(59, Math.floor(parts[1])));
    return { dayKey, totalMinutes: hh * 60 + mm, labelPrefix: dayKey };
  }
  const d = pt.timestamp ? new Date(pt.timestamp) : null;
  if (d && Number.isFinite(d.getTime())) {
    return {
      dayKey,
      totalMinutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
      labelPrefix: dayKey,
    };
  }
  return {
    dayKey,
    totalMinutes: 11 * 60 + fallbackIdx,
    labelPrefix: dayKey,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Resamples raw live intraday ticks into real OHLCV candles of `bucketMinutes` (5, 15, or 60).
 * Never fabricates missing intervals — only returns buckets that contain real trades/ticks.
 */
export function resampleIntradayTicks(
  ticks: StockIntradayPoint[],
  bucketMinutes: 5 | 15 | 60
): OhlcvCandle[] {
  if (!ticks || ticks.length === 0) return [];

  const buckets = new Map<
    string,
    {
      sortSec: number;
      label: string;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }
  >();

  ticks.forEach((pt, idx) => {
    const ltp = Number(pt.ltp);
    if (!Number.isFinite(ltp) || ltp <= 0) return;
    const { dayKey, totalMinutes } = parseClockMinutes(pt, idx);
    const flooredMin = Math.floor(totalMinutes / bucketMinutes) * bucketMinutes;
    const hh = Math.floor(flooredMin / 60);
    const mm = flooredMin % 60;
    const [yr, mo, dy] = dayKey.split('-').map(Number);
    const sortSec = Math.floor(
      Date.UTC(
        Number.isFinite(yr) ? yr : 2025,
        Number.isFinite(mo) ? mo - 1 : 0,
        Number.isFinite(dy) ? dy : 1,
        hh,
        mm,
        0
      ) / 1000
    );
    const key = `${dayKey}-${pad2(hh)}:${pad2(mm)}`;
    const volDelta = Math.max(0, Number(pt.volumeDelta) || 0);

    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        sortSec,
        label: `${pad2(hh)}:${pad2(mm)}`,
        open: ltp,
        high: ltp,
        low: ltp,
        close: ltp,
        volume: volDelta,
      });
    } else {
      if (ltp > existing.high) existing.high = ltp;
      if (ltp < existing.low) existing.low = ltp;
      existing.close = ltp;
      existing.volume += volDelta;
    }
  });

  return [...buckets.values()]
    .sort((a, b) => a.sortSec - b.sortSec)
    .map((b) => ({
      time: b.sortSec as Time,
      label: b.label,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
}

function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const day = dt.getUTCDay() || 7; // Monday=1 .. Sunday=7
  dt.setUTCDate(dt.getUTCDate() - (day - 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Resamples daily OHLCV bars into 1D, 1W (Monday-aligned), or 1M bars.
 */
export function resampleDailyBars(
  bars: DailyBarLite[],
  timeframe: '1D' | '1W' | '1M'
): OhlcvCandle[] {
  if (!bars || bars.length === 0) return [];
  const seen = new Set<string>();
  const clean = bars
    .filter((b) => b.date && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((b) => {
      if (seen.has(b.date)) return false;
      seen.add(b.date);
      return true;
    })
    .map((b) => ({
      date: b.date.slice(0, 10),
      open: b.open > 0 ? b.open : b.close,
      high: Math.max(b.high > 0 ? b.high : b.close, b.open > 0 ? b.open : b.close, b.close),
      low: Math.min(b.low > 0 ? b.low : b.close, b.open > 0 ? b.open : b.close, b.close),
      close: b.close,
      volume: Math.max(0, Number(b.volume) || 0),
    }));

  if (timeframe === '1D') {
    return clean.map((b) => ({
      time: b.date as Time,
      label: b.date,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
  }

  const groups = new Map<
    string,
    {
      time: string;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }
  >();

  for (const b of clean) {
    const key = timeframe === '1W' ? getIsoWeekKey(b.date) : `${b.date.slice(0, 7)}-01`;
    const cur = groups.get(key);
    if (!cur) {
      groups.set(key, {
        time: b.date,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      });
    } else {
      cur.time = b.date; // label with latest session inside that week/month
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }

  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, g]) => ({
      time: g.time as Time,
      label: g.time,
      open: g.open,
      high: g.high,
      low: g.low,
      close: g.close,
      volume: g.volume,
    }));
}

/**
 * Exact textbook Heikin-Ashi candle transformation for cleaner trend reading.
 */
export function toHeikinAshiCandles(candles: CandlestickData[]): CandlestickData[] {
  const out: CandlestickData[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const prev = out[i - 1];
    const haOpen = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    out.push({
      time: c.time,
      open: +haOpen.toFixed(2),
      high: +haHigh.toFixed(2),
      low: +haLow.toFixed(2),
      close: +haClose.toFixed(2),
    });
  }
  return out;
}
