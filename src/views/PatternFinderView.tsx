import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CandlestickChart,
  CheckCircle2,
  Compass,
  Crosshair,
  Database,
  Layers,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
} from 'lucide-react';
import type { ChartLevel } from '../components/TradingViewChart';
import { PatternChartCanvas } from '../components/patterns/PatternChartCanvas';
import { PatternInlinePaperPanel } from '../components/patterns/PatternInlinePaperPanel';
import { PatternSuggestionSidebar } from '../components/patterns/PatternSuggestionSidebar';
import { useTradingSettings } from '../hooks/useTradingSettings';
import { useWatchlist } from '../hooks/useWatchlist';
import type {
  PatternDetectionCandidate,
  PatternScanResponse,
  PatternSurpriseResponse,
  PatternSymbolDetailResponse,
  PatternTimeframeFilter,
  PatternUniverseSuggestion,
  SinglePatternTimeframe,
} from '../types/chartPatterns';
import type { MasterScreenerResponse } from '../types/fundamental';
import type { PriceRow, SymbolInfo } from '../types/market';
import { readInstantCache, writeInstantCache } from '../utils/clientCache';

const TradingViewChart = lazy(() =>
  import('../components/TradingViewChart').then((m) => ({ default: m.TradingViewChart }))
);

interface PatternFinderViewProps {
  equityOnly: boolean;
  allSymbols: SymbolInfo[];
  masterData?: MasterScreenerResponse | null;
  initialSymbol?: string | null;
  onSymbolChange?: (symbol: string) => void;
  onDataSynced?: () => Promise<void> | void;
  onOpenTerminal?: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onInspectSymbol: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
}

const CHART_TFS: Array<{ id: SinglePatternTimeframe; label: string }> = [
  { id: '1D', label: 'Daily (1D)' },
  { id: '1W', label: 'Weekly (1W)' },
  { id: '1M', label: 'Monthly (1M)' },
];

function biasColorClass(bias: 'Bullish' | 'Bearish' | 'Ranging'): string {
  if (bias === 'Bullish') return 'text-emerald-600 dark:text-emerald-400';
  if (bias === 'Bearish') return 'text-red-600 dark:text-red-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const PatternFinderView: React.FC<PatternFinderViewProps> = ({
  equityOnly,
  allSymbols,
  masterData,
  initialSymbol,
  onSymbolChange,
  onDataSynced,
  onOpenTerminal,
  onInspectInAnalyzer,
  onInspectSymbol,
  onOpenValuation,
}) => {
  const { watchlist, hasSymbol, toggleSymbol, setAlertRule } = useWatchlist();
  const { settings } = useTradingSettings();

  const [scanTimeframe, setScanTimeframe] = useState<PatternTimeframeFilter>('MTF');
  const [scanData, setScanData] = useState<PatternScanResponse | null>(() =>
    readInstantCache<PatternScanResponse>(`nepse_pattern_scan_v2_MTF_${equityOnly}`, 180_000)
  );
  const [loadingScan, setLoadingScan] = useState<boolean>(false);
  const [syncingData, setSyncingData] = useState<boolean>(false);

  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(() =>
    initialSymbol ? initialSymbol.toUpperCase() : null
  );
  const [detail, setDetail] = useState<PatternSymbolDetailResponse | null>(null);
  const [rawPriceHistory, setRawPriceHistory] = useState<PriceRow[]>([]);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [chartMode, setChartMode] = useState<'pattern' | 'tradingview'>('pattern');
  const [chartTf, setChartTf] = useState<SinglePatternTimeframe>('1D');
  const [activePatternId, setActivePatternId] = useState<string | null>(null);
  const [showEmas, setShowEmas] = useState<boolean>(true);
  const [showTradeLevels, setShowTradeLevels] = useState<boolean>(true);

  const [tickerInput, setTickerInput] = useState<string>('');
  const [surprising, setSurprising] = useState<boolean>(false);
  const [seenSurprises, setSeenSurprises] = useState<string[]>([]);
  const [surpriseSpotlight, setSurpriseSpotlight] = useState<PatternUniverseSuggestion | null>(null);
  const [watchlistFeedback, setWatchlistFeedback] = useState<string | null>(null);

  const applyDetailPayload = useCallback(
    (payload: PatternSymbolDetailResponse, preferredTf?: SinglePatternTimeframe) => {
      setDetail(payload);
      setDetailError(null);
      setSelectedSymbol(payload.symbol);
      setTickerInput(payload.symbol);
      onSymbolChange?.(payload.symbol);

      const targetTf: SinglePatternTimeframe =
        preferredTf ?? payload.mtf.recommendedTimeframe ?? '1D';
      const tfMatch =
        payload.timeframes[targetTf]?.bestPattern ??
        payload.bestSuggestedSetup ??
        payload.allPatterns[0] ??
        null;

      setChartTf(tfMatch ? tfMatch.timeframe : targetTf);
      setActivePatternId(tfMatch ? tfMatch.id : null);
    },
    [onSymbolChange]
  );

  const fetchSymbolDetail = useCallback(
    async (symbol: string, preferredTf?: SinglePatternTimeframe) => {
      const clean = symbol.trim().toUpperCase();
      if (!clean) return;
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const [patRes, histRes] = await Promise.all([
          fetch(`/api/patterns/symbol/${encodeURIComponent(clean)}`),
          fetch(`/api/symbol/${encodeURIComponent(clean)}`),
        ]);
        if (histRes.ok) {
          const histBody = (await histRes.json()) as { history?: PriceRow[] };
          setRawPriceHistory(histBody.history ?? []);
        } else {
          setRawPriceHistory([]);
        }
        const body = (await patRes.json()) as PatternSymbolDetailResponse & { error?: string };
        if (!patRes.ok) {
          throw new Error(body.error || `Unable to analyze patterns for ${clean}`);
        }
        applyDetailPayload(body, preferredTf);
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : 'Pattern lookup failed');
      } finally {
        setLoadingDetail(false);
      }
    },
    [applyDetailPayload]
  );

  const fetchUniverseScan = useCallback(
    async (tf: PatternTimeframeFilter, force = false) => {
      const cacheKey = `nepse_pattern_scan_v2_${tf}_${equityOnly}`;
      if (!force) {
        const cached = readInstantCache<PatternScanResponse>(cacheKey, 180_000);
        if (cached && cached.suggestions.length > 0) {
          setScanData(cached);
          if (!selectedSymbol && cached.suggestions.length > 0) {
            const pick = cached.surprisePick ?? cached.suggestions[0];
            void fetchSymbolDetail(
              pick.symbol,
              tf === 'MTF' ? undefined : (tf as SinglePatternTimeframe)
            );
          }
          return;
        }
      }

      setLoadingScan(true);
      try {
        const res = await fetch(
          `/api/patterns/scan?timeframe=${encodeURIComponent(tf)}&equityOnly=${equityOnly}&limit=240`
        );
        if (!res.ok) return;
        const body = (await res.json()) as PatternScanResponse;
        setScanData(body);
        if (body.suggestions.length > 0) {
          writeInstantCache(cacheKey, body);
        }
        if (!selectedSymbol && body.suggestions.length > 0) {
          const pick = body.surprisePick ?? body.suggestions[0];
          void fetchSymbolDetail(
            pick.symbol,
            tf === 'MTF' ? undefined : (tf as SinglePatternTimeframe)
          );
        }
      } catch {
        // non-fatal
      } finally {
        setLoadingScan(false);
      }
    },
    [equityOnly, fetchSymbolDetail, selectedSymbol]
  );

  useEffect(() => {
    void fetchUniverseScan(scanTimeframe);
  }, [scanTimeframe, equityOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (initialSymbol && initialSymbol.toUpperCase() !== selectedSymbol) {
      void fetchSymbolDetail(initialSymbol);
    }
  }, [initialSymbol]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSyncMarketData = async () => {
    setSyncingData(true);
    setWatchlistFeedback(null);
    try {
      const res = await fetch('/api/scraper/latest', { method: 'POST' });
      const data = (await res.json()) as { entry?: { status?: string; message?: string } };
      await onDataSynced?.();
      await fetchUniverseScan(scanTimeframe, true);
      if (data.entry?.message) {
        setWatchlistFeedback(`Market sync completed: ${data.entry.message}`);
      }
    } catch (err) {
      setWatchlistFeedback(
        err instanceof Error ? `Sync failed: ${err.message}` : 'Market sync failed'
      );
    } finally {
      setSyncingData(false);
    }
  };

  const handleSelectSuggestion = (item: PatternUniverseSuggestion) => {
    setSurpriseSpotlight(null);
    const tf: SinglePatternTimeframe | undefined =
      item.timeframeMatched === 'MTF' ? undefined : item.timeframeMatched;
    void fetchSymbolDetail(item.symbol, tf);
  };

  const handleSurpriseMe = async () => {
    setSurprising(true);
    try {
      const nextSeed = seenSurprises.length;
      const excludeParam = encodeURIComponent(seenSurprises.slice(-12).join(','));
      const res = await fetch(
        `/api/patterns/surprise?timeframe=${encodeURIComponent(scanTimeframe)}&exclude=${excludeParam}&seed=${nextSeed}&equityOnly=${equityOnly}`
      );
      if (!res.ok) return;
      const body = (await res.json()) as PatternSurpriseResponse;
      if (body.detail && body.suggestion) {
        setSurpriseSpotlight(body.suggestion);
        setSeenSurprises((prev) =>
          prev.includes(body.suggestion!.symbol)
            ? [...prev.slice(-11), body.suggestion!.symbol]
            : [...prev.slice(-11), body.suggestion!.symbol]
        );
        const preferredTf =
          body.suggestion.timeframeMatched === 'MTF'
            ? body.detail.mtf.recommendedTimeframe
            : body.suggestion.timeframeMatched;
        applyDetailPayload(body.detail, preferredTf);
        // Also fetch raw daily PriceRow history for TradingView Pro view
        fetch(`/api/symbol/${encodeURIComponent(body.detail.symbol)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((h) => {
            if (h?.history) setRawPriceHistory(h.history);
          })
          .catch(() => null);
      }
    } catch {
      // non-fatal
    } finally {
      setSurprising(false);
    }
  };

  const handleToggleWatchlistWithAlert = (
    symbol: string,
    levels?: { idealEntry?: number; target1?: number }
  ) => {
    const clean = symbol.trim().toUpperCase();
    const already = hasSymbol(clean);
    toggleSymbol(clean);
    if (!already && levels?.idealEntry && levels?.target1) {
      setAlertRule(clean, {
        targetBuyPrice: levels.idealEntry,
        targetSellPrice: levels.target1,
        alertOnBuyZone: true,
        alertOnBreakout: true,
      });
      setWatchlistFeedback(
        `Added ${clean} to Watchlist with smart alerts at Entry Rs ${levels.idealEntry.toFixed(1)} & Target Rs ${levels.target1.toFixed(1)}.`
      );
    } else {
      setWatchlistFeedback(
        already ? `Removed ${clean} from Watchlist.` : `Added ${clean} to Watchlist.`
      );
    }
  };

  const handleTickerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tickerInput.trim().toUpperCase();
    if (!clean) return;
    setSurpriseSpotlight(null);
    void fetchSymbolDetail(clean);
  };

  const activePattern: PatternDetectionCandidate | null = useMemo(() => {
    if (!detail) return null;
    if (activePatternId) {
      const exact = detail.allPatterns.find((p) => p.id === activePatternId);
      if (exact) return exact;
    }
    return (
      detail.timeframes[chartTf]?.bestPattern ??
      detail.bestSuggestedSetup ??
      detail.allPatterns[0] ??
      null
    );
  }, [detail, activePatternId, chartTf]);

  const currentBars = detail?.barsByTimeframe[chartTf] ?? [];
  const currentSummary = detail?.timeframes[chartTf] ?? null;

  const tradingViewLevels: ChartLevel[] = useMemo(() => {
    if (!activePattern) return [];
    const g = activePattern.geometry;
    return [
      { label: `Trigger (${activePattern.pattern})`, value: g.necklinePrice, color: '#2563eb' },
      { label: 'Ideal Entry', value: g.idealEntry, color: '#0284c7' },
      { label: 'Stop Loss', value: g.stopLoss, color: '#dc2626' },
      { label: 'Target 1', value: g.target1, color: '#16a34a' },
      { label: 'Target 2', value: g.target2, color: '#059669' },
    ];
  }, [activePattern]);

  const symbolOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of allSymbols) set.add(s.symbol);
    for (const s of scanData?.suggestions ?? []) set.add(s.symbol);
    return Array.from(set).sort();
  }, [allSymbols, scanData]);

  const inWatchlist = selectedSymbol ? hasSymbol(selectedSymbol) : false;

  return (
    <div className="space-y-4">
      {/* Page Title & Quick Search + Sync + Surprise */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h1 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CandlestickChart className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>Multi-Timeframe Chart Pattern Finder &amp; Instant Paper Desk</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Classical &amp; algorithmic chart patterns across Monthly (1M), Weekly (1W), and Daily (1D) synced with Trade Desk algorithms &amp; full-screen TradingView chart.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleTickerSubmit} className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                list="pattern-finder-symbols"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                placeholder="Jump to ticker (e.g. NMB)…"
                className="pl-8 pr-3 py-1.5 text-xs font-mono uppercase rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-44"
              />
              <datalist id="pattern-finder-symbols">
                {symbolOptions.map((sym) => (
                  <option key={sym} value={sym} />
                ))}
              </datalist>
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Inspect
            </button>
          </form>

          <button
            type="button"
            onClick={() => void handleSyncMarketData()}
            disabled={syncingData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Database className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
            <span>{syncingData ? 'Syncing…' : 'Sync EOD Data'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSurpriseMe()}
            disabled={surprising || (scanData?.suggestions.length ?? 0) === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className={`w-3.5 h-3.5 ${surprising ? 'animate-spin' : ''}`} />
            <span>Surprise Me</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Suggestion Sidebar + Analysis & Paper Desk */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        <PatternSuggestionSidebar
          timeframe={scanTimeframe}
          onChangeTimeframe={(tf) => setScanTimeframe(tf)}
          suggestions={scanData?.suggestions ?? []}
          fallbackSymbols={allSymbols}
          availablePatterns={scanData?.availablePatterns ?? []}
          availableAlgorithms={scanData?.availableAlgorithms ?? []}
          selectedSymbol={selectedSymbol}
          loading={loadingScan}
          syncingData={syncingData}
          watchlist={watchlist}
          onSelectSymbol={handleSelectSuggestion}
          onSelectRawSymbol={(sym) => {
            setSurpriseSpotlight(null);
            void fetchSymbolDetail(sym);
          }}
          onToggleWatchlist={(s) =>
            handleToggleWatchlistWithAlert(s.symbol, {
              idealEntry: s.idealEntry,
              target1: s.target1,
            })
          }
          onToggleRawWatchlist={(sym) => handleToggleWatchlistWithAlert(sym)}
          onSurpriseMe={() => void handleSurpriseMe()}
          surprising={surprising}
          onRefresh={() => void fetchUniverseScan(scanTimeframe, true)}
          onSyncData={() => void handleSyncMarketData()}
        />

        <div className="flex-1 min-w-0 space-y-4 w-full">
          {/* Watchlist / Sync Feedback */}
          {watchlistFeedback && (
            <div className="px-3.5 py-2 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
              <span>{watchlistFeedback}</span>
              <button
                type="button"
                onClick={() => setWatchlistFeedback(null)}
                className="text-[11px] underline opacity-75 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Surprise Discovery Spotlight */}
          {surpriseSpotlight && (
            <div className="px-4 py-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/25 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Surprise Setup Spotlight: {surpriseSpotlight.symbol} ({surpriseSpotlight.primaryPattern})
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {surpriseSpotlight.surpriseReason}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSurpriseMe()}
                disabled={surprising}
                className="px-2.5 py-1 text-xs font-medium rounded-md border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 whitespace-nowrap"
              >
                Next Surprise
              </button>
            </div>
          )}

          {/* Active Stock Header & Cross-Tool Links */}
          {detail ? (
            <>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <h2 className="font-mono font-bold text-xl text-slate-900 dark:text-slate-100">
                        {detail.symbol}
                      </h2>
                      <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                        {detail.companyName}
                      </span>
                      <span className="text-xs text-slate-400">· {detail.sector}</span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        LTP Rs {detail.ltp.toFixed(1)}
                      </span>
                      <span
                        className={
                          detail.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-red-600 dark:text-red-400 font-semibold'
                        }
                      >
                        {detail.changePct >= 0 ? '+' : ''}
                        {detail.changePct.toFixed(2)}%
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Turn Rs {detail.turnoverCr.toFixed(2)} Cr
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        As of {detail.asOfDate}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleWatchlistWithAlert(detail.symbol, {
                          idealEntry: activePattern?.geometry.idealEntry,
                          target1: activePattern?.geometry.target1,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium transition-colors ${
                        inWatchlist
                          ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${inWatchlist ? 'fill-current' : ''}`} />
                      <span>{inWatchlist ? 'In Watchlist' : 'Add Watchlist'}</span>
                    </button>

                    {onOpenTerminal && (
                      <button
                        type="button"
                        onClick={() => onOpenTerminal(detail.symbol)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold hover:opacity-90"
                      >
                        <Compass className="w-3.5 h-3.5" />
                        <span>360° Terminal</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onInspectInAnalyzer(detail.symbol)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>SMC Analyzer</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectSymbol(detail.symbol)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Explorer</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenValuation(detail.symbol)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Scale className="w-3.5 h-3.5" />
                      <span>Valuation</span>
                    </button>
                  </div>
                </div>

                {/* Inline Fundamental & Valuation Context Strip */}
                {(() => {
                  const fRow = masterData?.rows.find((r) => r.symbol === detail.symbol);
                  if (!fRow) return null;
                  return (
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          Master Score
                        </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {fRow.masterScore.toFixed(0)}/100
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          Fair Value / MoS
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fRow.valuation.compositeFairValue !== null
                            ? `Rs ${fRow.valuation.compositeFairValue.toFixed(0)}`
                            : '—'}{' '}
                          (
                          {fRow.valuation.marginOfSafetyPct !== null
                            ? `${fRow.valuation.marginOfSafetyPct >= 0 ? '+' : ''}${fRow.valuation.marginOfSafetyPct.toFixed(0)}%`
                            : '—'}
                          )
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          ROE / EPS
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fRow.fundamentals.roePct !== null
                            ? `${fRow.fundamentals.roePct.toFixed(1)}%`
                            : '—'}{' '}
                          / Rs{' '}
                          {fRow.earnings.eps !== null
                            ? fRow.earnings.eps.toFixed(1)
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          P/E · 10x Score
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fRow.valuation.pe !== null
                            ? `${fRow.valuation.pe.toFixed(1)}x`
                            : '—'}{' '}
                          · {fRow.tenX.tenXScore.toFixed(0)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          FD Spread
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fRow.valuation.fdSpreadPct !== null
                            ? `${fRow.valuation.fdSpreadPct >= 0 ? '+' : ''}${fRow.valuation.fdSpreadPct.toFixed(1)}pp`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          Risk Standing
                        </span>
                        <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
                          {fRow.fundamentals.lockInOverhangFlag
                            ? 'Lock-In Watch'
                            : fRow.fundamentals.regulatoryStanding}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* MTF Alignment Matrix */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {detail.mtf.alignmentLabel}
                      </span>
                      <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
                        MTF Score {detail.mtf.mtfScore.toFixed(0)}/100
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        · Horizon: {detail.mtf.entryHorizon}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Entry Strategy:{' '}
                    </span>
                    {detail.mtf.recommendedAction}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(['1M', '1W', '1D'] as SinglePatternTimeframe[]).map((tfKey) => {
                      const tfSummary = detail.timeframes[tfKey];
                      const activeCard = chartTf === tfKey;
                      const label =
                        tfKey === '1M'
                          ? 'Monthly (1M)'
                          : tfKey === '1W'
                            ? 'Weekly (1W)'
                            : 'Daily (1D)';

                      return (
                        <button
                          key={tfKey}
                          type="button"
                          onClick={() => {
                            setChartMode('pattern');
                            setChartTf(tfKey);
                            setActivePatternId(tfSummary.bestPattern?.id ?? null);
                          }}
                          className={`text-left p-3 rounded-md border transition-colors ${
                            activeCard
                              ? 'border-blue-500 dark:border-blue-500 bg-blue-50/50 dark:bg-blue-950/25'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {label}
                            </span>
                            <span className={`font-mono font-bold ${biasColorClass(tfSummary.trendBias)}`}>
                              {tfSummary.trendBias}
                            </span>
                          </div>
                          <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate">
                            {tfSummary.bestPattern
                              ? `${tfSummary.bestPattern.pattern} (${tfSummary.bestPattern.stage})`
                              : 'No geometric trigger yet'}
                          </div>
                          <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                            <span>RSI {tfSummary.rsi14 ? tfSummary.rsi14.toFixed(0) : '—'}</span>
                            <span>{tfSummary.structureEvent ?? 'Consolidating'}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Pre-Trade Pro Execution Gate */}
                {detail.executionGate && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShieldCheck
                          className={`w-4 h-4 shrink-0 ${
                            detail.executionGate.verdict === 'GO'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : detail.executionGate.verdict === 'AVOID'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        />
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Pre-Trade Gate:{' '}
                          <span
                            className={`font-mono font-bold ${
                              detail.executionGate.verdict === 'GO'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : detail.executionGate.verdict === 'AVOID'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {detail.executionGate.verdict}
                          </span>
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          · {detail.executionGate.summary}
                        </span>
                      </div>

                      {detail.executionGate.historicalEdge && (
                        <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          Hist Edge:{' '}
                          <strong>
                            {detail.executionGate.historicalEdge.winRatePct.toFixed(0)}% WR
                          </strong>{' '}
                          ({detail.executionGate.historicalEdge.totalTrades} triggers · Beat-NEPSE{' '}
                          {detail.executionGate.historicalEdge.beatNepseWinRatePct.toFixed(0)}%
                          {detail.executionGate.historicalEdge.profitFactor !== null
                            ? ` · PF ${detail.executionGate.historicalEdge.profitFactor.toFixed(2)}`
                            : ''}
                          )
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {detail.executionGate.checks.map((chk) => (
                        <div
                          key={chk.id}
                          className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
                              {chk.status === 'PASS' ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <AlertTriangle
                                  className={`w-3 h-3 shrink-0 ${
                                    chk.status === 'FAIL'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                />
                              )}
                              <span>{chk.label}</span>
                            </span>
                            <span
                              className={`font-mono font-bold text-[10px] ${
                                chk.status === 'PASS'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : chk.status === 'FAIL'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {chk.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                            {chk.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Chart Mode Switcher (Pattern Overlay vs TradingView Pro Terminal) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => setChartMode('pattern')}
                        className={`px-3 py-1 rounded font-medium transition-colors ${
                          chartMode === 'pattern'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Pattern Overlay Chart
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMode('tradingview')}
                        className={`px-3 py-1 rounded font-medium transition-colors ${
                          chartMode === 'tradingview'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        TradingView Pro Terminal
                      </button>
                    </div>

                    {chartMode === 'pattern' && (
                      <div className="inline-flex p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        {CHART_TFS.map((t) => {
                          const active = chartTf === t.id;
                          const count = detail.timeframes[t.id].patterns.length;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setChartTf(t.id);
                                setActivePatternId(detail.timeframes[t.id].bestPattern?.id ?? null);
                              }}
                              className={`px-3 py-1 rounded font-medium transition-colors ${
                                active
                                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                              }`}
                            >
                              {t.label} ({count})
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {chartMode === 'pattern' && (
                    <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showEmas}
                          onChange={(e) => setShowEmas(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>EMA 20 / 50</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showTradeLevels}
                          onChange={(e) => setShowTradeLevels(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>Entry / SL / Targets</span>
                      </label>
                    </div>
                  )}
                </div>

                {chartMode === 'pattern' ? (
                  <PatternChartCanvas
                    symbol={detail.symbol}
                    timeframe={chartTf}
                    bars={currentBars}
                    activePattern={activePattern}
                    showEmas={showEmas}
                    showTradeLevels={showTradeLevels}
                    onOpenTradingViewPro={() => setChartMode('tradingview')}
                  />
                ) : (
                  <Suspense
                    fallback={
                      <div className="h-[460px] flex items-center justify-center border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 text-xs text-slate-500">
                        Loading full TradingView chart terminal…
                      </div>
                    }
                  >
                    <TradingViewChart
                      symbol={detail.symbol}
                      history={rawPriceHistory}
                      lookbackDays={settings.lookbackDays}
                      levels={tradingViewLevels}
                      symbols={allSymbols}
                      onSelectSymbol={(sym) => void fetchSymbolDetail(sym)}
                      watchlist={watchlist}
                      isStarred={inWatchlist}
                      onToggleStar={() =>
                        handleToggleWatchlistWithAlert(detail.symbol, {
                          idealEntry: activePattern?.geometry.idealEntry,
                          target1: activePattern?.geometry.target1,
                        })
                      }
                    />
                  </Suspense>
                )}
              </div>

              {/* Patterns List + Trade Desk Algo Overlay */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                <div className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Detected Patterns &amp; Entry Plans ({detail.allPatterns.length})</span>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono">
                      {currentSummary?.barsCount ?? 0} bars in {chartTf}
                    </span>
                  </div>

                  {detail.allPatterns.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No clear geometric chart pattern qualified across 1D, 1W, or 1M for {detail.symbol} yet. You can still place a custom paper trade below.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.allPatterns.map((pat) => {
                        const isSelected = activePattern?.id === pat.id;
                        return (
                          <button
                            key={pat.id}
                            type="button"
                            onClick={() => {
                              setChartMode('pattern');
                              setChartTf(pat.timeframe);
                              setActivePatternId(pat.id);
                            }}
                            className={`w-full text-left p-3.5 transition-colors space-y-1.5 ${
                              isSelected
                                ? 'bg-blue-50/75 dark:bg-blue-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                                  {pat.timeframe}
                                </span>
                                <span className="font-bold text-slate-900 dark:text-slate-100">
                                  {pat.pattern}
                                </span>
                                <span
                                  className={`font-mono text-[11px] font-semibold ${
                                    pat.direction === 'bullish'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {pat.stage}
                                </span>
                              </div>

                              <div className="font-mono text-xs tabular-nums flex items-center gap-3">
                                <span className="text-slate-600 dark:text-slate-300">
                                  Score <strong>{pat.confidenceScore.toFixed(0)}</strong>
                                </span>
                                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                  1:{pat.netRrT1.toFixed(1)} RR
                                </span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-700 dark:text-slate-300">
                              {pat.entrySuggestion}
                            </p>

                            <div className="grid grid-cols-4 gap-2 pt-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                              <div>
                                <span className="text-slate-400 block text-[10px]">Entry Zone</span>
                                {pat.geometry.entryZoneLow.toFixed(1)}–{pat.geometry.entryZoneHigh.toFixed(1)}
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Stop Loss</span>
                                <span className="text-red-600 dark:text-red-400">
                                  Rs {pat.geometry.stopLoss.toFixed(1)}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Target 1</span>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  Rs {pat.geometry.target1.toFixed(1)}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Target 2</span>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  Rs {pat.geometry.target2.toFixed(1)}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Trade Desk Algorithm Confluence */}
                <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Trade Desk Algorithms &amp; Smart Money</span>
                    </h3>
                    {detail.tradeDesk.confluenceScore !== null && (
                      <span className="font-mono text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">
                        Confluence {detail.tradeDesk.confluenceScore}/100
                      </span>
                    )}
                  </div>

                  {detail.tradeDesk.matchedAlgorithms.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {detail.tradeDesk.matchedAlgorithms.map((algo) => (
                        <div
                          key={algo}
                          className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-200 truncate"
                        >
                          {algo}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Not in today&apos;s top Trade Desk algorithmic baskets — evaluate using pure chart pattern structure and Floor Sheet flow.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-400 text-[11px] font-sans block">
                        Floor Sheet NAS
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {detail.tradeDesk.floorSheetNas !== null
                          ? `${detail.tradeDesk.floorSheetNas.toFixed(0)}/100`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[11px] font-sans block">
                        Top-5 Broker Net
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {detail.tradeDesk.netTop5FlowCr !== null
                          ? `Rs ${detail.tradeDesk.netTop5FlowCr.toFixed(2)} Cr`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[11px] font-sans block">
                        Fundamental Verdict
                      </span>
                      <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
                        {detail.tradeDesk.fundamentalVerdict ?? '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[11px] font-sans block">
                        Margin of Safety
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {detail.tradeDesk.marginOfSafetyPct !== null
                          ? `${detail.tradeDesk.marginOfSafetyPct.toFixed(1)}%`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {detail.tradeDesk.reasons.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Activity className="w-3.5 h-3.5" />
                        <span>Algorithm Rationale</span>
                      </div>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {detail.tradeDesk.reasons.map((r, i) => (
                          <li key={i} className="leading-snug">
                            • {r}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>

              {/* Clean Inline Paper Trading Ticket */}
              <PatternInlinePaperPanel
                symbol={detail.symbol}
                companyName={detail.companyName}
                sector={detail.sector}
                ltp={detail.ltp}
                prevClose={detail.prevClose}
                activePattern={activePattern}
                tradeDesk={detail.tradeDesk}
                executionGate={detail.executionGate}
              />
            </>
          ) : loadingDetail ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              Analyzing Monthly, Weekly, and Daily patterns…
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center space-y-3">
                <CandlestickChart className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
                <h2 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                  {detailError ?? 'Select a stock or sync EOD market history to inspect patterns'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                  Pick any stock from the Suggestion Sidebar, click Sync EOD Data if historical sessions haven&apos;t downloaded yet, or use Surprise Me to surface a high-R:R multi-timeframe pattern.
                </p>
              </div>

              {/* Keep Paper Trading accessible even before selecting a stock */}
              <PatternInlinePaperPanel
                symbol={selectedSymbol || 'NABIL'}
                companyName={selectedSymbol || 'Paper Trading Ledger'}
                sector="NEPSE"
                ltp={0}
                activePattern={null}
                tradeDesk={null}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
