import React, { useMemo, useState } from 'react';
import { Database, RefreshCw, Search, Sparkles, Star } from 'lucide-react';
import type {
  PatternTimeframeFilter,
  PatternUniverseSuggestion,
} from '../../types/chartPatterns';
import type { SymbolInfo } from '../../types/market';

interface PatternSuggestionSidebarProps {
  timeframe: PatternTimeframeFilter;
  onChangeTimeframe: (tf: PatternTimeframeFilter) => void;
  suggestions: PatternUniverseSuggestion[];
  fallbackSymbols?: SymbolInfo[];
  availablePatterns: string[];
  availableAlgorithms: string[];
  selectedSymbol: string | null;
  loading: boolean;
  syncingData?: boolean;
  watchlist: string[];
  onSelectSymbol: (suggestion: PatternUniverseSuggestion) => void;
  onSelectRawSymbol?: (symbol: string) => void;
  onToggleWatchlist: (suggestion: PatternUniverseSuggestion) => void;
  onToggleRawWatchlist?: (symbol: string) => void;
  onSurpriseMe: () => void;
  surprising: boolean;
  onRefresh: () => void;
  onSyncData?: () => void;
}

const TIMEFRAME_TABS: Array<{ id: PatternTimeframeFilter; label: string }> = [
  { id: 'MTF', label: 'MTF' },
  { id: '1D', label: 'Daily' },
  { id: '1W', label: 'Weekly' },
  { id: '1M', label: 'Monthly' },
];

function biasGlyph(bias: 'Bullish' | 'Bearish' | 'Ranging'): { label: string; cls: string } {
  if (bias === 'Bullish') {
    return { label: 'Bull', cls: 'text-emerald-600 dark:text-emerald-400' };
  }
  if (bias === 'Bearish') {
    return { label: 'Bear', cls: 'text-red-600 dark:text-red-400' };
  }
  return { label: 'Flat', cls: 'text-slate-500 dark:text-slate-400' };
}

export const PatternSuggestionSidebar: React.FC<PatternSuggestionSidebarProps> = ({
  timeframe,
  onChangeTimeframe,
  suggestions,
  fallbackSymbols = [],
  availablePatterns,
  availableAlgorithms,
  selectedSymbol,
  loading,
  syncingData = false,
  watchlist,
  onSelectSymbol,
  onSelectRawSymbol,
  onToggleWatchlist,
  onToggleRawWatchlist,
  onSurpriseMe,
  surprising,
  onRefresh,
  onSyncData,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [patternFilter, setPatternFilter] = useState('all');
  const [algoFilter, setAlgoFilter] = useState('all');
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [bullishOnly, setBullishOnly] = useState(true);

  const watchlistSet = useMemo(() => new Set(watchlist), [watchlist]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return suggestions.filter((s) => {
      if (bullishOnly && s.direction !== 'bullish') return false;
      if (watchlistOnly && !watchlistSet.has(s.symbol.toUpperCase())) return false;
      if (patternFilter !== 'all' && s.primaryPattern !== patternFilter) return false;
      if (algoFilter !== 'all' && !s.matchedAlgorithms.includes(algoFilter)) return false;
      if (q) {
        return (
          s.symbol.toUpperCase().includes(q) ||
          s.companyName.toUpperCase().includes(q) ||
          s.primaryPattern.toUpperCase().includes(q)
        );
      }
      return true;
    });
  }, [suggestions, bullishOnly, watchlistOnly, watchlistSet, patternFilter, algoFilter, searchQuery]);

  const filteredFallback = useMemo(() => {
    if (suggestions.length > 0) return [];
    const q = searchQuery.trim().toUpperCase();
    return fallbackSymbols.filter((s) => {
      if (watchlistOnly && !watchlistSet.has(s.symbol.toUpperCase())) return false;
      if (q) {
        return (
          s.symbol.toUpperCase().includes(q) ||
          (s.name || '').toUpperCase().includes(q)
        );
      }
      return true;
    });
  }, [suggestions.length, fallbackSymbols, watchlistOnly, watchlistSet, searchQuery]);

  const resetFilters = () => {
    setSearchQuery('');
    setPatternFilter('all');
    setAlgoFilter('all');
    setWatchlistOnly(false);
    setBullishOnly(true);
  };

  return (
    <aside className="w-full lg:w-[340px] shrink-0 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 flex flex-col lg:max-h-[calc(100vh-140px)] lg:sticky lg:top-20 overflow-hidden">
      {/* Header + Surprise Me */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              Pattern Suggestions
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {suggestions.length > 0
                ? `${filtered.length} of ${suggestions.length} setups · Trade Desk synced`
                : `${filteredFallback.length} live NEPSE symbols`}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onSurpriseMe}
              disabled={surprising || suggestions.length === 0}
              title="Discover a top MTF + Trade Desk confluence setup"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className={`w-3.5 h-3.5 ${surprising ? 'animate-spin' : ''}`} />
              <span>Surprise Me</span>
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh pattern scan"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Timeframe Segmented Control */}
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
          {TIMEFRAME_TABS.map((t) => {
            const active = timeframe === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTimeframe(t.id)}
                className={`py-1 px-1.5 rounded font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter ticker, company or pattern…"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>

        {/* Pattern + Trade Desk Algo Filters */}
        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={patternFilter}
            onChange={(e) => setPatternFilter(e.target.value)}
            aria-label="Filter by chart pattern"
            className="px-2 py-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 truncate"
          >
            <option value="all">All Patterns</option>
            {availablePatterns.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={algoFilter}
            onChange={(e) => setAlgoFilter(e.target.value)}
            aria-label="Filter by Trade Desk algorithm"
            className="px-2 py-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 truncate"
          >
            <option value="all">All Trade Desk Algos</option>
            {availableAlgorithms.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={watchlistOnly}
              onChange={(e) => setWatchlistOnly(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Watchlist only ({watchlist.length})</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={bullishOnly}
              onChange={(e) => setBullishOnly(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Long setups only</span>
          </label>
        </div>
      </div>

      {/* Sync Prompt when EOD history is missing */}
      {suggestions.length === 0 && !loading && onSyncData && (
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/25 space-y-2 text-xs">
          <p className="text-slate-700 dark:text-slate-200 leading-snug">
            Multi-day EOD history is needed to score 1D/1W/1M chart patterns.
          </p>
          <button
            type="button"
            onClick={onSyncData}
            disabled={syncingData}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
          >
            <Database className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
            <span>{syncingData ? 'Syncing Market History…' : 'Sync NEPSE Market History Now'}</span>
          </button>
        </div>
      )}

      {/* Suggestion List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
        {loading && suggestions.length === 0 ? (
          <div className="p-3 space-y-2.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-16 rounded-md bg-slate-100 dark:bg-slate-800/60 animate-pulse"
              />
            ))}
          </div>
        ) : suggestions.length === 0 && filteredFallback.length > 0 ? (
          filteredFallback.slice(0, 150).map((sym) => {
            const isSelected = selectedSymbol === sym.symbol;
            const inWatchlist = watchlistSet.has(sym.symbol.toUpperCase());
            return (
              <div
                key={sym.symbol}
                className={`px-3.5 py-2 transition-colors flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-blue-50/80 dark:bg-blue-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectRawSymbol?.(sym.symbol)}
                  className="flex-1 min-w-0 text-left"
                >
                  <div className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                    {sym.symbol}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {sym.name || sym.symbol}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleRawWatchlist?.(sym.symbol)}
                  aria-label={inWatchlist ? `Remove ${sym.symbol} from Watchlist` : `Add ${sym.symbol} to Watchlist`}
                  className={`p-1.5 rounded-md border shrink-0 transition-colors ${
                    inWatchlist
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${inWatchlist ? 'fill-current' : ''}`} />
                </button>
              </div>
            );
          })
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center space-y-2.5 text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              No matching chart patterns found
            </div>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
              {suggestions.length === 0
                ? 'Load EOD market sessions via Sync NEPSE Market History Now or Scheduler to scan NEPSE stocks across 1D, 1W, and 1M.'
                : 'Adjust your pattern, algorithm, or watchlist filters to view more setups.'}
            </p>
            {suggestions.length > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          filtered.map((item) => {
            const isSelected = selectedSymbol === item.symbol;
            const inWatchlist = watchlistSet.has(item.symbol.toUpperCase());
            const mG = biasGlyph(item.monthlyBias);
            const wG = biasGlyph(item.weeklyBias);
            const dG = biasGlyph(item.dailyBias);

            return (
              <div
                key={`${item.symbol}-${item.timeframeMatched}-${item.primaryPattern}`}
                className={`px-3.5 py-2.5 transition-colors ${
                  isSelected
                    ? 'bg-blue-50/80 dark:bg-blue-950/35'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectSymbol(item)}
                    className="flex-1 min-w-0 text-left space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                          {item.symbol}
                        </span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                          Rs {item.ltp.toFixed(1)}
                        </span>
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            item.changePct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {item.changePct >= 0 ? '+' : ''}
                          {item.changePct.toFixed(1)}%
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-bold tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                        {item.combinedRankScore.toFixed(1)}/100
                      </span>
                    </div>

                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {item.timeframeMatched} · {item.primaryPattern}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      <span
                        className={
                          item.stage === 'Confirmed Breakout'
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : item.stage === 'At Trigger / Coil'
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {item.stage}
                      </span>
                      <span>·</span>
                      <span>1:{item.netRrT1.toFixed(1)} RR</span>
                      <span>·</span>
                      <span>
                        1M:<span className={mG.cls}>{mG.label}</span>{' '}
                        1W:<span className={wG.cls}>{wG.label}</span>{' '}
                        1D:<span className={dG.cls}>{dG.label}</span>
                      </span>
                    </div>

                    {item.matchedAlgorithms.length > 0 && (
                      <div className="text-[11px] text-blue-700 dark:text-blue-300 truncate">
                        TD Algo: {item.matchedAlgorithms.slice(0, 2).join(' · ')}
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(item)}
                    title={
                      inWatchlist
                        ? `Remove ${item.symbol} from Watchlist`
                        : `Add ${item.symbol} to Watchlist with breakout alert`
                    }
                    aria-label={
                      inWatchlist
                        ? `Remove ${item.symbol} from Watchlist`
                        : `Add ${item.symbol} to Watchlist`
                    }
                    className={`p-1.5 rounded-md border shrink-0 transition-colors ${
                      inWatchlist
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500 hover:border-amber-300'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${inWatchlist ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
