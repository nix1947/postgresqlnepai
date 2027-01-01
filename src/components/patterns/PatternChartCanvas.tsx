import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type LineData,
  type SeriesAttachedParameter,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { Maximize2, Minimize2, SlidersHorizontal } from 'lucide-react';
import type { AnalyzerBar } from '../../types/analyzer';
import type { PatternDetectionCandidate, SinglePatternTimeframe } from '../../types/chartPatterns';

interface PatternChartCanvasProps {
  symbol: string;
  timeframe: SinglePatternTimeframe;
  bars: AnalyzerBar[];
  activePattern: PatternDetectionCandidate | null;
  showEmas?: boolean;
  showTradeLevels?: boolean;
  onOpenTradingViewPro?: () => void;
}

type ZoomWindow = '30' | '60' | '100' | 'ALL';

interface PrimitivePayload {
  bars: AnalyzerBar[];
  pattern: PatternDetectionCandidate | null;
  showTradeLevels: boolean;
  dark: boolean;
}

class PatternGeometryPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<'Candlestick' | 'Line', Time> | null = null;
  private _requestUpdate?: () => void;
  private _state: PrimitivePayload;

  constructor(initial: PrimitivePayload) {
    this._state = initial;
  }

  public updateState(next: PrimitivePayload): void {
    this._state = next;
    this._requestUpdate?.();
  }

  public attached(param: SeriesAttachedParameter<Time, 'Candlestick' | 'Line'>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  public detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = undefined;
  }

  public updateAllViews(): void {}

  public paneViews(): readonly IPrimitivePaneView[] {
    if (!this._chart || !this._series) return [];
    const chart = this._chart;
    const series = this._series;
    const state = this._state;

    const renderer: IPrimitivePaneRenderer = {
      draw(target) {
        target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          const { bars, pattern, showTradeLevels, dark } = state;
          if (!bars.length || !pattern) return;

          const timeScale = chart.timeScale();
          const lastBar = bars[bars.length - 1];
          const lastX = timeScale.timeToCoordinate(lastBar.date as Time);
          const rightEdge = Math.min(
            mediaSize.width - 6,
            lastX !== null ? lastX + 42 : mediaSize.width - 6
          );

          const xForDate = (dateStr: string, fallback: number): number => {
            const x = timeScale.timeToCoordinate(dateStr as Time);
            if (x !== null) return x;
            if (dateStr <= bars[0].date) return 0;
            return fallback;
          };

          const yForPrice = (price: number): number | null => series.priceToCoordinate(price);

          ctx.save();
          const geo = pattern.geometry;
          const isBull = pattern.direction === 'bullish';

          // 1. Entry Zone shaded band
          if (showTradeLevels && geo.entryZoneLow > 0 && geo.entryZoneHigh > 0) {
            const yTop = yForPrice(geo.entryZoneHigh);
            const yBot = yForPrice(geo.entryZoneLow);
            if (yTop !== null && yBot !== null) {
              const bandTop = Math.min(yTop, yBot);
              const bandH = Math.max(4, Math.abs(yBot - yTop));
              const startX = Math.max(0, rightEdge - Math.min(240, mediaSize.width * 0.35));
              ctx.fillStyle = isBull
                ? dark
                  ? 'rgba(22, 163, 74, 0.14)'
                  : 'rgba(22, 163, 74, 0.11)'
                : 'rgba(220, 38, 38, 0.12)';
              ctx.fillRect(startX, bandTop, Math.max(24, rightEdge - startX), bandH);
            }
          }

          // 2. Pattern Upper Boundary / Neckline
          if (geo.upperLine) {
            const x1 = xForDate(geo.upperLine.startDate, 0);
            const x2 = xForDate(geo.upperLine.endDate, rightEdge);
            const y1 = yForPrice(geo.upperLine.startPrice);
            const y2 = yForPrice(geo.upperLine.endPrice);
            if (y1 !== null && y2 !== null) {
              ctx.save();
              ctx.beginPath();
              ctx.strokeStyle = isBull ? '#2563eb' : '#dc2626';
              ctx.lineWidth = 2;
              ctx.setLineDash([6, 4]);
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();
              ctx.restore();
            }
          }

          // 3. Pattern Lower Boundary / Support Trendline
          if (geo.lowerLine) {
            const x1 = xForDate(geo.lowerLine.startDate, 0);
            const x2 = xForDate(geo.lowerLine.endDate, rightEdge);
            const y1 = yForPrice(geo.lowerLine.startPrice);
            const y2 = yForPrice(geo.lowerLine.endPrice);
            if (y1 !== null && y2 !== null) {
              ctx.save();
              ctx.beginPath();
              ctx.strokeStyle = isBull ? '#16a34a' : '#f59e0b';
              ctx.lineWidth = 2;
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();
              ctx.restore();
            }
          }

          // 4. Pattern Pivot Anchor Polyline & Nodes
          if (geo.points.length >= 2) {
            const coords = geo.points
              .map((pt) => ({
                x: xForDate(pt.date, rightEdge),
                y: yForPrice(pt.price),
                label: pt.label,
              }))
              .filter((c): c is { x: number; y: number; label: string | undefined } => c.y !== null);

            if (coords.length >= 2) {
              ctx.save();
              ctx.beginPath();
              ctx.strokeStyle = dark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(37, 99, 235, 0.45)';
              ctx.lineWidth = 1.4;
              ctx.setLineDash([3, 3]);
              ctx.moveTo(coords[0].x, coords[0].y);
              for (let i = 1; i < coords.length; i++) {
                ctx.lineTo(coords[i].x, coords[i].y);
              }
              ctx.stroke();
              ctx.restore();

              for (const c of coords) {
                ctx.beginPath();
                ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
                ctx.fillStyle = isBull ? '#2563eb' : '#dc2626';
                ctx.fill();
                ctx.strokeStyle = dark ? '#0f172a' : '#ffffff';
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
            }
          }

          ctx.restore();
        });
      },
    };

    return [{ renderer: () => renderer }];
  }
}

function computeEmaLine(bars: AnalyzerBar[], period: number): LineData<Time>[] {
  if (bars.length < Math.min(4, period)) return [];
  const k = 2 / (period + 1);
  let ema = bars[0].close;
  const out: LineData<Time>[] = [{ time: bars[0].date as Time, value: ema }];
  for (let i = 1; i < bars.length; i++) {
    ema = bars[i].close * k + ema * (1 - k);
    out.push({ time: bars[i].date as Time, value: Math.round(ema * 100) / 100 });
  }
  return out;
}

export const PatternChartCanvas: React.FC<PatternChartCanvasProps> = ({
  symbol,
  timeframe,
  bars,
  activePattern,
  showEmas = true,
  showTradeLevels = true,
  onOpenTradingViewPro,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const primitiveRef = useRef<PatternGeometryPrimitive | null>(null);

  const [hovered, setHovered] = useState<AnalyzerBar | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [chartStyle, setChartStyle] = useState<'candles' | 'line'>('candles');
  const [zoomWindow, setZoomWindow] = useState<ZoomWindow>('ALL');
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    setHovered(null);
  }, [symbol, timeframe]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen]);

  const barMap = useMemo(() => {
    const m = new Map<string, AnalyzerBar>();
    for (const b of bars) m.set(b.date, b);
    return m;
  }, [bars]);

  const activeBar = hovered ?? bars[bars.length - 1] ?? null;

  const applyZoom = (chart: IChartApi, targetZoom: ZoomWindow, count: number) => {
    if (count === 0 || targetZoom === 'ALL') {
      chart.timeScale().fitContent();
      return;
    }
    const n = Number(targetZoom);
    const from = Math.max(0, count - n);
    chart.timeScale().setVisibleLogicalRange({ from, to: count + 2 });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;

    const chartHeight = isFullscreen
      ? Math.max(460, Math.min(920, (typeof window !== 'undefined' ? window.innerHeight : 800) - 120))
      : 430;

    const textColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(51, 65, 85, 0.35)' : 'rgba(226, 232, 240, 0.8)';
    const borderColor = isDark ? '#1e293b' : '#e2e8f0';
    const bg = isDark ? '#0f172a' : '#ffffff';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: chartHeight,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor,
        timeVisible: false,
        rightOffset: 8,
      },
    });
    chartApiRef.current = chart;

    const mainSeries =
      chartStyle === 'line'
        ? chart.addSeries(
            LineSeries,
            { color: '#2563eb', lineWidth: 2, lastValueVisible: true },
            0
          )
        : chart.addSeries(
            CandlestickSeries,
            {
              upColor: '#16a34a',
              downColor: '#dc2626',
              borderUpColor: '#16a34a',
              borderDownColor: '#dc2626',
              wickUpColor: '#16a34a',
              wickDownColor: '#dc2626',
            },
            0
          );

    if (chartStyle === 'line') {
      const lineData: LineData<Time>[] = bars.map((b) => ({
        time: b.date as Time,
        value: b.close,
      }));
      (mainSeries as ISeriesApi<'Line', Time>).setData(lineData);
    } else {
      const candleData: CandlestickData<Time>[] = bars.map((b) => ({
        time: b.date as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }));
      (mainSeries as ISeriesApi<'Candlestick', Time>).setData(candleData);
    }

    const volSeries = chart.addSeries(
      HistogramSeries,
      { priceFormat: { type: 'volume' }, priceScaleId: 'volume' },
      0
    );
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const volData: HistogramData<Time>[] = bars.map((b) => ({
      time: b.date as Time,
      value: b.volume,
      color:
        b.close >= b.open
          ? isDark
            ? 'rgba(22, 163, 74, 0.35)'
            : 'rgba(22, 163, 74, 0.4)'
          : isDark
            ? 'rgba(220, 38, 38, 0.35)'
            : 'rgba(220, 38, 38, 0.4)',
    }));
    volSeries.setData(volData);

    if (showEmas) {
      const ema20 = computeEmaLine(bars, Math.min(20, Math.max(4, bars.length)));
      if (ema20.length > 0) {
        chart
          .addSeries(
            LineSeries,
            { color: '#d97706', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA20' },
            0
          )
          .setData(ema20);
      }
      if (bars.length >= 22) {
        const ema50 = computeEmaLine(bars, Math.min(50, bars.length));
        if (ema50.length > 0) {
          chart
            .addSeries(
              LineSeries,
              { color: '#6366f1', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: 'EMA50' },
              0
            )
            .setData(ema50);
        }
      }
    }

    if (activePattern && showTradeLevels) {
      const g = activePattern.geometry;
      const isBull = activePattern.direction === 'bullish';
      mainSeries.createPriceLine({
        price: g.necklinePrice,
        color: '#2563eb',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: isBull ? 'Trigger' : 'Neckline',
      });
      mainSeries.createPriceLine({
        price: g.idealEntry,
        color: '#0284c7',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'Entry',
      });
      mainSeries.createPriceLine({
        price: g.stopLoss,
        color: '#dc2626',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'SL',
      });
      mainSeries.createPriceLine({
        price: g.target1,
        color: '#16a34a',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'T1',
      });
      mainSeries.createPriceLine({
        price: g.target2,
        color: '#059669',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: 'T2',
      });

      const markersPlugin: ISeriesMarkersPluginApi<Time> = createSeriesMarkers(mainSeries, []);
      const barDateSet = new Set(bars.map((b) => b.date));
      const markers: SeriesMarker<Time>[] = g.points
        .filter((p) => barDateSet.has(p.date))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((p) => ({
          time: p.date as Time,
          position: isBull ? 'belowBar' : 'aboveBar',
          color: isBull ? '#2563eb' : '#dc2626',
          shape: 'circle',
          text: p.label || '',
        }));
      markersPlugin.setMarkers(markers);
    }

    const primitive = new PatternGeometryPrimitive({
      bars,
      pattern: activePattern,
      showTradeLevels,
      dark: isDark,
    });
    primitiveRef.current = primitive;
    mainSeries.attachPrimitive(primitive as unknown as ISeriesPrimitive<Time>);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHovered(null);
        return;
      }
      const key = String(param.time);
      setHovered(barMap.get(key) ?? null);
    });

    applyZoom(chart, zoomWindow, bars.length);

    let rafId = 0;
    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const w = el.clientWidth;
        if (w <= 0) return;
        const nextH = isFullscreen
          ? Math.max(460, Math.min(920, (typeof window !== 'undefined' ? window.innerHeight : 800) - 120))
          : 430;
        if (w !== lastW || nextH !== lastH) {
          lastW = w;
          lastH = nextH;
          chart.applyOptions({ width: w, height: nextH });
        }
      });
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      primitiveRef.current = null;
      chartApiRef.current = null;
      chart.remove();
    };
  }, [bars, activePattern, showEmas, showTradeLevels, isDark, barMap, isFullscreen, chartStyle, zoomWindow]);

  if (bars.length === 0) {
    return (
      <div className="h-[430px] flex items-center justify-center border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950 text-xs text-slate-500">
        No OHLCV sessions available for {symbol} ({timeframe}). Sync historical market data to render pattern candles.
      </div>
    );
  }

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-white dark:bg-slate-900 flex flex-col'
          : 'border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden'
      }
    >
      {/* Top Toolbar + OHLCV + Fullscreen Controls */}
      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            {symbol} · {timeframe}
          </span>
          {activeBar && (
            <>
              <span className="text-slate-500 dark:text-slate-400">{activeBar.date}</span>
              <span className="text-slate-600 dark:text-slate-300">
                O {activeBar.open.toFixed(1)}
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                H {activeBar.high.toFixed(1)}
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                L {activeBar.low.toFixed(1)}
              </span>
              <span
                className={`font-semibold ${
                  activeBar.close >= activeBar.open
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                C {activeBar.close.toFixed(1)}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Vol {Math.round(activeBar.volume).toLocaleString()}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zoom presets */}
          <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded overflow-hidden text-[11px] font-mono">
            {(['30', '60', '100', 'ALL'] as ZoomWindow[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoomWindow(z)}
                className={`px-2 py-1 transition-colors ${
                  zoomWindow === z
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {z === 'ALL' ? 'ALL' : `${z}B`}
              </button>
            ))}
          </div>

          {/* Chart style */}
          <button
            type="button"
            onClick={() => setChartStyle((s) => (s === 'candles' ? 'line' : 'candles'))}
            className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {chartStyle === 'candles' ? 'Candles' : 'Line'}
          </button>

          {onOpenTradingViewPro && !isFullscreen && (
            <button
              type="button"
              onClick={onOpenTradingViewPro}
              title="Switch to full TradingView terminal with drawing tools & 40+ indicators"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>TradingView Pro</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Expand Pattern Chart Full Screen'}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-slate-900 dark:bg-blue-600 text-white hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Full Screen</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Full Screen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Pattern Trigger & Entry Plan Strip */}
      {activePattern && (
        <div className="px-3.5 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 font-mono text-[11px] tabular-nums flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-blue-600 dark:text-blue-400 font-bold">
              {activePattern.pattern} ({activePattern.stage})
            </span>
            <span>
              Entry {activePattern.geometry.entryZoneLow.toFixed(1)}–{activePattern.geometry.entryZoneHigh.toFixed(1)}
            </span>
            <span>Trigger {activePattern.geometry.necklinePrice.toFixed(1)}</span>
            <span className="text-red-600 dark:text-red-400">
              SL {activePattern.geometry.stopLoss.toFixed(1)}
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              T1 {activePattern.geometry.target1.toFixed(1)} / T2 {activePattern.geometry.target2.toFixed(1)}
            </span>
          </div>
          <span className="font-semibold text-blue-600 dark:text-blue-400">
            Net R:R 1:{activePattern.netRrT1.toFixed(1)}
          </span>
        </div>
      )}

      <div
        ref={containerRef}
        className={isFullscreen ? 'w-full flex-1 min-h-[460px]' : 'w-full h-[430px]'}
      />
    </div>
  );
};
