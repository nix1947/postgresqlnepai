import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Bell,
  CandlestickChart,
  Compass,
  Layers,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import {
  AnalyzerChart,
  type AnalyzerChartHandle,
  type AnalyzerPriceLine,
} from '../components/analyzer/AnalyzerChart';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';
import { SmartBrokerTrapCard } from '../components/portfolio/SmartBrokerTrapCard';
import { WatchlistAlertPopover } from '../components/watchlist/WatchlistAlertPopover';
import { WatchlistFundamentalsBar } from '../components/watchlist/WatchlistFundamentalsBar';
import { WatchlistNoteAndSizerBar } from '../components/watchlist/WatchlistNoteAndSizerBar';
import { useSessionMode } from '../context/SessionModeContext';
import {
  WATCHLIST_TAG_META,
  useWatchlist,
  type WatchlistTag,
} from '../hooks/useWatchlist';
import type {
  AnalyzerResponse,
  AnalyzerStrategyFilter,
  AnalyzerTimeframe,
  OverlayToggleState,
} from '../types/analyzer';
import type { LiveStockRaw, TechnicalIndicatorToggles } from '../types/liveMarket';
import type { SymbolInfo } from '../types/market';
import type {
  SmartBrokerLeaderboardResponse,
  SmartBrokerSymbolGuard,
} from '../types/smartBrokerGuard';
import { formatCrore, formatNum } from '../utils/format';
import { computeWatchlistIndicators } from '../utils/watchlistIndicators';

interface WatchlistChartViewProps {
  allSymbols: SymbolInfo[];
  darkMode: boolean;
  onInspectInAnalyzer: (symbol: string) => void;
  onInspectSymbol: (symbol: string) => void;
  onInspectStockFloorSheet: (symbol: string) => void;
}

type OverlayPreset = 'clean' | 'pa' | 'smc' | 'all';
type SortKey = 'alpha' | 'chg_desc' | 'chg_asc' | 'turnover';
type TagFilter = 'all' | WatchlistTag;

const CLEAN_OVERLAYS: OverlayToggleState = {
  swings: false,
  structureBreaks: false,
  displacement: false,
  fvg: false,
  ifvgAndBpr: false,
  volumeImbalanceAndVoids: false,
  orderBlocks: false,
  advancedBlocks: false,
  liquidityLevels: false,
  sweepsAndInducement: false,
  premiumDiscountOte: false,
  candlePatterns: false,
  srZones: false,
  trendlinesAndChannels: false,
  chartPatterns: false,
  supplyDemand: false,
  wyckoff: false,
  tradeBox: false,
};

const PA_OVERLAYS: OverlayToggleState = {
  ...CLEAN_OVERLAYS,
  swings: true,
  structureBreaks: true,
  liquidityLevels: true,
  srZones: true,
  trendlinesAndChannels: true,
  chartPatterns: true,
  supplyDemand: true,
  tradeBox: true,
};

const SMC_OVERLAYS: OverlayToggleState = {
  ...CLEAN_OVERLAYS,
  swings: true,
  structureBreaks: true,
  fvg: true,
  orderBlocks: true,
  liquidityLevels: true,
  sweepsAndInducement: true,
  tradeBox: true,
};

const ALL_OVERLAYS: OverlayToggleState = {
  swings: true,
  structureBreaks: true,
  displacement: true,
  fvg: true,
  ifvgAndBpr: true,
  volumeImbalanceAndVoids: true,
  orderBlocks: true,
  advancedBlocks: true,
  liquidityLevels: true,
  sweepsAndInducement: true,
  premiumDiscountOte: true,
  candlePatterns: true,
  srZones: true,
  trendlinesAndChannels: true,
  chartPatterns: true,
  supplyDemand: true,
  wyckoff: true,
  tradeBox: true,
};

const OVERLAY_PRESET_MAP: Record<OverlayPreset, OverlayToggleState> = {
  clean: CLEAN_OVERLAYS,
  pa: PA_OVERLAYS,
  smc: SMC_OVERLAYS,
  all: ALL_OVERLAYS,
};

const OVERLAY_ITEMS: Array<{ key: keyof OverlayToggleState; label: string }> = [
  { key: 'swings', label: 'Swings (HH/HL)' },
  { key: 'structureBreaks', label: 'BOS / CHoCH' },
  { key: 'fvg', label: 'FVG Zones' },
  { key: 'orderBlocks', label: 'Order Blocks' },
  { key: 'liquidityLevels', label: 'Liquidity / 52W' },
  { key: 'sweepsAndInducement', label: 'Sweeps' },
  { key: 'srZones', label: 'S/R Zones' },
  { key: 'trendlinesAndChannels', label: 'Trendlines' },
  { key: 'chartPatterns', label: 'Chart Patterns' },
  { key: 'supplyDemand', label: 'Supply / Demand' },
  { key: 'candlePatterns', label: 'Candles' },
  { key: 'premiumDiscountOte', label: 'OTE / Range' },
  { key: 'wyckoff', label: 'Wyckoff' },
  { key: 'tradeBox', label: 'Entry / SL / TP' },
];

const DEFAULT_INDICATORS: TechnicalIndicatorToggles = {
  ema20: true,
  ema50: true,
  ema200: false,
  bollinger: false,
  pivots: false,
  rsi: false,
  macd: false,
};

const TAG_ORDER: WatchlistTag[] = ['holding', 'buy', 'watch', 'avoid'];
const QUICK_STAR_CANDIDATES = ['NABIL', 'NICA', 'GBIME', 'HBL', 'SHIVM', 'CIT', 'CHCL', 'HDL'];
const ACTIVE_SYMBOL_KEY = 'nepse_watchlist_active_symbol_v1';

interface LiveSnapshotLite {
  summary?: {
    mode?: string;
    asOfDate?: string | null;
    tradingDate?: string | null;
  };
  stocks?: LiveStockRaw[];
}

interface CatalystsLite {
  lockInEvents?: Array<{
    symbol?: string;
    daysRemaining?: number | null;
    pctOfTotalShares?: number | null;
  }>;
}

export const WatchlistChartView: React.FC<WatchlistChartViewProps> = ({
  allSymbols,
  darkMode,
  onInspectInAnalyzer,
  onInspectSymbol,
  onInspectStockFloorSheet,
}) => {
  const {
    watchlist,
    addSymbol,
    toggleSymbol,
    hasSymbol,
    alertRules,
    setAlertRule,
    clearAlertRule,
    tagsMap,
    setSymbolTag,
    notesMap,
    setSymbolNote,
  } = useWatchlist();

  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(() => {
    try {
      const saved = window.localStorage.getItem(ACTIVE_SYMBOL_KEY);
      return saved ? saved.trim().toUpperCase() : null;
    } catch {
      return null;
    }
  });
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [addQuery, setAddQuery] = useState<string>('');
  const [addMenuOpen, setAddMenuOpen] = useState<boolean>(false);
  const [filterQuery, setFilterQuery] = useState<string>('');
  const [tagFilter, setTagFilter] = useState<TagFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('alpha');

  const { sessionMode } = useSessionMode();
  const [tf, setTf] = useState<AnalyzerTimeframe>('1D');
  const [strategy, setStrategy] = useState<AnalyzerStrategyFilter>('All');
  const [preset, setPreset] = useState<OverlayPreset>('smc');
  const [overlays, setOverlays] = useState<OverlayToggleState>(SMC_OVERLAYS);
  const [showOverlayMenu, setShowOverlayMenu] = useState<boolean>(false);
  const [indicators, setIndicators] = useState<TechnicalIndicatorToggles>(DEFAULT_INDICATORS);
  const [showCostLines, setShowCostLines] = useState<boolean>(true);

  const [quotesMap, setQuotesMap] = useState<Map<string, LiveStockRaw>>(() => new Map());
  const [quoteMode, setQuoteMode] = useState<string>('');
  const [quotesLoading, setQuotesLoading] = useState<boolean>(false);

  // Smart sidebar badge sets from real live APIs
  const [washRiskSet, setWashRiskSet] = useState<Set<string>>(() => new Set());
  const [smartAccumSet, setSmartAccumSet] = useState<Set<string>>(() => new Set());
  const [lockInSoonMap, setLockInSoonMap] = useState<Map<string, number>>(() => new Map());

  const [analysis, setAnalysis] = useState<AnalyzerResponse | null>(null);
  const [chartLoading, setChartLoading] = useState<boolean>(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [activeGuard, setActiveGuard] = useState<SmartBrokerSymbolGuard | null>(null);

  const [chartHeight, setChartHeight] = useState<number>(() => {
    if (typeof window === 'undefined') return 500;
    return Math.max(410, Math.min(700, window.innerHeight - 310));
  });

  const chartRef = useRef<AnalyzerChartHandle | null>(null);
  const analysisCacheRef = useRef<Map<string, AnalyzerResponse>>(new Map());
  const guardCacheRef = useRef<Map<string, SmartBrokerSymbolGuard | null>>(new Map());
  const overlayMenuRef = useRef<HTMLDivElement | null>(null);
  const addBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onResize = () => {
      setChartHeight(Math.max(410, Math.min(700, window.innerHeight - 310)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (overlayMenuRef.current && !overlayMenuRef.current.contains(target)) {
        setShowOverlayMenu(false);
      }
      if (addBoxRef.current && !addBoxRef.current.contains(target)) {
        setAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Load real live/EOD quotes
  const loadQuotes = useCallback(async (force = false) => {
    setQuotesLoading(true);
    try {
      const res = await fetch(`/api/live/snapshot${force ? '?force=true' : ''}`);
      if (!res.ok) return;
      const json = (await res.json()) as LiveSnapshotLite;
      const map = new Map<string, LiveStockRaw>();
      for (const s of json.stocks ?? []) {
        if (s?.symbol) map.set(s.symbol.trim().toUpperCase(), s);
      }
      setQuotesMap(map);
      setQuoteMode(json.summary?.mode ?? '');
    } catch {
      // non-fatal
    } finally {
      setQuotesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuotes(false);
  }, [loadQuotes]);

  // Load smart sidebar badges (Wash risk, Smart-Alpha accum, Lock-in <= 30d)
  useEffect(() => {
    let active = true;
    fetch('/api/floorsheet/smart-broker-leaderboard')
      .then((r) => (r.ok ? (r.json() as Promise<SmartBrokerLeaderboardResponse>) : null))
      .then((lb) => {
        if (!active || !lb) return;
        const w = new Set<string>();
        for (const s of lb.topWashRiskSymbols ?? []) {
          if (s.washRiskLevel === 'High') w.add(s.symbol.trim().toUpperCase());
        }
        const a = new Set<string>();
        for (const s of lb.topSmartAccumSymbols ?? []) {
          a.add(s.symbol.trim().toUpperCase());
        }
        setWashRiskSet(w);
        setSmartAccumSet(a);
      })
      .catch(() => {
        // non-fatal
      });

    fetch('/api/intelligence/catalysts')
      .then((r) => (r.ok ? (r.json() as Promise<CatalystsLite>) : null))
      .then((cat) => {
        if (!active || !cat) return;
        const m = new Map<string, number>();
        for (const ev of cat.lockInEvents ?? []) {
          const sym = ev.symbol?.trim().toUpperCase();
          const days = typeof ev.daysRemaining === 'number' ? ev.daysRemaining : null;
          if (!sym || days === null || days < 0 || days > 30) continue;
          const prev = m.get(sym);
          if (prev === undefined || days < prev) m.set(sym, days);
        }
        setLockInSoonMap(m);
      })
      .catch(() => {
        // non-fatal
      });

    return () => {
      active = false;
    };
  }, []);

  // Keep selectedSymbol synced with watchlist
  useEffect(() => {
    if (watchlist.length === 0) {
      setSelectedSymbol(null);
      setAnalysis(null);
      setActiveGuard(null);
      return;
    }
    setSelectedSymbol((prev) => (prev && watchlist.includes(prev) ? prev : watchlist[0]));
  }, [watchlist]);

  useEffect(() => {
    try {
      if (selectedSymbol) window.localStorage.setItem(ACTIVE_SYMBOL_KEY, selectedSymbol);
    } catch {
      // ignore
    }
  }, [selectedSymbol]);

  const symbolMetaMap = useMemo(() => {
    const m = new Map<string, SymbolInfo>();
    for (const s of allSymbols) m.set(s.symbol.trim().toUpperCase(), s);
    return m;
  }, [allSymbols]);

  const searchableSymbols = useMemo(() => {
    const m = new Map<string, { symbol: string; name: string; sector: string }>();
    for (const s of allSymbols) {
      const sym = s.symbol.trim().toUpperCase();
      m.set(sym, { symbol: sym, name: s.name || sym, sector: '' });
    }
    for (const [sym, q] of quotesMap.entries()) {
      if (!m.has(sym)) {
        m.set(sym, { symbol: sym, name: q.companyName || sym, sector: q.sector || '' });
      }
    }
    return Array.from(m.values()).sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [allSymbols, quotesMap]);

  const addSuggestions = useMemo(() => {
    const q = addQuery.trim().toUpperCase();
    if (!q) return [];
    const exact = searchableSymbols.filter((s) => s.symbol === q);
    const starts = searchableSymbols.filter((s) => s.symbol !== q && s.symbol.startsWith(q));
    const contains = searchableSymbols.filter(
      (s) =>
        s.symbol !== q &&
        !s.symbol.startsWith(q) &&
        (s.symbol.includes(q) || s.name.toUpperCase().includes(q))
    );
    return [...exact, ...starts, ...contains].slice(0, 8);
  }, [addQuery, searchableSymbols]);

  const tagCounts = useMemo(() => {
    const c: Record<TagFilter, number> = { all: watchlist.length, holding: 0, buy: 0, watch: 0, avoid: 0 };
    for (const sym of watchlist) {
      const t = tagsMap[sym];
      if (t) c[t] += 1;
    }
    return c;
  }, [watchlist, tagsMap]);

  const filteredWatchlist = useMemo(() => {
    const q = filterQuery.trim().toUpperCase();
    const list = watchlist.filter((sym) => {
      if (tagFilter !== 'all' && tagsMap[sym] !== tagFilter) return false;
      if (!q) return true;
      const meta = symbolMetaMap.get(sym);
      const quote = quotesMap.get(sym);
      const name = (quote?.companyName || meta?.name || '').toUpperCase();
      return sym.includes(q) || name.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'alpha') return a.localeCompare(b);
      const qa = quotesMap.get(a);
      const qb = quotesMap.get(b);
      if (sortKey === 'chg_desc') return (qb?.changePct ?? -999) - (qa?.changePct ?? -999);
      if (sortKey === 'chg_asc') return (qa?.changePct ?? 999) - (qb?.changePct ?? 999);
      return (qb?.turnover ?? 0) - (qa?.turnover ?? 0);
    });
  }, [watchlist, filterQuery, tagFilter, tagsMap, sortKey, symbolMetaMap, quotesMap]);

  // Keyboard ↑ / ↓ cycling across filtered watchlist
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (filteredWatchlist.length === 0) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

      e.preventDefault();
      const idx = selectedSymbol ? filteredWatchlist.indexOf(selectedSymbol) : -1;
      const nextIdx =
        e.key === 'ArrowDown'
          ? (idx + 1) % filteredWatchlist.length
          : idx <= 0
            ? filteredWatchlist.length - 1
            : idx - 1;
      setSelectedSymbol(filteredWatchlist[nextIdx]);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filteredWatchlist, selectedSymbol]);

  // Auto-load chart data (honoring global AUTO / LIVE / EOD mode)
  useEffect(() => {
    if (!selectedSymbol) return;
    const cacheKey = `${selectedSymbol}|${tf}|${strategy}|${sessionMode}`;
    const cached = analysisCacheRef.current.get(cacheKey);
    if (cached) {
      setAnalysis(cached);
      setChartError(null);
      setChartLoading(false);
      return;
    }

    let cancelled = false;
    setChartLoading(true);
    setChartError(null);
    const params = new URLSearchParams({ tf, strategy, sessionMode });
    fetch(`/api/analyzer/${encodeURIComponent(selectedSymbol)}?${params.toString()}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
        return json as AnalyzerResponse;
      })
      .then((payload) => {
        if (cancelled) return;
        analysisCacheRef.current.set(cacheKey, payload);
        setAnalysis(payload);
        setChartLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setChartError(err instanceof Error ? err.message : 'Failed to load chart');
        setChartLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSymbol, tf, strategy, sessionMode]);

  // Auto-load broker cost basis for chart horizontal lines & position sizer prefill
  useEffect(() => {
    if (!selectedSymbol) {
      setActiveGuard(null);
      return;
    }
    const guardKey = `${selectedSymbol}|${sessionMode}`;
    if (guardCacheRef.current.has(guardKey)) {
      setActiveGuard(guardCacheRef.current.get(guardKey) ?? null);
      return;
    }

    let cancelled = false;
    fetch(
      `/api/floorsheet/smart-broker-guard/${encodeURIComponent(selectedSymbol)}?sessionMode=${encodeURIComponent(sessionMode)}`
    )
      .then((r) => (r.ok ? (r.json() as Promise<SmartBrokerSymbolGuard>) : null))
      .then((g) => {
        if (cancelled) return;
        guardCacheRef.current.set(guardKey, g);
        setActiveGuard(g);
      })
      .catch(() => {
        if (!cancelled) setActiveGuard(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSymbol, sessionMode]);

  // Client-computed real technical indicators from analysis.bars (instant on 1D & 1W)
  const indicatorData = useMemo(() => {
    if (!analysis || analysis.bars.length === 0) return null;
    return computeWatchlistIndicators(analysis.bars);
  }, [analysis]);

  const activeQuote = selectedSymbol ? quotesMap.get(selectedSymbol) ?? null : null;
  const activeMeta = selectedSymbol ? symbolMetaMap.get(selectedSymbol) ?? null : null;
  const activeAlert = selectedSymbol ? alertRules[selectedSymbol] ?? null : null;
  const activeTag = selectedSymbol ? tagsMap[selectedSymbol] ?? null : null;
  const activeNote = selectedSymbol ? notesMap[selectedSymbol] ?? '' : '';
  const latestBar = analysis?.bars?.[analysis.bars.length - 1] ?? null;
  const displayPrice = activeQuote?.ltp ?? latestBar?.close ?? null;
  const displayChgPct = activeQuote?.changePct ?? null;

  // Horizontal lines on chart: Support→LTP Cost, Top-5 Cost, Smart-Alpha VWAP, Support Low, Alert Targets
  const extraPriceLines = useMemo<AnalyzerPriceLine[]>(() => {
    const lines: AnalyzerPriceLine[] = [];
    if (showCostLines && activeGuard) {
      const supCost = activeGuard.supportToLtpTop5AvgCost;
      const top5Cost = activeGuard.top5BuyerAvgCost;
      const smartCost = activeGuard.smartAlphaAvgCost;

      if (supCost && supCost > 0) {
        lines.push({
          price: supCost,
          title: activeGuard.supportToLtpBasis === 'partial_window' ? 'Sup→LTP Cost*' : 'Sup→LTP Cost',
          color: '#7c3aed',
          style: 'dashed',
        });
      }
      if (
        top5Cost &&
        top5Cost > 0 &&
        (!supCost || Math.abs(top5Cost - supCost) / supCost > 0.002)
      ) {
        lines.push({
          price: top5Cost,
          title: 'Top5 Avg Cost',
          color: '#2563eb',
          style: 'dashed',
        });
      }
      if (
        smartCost &&
        smartCost > 0 &&
        (!top5Cost || Math.abs(smartCost - top5Cost) / top5Cost > 0.002) &&
        (!supCost || Math.abs(smartCost - supCost) / supCost > 0.002)
      ) {
        lines.push({
          price: smartCost,
          title: 'Smart VWAP',
          color: '#059669',
          style: 'dashed',
        });
      }
      if (activeGuard.supportLowPrice && activeGuard.supportLowPrice > 0) {
        lines.push({
          price: activeGuard.supportLowPrice,
          title: 'Support Low',
          color: '#64748b',
          style: 'dotted',
        });
      }
    }
    if (activeAlert?.targetBuyPrice && activeAlert.targetBuyPrice > 0) {
      lines.push({
        price: activeAlert.targetBuyPrice,
        title: 'Alert Buy',
        color: '#10b981',
        style: 'dotted',
      });
    }
    if (activeAlert?.targetSellPrice && activeAlert.targetSellPrice > 0) {
      lines.push({
        price: activeAlert.targetSellPrice,
        title: 'Alert Sell',
        color: '#f59e0b',
        style: 'dotted',
      });
    }
    return lines;
  }, [showCostLines, activeGuard, activeAlert]);

  const handleAddSymbol = useCallback(
    (raw: string) => {
      const clean = raw.trim().toUpperCase();
      if (!clean || !/^[A-Z0-9._-]{1,20}$/.test(clean)) return;
      addSymbol(clean);
      setSelectedSymbol(clean);
      setAddQuery('');
      setAddMenuOpen(false);
    },
    [addSymbol]
  );

  const handlePreset = (next: OverlayPreset) => {
    setPreset(next);
    setOverlays({ ...OVERLAY_PRESET_MAP[next] });
  };

  const handleCycleSort = () => {
    const order: SortKey[] = ['alpha', 'chg_desc', 'chg_asc', 'turnover'];
    setSortKey(order[(order.indexOf(sortKey) + 1) % order.length]);
  };

  const sortLabel: Record<SortKey, string> = {
    alpha: 'A–Z',
    chg_desc: 'Top %',
    chg_asc: 'Low %',
    turnover: 'Turn',
  };

  const toggleEmaGroup = () => {
    const on = !(indicators.ema20 || indicators.ema50);
    setIndicators((p) => ({ ...p, ema20: on, ema50: on }));
  };

  const activeOverlayCount = Object.values(overlays).filter(Boolean).length;
  const quickStarOptions = useMemo(() => {
    const valid = QUICK_STAR_CANDIDATES.filter((s) => symbolMetaMap.has(s) || quotesMap.has(s));
    return valid.length > 0 ? valid : searchableSymbols.slice(0, 8).map((s) => s.symbol);
  }, [symbolMetaMap, quotesMap, searchableSymbols]);

  const selectedSetup = useMemo(() => {
    if (!analysis) return null;
    return analysis.topLongSetup ?? analysis.setups[0] ?? null;
  }, [analysis]);

  const forceReloadActiveChart = () => {
    if (!selectedSymbol) return;
    analysisCacheRef.current.delete(`${selectedSymbol}|${tf}|${strategy}`);
    guardCacheRef.current.delete(selectedSymbol);
    setChartLoading(true);
    setChartError(null);
    const params = new URLSearchParams({ tf, strategy });
    fetch(`/api/analyzer/${encodeURIComponent(selectedSymbol)}?${params.toString()}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
        return json as AnalyzerResponse;
      })
      .then((payload) => {
        analysisCacheRef.current.set(`${selectedSymbol}|${tf}|${strategy}`, payload);
        setAnalysis(payload);
        setChartLoading(false);
      })
      .catch((err) => {
        setChartError(err instanceof Error ? err.message : 'Failed to reload chart');
        setChartLoading(false);
      });
  };

  return (
    <div className="flex flex-col lg:flex-row gap-3 min-h-[calc(100vh-116px)]">
      {/* ~20% Watchlist Sidebar */}
      {sidebarOpen && (
        <aside className="w-full lg:w-[21%] xl:w-[20%] lg:min-w-[240px] lg:max-w-[305px] shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden lg:h-[calc(100vh-116px)] lg:sticky lg:top-[76px]">
          {/* Sidebar Header */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" />
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                Watchlist
              </h2>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                ({watchlist.length})
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleCycleSort}
                title={`Sort watchlist (${sortLabel[sortKey]})`}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>{sortLabel[sortKey]}</span>
              </button>
              <button
                type="button"
                onClick={() => void loadQuotes(true)}
                disabled={quotesLoading}
                title="Refresh latest prices"
                className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${quotesLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                title="Collapse watchlist sidebar"
                className="p-1 rounded text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Add Symbol + Tag Filters */}
          <div ref={addBoxRef} className="relative px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={addQuery}
                  onFocus={() => setAddMenuOpen(true)}
                  onChange={(e) => {
                    setAddQuery(e.target.value);
                    setAddMenuOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (addSuggestions.length > 0) handleAddSymbol(addSuggestions[0].symbol);
                      else handleAddSymbol(addQuery);
                    } else if (e.key === 'Escape') {
                      setAddMenuOpen(false);
                    }
                  }}
                  placeholder="Add symbol (e.g. NABIL)…"
                  className="w-full pl-6 pr-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 uppercase"
                />
              </div>
              <button
                type="button"
                onClick={() => handleAddSymbol(addSuggestions[0]?.symbol || addQuery)}
                disabled={!addQuery.trim()}
                title="Add to watchlist"
                className="p-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 shrink-0"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {addMenuOpen && addSuggestions.length > 0 && (
              <div className="absolute left-2.5 right-2.5 top-[38px] z-30 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {addSuggestions.map((s) => {
                  const already = hasSymbol(s.symbol);
                  const q = quotesMap.get(s.symbol);
                  return (
                    <button
                      key={s.symbol}
                      type="button"
                      onClick={() => handleAddSymbol(s.symbol)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {s.symbol}
                          </span>
                          {already && <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" />}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">{s.name}</div>
                      </div>
                      {q ? (
                        <span
                          className={`font-mono text-[10px] tabular-nums shrink-0 ${
                            q.changePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatNum(q.ltp, 1)}
                        </span>
                      ) : (
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 shrink-0">
                          {already ? 'Open' : '+ Add'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Color Tag Filter Pills */}
            {watchlist.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTagFilter('all')}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                    tagFilter === 'all'
                      ? 'border-slate-800 bg-slate-900 text-white dark:border-slate-200 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  All {tagCounts.all}
                </button>
                {TAG_ORDER.map((t) => {
                  const meta = WATCHLIST_TAG_META[t];
                  const active = tagFilter === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTagFilter(active ? 'all' : t)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                        active
                          ? meta.activeClass
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                      <span>{meta.shortLabel}</span>
                      {tagCounts[t] > 0 && <span className="font-mono opacity-75">{tagCounts[t]}</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {watchlist.length > 5 && (
              <div className="relative">
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter saved list…"
                  className="w-full px-2 py-1 pr-6 text-[11px] rounded border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                {filterQuery && (
                  <button
                    type="button"
                    onClick={() => setFilterQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Scrollable Watchlist Items */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {watchlist.length === 0 ? (
              <div className="p-3.5 text-center space-y-2.5">
                <Star className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" />
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  No favorites yet
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Click the star icon next to any symbol anywhere in the app, or add one below.
                </p>
                {quickStarOptions.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1 pt-1">
                    {quickStarOptions.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => handleAddSymbol(sym)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
                      >
                        + {sym}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : filteredWatchlist.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-slate-500">
                No favorites match current filter.
              </div>
            ) : (
              filteredWatchlist.map((sym) => {
                const isSelected = sym === selectedSymbol;
                const q = quotesMap.get(sym);
                const meta = symbolMetaMap.get(sym);
                const alert = alertRules[sym];
                const tag = tagsMap[sym];
                const note = notesMap[sym];
                const ltp = q?.ltp ?? null;
                const chg = q?.changePct ?? null;

                const buyHit = Boolean(ltp !== null && alert?.targetBuyPrice && ltp <= alert.targetBuyPrice);
                const sellHit = Boolean(ltp !== null && alert?.targetSellPrice && ltp >= alert.targetSellPrice);
                const hasAlert = Boolean(
                  alert && (alert.targetBuyPrice || alert.targetSellPrice || alert.alertOnBuyZone || alert.alertOnBreakout)
                );
                const isWashHigh = washRiskSet.has(sym);
                const isSmartAccum = smartAccumSet.has(sym);
                const lockInDays = lockInSoonMap.get(sym);

                return (
                  <div
                    key={sym}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedSymbol(sym)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedSymbol(sym);
                      }
                    }}
                    className={`group w-full px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors border-l-2 ${
                      buyHit
                        ? 'border-l-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : sellHit
                          ? 'border-l-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                          : isSelected
                            ? 'border-l-blue-600 bg-blue-50/75 dark:bg-blue-950/40'
                            : 'border-l-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        {tag && (
                          <span
                            title={`Tag: ${WATCHLIST_TAG_META[tag].label}`}
                            className={`w-2 h-2 rounded-full shrink-0 ${WATCHLIST_TAG_META[tag].dotClass}`}
                          />
                        )}
                        <span
                          className={`font-mono text-xs font-bold truncate ${
                            isSelected
                              ? 'text-blue-700 dark:text-blue-300'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {sym}
                        </span>
                        {buyHit && (
                          <span className="text-[9px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            BUY
                          </span>
                        )}
                        {sellHit && (
                          <span className="text-[9px] font-mono font-bold text-amber-700 dark:text-amber-400">
                            SELL
                          </span>
                        )}
                        {!buyHit && !sellHit && hasAlert && (
                          <Bell className="w-2.5 h-2.5 text-amber-500 shrink-0" aria-label="Alert active" />
                        )}
                        {isWashHigh && (
                          <span title="High Circular / Wash-Risk Alert" className="text-rose-500 shrink-0">
                            <ShieldAlert className="w-2.5 h-2.5" />
                          </span>
                        )}
                        {isSmartAccum && !isWashHigh && (
                          <span
                            title="Top Smart-Alpha Net Accumulated"
                            className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                          />
                        )}
                        {lockInDays !== undefined && (
                          <span
                            title={`Lock-in expires in ${lockInDays} day${lockInDays === 1 ? '' : 's'}`}
                            className="text-amber-600 dark:text-amber-400 shrink-0"
                          >
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                        {note && (
                          <span title={note} className="text-slate-400 shrink-0">
                            <StickyNote className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {q?.sector || meta?.name || 'NEPSE'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <div className="text-right font-mono tabular-nums leading-tight">
                        <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          {q ? formatNum(q.ltp, 1) : '—'}
                        </div>
                        <div
                          className={`text-[10px] font-medium ${
                            chg === null
                              ? 'text-slate-400'
                              : chg > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : chg < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {chg === null ? '—' : `${chg > 0 ? '+' : ''}${chg.toFixed(2)}%`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSymbol(sym);
                        }}
                        title={`Remove ${sym} from Watchlist`}
                        aria-label={`Remove ${sym} from Watchlist`}
                        className="p-1 rounded text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-rose-600 dark:hover:text-rose-400 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Sidebar Legend / Footer */}
          <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 text-[9px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 truncate">
              <span title="Wash Risk"><ShieldAlert className="w-2.5 h-2.5 inline text-rose-500" /></span>
              <span title="Smart Accum" className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span title="Lock-in ≤30d"><Lock className="w-2.5 h-2.5 inline text-amber-500" /></span>
              <span>↑/↓ switch</span>
            </span>
            {quoteMode && <span className="font-mono uppercase">{quoteMode}</span>}
          </div>
        </aside>
      )}

      {/* ~80% Auto-Loading TA Chart Workspace */}
      <section className="flex-1 min-w-0 flex flex-col gap-2">
        {/* Compact Chart Header & Controls */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-col gap-1.5">
          {/* Row A: Symbol, Price, Tag Picker, Alert, Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  title="Show watchlist sidebar"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                  <span>List ({watchlist.length})</span>
                </button>
              )}

              {selectedSymbol ? (
                <>
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                      {selectedSymbol}
                    </span>
                    <WatchlistStarButton symbol={selectedSymbol} size="md" />
                  </div>

                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {displayPrice !== null ? `Rs ${formatNum(displayPrice, 2)}` : '—'}
                    </span>
                    {displayChgPct !== null && (
                      <span
                        className={`text-xs font-semibold ${
                          displayChgPct > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : displayChgPct < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {displayChgPct > 0 ? '+' : ''}
                        {displayChgPct.toFixed(2)}%
                      </span>
                    )}
                  </div>

                  <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                    {activeQuote?.sector || analysis?.sector || activeMeta?.name || ''}
                    {analysis?.trendState ? ` · ${analysis.trendState}` : ''}
                  </span>

                  {activeQuote?.turnover ? (
                    <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Turn {formatCrore(activeQuote.turnover)}
                    </span>
                  ) : null}

                  {/* Quick 1-click Tag Selector */}
                  <div className="hidden md:flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-700">
                    {TAG_ORDER.map((t) => {
                      const meta = WATCHLIST_TAG_META[t];
                      const active = activeTag === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSymbolTag(selectedSymbol, active ? null : t)}
                          title={active ? `Remove "${meta.label}" tag` : `Tag as "${meta.label}"`}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors ${
                            active
                              ? meta.activeClass
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          <span>{meta.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300">
                  <CandlestickChart className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Watchlist Chart Workspace</span>
                </div>
              )}
            </div>

            {selectedSymbol && (
              <div className="flex flex-wrap items-center gap-1.5">
                <WatchlistAlertPopover
                  symbol={selectedSymbol}
                  currentPrice={displayPrice}
                  rule={activeAlert}
                  onSave={setAlertRule}
                  onClear={clearAlertRule}
                />

                <button
                  type="button"
                  onClick={forceReloadActiveChart}
                  title="Reload chart & broker data"
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${chartLoading ? 'animate-spin' : ''}`} />
                </button>

                <div className="hidden md:flex items-center gap-1 pl-1 border-l border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => onInspectInAnalyzer(selectedSymbol)}
                    title="Open in full Auto Analyzer"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <BarChart3 className="w-3 h-3" />
                    <span>Analyzer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(selectedSymbol)}
                    title="Open in Stock 360 Terminal"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <Compass className="w-3 h-3" />
                    <span>360°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectStockFloorSheet(selectedSymbol)}
                    title="Open Stock Floor Sheet"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <Layers className="w-3 h-3" />
                    <span>FloorSheet</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Row B: Timeframe, Strategy, Overlays & Technical Indicator Toggles */}
          {selectedSymbol && (
            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded border border-slate-200 dark:border-slate-700 overflow-hidden font-mono">
                  {(['1D', '1W'] as AnalyzerTimeframe[]).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setTf(item)}
                      className={`px-2 py-0.5 font-medium transition-colors ${
                        tf === item
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>

                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as AnalyzerStrategyFilter)}
                  aria-label="Analyzer strategy"
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="All">All Setups</option>
                  <option value="ICT">ICT</option>
                  <option value="SMC">SMC</option>
                  <option value="Price Action">Price Action</option>
                </select>

                {/* Indicator Toggle Buttons */}
                <div className="flex flex-wrap items-center gap-1 pl-1 border-l border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={toggleEmaGroup}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      indicators.ema20 || indicators.ema50
                        ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    EMA
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndicators((p) => ({ ...p, bollinger: !p.bollinger }))}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      indicators.bollinger
                        ? 'border-violet-400 bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    BB
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndicators((p) => ({ ...p, pivots: !p.pivots }))}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      indicators.pivots
                        ? 'border-teal-400 bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Pivots
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndicators((p) => ({ ...p, rsi: !p.rsi }))}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      indicators.rsi
                        ? 'border-sky-400 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    RSI
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndicators((p) => ({ ...p, macd: !p.macd }))}
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      indicators.macd
                        ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    MACD
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCostLines((v) => !v)}
                    title="Show/hide Support→LTP Cost, Top-5 Buyer Avg Cost, Smart-Alpha VWAP & Support Low lines"
                    className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium transition-colors ${
                      showCostLines
                        ? 'border-blue-400 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Broker Cost
                  </button>
                </div>
              </div>

              {/* Right: Overlay Presets & Custom Popover */}
              <div className="flex items-center gap-1.5">
                <div className="hidden sm:inline-flex rounded border border-slate-200 dark:border-slate-700 overflow-hidden">
                  {(
                    [
                      { id: 'clean', label: 'Clean' },
                      { id: 'pa', label: 'PA' },
                      { id: 'smc', label: 'SMC' },
                      { id: 'all', label: 'All' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePreset(p.id)}
                      className={`px-2 py-0.5 font-medium transition-colors ${
                        preset === p.id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div ref={overlayMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowOverlayMenu((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>Overlays ({activeOverlayCount})</span>
                  </button>
                  {showOverlayMenu && (
                    <div className="absolute right-0 top-[calc(100%+4px)] z-30 w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2.5 grid grid-cols-1 gap-1 max-h-80 overflow-y-auto">
                      {OVERLAY_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={overlays[item.key]}
                            onChange={(e) =>
                              setOverlays((prev) => ({ ...prev, [item.key]: e.target.checked }))
                            }
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Short Key Fundamentals Strip */}
        {selectedSymbol && <WatchlistFundamentalsBar symbol={selectedSymbol} />}

        {/* Main Chart Canvas */}
        {!selectedSymbol ? (
          <div className="flex-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[440px]">
            <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/40 flex items-center justify-center">
              <Star className="w-6 h-6 text-amber-500" />
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Your Watchlist is Empty
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
              Star any stock anywhere in the app or add one above. Click any symbol in the sidebar to auto-load its full technical chart, fundamentals, broker cost lines, alerts, and notes.
            </p>
            {quickStarOptions.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {quickStarOptions.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleAddSymbol(sym)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
                  >
                    <Star className="w-3 h-3 text-amber-500" />
                    <span>{sym}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : chartError ? (
          <div className="flex-1 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/20 p-6 flex flex-col items-center justify-center text-center gap-2 min-h-[440px]">
            <AlertTriangle className="w-6 h-6 text-rose-600 dark:text-rose-400" />
            <div className="text-sm font-semibold text-rose-800 dark:text-rose-200">
              Could not load chart for {selectedSymbol}
            </div>
            <div className="text-xs text-rose-700 dark:text-rose-300 max-w-md">{chartError}</div>
            <button
              type="button"
              onClick={forceReloadActiveChart}
              className="mt-2 px-3 py-1.5 rounded border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="relative flex-1 min-w-0 flex flex-col gap-2">
            {analysis && analysis.bars.length < 15 && (
              <div className="rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 px-3 py-1.5 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Only {analysis.bars.length} daily bar{analysis.bars.length === 1 ? '' : 's'} cached locally for {selectedSymbol}. Sync full history to plot EMAs, RSI, MACD &amp; SMC zones.
                </span>
              </div>
            )}

            <div className="relative">
              {chartLoading && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 dark:bg-slate-900/70 rounded-md backdrop-blur-[1px]">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                    <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
                    <span>Loading {selectedSymbol} chart…</span>
                  </div>
                </div>
              )}

              {analysis ? (
                <AnalyzerChart
                  ref={chartRef}
                  data={analysis}
                  overlays={overlays}
                  selectedSetup={selectedSetup}
                  themeMode={darkMode ? 'dark' : 'light'}
                  indicatorToggles={indicators}
                  indicatorData={indicatorData}
                  extraPriceLines={extraPriceLines}
                  height={chartHeight}
                />
              ) : (
                <div
                  className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center text-xs text-slate-500"
                  style={{ height: chartHeight }}
                >
                  Loading {selectedSymbol}…
                </div>
              )}
            </div>

            {/* Personal 1-Line Note + Fee-Accurate Quick Position Sizer */}
            <WatchlistNoteAndSizerBar
              symbol={selectedSymbol}
              ltp={displayPrice}
              brokerAvgCost={activeGuard?.supportToLtpTop5AvgCost ?? null}
              top5BrokerAvgCost={activeGuard?.top5BuyerAvgCost ?? null}
              note={activeNote}
              onSaveNote={setSymbolNote}
            />

            {/* Compact Smart Broker & Trap Guard Context Strip */}
            <SmartBrokerTrapCard symbol={selectedSymbol} compact />
          </div>
        )}
      </section>
    </div>
  );
};
