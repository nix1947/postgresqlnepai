import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type CandlestickData,
  type HistogramData,
  type LineData,
  type Time,
} from 'lightweight-charts';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  CandlestickChart,
  CheckCircle2,
  Compass,
  GitCompare,
  Layers,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { useCompareList, useWatchlist } from '../../hooks/useWatchlist';
import type {
  LiveChartWorkbenchResponse,
  LiveSetupsResponse,
  LiveStockDeepDive,
  LiveStockQuantum,
  LiveTerminalSnapshot,
  OrderBookDepthSnapshot,
  PaperTradingState,
  PositionSizingResult,
} from '../../types/liveMarket';
import type { ProAlphaOverviewResponse } from '../../types/proAlpha';
import type { StockMutualFundSignal } from '../../types/mutualFund';
import { formatCrore, formatInt, formatNum, formatPct } from '../../utils/format';
import type { LiveThemeTokens } from './liveTheme';

interface ProLiveWorkstationProps {
  snapshot: LiveTerminalSnapshot;
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  selectedSector: string;
  onFilterSector: (sec: string) => void;
  setupsData: LiveSetupsResponse | null;
  paperState: PaperTradingState | null;
  proAlpha: ProAlphaOverviewResponse | null;
  theme: LiveThemeTokens;
  onRefreshPaper: () => void;
  onAcknowledgeAlerts: () => void;
  onOpenDeepDive: (sym: string) => void;
  onOpenValuation: (sym: string) => void;
  onInspectSymbol: (sym: string) => void;
  onInspectInAnalyzer: (sym: string) => void;
}

type ScannerMode = 'alpha' | 'buy_ready' | 'rvol' | 'vwap' | 'circuit' | 'watchlist';
type BreakoutHorizon = 'all' | '60d' | '20d' | 'coil';
type ChartViewMode = 'daily' | 'weekly' | 'intraday';
type BottomDockTab = 'positions' | 'setups' | 'alerts';

interface CrosshairReadout {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

interface BreakoutTrendRead {
  horizon: '60d' | '20d' | 'coil' | 'trend' | null;
  horizonDays: number | null;
  buyable: boolean;
  label: string;
  rankTier: number;
}

function formatNptClock(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 19);
  }
}

function pressureCue(stock: LiveStockQuantum): { label: string; tone: 'pos' | 'neg' | 'warn' | 'muted' } {
  if (stock.changePct >= 8.5) return { label: 'UpperBand', tone: 'pos' };
  if (stock.changePct <= -8.5) return { label: 'LowerBand', tone: 'neg' };
  if (stock.breakoutWatch.stage === 'Breaking Out') return { label: 'Breakout', tone: 'pos' };
  if (stock.directionalPressure === 'Buying Pressure') return { label: 'Accum', tone: 'pos' };
  if (stock.directionalPressure === 'Selling Pressure') return { label: 'Distrib', tone: 'neg' };
  if (stock.directionalPressure === 'Absorption / Flat Volume') return { label: 'Absorb', tone: 'warn' };
  return { label: stock.activityState, tone: 'muted' };
}

function classifyBreakoutAndTrend(
  stock: LiveStockQuantum,
  liveSetup?: { direction: string; confirmationTier: string; indicators: { ema20: number | null; ema50: number | null } } | null,
  proSetup?: { aboveSma20: boolean; aboveSma50: boolean; upDownVol20: number; volumeGatePassed: boolean } | null,
  severeWash?: boolean
): BreakoutTrendRead {
  const high60 = stock.breakoutWatch.high60d;
  const high20 = stock.breakoutWatch.high20d;
  const dist20 = stock.breakoutWatch.distTo20dHighPct;
  const volStrong = stock.rvol >= 1.35 || stock.rto >= 1.35;
  const volBuilding = stock.rvol >= 1.2 || stock.rto >= 1.2;

  const is60dBrk = high60 !== null && high60 > 0 && stock.ltp >= high60 * 0.995 && volStrong;
  const is20dBrk =
    (high20 !== null && high20 > 0 && stock.ltp >= high20 * 0.995 && volStrong) ||
    (stock.breakoutWatch.stage === 'Breaking Out' && stock.breakoutWatch.volumeConfirmed);
  const isCoil20 =
    dist20 !== null && dist20 >= -2.2 && dist20 < -0.3 && (volBuilding || stock.closePosPct >= 65);

  const aboveVwap = stock.vwap === null || stock.vwap <= 0 || stock.ltp >= stock.vwap * 0.997;
  const trendConfirmed =
    Boolean(proSetup?.aboveSma20 && proSetup?.aboveSma50) ||
    Boolean(
      liveSetup &&
        liveSetup.direction === 'Long Setup' &&
        liveSetup.confirmationTier !== 'Speculative' &&
        (liveSetup.indicators.ema20 === null || stock.ltp >= liveSetup.indicators.ema20 * 0.995)
    );

  const tradableNow =
    !severeWash &&
    stock.turnover >= 1_500_000 &&
    stock.changePct > 0.2 &&
    stock.changePct < 8.5 &&
    aboveVwap &&
    stock.closePosPct >= 55;

  if (is60dBrk && tradableNow) {
    return {
      horizon: '60d',
      horizonDays: 60,
      buyable: true,
      label: trendConfirmed ? '60D Brk · Trend Buy' : '60D Brk · Vol Buy',
      rankTier: trendConfirmed ? 5 : 4,
    };
  }
  if (is20dBrk && tradableNow) {
    return {
      horizon: '20d',
      horizonDays: 20,
      buyable: true,
      label: trendConfirmed ? '20D Brk · Trend Buy' : '20D Brk · Vol Buy',
      rankTier: trendConfirmed ? 4 : 3,
    };
  }
  if (isCoil20 && trendConfirmed && tradableNow) {
    return {
      horizon: 'coil',
      horizonDays: 20,
      buyable: true,
      label: '20D Coil · Trend',
      rankTier: 2,
    };
  }
  if (trendConfirmed && volStrong && tradableNow) {
    return {
      horizon: 'trend',
      horizonDays: 20,
      buyable: true,
      label: 'Trend · Vol Continuation',
      rankTier: 1,
    };
  }
  if (is60dBrk) {
    return { horizon: '60d', horizonDays: 60, buyable: false, label: '60D Brk (Extended/Watch)', rankTier: 0 };
  }
  if (is20dBrk) {
    return { horizon: '20d', horizonDays: 20, buyable: false, label: '20D Brk (Watch)', rankTier: 0 };
  }
  return { horizon: null, horizonDays: null, buyable: false, label: '', rankTier: 0 };
}

export const ProLiveWorkstation: React.FC<ProLiveWorkstationProps> = ({
  snapshot,
  selectedSymbol,
  onSelectSymbol,
  selectedSector,
  onFilterSector,
  setupsData,
  paperState,
  proAlpha,
  theme,
  onRefreshPaper,
  onAcknowledgeAlerts,
  onOpenDeepDive,
  onOpenValuation,
  onInspectSymbol,
  onInspectInAnalyzer,
}) => {
  const [scannerMode, setScannerMode] = useState<ScannerMode>('alpha');
  const [breakoutHorizon, setBreakoutHorizon] = useState<BreakoutHorizon>('all');
  const [scannerQuery, setScannerQuery] = useState('');
  const [chartMode, setChartMode] = useState<ChartViewMode>('daily');
  const [showEma2050, setShowEma2050] = useState(true);
  const [showEma200, setShowEma200] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showPivots, setShowPivots] = useState(true);
  const [showVwap, setShowVwap] = useState(true);
  const [showSetupLines, setShowSetupLines] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomDockTab>('setups');

  const [workbench, setWorkbench] = useState<LiveChartWorkbenchResponse | null>(null);
  const [workbenchLoading, setWorkbenchLoading] = useState(false);
  const [stockDeep, setStockDeep] = useState<LiveStockDeepDive | null>(null);
  const [depth, setDepth] = useState<OrderBookDepthSnapshot | null>(null);
  const [depthLoading, setDepthLoading] = useState(false);

  const [entryInput, setEntryInput] = useState('');
  const [stopInput, setStopInput] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [budgetInput, setBudgetInput] = useState('');
  const [sizing, setSizing] = useState<PositionSizingResult | null>(null);
  const [sizingLoading, setSizingLoading] = useState(false);
  const [executingBuy, setExecutingBuy] = useState(false);
  const [closingPosId, setClosingPosId] = useState<string | null>(null);
  const [ticketFeedback, setTicketFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [hoverBar, setHoverBar] = useState<CrosshairReadout | null>(null);
  const [mfSignals, setMfSignals] = useState<Record<string, StockMutualFundSignal>>({});

  useEffect(() => {
    fetch('/api/mutual-funds/signals')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (body?.signals) setMfSignals(body.signals as Record<string, StockMutualFundSignal>);
      })
      .catch(() => null);
  }, []);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const { watchlist, hasSymbol, toggleSymbol } = useWatchlist();
  const { hasCompare, toggleCompare } = useCompareList();

  const liveSetupMap = useMemo(() => {
    const m = new Map<string, NonNullable<LiveSetupsResponse['setups']>[number]>();
    for (const s of setupsData?.setups ?? []) {
      if (!m.has(s.symbol)) m.set(s.symbol, s);
    }
    return m;
  }, [setupsData?.setups]);

  const proSetupMap = useMemo(() => {
    const m = new Map<string, NonNullable<ProAlphaOverviewResponse['setups']>[number]>();
    for (const s of proAlpha?.setups ?? []) m.set(s.symbol, s);
    return m;
  }, [proAlpha?.setups]);

  const washAlertMap = useMemo(() => {
    const m = new Map<string, NonNullable<ProAlphaOverviewResponse['washAlerts']>[number]>();
    for (const w of proAlpha?.washAlerts ?? []) m.set(w.symbol, w);
    return m;
  }, [proAlpha?.washAlerts]);

  const breakoutClassificationMap = useMemo(() => {
    const m = new Map<string, BreakoutTrendRead>();
    for (const s of snapshot.stocks) {
      const wash = washAlertMap.get(s.symbol);
      m.set(
        s.symbol,
        classifyBreakoutAndTrend(
          s,
          liveSetupMap.get(s.symbol),
          proSetupMap.get(s.symbol),
          wash?.riskVerdict === 'Severe Artificial Churn'
        )
      );
    }
    return m;
  }, [snapshot.stocks, liveSetupMap, proSetupMap, washAlertMap]);

  const buyReadyCount = useMemo(() => {
    let cnt = 0;
    for (const s of snapshot.stocks) {
      if (selectedSector !== 'ALL' && s.sector !== selectedSector) continue;
      if (breakoutClassificationMap.get(s.symbol)?.buyable) cnt += 1;
    }
    return cnt;
  }, [snapshot.stocks, selectedSector, breakoutClassificationMap]);

  const activeStock = useMemo(
    () => snapshot.stocks.find((s) => s.symbol === selectedSymbol) ?? snapshot.stocks[0] ?? null,
    [snapshot.stocks, selectedSymbol]
  );

  const activeSymbol = activeStock?.symbol ?? selectedSymbol;

  const matchedSetup = useMemo(
    () => setupsData?.setups.find((s) => s.symbol === activeSymbol) ?? null,
    [setupsData?.setups, activeSymbol]
  );

  const symbolWashAlert = useMemo(
    () => proAlpha?.washAlerts.find((w) => w.symbol === activeSymbol) ?? null,
    [proAlpha?.washAlerts, activeSymbol]
  );

  const symbolStealthSignal = useMemo(
    () => proAlpha?.stealthSignals.find((s) => s.symbol === activeSymbol) ?? null,
    [proAlpha?.stealthSignals, activeSymbol]
  );

  // Top scrolling/clickable Tape Ribbon items (turnover + circuit movers)
  const ribbonStocks = useMemo(() => {
    const active = snapshot.stocks.filter((s) => s.ltp > 0 && s.turnover > 0);
    const byTurnover = [...active].sort((a, b) => b.turnover - a.turnover).slice(0, 10);
    const circuits = active
      .filter((s) => Math.abs(s.changePct) >= 7.5 && !byTurnover.some((t) => t.symbol === s.symbol))
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
      .slice(0, 6);
    return [...byTurnover, ...circuits];
  }, [snapshot.stocks]);

  // Left rail scanner queue
  const scannerList = useMemo(() => {
    const q = scannerQuery.trim().toUpperCase();
    const wlSet = new Set(watchlist);

    const list = snapshot.stocks.filter((s) => {
      if (selectedSector !== 'ALL' && s.sector !== selectedSector) return false;
      if (q && !s.symbol.includes(q) && !s.companyName.toUpperCase().includes(q)) return false;
      if (scannerMode === 'watchlist') return wlSet.has(s.symbol);
      if (s.ltp <= 0 || s.turnover < 200_000) return false;
      if (scannerMode === 'buy_ready') {
        const cls = breakoutClassificationMap.get(s.symbol);
        if (!cls?.buyable) return false;
        if (breakoutHorizon === '60d') return cls.horizon === '60d';
        if (breakoutHorizon === '20d') return cls.horizon === '20d' || cls.horizon === '60d';
        if (breakoutHorizon === 'coil') return cls.horizon === 'coil';
        return true;
      }
      if (scannerMode === 'rvol') return s.rvol >= 1.3;
      if (scannerMode === 'vwap') return s.vwap !== null && s.ltp >= s.vwap && s.changePct > 0;
      if (scannerMode === 'circuit') return Math.abs(s.changePct) >= 5.0;
      return true;
    });

    list.sort((a, b) => {
      if (scannerMode === 'buy_ready') {
        const ca = breakoutClassificationMap.get(a.symbol)?.rankTier ?? 0;
        const cb = breakoutClassificationMap.get(b.symbol)?.rankTier ?? 0;
        if (cb !== ca) return cb - ca;
        return b.rvol - a.rvol || b.turnover - a.turnover;
      }
      if (scannerMode === 'rvol') return b.rvol - a.rvol || b.turnover - a.turnover;
      if (scannerMode === 'vwap') return b.directionalPressureScore - a.directionalPressureScore || b.rvol - a.rvol;
      if (scannerMode === 'circuit') return Math.abs(b.changePct) - Math.abs(a.changePct) || b.turnover - a.turnover;
      if (scannerMode === 'watchlist') return b.turnover - a.turnover;
      return b.compositeOpportunityScore - a.compositeOpportunityScore || b.turnover - a.turnover;
    });

    return list.slice(0, 80);
  }, [
    snapshot.stocks,
    scannerQuery,
    scannerMode,
    breakoutHorizon,
    selectedSector,
    watchlist,
    breakoutClassificationMap,
  ]);

  // Fetch Chart Workbench + Intraday Series for selected symbol
  useEffect(() => {
    if (!activeSymbol) return;
    let cancelled = false;
    setWorkbenchLoading(true);
    const tfParam = chartMode === 'weekly' ? '1W' : '1D';

    Promise.all([
      fetch(`/api/live/chart-workbench/${encodeURIComponent(activeSymbol)}?tf=${tfParam}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/live/stock/${encodeURIComponent(activeSymbol)}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([wb, deep]) => {
      if (cancelled) return;
      if (wb) setWorkbench(wb as LiveChartWorkbenchResponse);
      if (deep) setStockDeep(deep as LiveStockDeepDive);
      setWorkbenchLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeSymbol, chartMode]);

  // Live refresh of Order Book Depth (L2 Bid/Ask)
  const refreshDepth = useCallback(async (sym: string) => {
    setDepthLoading(true);
    try {
      const res = await fetch(`/api/live/depth/${encodeURIComponent(sym)}`);
      if (res.ok) {
        const body = (await res.json()) as OrderBookDepthSnapshot;
        setDepth(body);
      }
    } catch {
      // keep existing depth if transient network hiccup
    } finally {
      setDepthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSymbol) return;
    void refreshDepth(activeSymbol);
    if (snapshot.summary.marketStatus !== 'OPEN') return;
    const timer = setInterval(() => {
      void refreshDepth(activeSymbol);
    }, 8000);
    return () => clearInterval(timer);
  }, [activeSymbol, snapshot.summary.marketStatus, refreshDepth]);

  // Sync ticket inputs when active symbol changes
  useEffect(() => {
    if (!activeStock) return;
    setTicketFeedback(null);
    const ideal = matchedSetup?.entryZone.ideal ?? activeStock.ltp;
    const stop =
      matchedSetup?.stopLoss ??
      Math.round((activeStock.low > 0 ? activeStock.low * 0.985 : activeStock.ltp * 0.96) * 10) / 10;
    const target =
      matchedSetup?.targets[0] ?? Math.round(activeStock.ltp * 1.07 * 10) / 10;

    setEntryInput(String(ideal));
    setStopInput(String(stop));
    setTargetInput(String(target));
  }, [activeSymbol]);

  // Calculate Position Sizing on backend whenever order inputs change
  const runPositionSize = useCallback(
    async (sym: string, entryVal: string, stopVal: string, targetVal: string, budgetVal: string) => {
      const entryNum = Number(entryVal);
      const stopNum = Number(stopVal);
      const targetNum = Number(targetVal);
      if (!sym || !Number.isFinite(entryNum) || entryNum <= 0) return;

      setSizingLoading(true);
      try {
        const res = await fetch('/api/live/paper/size', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: sym,
            entryPrice: entryNum,
            stopLoss: Number.isFinite(stopNum) && stopNum > 0 ? stopNum : entryNum * 0.96,
            targetPrice: Number.isFinite(targetNum) && targetNum > 0 ? targetNum : entryNum * 1.07,
            customBudgetNpr: Number(budgetVal) > 0 ? Number(budgetVal) : undefined,
          }),
        });
        if (res.ok) {
          setSizing((await res.json()) as PositionSizingResult);
        }
      } finally {
        setSizingLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void runPositionSize(activeSymbol, entryInput, stopInput, targetInput, budgetInput);
    }, 180);
    return () => clearTimeout(t);
  }, [activeSymbol, entryInput, stopInput, targetInput, budgetInput, runPositionSize]);

  // Keyboard shortcuts: / to focus ticker search, Up/Down arrows to step scanner
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (isInput || scannerList.length === 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const idx = scannerList.findIndex((s) => s.symbol === activeSymbol);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % scannerList.length
            : (idx - 1 + scannerList.length) % scannerList.length;
        onSelectSymbol(scannerList[nextIdx].symbol);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scannerList, activeSymbol, onSelectSymbol]);

  // Lightweight Charts rendering (Candlestick/Area + Indicators + Crosshair Legend)
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const bars = workbench?.analyzer.bars ?? stockDeep?.dailyBars ?? [];
    const intraday = stockDeep?.intradaySeries ?? [];

    if (chartMode === 'intraday' && intraday.length < 2 && bars.length === 0) return;
    if (chartMode !== 'intraday' && bars.length === 0 && !activeStock) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: theme.chartBg },
        textColor: theme.chartText,
        fontFamily: 'JetBrains Mono, monospace',
      },
      grid: {
        vertLines: { color: theme.chartGrid },
        horzLines: { color: theme.chartGrid },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: theme.chartBorder },
      timeScale: { borderColor: theme.chartBorder, timeVisible: true },
      width: container.clientWidth || 680,
      height: 360,
    });

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    if (chartMode === 'intraday' && intraday.length >= 2) {
      const area = chart.addSeries(AreaSeries, {
        lineColor: theme.isDark ? '#38bdf8' : '#0284c7',
        topColor: theme.isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(2, 132, 199, 0.2)',
        bottomColor: 'rgba(56, 189, 248, 0.02)',
        lineWidth: 2,
      });

      const lineData: LineData<Time>[] = intraday.map((pt) => ({
        time: Math.floor(Date.parse(pt.timestamp) / 1000) as Time,
        value: pt.ltp,
      }));
      const volData: HistogramData<Time>[] = intraday.map((pt) => ({
        time: Math.floor(Date.parse(pt.timestamp) / 1000) as Time,
        value: Math.max(0, pt.volumeDelta),
        color: pt.changePct >= 0 ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)',
      }));

      area.setData(lineData);
      volSeries.setData(volData);

      if (showVwap && activeStock?.vwap && activeStock.vwap > 0) {
        area.createPriceLine({
          price: activeStock.vwap,
          color: '#f59e0b',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'VWAP',
        });
      }
      if (activeStock && activeStock.prevClose > 0) {
        area.createPriceLine({
          price: activeStock.prevClose,
          color: '#64748b',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'Prev Close',
        });
      }

      chart.timeScale().fitContent();
    } else {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderVisible: false,
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
      });

      const candleData: CandlestickData<Time>[] = bars.map((b) => ({
        time: b.date as Time,
        open: b.open || b.close,
        high: b.high || b.close,
        low: b.low || b.close,
        close: b.close,
      }));
      const volData: HistogramData<Time>[] = bars.map((b) => ({
        time: b.date as Time,
        value: b.volume,
        color: b.close >= (b.open || b.close) ? 'rgba(16, 185, 129, 0.36)' : 'rgba(244, 63, 94, 0.36)',
      }));

      candleSeries.setData(candleData);
      volSeries.setData(volData);

      const ind = workbench?.indicators;
      if (ind && showEma2050) {
        if (ind.ema20.length > 0) {
          const s20 = chart.addSeries(LineSeries, {
            color: '#38bdf8',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          s20.setData(ind.ema20.map((p) => ({ time: p.time as Time, value: p.value })));
        }
        if (ind.ema50.length > 0) {
          const s50 = chart.addSeries(LineSeries, {
            color: '#f59e0b',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          s50.setData(ind.ema50.map((p) => ({ time: p.time as Time, value: p.value })));
        }
      }

      if (ind && showEma200 && ind.ema200.length > 0) {
        const s200 = chart.addSeries(LineSeries, {
          color: '#a855f7',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        s200.setData(ind.ema200.map((p) => ({ time: p.time as Time, value: p.value })));
      }

      if (ind && showBollinger && ind.bbUpper.length > 0 && ind.bbLower.length > 0) {
        const bbUp = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const bbLo = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbUp.setData(ind.bbUpper.map((p) => ({ time: p.time as Time, value: p.value })));
        bbLo.setData(ind.bbLower.map((p) => ({ time: p.time as Time, value: p.value })));
      }

      if (showVwap && activeStock?.vwap && activeStock.vwap > 0) {
        candleSeries.createPriceLine({
          price: activeStock.vwap,
          color: '#0ea5e9',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'VWAP',
        });
      }

      if (showPivots && ind?.pivots) {
        candleSeries.createPriceLine({
          price: ind.pivots.r1,
          color: 'rgba(244, 63, 94, 0.65)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'R1',
        });
        candleSeries.createPriceLine({
          price: ind.pivots.s1,
          color: 'rgba(16, 185, 129, 0.65)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'S1',
        });
      }

      if (showSetupLines) {
        const entryN = Number(entryInput);
        const stopN = Number(stopInput);
        const tgtN = Number(targetInput);
        if (Number.isFinite(tgtN) && tgtN > 0) {
          candleSeries.createPriceLine({
            price: tgtN,
            color: '#10b981',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'Target',
          });
        }
        if (Number.isFinite(entryN) && entryN > 0) {
          candleSeries.createPriceLine({
            price: entryN,
            color: '#3b82f6',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'Entry',
          });
        }
        if (Number.isFinite(stopN) && stopN > 0) {
          candleSeries.createPriceLine({
            price: stopN,
            color: '#f43f5e',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'Stop',
          });
        }
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoverBar(null);
          return;
        }
        const seriesVal = param.seriesData.get(candleSeries) as CandlestickData<Time> | undefined;
        const volVal = param.seriesData.get(volSeries) as HistogramData<Time> | undefined;
        if (seriesVal) {
          setHoverBar({
            time: String(param.time),
            open: seriesVal.open,
            high: seriesVal.high,
            low: seriesVal.low,
            close: seriesVal.close,
            volume: volVal?.value,
          });
        }
      });

      const barCount = candleData.length;
      if (barCount > 75) {
        chart.timeScale().setVisibleLogicalRange({ from: barCount - 75, to: barCount + 2 });
      } else {
        chart.timeScale().fitContent();
      }
    }

    const ro = new ResizeObserver(() => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth || 680 });
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      setHoverBar(null);
      chart.remove();
    };
  }, [
    workbench,
    stockDeep,
    activeStock,
    chartMode,
    showEma2050,
    showEma200,
    showBollinger,
    showPivots,
    showVwap,
    showSetupLines,
    entryInput,
    stopInput,
    targetInput,
    theme,
  ]);

  const handleExecutePaperOrder = async () => {
    if (!activeStock || !sizing || sizing.recommendedShares <= 0) return;
    setExecutingBuy(true);
    setTicketFeedback(null);
    try {
      const res = await fetch('/api/live/paper/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: activeStock.symbol,
          companyName: activeStock.companyName,
          sector: activeStock.sector,
          shares: sizing.recommendedShares,
          entryPrice: sizing.entryPrice,
          stopLoss: sizing.stopLoss,
          invalidationLevel: matchedSetup?.invalidationLevel ?? sizing.stopLoss,
          targets:
            matchedSetup?.targets && matchedSetup.targets.length > 0
              ? matchedSetup.targets
              : [sizing.targetPrice],
          setupType: matchedSetup?.signalType ?? 'Manual',
          confirmationTier: matchedSetup?.confirmationTier ?? 'Manual',
          notes: matchedSetup
            ? `Workstation Ticket (${matchedSetup.confirmationTier} ${matchedSetup.signalType})`
            : `Workstation Manual Ticket @ Rs ${sizing.entryPrice}`,
          tags: ['Pro Workstation', activeStock.sector],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setTicketFeedback({
        ok: true,
        text: `Filled paper buy: ${sizing.recommendedShares} sh ${activeStock.symbol} @ Rs ${sizing.entryPrice.toFixed(1)} (SL ${sizing.stopLoss.toFixed(1)}).`,
      });
      onRefreshPaper();
      setBottomTab('positions');
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Paper order execution failed.',
      });
    } finally {
      setExecutingBuy(false);
    }
  };

  const handleClosePosition = async (posId: string, sym: string) => {
    setClosingPosId(posId);
    try {
      const res = await fetch(`/api/live/paper/close/${encodeURIComponent(posId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exitReason: 'Manual Exit' }),
      });
      if (res.ok) {
        setTicketFeedback({ ok: true, text: `Closed ${sym} paper position at live market LTP.` });
        onRefreshPaper();
      }
    } finally {
      setClosingPosId(null);
    }
  };

  // Compute day range marker percentage for activeStock
  const rangePosPct = useMemo(() => {
    if (!activeStock || activeStock.high <= activeStock.low) return 50;
    return Math.max(
      0,
      Math.min(100, ((activeStock.ltp - activeStock.low) / (activeStock.high - activeStock.low)) * 100)
    );
  }, [activeStock]);

  const activeBreakoutRead = useMemo(
    () => (activeStock ? breakoutClassificationMap.get(activeStock.symbol) ?? null : null),
    [activeStock, breakoutClassificationMap]
  );

  const indSummary = workbench?.indicators.summary;
  const maxBookQty = useMemo(() => {
    if (!depth) return 1;
    return Math.max(
      1,
      ...depth.bids.map((b) => b.quantity),
      ...depth.asks.map((a) => a.quantity)
    );
  }, [depth]);

  const lastBar = useMemo(() => {
    const bars = workbench?.analyzer.bars ?? stockDeep?.dailyBars ?? [];
    return bars.length > 0 ? bars[bars.length - 1] : null;
  }, [workbench, stockDeep]);

  const openPositions = paperState?.openPositions ?? [];
  const activeSetups = setupsData?.setups ?? [];
  const recentAlerts = snapshot.alerts.slice(0, 20);
  const unreadAlerts = snapshot.alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="space-y-3">
      {/* 1. Market Tape Ticker Ribbon (Click any stock to sync entire workstation) */}
      <div
        className={`border rounded-lg px-3 py-2 flex items-center justify-between gap-3 overflow-x-auto ${theme.sectionCard}`}
      >
        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono">
          <span className={`font-semibold ${theme.accentText}`}>LIVE TAPE</span>
          <span className={theme.subtleText}>|</span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto flex-1">
          {ribbonStocks.map((s) => {
            const isSelected = s.symbol === activeSymbol;
            return (
              <button
                key={s.symbol}
                type="button"
                onClick={() => onSelectSymbol(s.symbol)}
                className={`px-2 py-1 rounded border text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  isSelected
                    ? theme.activeChip
                    : `${theme.subSurface} ${theme.subSurfaceHover}`
                }`}
              >
                <span className={`font-bold ${theme.headingText}`}>{s.symbol}</span>
                <span className={theme.bodyText}>{formatNum(s.ltp, 1)}</span>
                <span className={s.changePct >= 0 ? theme.positiveText : theme.negativeText}>
                  {formatPct(s.changePct)}
                </span>
              </button>
            );
          })}
        </div>

        <div className={`hidden xl:flex items-center gap-2 text-[10px] font-mono shrink-0 ${theme.subtleText}`}>
          <span>[/] Search</span>
          <span>·</span>
          <span>[↑/↓] Step</span>
        </div>
      </div>

      {/* 2. Synchronized 3-Pane Institutional Desk */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
        {/* LEFT RAIL: Scanner & Watchlist Queue */}
        <aside className={`xl:col-span-3 border rounded-lg flex flex-col overflow-hidden ${theme.sectionCard}`}>
          <div className={`p-2.5 border-b space-y-2 ${theme.border}`}>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${theme.mutedText}`} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={scannerQuery}
                  onChange={(e) => setScannerQuery(e.target.value)}
                  placeholder="Ticker or company (/)…"
                  aria-label="Filter workstation scanner symbols"
                  className={`w-full pl-8 pr-2.5 py-1.5 text-xs font-mono rounded border focus:outline-none focus:border-blue-500 ${theme.inputBg}`}
                />
              </div>
              {selectedSector !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onFilterSector('ALL')}
                  className={`px-2 py-1.5 text-[10px] font-mono rounded border whitespace-nowrap ${theme.activeChip}`}
                  title="Clear sector filter"
                >
                  {selectedSector.slice(0, 6)} ✕
                </button>
              )}
            </div>

            <div className={`flex flex-wrap items-center gap-1 p-1 rounded border text-[11px] ${theme.segmentedBg}`}>
              {(
                [
                  ['alpha', 'Alpha'],
                  ['buy_ready', `Buy Ready (${buyReadyCount})`],
                  ['rvol', 'RVOL'],
                  ['vwap', 'VWAP+'],
                  ['circuit', '±5%'],
                  ['watchlist', `Watch (${watchlist.length})`],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setScannerMode(mode)}
                  className={`py-1 px-2 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
                    scannerMode === mode ? theme.activeTab : theme.inactiveTab
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {scannerMode === 'buy_ready' && (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
                  {(
                    [
                      ['all', 'All (20D/60D)'],
                      ['60d', '60D Brk'],
                      ['20d', '20D Brk'],
                      ['coil', '20D Coil'],
                    ] as const
                  ).map(([h, label]) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setBreakoutHorizon(h)}
                      className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap shrink-0 ${
                        breakoutHorizon === h ? theme.activeChip : theme.inactiveChip
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className={`text-[10px] leading-snug ${theme.mutedText}`}>
                  Pro Standard: 20D/60D high breakout or coil + RVOL &ge; 1.35x + above VWAP/Trend + &lt;8.5% (buyable).
                </div>
              </div>
            )}
          </div>

          {/* Scanner Table Header */}
          <div
            className={`px-3 py-1.5 border-b text-[10px] font-mono uppercase grid grid-cols-12 gap-1 ${theme.tableHeader}`}
          >
            <span className="col-span-5">Symbol · Setup</span>
            <span className="col-span-2 text-right">LTP</span>
            <span className="col-span-2 text-right">%Chg</span>
            <span className="col-span-3 text-right">RVOL · TO</span>
          </div>

          {/* Scanner Rows */}
          <div className={`flex-1 overflow-y-auto max-h-[600px] divide-y ${theme.divider}`}>
            {scannerList.length === 0 ? (
              <div className={`p-5 text-xs text-center ${theme.mutedText}`}>
                {scannerMode === 'buy_ready'
                  ? 'No stocks currently pass all multi-day volume breakout + trend + non-circuit gates. Try switching to All (20D/60D) or RVOL.'
                  : 'No live scrips match the current scanner preset or sector filter.'}
              </div>
            ) : (
              scannerList.map((s) => {
                const selected = s.symbol === activeSymbol;
                const brk = breakoutClassificationMap.get(s.symbol);
                const cue = pressureCue(s);
                const cueText = brk?.label
                  ? brk.label
                  : `${cue.label} · ${s.sector.split(' ')[0]}`;
                const cueClass = brk?.buyable
                  ? theme.positiveText
                  : cue.tone === 'pos'
                    ? theme.positiveText
                    : cue.tone === 'neg'
                      ? theme.negativeText
                      : cue.tone === 'warn'
                        ? theme.warningText
                        : theme.subtleText;
                return (
                  <button
                    key={s.symbol}
                    type="button"
                    onClick={() => onSelectSymbol(s.symbol)}
                    className={`w-full text-left px-3 py-2 grid grid-cols-12 gap-1 items-center transition-colors ${
                      selected
                        ? theme.isDark
                          ? 'bg-blue-950/60'
                          : 'bg-blue-50/90'
                        : theme.tableRowHover
                    }`}
                  >
                    <div className="col-span-5 min-w-0">
                      <div className="flex items-center gap-1">
                        <span
                          className={`font-mono text-xs font-bold truncate ${
                            selected ? theme.accentText : theme.headingText
                          }`}
                        >
                          {s.symbol}
                        </span>
                        {hasSymbol(s.symbol) && (
                          <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 shrink-0" />
                        )}
                        {mfSignals[s.symbol]?.isTopHolding && (
                          <span className={`text-[9px] font-mono font-semibold shrink-0 ${theme.accentText}`}>
                            MF
                          </span>
                        )}
                      </div>
                      <div className={`text-[10px] truncate ${cueClass}`}>
                        {cueText}
                      </div>
                    </div>

                    <div className={`col-span-2 text-right font-mono text-xs tabular-nums font-semibold ${theme.bodyText}`}>
                      {formatNum(s.ltp, 1)}
                    </div>

                    <div
                      className={`col-span-2 text-right font-mono text-[11px] tabular-nums font-semibold ${
                        s.changePct >= 0 ? theme.positiveText : theme.negativeText
                      }`}
                    >
                      {s.changePct >= 0 ? '+' : ''}
                      {s.changePct.toFixed(1)}%
                    </div>

                    <div className={`col-span-3 text-right font-mono text-[10px] tabular-nums ${theme.mutedText}`}>
                      <div className={s.rvol >= 1.8 ? theme.accentText : ''}>{s.rvol.toFixed(1)}x</div>
                      <div>{formatCrore(s.turnover, 1)}Cr</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* CENTER VIEWPORT: Synchronized Pro Chart + Intraday Tape */}
        <main className={`xl:col-span-6 border rounded-lg flex flex-col overflow-hidden ${theme.sectionCard}`}>
          {activeStock && (
            <>
              {/* Symbol Telemetry Bar */}
              <div className={`px-4 py-3 border-b space-y-2.5 ${theme.border}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className={`font-display text-lg font-bold tracking-tight ${theme.headingText}`}>
                        {activeStock.symbol}
                      </h3>
                      <span className={`text-xs truncate max-w-[230px] ${theme.mutedText}`}>
                        {activeStock.companyName}
                      </span>
                      <span className={`text-[11px] font-mono ${theme.subtleText}`}>
                        · {activeStock.sector}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-baseline gap-3 mt-1 font-mono tabular-nums">
                      <span className={`text-xl font-bold ${theme.headingText}`}>
                        Rs {formatNum(activeStock.ltp, 1)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-sm font-semibold ${
                          activeStock.changePct >= 0 ? theme.positiveText : theme.negativeText
                        }`}
                      >
                        {activeStock.changePct >= 0 ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {activeStock.absChange >= 0 ? '+' : ''}
                        {formatNum(activeStock.absChange, 1)} ({formatPct(activeStock.changePct)})
                      </span>
                      {activeStock.vwap && activeStock.vwap > 0 && (
                        <span className={`text-xs ${theme.mutedText}`}>
                          VWAP Rs {formatNum(activeStock.vwap, 1)}{' '}
                          <span
                            className={
                              (activeStock.vwapSpreadPct ?? 0) >= 0
                                ? theme.positiveText
                                : theme.negativeText
                            }
                          >
                            ({formatPct(activeStock.vwapSpreadPct)})
                          </span>
                        </span>
                      )}
                      {mfSignals[activeStock.symbol] && mfSignals[activeStock.symbol].fundsHoldingCount > 0 && (
                        <span
                          className={`text-xs font-semibold ${
                            mfSignals[activeStock.symbol].isTopHoldingByValue || mfSignals[activeStock.symbol].isTopHolding
                              ? theme.accentText
                              : theme.mutedText
                          }`}
                        >
                          {mfSignals[activeStock.symbol].valueTopLabel ??
                            mfSignals[activeStock.symbol].topHoldingLabel ??
                            `MF (${mfSignals[activeStock.symbol].fundsHoldingCount}/${mfSignals[activeStock.symbol].totalSchemesInMonth})`}
                          {mfSignals[activeStock.symbol].totalValueCr !== null
                            ? ` · Rs ${mfSignals[activeStock.symbol].totalValueCr!.toFixed(1)} Cr`
                            : ''}
                          {mfSignals[activeStock.symbol].isMonthFav
                            ? ' · Month Fav'
                            : mfSignals[activeStock.symbol].confluenceLabel === 'Strong Bullish'
                              ? ' · MF+Broker Bullish'
                              : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Single-Line Action Bar */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleSymbol(activeStock.symbol)}
                      title="Toggle Watchlist"
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap ${
                        hasSymbol(activeStock.symbol) ? theme.activeChip : `${theme.subSurface} ${theme.bodyText}`
                      }`}
                    >
                      <Star
                        className={`w-3 h-3 ${
                          hasSymbol(activeStock.symbol) ? 'fill-amber-400 text-amber-400' : ''
                        }`}
                      />
                      <span>Watch</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCompare(activeStock.symbol)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap ${
                        hasCompare(activeStock.symbol) ? theme.activeChip : `${theme.subSurface} ${theme.bodyText}`
                      }`}
                    >
                      <GitCompare className="w-3 h-3" />
                      <span>Cmp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectInAnalyzer(activeStock.symbol)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap ${theme.subSurface} ${theme.bodyText} ${theme.subSurfaceHover}`}
                    >
                      <CandlestickChart className="w-3 h-3" />
                      <span>Analyzer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenValuation(activeStock.symbol)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap ${theme.subSurface} ${theme.bodyText} ${theme.subSurfaceHover}`}
                    >
                      <Scale className="w-3 h-3" />
                      <span>Valuation</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDeepDive(activeStock.symbol)}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border whitespace-nowrap ${theme.subSurface} ${theme.accentText} ${theme.subSurfaceHover}`}
                    >
                      <Compass className="w-3 h-3" />
                      <span>Deep Dive</span>
                    </button>
                  </div>
                </div>

                {/* Day Range & Micro Telemetry Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                  <div className="col-span-2 sm:col-span-2 flex flex-col justify-center gap-1">
                    <div className={`flex justify-between text-[10px] ${theme.mutedText}`}>
                      <span>L {formatNum(activeStock.low, 1)}</span>
                      <span>Day Range ({activeStock.closePosPct.toFixed(0)}%)</span>
                      <span>H {formatNum(activeStock.high, 1)}</span>
                    </div>
                    <div className={`h-1.5 rounded-full relative ${theme.barTrack}`}>
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-sky-500 border border-white dark:border-slate-950"
                        style={{ left: `calc(${rangePosPct}% - 5px)` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${theme.mutedText}`}>Turnover · Trades</div>
                    <div className={`font-semibold ${theme.headingText}`}>
                      Rs {formatCrore(activeStock.turnover)} Cr · {formatInt(activeStock.transactions)}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${theme.mutedText}`}>RVOL · RTO</div>
                    <div className={`font-semibold ${activeStock.rvol >= 1.8 ? theme.positiveText : theme.headingText}`}>
                      {activeStock.rvol.toFixed(2)}x · {activeStock.rto.toFixed(2)}x
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${theme.mutedText}`}>20D / 60D High</div>
                    <div className={`font-semibold truncate ${theme.headingText}`}>
                      {activeStock.breakoutWatch.high20d !== null
                        ? `${formatNum(activeStock.breakoutWatch.high20d, 0)} / ${
                            activeStock.breakoutWatch.high60d !== null
                              ? formatNum(activeStock.breakoutWatch.high60d, 0)
                              : '—'
                          }`
                        : '—'}
                      {activeStock.breakoutWatch.distTo20dHighPct !== null && (
                        <span
                          className={`ml-1 text-[10px] ${
                            activeStock.breakoutWatch.distTo20dHighPct >= 0
                              ? theme.positiveText
                              : theme.mutedText
                          }`}
                        >
                          ({formatPct(activeStock.breakoutWatch.distTo20dHighPct)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] ${theme.mutedText}`}>
                      {activeBreakoutRead?.label ? 'Breakout · Trend' : 'Liquidity Tier'}
                    </div>
                    <div
                      className={`font-semibold truncate ${
                        activeBreakoutRead?.buyable
                          ? theme.positiveText
                          : activeBreakoutRead?.label
                            ? theme.warningText
                            : theme.bodyText
                      }`}
                    >
                      {activeBreakoutRead?.label || activeStock.liquidityTier}
                    </div>
                  </div>
                </div>
              </div>

              {/* Chart Toolbar */}
              <div
                className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] ${theme.border} ${theme.subSurface}`}
              >
                <div className={`inline-flex p-0.5 rounded border ${theme.segmentedBg}`}>
                  {(
                    [
                      ['daily', 'Daily + Live 1D'],
                      ['weekly', 'Weekly 1W'],
                      ['intraday', `Intraday (${stockDeep?.intradaySeries.length ?? 0})`],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setChartMode(m)}
                      className={`px-2 py-0.5 rounded font-mono transition-colors whitespace-nowrap ${
                        chartMode === m ? theme.activeTab : theme.inactiveTab
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1 font-mono">
                  {(
                    [
                      ['EMA 20/50', showEma2050, () => setShowEma2050((v) => !v)],
                      ['EMA 200', showEma200, () => setShowEma200((v) => !v)],
                      ['VWAP', showVwap, () => setShowVwap((v) => !v)],
                      ['Pivots', showPivots, () => setShowPivots((v) => !v)],
                      ['BB', showBollinger, () => setShowBollinger((v) => !v)],
                      ['SL/TP', showSetupLines, () => setShowSetupLines((v) => !v)],
                    ] as const
                  ).map(([label, active, toggle]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={toggle}
                      className={`px-2 py-0.5 rounded border transition-colors whitespace-nowrap ${
                        active ? theme.activeChip : theme.inactiveChip
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Chart Canvas with Live OHLCV Crosshair Legend */}
              <div className="relative flex-1 min-h-[360px]">
                <div className="px-3 pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {hoverBar ? (
                      <>
                        <span className={theme.mutedText}>{hoverBar.time}</span>
                        <span className={theme.bodyText}>O {formatNum(hoverBar.open, 1)}</span>
                        <span className={theme.positiveText}>H {formatNum(hoverBar.high, 1)}</span>
                        <span className={theme.negativeText}>L {formatNum(hoverBar.low, 1)}</span>
                        <span className={`font-semibold ${theme.headingText}`}>
                          C {formatNum(hoverBar.close, 1)}
                        </span>
                        {hoverBar.volume !== undefined && (
                          <span className={theme.mutedText}>Vol {formatInt(hoverBar.volume)}</span>
                        )}
                      </>
                    ) : lastBar ? (
                      <>
                        <span className={theme.mutedText}>{lastBar.date}</span>
                        <span className={theme.bodyText}>O {formatNum(lastBar.open, 1)}</span>
                        <span className={theme.positiveText}>H {formatNum(lastBar.high, 1)}</span>
                        <span className={theme.negativeText}>L {formatNum(lastBar.low, 1)}</span>
                        <span className={`font-semibold ${theme.headingText}`}>
                          C {formatNum(lastBar.close, 1)}
                        </span>
                        <span className={theme.mutedText}>Vol {formatInt(lastBar.volume)}</span>
                      </>
                    ) : (
                      <span className={theme.mutedText}>Waiting for chart bars…</span>
                    )}
                  </div>

                  {indSummary && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className={theme.mutedText}>
                        RSI14{' '}
                        <span
                          className={`font-semibold ${
                            (indSummary.latestRsi14 ?? 50) >= 65
                              ? theme.positiveText
                              : (indSummary.latestRsi14 ?? 50) <= 35
                                ? theme.negativeText
                                : theme.headingText
                          }`}
                        >
                          {indSummary.latestRsi14 !== null ? indSummary.latestRsi14.toFixed(1) : '—'}
                        </span>
                      </span>
                      <span className={theme.mutedText}>
                        MACD{' '}
                        <span
                          className={`font-semibold ${
                            (indSummary.latestMacdHist ?? 0) >= 0
                              ? theme.positiveText
                              : theme.negativeText
                          }`}
                        >
                          {indSummary.latestMacdHist !== null
                            ? `${indSummary.latestMacdHist >= 0 ? '+' : ''}${indSummary.latestMacdHist.toFixed(2)}`
                            : '—'}
                        </span>
                      </span>
                      <span className={theme.accentText}>{indSummary.emaStackLabel}</span>
                    </div>
                  )}
                </div>

                {workbenchLoading && !workbench ? (
                  <div className="h-[340px] flex items-center justify-center text-xs font-mono text-slate-400">
                    Loading chart &amp; technical structure for {activeSymbol}…
                  </div>
                ) : chartMode === 'intraday' && (stockDeep?.intradaySeries.length ?? 0) < 2 ? (
                  <div className={`h-[340px] flex flex-col items-center justify-center gap-2 p-6 text-center text-xs ${theme.mutedText}`}>
                    <span>
                      Intraday session curve requires at least 2 recorded live ticks ({stockDeep?.intradaySeries.length ?? 0} captured so far for {snapshot.summary.tradingDate}).
                    </span>
                    <button
                      type="button"
                      onClick={() => setChartMode('daily')}
                      className={`px-3 py-1 rounded border text-[11px] font-medium ${theme.activeChip}`}
                    >
                      Switch to Daily + Live Candle
                    </button>
                  </div>
                ) : (
                  <div ref={chartContainerRef} className="w-full h-[360px]" />
                )}
              </div>

              {/* Intraday Session Impulse Strip */}
              <div className={`px-4 py-2.5 border-t space-y-1.5 ${theme.border} ${theme.subSurface}`}>
                <div className="flex items-center justify-between text-[11px]">
                  <span className={`font-semibold flex items-center gap-1.5 ${theme.headingText}`}>
                    <Activity className={`w-3.5 h-3.5 ${theme.accentText}`} />
                    Session Flow Pulses &amp; Intraday Tape ({snapshot.pulses.length} intervals)
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(activeStock.symbol)}
                    className={`font-medium hover:underline ${theme.accentText}`}
                  >
                    Open Floorsheet &amp; Brokers →
                  </button>
                </div>

                {snapshot.pulses.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-1.5 text-[10px] font-mono tabular-nums">
                    {snapshot.pulses.slice(-5).map((p) => (
                      <div
                        key={p.timestamp}
                        className={`px-2 py-1 rounded border ${theme.sectionCard}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={theme.mutedText}>{p.timeLabel}</span>
                          <span className={p.advancers >= p.decliners ? theme.positiveText : theme.negativeText}>
                            {p.advancers}↑/{p.decliners}↓
                          </span>
                        </div>
                        <div className="flex items-center justify-between mt-0.5">
                          <span className={theme.headingText}>+{formatCrore(p.turnoverDelta, 1)}Cr</span>
                          {p.topContributorSymbol && (
                            <button
                              type="button"
                              onClick={() => onSelectSymbol(p.topContributorSymbol!)}
                              className={`hover:underline ${theme.accentText}`}
                            >
                              {p.topContributorSymbol}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={`text-[11px] ${theme.mutedText}`}>
                    Live interval pulses accumulate every minute while the feed streams.
                  </div>
                )}
              </div>
            </>
          )}
        </main>

        {/* RIGHT RAIL: Level-2 Order Book DOM + Direct Execution Ticket + Confluence */}
        <aside className={`xl:col-span-3 border rounded-lg flex flex-col divide-y overflow-hidden ${theme.sectionCard} ${theme.divider}`}>
          {/* Panel A: Live NEPSE Level-2 Order Book DOM */}
          <div className="p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className={`font-display text-xs font-bold ${theme.headingText}`}>
                  Level-2 Order Book ({activeSymbol})
                </h4>
                <div className={`text-[10px] font-mono tabular-nums ${theme.mutedText}`}>
                  {depth?.available
                    ? `Spread ${depth.spreadNpr !== null ? `Rs ${depth.spreadNpr.toFixed(1)}` : '—'} (${depth.spreadPct?.toFixed(2) ?? '—'}%) · ${depth.pressureLabel}`
                    : 'Live NEPSE L2 Market Depth'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshDepth(activeSymbol)}
                disabled={depthLoading}
                title="Refresh Level-2 Order Book"
                className={`p-1.5 rounded border transition-colors ${theme.subSurface} ${theme.mutedText} ${theme.subSurfaceHover}`}
              >
                <RefreshCw className={`w-3 h-3 ${depthLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {depth?.available ? (
              <>
                {/* Buy vs Sell Imbalance Gauge */}
                <div className="space-y-1 text-[10px] font-mono tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className={theme.positiveText}>Buy {formatInt(depth.totalBuyQty)}</span>
                    <span className={theme.mutedText}>
                      Ratio {depth.bidAskRatio !== null ? `${depth.bidAskRatio.toFixed(2)}x` : '—'}
                    </span>
                    <span className={theme.negativeText}>Sell {formatInt(depth.totalSellQty)}</span>
                  </div>
                  <div className={`h-1.5 rounded overflow-hidden flex ${theme.barTrack}`}>
                    <div
                      className="bg-emerald-500"
                      style={{
                        width: `${
                          depth.totalBuyQty + depth.totalSellQty > 0
                            ? (depth.totalBuyQty / (depth.totalBuyQty + depth.totalSellQty)) * 100
                            : 50
                        }%`,
                      }}
                    />
                    <div
                      className="bg-rose-500"
                      style={{
                        width: `${
                          depth.totalBuyQty + depth.totalSellQty > 0
                            ? (depth.totalSellQty / (depth.totalBuyQty + depth.totalSellQty)) * 100
                            : 50
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {/* Split Ladder: Asks & Bids (Click price to copy to Entry Ticket) */}
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                  {/* Bids */}
                  <div className="space-y-0.5">
                    <div className={`flex justify-between text-[10px] pb-0.5 border-b ${theme.border} ${theme.mutedText}`}>
                      <span>Ord · Qty</span>
                      <span>Bid</span>
                    </div>
                    {depth.bids.length === 0 ? (
                      <div className={`text-[10px] py-2 ${theme.subtleText}`}>No resting bids</div>
                    ) : (
                      depth.bids.slice(0, 5).map((lvl, idx) => {
                        const pct = Math.min(100, (lvl.quantity / maxBookQty) * 100);
                        return (
                          <button
                            key={`bid-${idx}`}
                            type="button"
                            onClick={() => setEntryInput(String(lvl.price))}
                            title="Click to set Entry Price"
                            className="w-full relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden hover:ring-1 hover:ring-emerald-500/60"
                          >
                            <div
                              className="absolute inset-y-0 right-0 bg-emerald-500/15"
                              style={{ width: `${pct}%` }}
                            />
                            <span className={`relative z-10 text-[10px] ${theme.mutedText}`}>
                              {lvl.orders} · {formatInt(lvl.quantity)}
                            </span>
                            <span className={`relative z-10 font-semibold ${theme.positiveText}`}>
                              {lvl.price.toFixed(1)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Asks */}
                  <div className="space-y-0.5">
                    <div className={`flex justify-between text-[10px] pb-0.5 border-b ${theme.border} ${theme.mutedText}`}>
                      <span>Ask</span>
                      <span>Qty · Ord</span>
                    </div>
                    {depth.asks.length === 0 ? (
                      <div className={`text-[10px] py-2 ${theme.subtleText}`}>No resting asks</div>
                    ) : (
                      depth.asks.slice(0, 5).map((lvl, idx) => {
                        const pct = Math.min(100, (lvl.quantity / maxBookQty) * 100);
                        return (
                          <button
                            key={`ask-${idx}`}
                            type="button"
                            onClick={() => setEntryInput(String(lvl.price))}
                            title="Click to set Entry Price"
                            className="w-full relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden hover:ring-1 hover:ring-rose-500/60"
                          >
                            <div
                              className="absolute inset-y-0 left-0 bg-rose-500/15"
                              style={{ width: `${pct}%` }}
                            />
                            <span className={`relative z-10 font-semibold ${theme.negativeText}`}>
                              {lvl.price.toFixed(1)}
                            </span>
                            <span className={`relative z-10 text-[10px] ${theme.mutedText}`}>
                              {formatInt(lvl.quantity)} · {lvl.orders}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className={`text-[11px] leading-relaxed p-2 rounded border ${theme.subSurface} ${theme.mutedText}`}>
                {depth?.reason || 'Order book depth populates automatically while NEPSE trading is open.'}
              </div>
            )}
          </div>

          {/* Panel B: Direct Position Sizing & Paper Order Ticket */}
          <div className="p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className={`font-display text-xs font-bold flex items-center gap-1.5 ${theme.headingText}`}>
                <Calculator className={`w-3.5 h-3.5 ${theme.accentText}`} />
                Execution Ticket ({activeSymbol})
              </h4>
              {matchedSetup && (
                <span className={`text-[10px] font-mono ${theme.positiveText}`}>
                  {matchedSetup.confirmationTier} · {matchedSetup.confidenceScore}/100
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <label className="space-y-0.5">
                <span className={`block text-[10px] ${theme.mutedText}`}>Entry (Rs)</span>
                <input
                  type="number"
                  step="0.1"
                  value={entryInput}
                  onChange={(e) => setEntryInput(e.target.value)}
                  className={`w-full px-2 py-1 rounded border text-xs tabular-nums focus:outline-none focus:border-blue-500 ${theme.inputBg}`}
                />
              </label>
              <label className="space-y-0.5">
                <span className={`block text-[10px] ${theme.mutedText}`}>Stop-Loss (Rs)</span>
                <input
                  type="number"
                  step="0.1"
                  value={stopInput}
                  onChange={(e) => setStopInput(e.target.value)}
                  className={`w-full px-2 py-1 rounded border text-xs tabular-nums focus:outline-none focus:border-blue-500 ${theme.inputBg}`}
                />
              </label>
              <label className="space-y-0.5">
                <span className={`block text-[10px] ${theme.mutedText}`}>Target 1 (Rs)</span>
                <input
                  type="number"
                  step="0.1"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className={`w-full px-2 py-1 rounded border text-xs tabular-nums focus:outline-none focus:border-blue-500 ${theme.inputBg}`}
                />
              </label>
              <label className="space-y-0.5">
                <span className={`block text-[10px] ${theme.mutedText}`}>Budget (Opt)</span>
                <input
                  type="number"
                  step="5000"
                  placeholder="Risk-based"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className={`w-full px-2 py-1 rounded border text-xs tabular-nums focus:outline-none focus:border-blue-500 ${theme.inputBg}`}
                />
              </label>
            </div>

            {sizing && (
              <div className={`p-2 rounded border text-[11px] font-mono tabular-nums space-y-1 ${theme.subSurface}`}>
                <div className="flex justify-between">
                  <span className={theme.mutedText}>Lot Size ({sizing.exposurePct.toFixed(1)}% Eq)</span>
                  <span className={`font-bold ${theme.headingText}`}>
                    {sizing.recommendedShares} sh (Rs {formatInt(sizing.totalBuyCostNpr)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className={theme.mutedText}>Break-Even Sell</span>
                  <span className={theme.bodyText}>Rs {sizing.breakevenExitNpr.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className={theme.mutedText}>Max Risk / Net T1</span>
                  <span>
                    <span className={theme.negativeText}>-Rs {formatInt(sizing.maxLossAfterFeesNpr)}</span>
                    {' / '}
                    <span className={theme.positiveText}>+Rs {formatInt(sizing.netProfitAtTargetNpr)}</span>
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className={theme.mutedText}>Net After-Cost R:R</span>
                  <span
                    className={`font-bold ${
                      (sizing.netRr ?? 0) >= 1.8 ? theme.positiveText : theme.warningText
                    }`}
                  >
                    {sizing.netRr !== null ? `1:${sizing.netRr.toFixed(2)}` : '—'}
                  </span>
                </div>
                {sizing.guardrailWarnings.length > 0 && (
                  <div className={`text-[10px] pt-1 border-t ${theme.border} ${theme.warningText}`}>
                    Guardrail: {sizing.guardrailWarnings[0]}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleExecutePaperOrder()}
              disabled={executingBuy || sizingLoading || !sizing || sizing.recommendedShares <= 0}
              className="w-full py-2 px-3 text-xs font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {executingBuy
                  ? 'Executing Paper Buy…'
                  : sizing && sizing.recommendedShares > 0
                    ? `Buy ${sizing.recommendedShares} sh ${activeSymbol} @ Rs ${sizing.entryPrice.toFixed(1)}`
                    : 'Enter Valid Price & Stop'}
              </span>
            </button>

            {ticketFeedback && (
              <div
                className={`text-[11px] px-2.5 py-1.5 rounded border ${
                  ticketFeedback.ok ? theme.badgeLive : theme.badgeDelayed
                }`}
              >
                {ticketFeedback.text}
              </div>
            )}
          </div>

          {/* Panel C: Tech-Fund Confluence & Institutional Risk Shield */}
          <div className="p-3 space-y-2 flex-1">
            <div className="flex items-center justify-between text-xs">
              <span className={`font-display font-bold ${theme.headingText}`}>
                Confluence &amp; Risk Guard
              </span>
              {workbench && (
                <span className={`font-mono text-[11px] font-semibold tabular-nums ${theme.accentText}`}>
                  {workbench.techFundConfluence.score}/100
                </span>
              )}
            </div>

            {symbolWashAlert && (
              <div className={`p-2 rounded border text-[11px] flex items-start gap-1.5 ${theme.badgeDelayed}`}>
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Wash Risk ({symbolWashAlert.selfCrossPct.toFixed(1)}% same-broker self-cross on{' '}
                  {symbolWashAlert.topPairLabel ?? 'tape'})
                </span>
              </div>
            )}

            {symbolStealthSignal && (
              <div className={`p-2 rounded border text-[11px] flex items-start gap-1.5 ${theme.badgeLive}`}>
                <Layers className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Stealth 60s Iceberg: {symbolStealthSignal.stealthBurstCount} split bursts ({symbolStealthSignal.lateSweepSharePct.toFixed(0)}% late sweep)
                </span>
              </div>
            )}

            {workbench ? (
              <div className="space-y-1.5 text-[11px]">
                <div className={`font-medium ${theme.bodyText}`}>
                  {workbench.techFundConfluence.verdict}
                </div>
                <div className="space-y-1">
                  {workbench.techFundConfluence.items.slice(0, 4).map((item, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-2">
                      <span className={theme.mutedText}>{item.label}</span>
                      <span
                        className={`font-mono text-[10px] font-semibold shrink-0 ${
                          item.status === 'Pass'
                            ? theme.positiveText
                            : item.status === 'Caution'
                              ? theme.negativeText
                              : theme.warningText
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className={`text-[11px] ${theme.mutedText}`}>
                Loading multi-factor confluence for {activeSymbol}…
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 3. Bottom Docked Execution & Intelligence Drawer */}
      <section className={`border rounded-lg overflow-hidden ${theme.sectionCard}`}>
        <div className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${theme.border}`}>
          <div className={`inline-flex p-0.5 rounded border text-xs ${theme.segmentedBg}`}>
            <button
              type="button"
              onClick={() => setBottomTab('setups')}
              className={`px-3 py-1 rounded font-medium whitespace-nowrap ${
                bottomTab === 'setups' ? theme.activeTab : theme.inactiveTab
              }`}
            >
              Active Trade Setups ({activeSetups.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('positions')}
              className={`px-3 py-1 rounded font-medium whitespace-nowrap ${
                bottomTab === 'positions' ? theme.activeTab : theme.inactiveTab
              }`}
            >
              Open Paper Book ({openPositions.length})
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('alerts')}
              className={`px-3 py-1 rounded font-medium whitespace-nowrap ${
                bottomTab === 'alerts' ? theme.activeTab : theme.inactiveTab
              }`}
            >
              Live Alert Stream ({unreadAlerts} unread)
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
            {paperState && (
              <span className={theme.mutedText}>
                Paper Equity{' '}
                <span className={`font-semibold ${theme.headingText}`}>
                  Rs {formatInt(paperState.metrics.totalEquityNpr)}
                </span>{' '}
                · Unrealized{' '}
                <span
                  className={
                    paperState.metrics.unrealizedPnlNpr >= 0
                      ? theme.positiveText
                      : theme.negativeText
                  }
                >
                  {paperState.metrics.unrealizedPnlNpr >= 0 ? '+' : ''}
                  Rs {formatInt(paperState.metrics.unrealizedPnlNpr)}
                </span>
              </span>
            )}
            {bottomTab === 'alerts' && unreadAlerts > 0 && (
              <button
                type="button"
                onClick={onAcknowledgeAlerts}
                className={`text-xs font-medium hover:underline ${theme.accentText}`}
              >
                Acknowledge All
              </button>
            )}
          </div>
        </div>

        {bottomTab === 'setups' && (
          <div className="overflow-x-auto">
            {activeSetups.length === 0 ? (
              <div className={`p-5 text-xs text-center ${theme.mutedText}`}>
                No live setups currently qualify under risk-reward and liquidity rules.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className={`border-b text-[11px] font-mono ${theme.tableHeader}`}>
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Symbol</th>
                    <th className="text-left px-3 py-2 font-medium">Setup &amp; Tier</th>
                    <th className="text-right px-3 py-2 font-medium">LTP</th>
                    <th className="text-right px-3 py-2 font-medium">Ideal Entry</th>
                    <th className="text-right px-3 py-2 font-medium">Stop-Loss</th>
                    <th className="text-right px-3 py-2 font-medium">Target 1</th>
                    <th className="text-right px-3 py-2 font-medium">Net R:R</th>
                    <th className="text-right px-3 py-2 font-medium">Conf</th>
                    <th className="text-right px-4 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y font-mono tabular-nums ${theme.divider}`}>
                  {activeSetups.slice(0, 10).map((s) => (
                    <tr key={s.id} className={theme.tableRowHover}>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol(s.symbol)}
                          className={`font-bold hover:underline ${theme.accentText}`}
                        >
                          {s.symbol}
                        </button>
                        <span className={`ml-2 font-sans text-[11px] ${theme.mutedText}`}>{s.sector}</span>
                      </td>
                      <td className="px-3 py-2 font-sans">
                        <span
                          className={`font-medium ${
                            s.direction === 'Exit / Take-Profit Warning'
                              ? theme.negativeText
                              : s.confirmationTier === 'Confirmed'
                                ? theme.positiveText
                                : theme.warningText
                          }`}
                        >
                          {s.confirmationTier}
                        </span>
                        <span className={`ml-1.5 ${theme.mutedText}`}>· {s.signalType}</span>
                      </td>
                      <td className="px-3 py-2 text-right">{formatNum(s.ltp, 1)}</td>
                      <td className="px-3 py-2 text-right">{formatNum(s.entryZone.ideal, 1)}</td>
                      <td className={`px-3 py-2 text-right ${theme.negativeText}`}>{formatNum(s.stopLoss, 1)}</td>
                      <td className={`px-3 py-2 text-right ${theme.positiveText}`}>
                        {formatNum(s.targets[0] ?? s.ltp, 1)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {s.netAfterCostRr !== null ? `1:${s.netAfterCostRr.toFixed(2)}` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{s.confidenceScore}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSymbol(s.symbol);
                            setEntryInput(String(s.entryZone.ideal));
                            setStopInput(String(s.stopLoss));
                            setTargetInput(String(s.targets[0] ?? s.ltp));
                          }}
                          className={`px-2 py-0.5 text-[11px] font-sans font-medium rounded border whitespace-nowrap ${theme.subSurface} ${theme.accentText}`}
                        >
                          Load in Ticket
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {bottomTab === 'positions' && (
          <div className="overflow-x-auto">
            {openPositions.length === 0 ? (
              <div className={`p-5 text-xs text-center ${theme.mutedText}`}>
                No open paper positions. Select any setup or use the Execution Ticket on the right to enter a disciplined trade.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className={`border-b text-[11px] font-mono ${theme.tableHeader}`}>
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Symbol</th>
                    <th className="text-right px-3 py-2 font-medium">Shares</th>
                    <th className="text-right px-3 py-2 font-medium">Entry</th>
                    <th className="text-right px-3 py-2 font-medium">Live LTP</th>
                    <th className="text-right px-3 py-2 font-medium">Stop / T1</th>
                    <th className="text-right px-3 py-2 font-medium">Unrealized Net P&amp;L</th>
                    <th className="text-right px-3 py-2 font-medium">R-Mult</th>
                    <th className="text-right px-4 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className={`divide-y font-mono tabular-nums ${theme.divider}`}>
                  {openPositions.map((p) => (
                    <tr key={p.id} className={theme.tableRowHover}>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol(p.symbol)}
                          className={`font-bold hover:underline ${theme.accentText}`}
                        >
                          {p.symbol}
                        </button>
                        {p.liveAlertFlag && (
                          <span className={`ml-2 font-sans text-[10px] ${theme.warningText}`}>
                            · {p.liveAlertFlag}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{p.shares}</td>
                      <td className="px-3 py-2 text-right">{formatNum(p.entryPrice, 1)}</td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {p.liveLtp ? formatNum(p.liveLtp, 1) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className={theme.negativeText}>{formatNum(p.stopLoss, 1)}</span>
                        {' / '}
                        <span className={theme.positiveText}>
                          {p.targets[0] ? formatNum(p.targets[0], 1) : '—'}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold ${
                          (p.unrealizedNetPnlNpr ?? 0) >= 0 ? theme.positiveText : theme.negativeText
                        }`}
                      >
                        {(p.unrealizedNetPnlNpr ?? 0) >= 0 ? '+' : ''}
                        Rs {formatInt(p.unrealizedNetPnlNpr ?? 0)} ({formatPct(p.unrealizedNetPnlPct ?? 0)})
                      </td>
                      <td className="px-3 py-2 text-right">
                        {p.rMultiple !== null && p.rMultiple !== undefined
                          ? `${p.rMultiple >= 0 ? '+' : ''}${p.rMultiple.toFixed(2)}R`
                          : '—'}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          disabled={closingPosId === p.id}
                          onClick={() => void handleClosePosition(p.id, p.symbol)}
                          className="px-2 py-0.5 text-[11px] font-sans font-medium rounded border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 disabled:opacity-50 whitespace-nowrap"
                        >
                          {closingPosId === p.id ? 'Closing…' : 'Close @ Market'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {bottomTab === 'alerts' && (
          <div className={`divide-y max-h-60 overflow-y-auto ${theme.divider}`}>
            {recentAlerts.length === 0 ? (
              <div className={`p-5 text-xs text-center ${theme.mutedText}`}>
                No triggered live alerts yet in the current session.
              </div>
            ) : (
              recentAlerts.map((a) => (
                <div
                  key={a.id}
                  className={`px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${theme.tableRowHover}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        a.severity === 'Critical'
                          ? theme.negativeText
                          : a.severity === 'High'
                            ? theme.warningText
                            : theme.accentText
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => onSelectSymbol(a.symbol)}
                      className={`font-mono font-bold hover:underline shrink-0 ${theme.accentText}`}
                    >
                      {a.symbol}
                    </button>
                    <span className={`font-medium shrink-0 ${theme.headingText}`}>{a.title}</span>
                    <span className={`truncate ${theme.mutedText}`}>{a.message}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums shrink-0">
                    <span className={a.changePct >= 0 ? theme.positiveText : theme.negativeText}>
                      Rs {formatNum(a.ltp, 1)} ({formatPct(a.changePct)})
                    </span>
                    <span className={theme.subtleText}>{formatNptClock(a.timestamp)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
};
