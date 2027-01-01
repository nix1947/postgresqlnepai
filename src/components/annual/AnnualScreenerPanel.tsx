import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Loader2,
  Minus,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  AnnualScreenerPresetId,
  AnnualScreenerResponse,
  AnnualScreenerRow,
  AnnualScreenerVerdict,
} from '../../types/annualReportSuite';

interface AnnualScreenerPanelProps {
  onLoadStatements: (symbol: string) => void;
  onGoToAvailability: () => void;
}

const WATCHLIST_KEY = 'nepse_annual_screener_watchlist_v1';

const PRESETS: Array<{
  id: AnnualScreenerPresetId;
  label: string;
  desc: string;
}> = [
  { id: 'all', label: 'All Screened', desc: 'All companies with extracted annual financial statements.' },
  { id: 'undervalued', label: 'Undervalued', desc: 'Margin of Safety ≥ 15%, P/E ≤ 18x, or trading below ROE-justified P/B.' },
  { id: 'growth', label: 'Growth Leaders', desc: 'PAT or Revenue CAGR ≥ 12%, or YoY profit growth ≥ 15%.' },
  { id: 'compounders', label: 'Quality Compounders', desc: 'Avg ROE ≥ 12%, consistently profitable, cash-backed earnings.' },
  { id: 'garp', label: 'GARP', desc: 'Growth at a Reasonable Price: ≥ 10% profit growth with fair P/E or positive MoS.' },
  { id: 'dividend', label: 'Dividend Value', desc: 'Cash yield ≥ 2.5% or consistent multi-year dividend payer (≥ 10%).' },
  { id: 'turnaround', label: 'Turnaround', desc: 'Loss-to-profit recovery, ≥ 25% YoY profit jump, or +4pt ROE rebound.' },
  { id: 'safe_bs', label: 'Safe Balance Sheet', desc: 'Low leverage / healthy CAR or solvency with no adverse audit flag.' },
];

function fmtCr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v / 1e7).toFixed(2)} Cr`;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

function verdictTone(v: AnnualScreenerVerdict): string {
  switch (v) {
    case 'Deep Value':
    case 'Quality Compounder':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'GARP':
    case 'Dividend Value':
      return 'text-sky-700 dark:text-sky-400';
    case 'Turnaround':
      return 'text-amber-700 dark:text-amber-400';
    case 'Value Trap Risk':
      return 'text-rose-700 dark:text-rose-400';
    case 'Data Review':
      return 'text-amber-700 dark:text-amber-300';
    default:
      return 'text-slate-600 dark:text-zinc-300';
  }
}

function MiniSparkline({ values }: { values: Array<number | null> }) {
  const nums = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (nums.length < 2) {
    return (
      <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
        {nums.length === 1 ? '1 FY' : '—'}
      </span>
    );
  }
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = Math.max(1e-6, max - min);
  const w = 68;
  const h = 22;
  const pad = 2;
  const pts = nums
    .map((v, i) => {
      const x = pad + (i / (nums.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const rising = nums[nums.length - 1] >= nums[0];
  const stroke = rising ? '#16a34a' : '#dc2626';
  const lastX = w - pad;
  const lastY = h - pad - ((nums[nums.length - 1] - min) / span) * (h - pad * 2);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle" aria-label={rising ? 'Rising trend' : 'Falling trend'}>
      <polyline fill="none" stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" points={pts} />
      <circle cx={lastX} cy={lastY} r="2" fill={stroke} />
    </svg>
  );
}

function PillarBar({ label, value }: { label: string; value: number | null }) {
  const pct = value !== null ? Math.max(0, Math.min(100, (value / 25) * 100)) : 0;
  const barCls =
    value === null
      ? 'bg-slate-200 dark:bg-zinc-800'
      : value >= 17
        ? 'bg-emerald-600 dark:bg-emerald-500'
        : value >= 11
          ? 'bg-amber-500 dark:bg-amber-400'
          : 'bg-rose-500 dark:bg-rose-400';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-600 dark:text-zinc-400">{label}</span>
        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100">
          {value !== null ? `${value.toFixed(1)} / 25` : 'N/A'}
        </span>
      </div>
      <div className="h-1.5 w-full rounded bg-slate-100 dark:bg-zinc-800 overflow-hidden">
        <div className={`h-full transition-opacity ${barCls}`} style={{ width: `${value !== null ? pct : 0}%` }} />
      </div>
    </div>
  );
}

function loadWatchlist(): Set<string> {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((s) => String(s).toUpperCase())) : new Set();
  } catch {
    return new Set();
  }
}

export const AnnualScreenerPanel: React.FC<AnnualScreenerPanelProps> = ({
  onLoadStatements,
  onGoToAvailability,
}) => {
  const [data, setData] = useState<AnnualScreenerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [preset, setPreset] = useState<AnnualScreenerPresetId>('all');
  const [search, setSearch] = useState('');
  const [sector, setSector] = useState('ALL');
  const [showFilters, setShowFilters] = useState(false);
  const [watchlistOnly, setWatchlistOnly] = useState(false);
  const [hideDataReview, setHideDataReview] = useState(false);
  const [minYears, setMinYears] = useState('');
  const [minScore, setMinScore] = useState('');
  const [maxPe, setMaxPe] = useState('');
  const [maxPb, setMaxPb] = useState('');
  const [minRoe, setMinRoe] = useState('');
  const [minMos, setMinMos] = useState('');
  const [minPatCagr, setMinPatCagr] = useState('');
  const [minDivYield, setMinDivYield] = useState('');
  const [sortBy, setSortBy] = useState('totalScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [watchlist, setWatchlist] = useState<Set<string>>(() => loadWatchlist());
  const [selected, setSelected] = useState<AnnualScreenerRow | null>(null);

  const toggleWatch = (symbol: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setWatchlist((prev) => {
      const next = new Set(prev);
      const key = symbol.toUpperCase();
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(WATCHLIST_KEY, JSON.stringify([...next]));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const fetchScreener = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ preset, sector, sortBy, sortDir });
      if (search.trim()) qs.set('search', search.trim());
      if (hideDataReview) qs.set('hideDataReview', 'true');
      if (minYears.trim()) qs.set('minYears', minYears.trim());
      if (minScore.trim()) qs.set('minScore', minScore.trim());
      if (maxPe.trim()) qs.set('maxPe', maxPe.trim());
      if (maxPb.trim()) qs.set('maxPb', maxPb.trim());
      if (minRoe.trim()) qs.set('minRoe', minRoe.trim());
      if (minMos.trim()) qs.set('minMos', minMos.trim());
      if (minPatCagr.trim()) qs.set('minPatCagr', minPatCagr.trim());
      if (minDivYield.trim()) qs.set('minDivYield', minDivYield.trim());

      const r = await fetch(`/api/annual-analysis/screener?${qs.toString()}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setData(j as AnnualScreenerResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load annual screener');
    } finally {
      setLoading(false);
    }
  }, [preset, sector, search, hideDataReview, minYears, minScore, maxPe, maxPb, minRoe, minMos, minPatCagr, minDivYield, sortBy, sortDir]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchScreener();
    }, 120);
    return () => clearTimeout(t);
  }, [fetchScreener]);

  const displayedRows = useMemo(() => {
    const rows = data?.rows ?? [];
    if (!watchlistOnly) return rows;
    return rows.filter((r) => watchlist.has(r.symbol.toUpperCase()));
  }, [data, watchlistOnly, watchlist]);

  const resetFilters = () => {
    setPreset('all');
    setSearch('');
    setSector('ALL');
    setWatchlistOnly(false);
    setHideDataReview(false);
    setMinYears('');
    setMinScore('');
    setMaxPe('');
    setMaxPb('');
    setMinRoe('');
    setMinMos('');
    setMinPatCagr('');
    setMinDivYield('');
    setSortBy('totalScore');
    setSortDir('desc');
  };

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'symbol' || col === 'peRatio' || col === 'pbRatio' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (col: string) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />;
  };

  const exportCsv = () => {
    const header = [
      'Symbol',
      'Sector',
      'Latest FY',
      'FYs Synced',
      'Verdict',
      'Score',
      'Confidence %',
      'F-Score',
      'Price',
      'Intrinsic Value',
      'MoS %',
      'P/E',
      'P/B',
      'Justified P/B',
      'Avg ROE %',
      'Net Margin %',
      'PAT CAGR %',
      'Rev CAGR %',
      'OCF/PAT',
      'D/E',
      'Div Yield %',
      'Highlights',
      'Data Flags',
    ];
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      header.join(','),
      ...displayedRows.map((r) =>
        [
          r.symbol,
          r.sector,
          r.latestFiscalYear,
          r.yearsAvailable,
          r.verdict,
          r.totalScore ?? '',
          r.dataConfidencePct,
          r.fScoreMax > 0 ? `${r.fScore}/${r.fScoreMax}` : '',
          r.marketPrice ?? '',
          r.intrinsicValue ?? '',
          r.marginOfSafetyPct ?? '',
          r.peRatio ?? '',
          r.pbRatio ?? '',
          r.justifiedPb ?? '',
          r.avgRoePct ?? r.roePct ?? '',
          r.netMarginPct ?? '',
          r.patCagrPct ?? r.patGrowthYoyPct ?? '',
          r.revCagrPct ?? r.revGrowthYoyPct ?? '',
          r.ocfToPat ?? '',
          r.debtToEquity ?? '',
          r.dividendYieldPct ?? '',
          r.highlights.join(' | '),
          r.dataQualityFlags.join(' | '),
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NEPSE_Annual_Screener_${preset}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const presetCount = (id: AnnualScreenerPresetId): number => {
    const s = data?.summary;
    if (!s) return 0;
    switch (id) {
      case 'all': return s.totalCompaniesScreened;
      case 'undervalued': return s.undervaluedCount;
      case 'growth': return s.growthCount;
      case 'compounders': return s.compounderCount;
      case 'garp': return s.garpCount;
      case 'dividend': return s.dividendCount;
      case 'turnaround': return s.turnaroundCount;
      case 'safe_bs': return s.safeBsCount;
    }
  };

  const activePresetMeta = PRESETS.find((p) => p.id === preset) ?? PRESETS[0];

  return (
    <div className="space-y-3">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Screened</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {data?.summary.totalCompaniesScreened ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500 tabular-nums">
            {data?.summary.multiYearCompanies ?? 0} multi-year
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Undervalued</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {data?.summary.undervaluedCount ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500 tabular-nums">
            {data?.summary.inBuyZoneCount ?? 0} in buy zone
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Growth Leaders</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-sky-700 dark:text-sky-400">
            {data?.summary.growthCount ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500 tabular-nums">
            {data?.summary.garpCount ?? 0} GARP setups
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Compounders</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {data?.summary.compounderCount ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500">High ROE + cash</div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Dividend Value</div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-zinc-100">
            {data?.summary.dividendCount ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500 tabular-nums">
            {data?.summary.turnaroundCount ?? 0} turnaround
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
          <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Data Review</div>
          <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${(data?.summary.dataReviewCount ?? 0) > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-zinc-100'}`}>
            {data?.summary.dataReviewCount ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-500">Missing price / flags</div>
        </div>
      </div>

      {/* Main Screener Card */}
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        {/* Preset Selector + Toolbar */}
        <div className="p-3 border-b border-slate-200 dark:border-zinc-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Multi-Year Annual Screener
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                {activePresetMeta.desc}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search symbol..."
                  className="w-40 pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
              <select
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                aria-label="Filter by sector"
                className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100"
              >
                <option value="ALL">All Sectors</option>
                {(data?.sectors ?? []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setWatchlistOnly((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  watchlistOnly
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                    : 'border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={watchlistOnly ? 'currentColor' : 'none'} />
                Saved ({watchlist.size})
              </button>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showFilters
                    ? 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-slate-900 dark:border-zinc-100'
                    : 'border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                Filters
              </button>
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                disabled={displayedRows.length === 0}
                onClick={exportCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Strategy Preset Buttons */}
          <div className="flex flex-wrap items-center gap-1">
            {PRESETS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-800'
                  }`}
                >
                  {p.label}
                  <span className={`ml-1.5 font-mono tabular-nums text-[11px] ${active ? 'text-emerald-100' : 'text-slate-500 dark:text-zinc-500'}`}>
                    {presetCount(p.id)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Advanced Multi-Factor Filter Bar */}
          {showFilters && (
            <div className="pt-2.5 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 items-end">
              {[
                { label: 'Min FYs', val: minYears, set: setMinYears, ph: 'e.g. 2' },
                { label: 'Min Score', val: minScore, set: setMinScore, ph: '0–100' },
                { label: 'Max P/E', val: maxPe, set: setMaxPe, ph: 'e.g. 20' },
                { label: 'Max P/B', val: maxPb, set: setMaxPb, ph: 'e.g. 3' },
                { label: 'Min ROE %', val: minRoe, set: setMinRoe, ph: 'e.g. 12' },
                { label: 'Min MoS %', val: minMos, set: setMinMos, ph: 'e.g. 15' },
                { label: 'Min PAT CAGR', val: minPatCagr, set: setMinPatCagr, ph: 'e.g. 10' },
                { label: 'Min Div %', val: minDivYield, set: setMinDivYield, ph: 'e.g. 3' },
              ].map((f) => (
                <label key={f.label} className="block space-y-1">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">{f.label}</span>
                  <input
                    type="number"
                    step="any"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    placeholder={f.ph}
                    className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100"
                  />
                </label>
              ))}
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-zinc-300 pb-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideDataReview}
                  onChange={(e) => setHideDataReview(e.target.checked)}
                  className="rounded border-slate-300 dark:border-zinc-700"
                />
                <span>Hide flagged</span>
              </label>
            </div>
          )}
        </div>

        {/* Table Body */}
        {error ? (
          <div className="p-6 text-center text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        ) : loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Evaluating multi-year annual fundamentals...</span>
          </div>
        ) : displayedRows.length === 0 ? (
          <div className="p-8 text-center space-y-2.5">
            <div className="text-sm font-medium text-slate-800 dark:text-zinc-200">
              No companies match the active annual screener filters
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
              {(data?.summary.totalCompaniesScreened ?? 0) < 2
                ? 'Backfill more Fiscal Years and companies from Merolagani & official company websites to unlock full multi-year CAGR, GARP, Compounder, and Valuation rankings.'
                : 'Try relaxing your numeric filter limits or switching back to All Screened.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={onGoToAvailability}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
              >
                Backfill Annual Reports
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 text-slate-600 dark:text-zinc-400">
                  <th className="py-2 pl-3 pr-2 text-left font-medium w-8" />
                  <th className="py-2 px-2 text-left font-medium">
                    <button type="button" onClick={() => handleSort('symbol')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Company {renderSortIcon('symbol')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-left font-medium">Classification</th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('totalScore')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Score {renderSortIcon('totalScore')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('fScore')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Health {renderSortIcon('fScore')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('marketPrice')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Price {renderSortIcon('marketPrice')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">Intrinsic</th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('marginOfSafetyPct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      MoS % {renderSortIcon('marginOfSafetyPct')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('peRatio')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      P/E {renderSortIcon('peRatio')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('pbRatio')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      P/B {renderSortIcon('pbRatio')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('roePct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      ROE {renderSortIcon('roePct')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('patCagrPct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      PAT Growth {renderSortIcon('patCagrPct')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-right font-medium">OCF/PAT</th>
                  <th className="py-2 px-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('dividendYieldPct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Div Yield {renderSortIcon('dividendYieldPct')}
                    </button>
                  </th>
                  <th className="py-2 px-2 text-center font-medium">PAT Trend</th>
                  <th className="py-2 pr-3 pl-2 text-right font-medium">
                    <button type="button" onClick={() => handleSort('dataConfidencePct')} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 dark:hover:text-zinc-100">
                      Coverage {renderSortIcon('dataConfidencePct')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-900">
                {displayedRows.map((row) => {
                  const starred = watchlist.has(row.symbol.toUpperCase());
                  const patRate = row.patCagrPct ?? row.patGrowthYoyPct;
                  const patLabel = row.patCagrPct !== null ? `${row.patCagrYears}Y` : row.patGrowthYoyPct !== null ? 'YoY' : '';
                  const hasDataFlag = row.dataQualityFlags.some((f) => !f.startsWith('Missing market price'));
                  return (
                    <tr
                      key={row.symbol}
                      onClick={() => setSelected(row)}
                      className="hover:bg-slate-50 dark:hover:bg-zinc-900/70 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pl-3 pr-2">
                        <button
                          type="button"
                          onClick={(e) => toggleWatch(row.symbol, e)}
                          aria-label={starred ? `Remove ${row.symbol} from saved` : `Save ${row.symbol}`}
                          className={`cursor-pointer ${starred ? 'text-amber-500' : 'text-slate-300 dark:text-zinc-600 hover:text-amber-500'}`}
                        >
                          <Star className="w-3.5 h-3.5" fill={starred ? 'currentColor' : 'none'} />
                        </button>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">{row.symbol}</span>
                          {hasDataFlag && (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-label="Extraction anomaly flagged" />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-500">
                          {row.sector} · {row.latestFiscalYear} · {row.yearsAvailable} FY{row.yearsAvailable > 1 ? 's' : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className={`font-medium ${verdictTone(row.verdict)}`}>{row.verdict}</div>
                        {row.inBuyZone && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">In buy zone</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-100">
                        {row.totalScore !== null ? `${row.totalScore}/100` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {row.fScoreMax > 0 ? `${row.fScore}/${row.fScoreMax}` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-zinc-100">
                        {row.marketPrice !== null ? fmtNum(row.marketPrice, 1) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {row.intrinsicValue !== null ? fmtNum(row.intrinsicValue, 0) : '—'}
                      </td>
                      <td className={`py-2.5 px-2 text-right font-mono tabular-nums font-medium ${
                        row.marginOfSafetyPct === null
                          ? 'text-slate-400 dark:text-zinc-500'
                          : row.marginOfSafetyPct >= 15
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.marginOfSafetyPct < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-700 dark:text-zinc-300'
                      }`}>
                        {fmtPct(row.marginOfSafetyPct)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {row.peRatio !== null ? `${fmtNum(row.peRatio, 1)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {row.pbRatio !== null ? `${fmtNum(row.pbRatio, 2)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {fmtPct(row.avgRoePct ?? row.roePct)}
                      </td>
                      <td className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                        patRate === null
                          ? 'text-slate-400 dark:text-zinc-500'
                          : patRate >= 10
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : patRate < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-700 dark:text-zinc-300'
                      }`}>
                        {patRate !== null ? `${fmtPct(patRate)} ${patLabel}` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {row.ocfToPat !== null ? `${fmtNum(row.ocfToPat, 2)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                        {fmtPct(row.dividendYieldPct, 2)}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <MiniSparkline values={row.history.map((h) => h.profitAfterTax)} />
                      </td>
                      <td className="py-2.5 pr-3 pl-2 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-400">
                        {row.dataConfidencePct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Single-year coverage note */}
        {!loading && data && data.summary.multiYearCompanies === 0 && data.summary.totalCompaniesScreened > 0 && (
          <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 dark:text-zinc-400">
              Currently {data.summary.totalCompaniesScreened} company synced with single-year data. Pull additional Fiscal Years and ShareSansar price history to unlock multi-year CAGRs, valuation multiples, and full rankings.
            </span>
            <button
              type="button"
              onClick={onGoToAvailability}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Availability Matrix
            </button>
          </div>
        )}
      </div>

      {/* Thesis Inspector Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelected(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${selected.symbol} annual report thesis`}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Inspector Header */}
            <div className="p-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold font-mono">{selected.symbol}</h3>
                  <span className="text-sm text-slate-600 dark:text-zinc-400">{selected.companyName}</span>
                  <span className="text-slate-300 dark:text-zinc-700">·</span>
                  <span className={`text-sm font-medium ${verdictTone(selected.verdict)}`}>{selected.verdict}</span>
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  {selected.sector} · {selected.yearsAvailable} FY{selected.yearsAvailable > 1 ? 's' : ''} ({selected.fiscalYears.join(', ')})
                  {selected.marketPrice !== null ? ` · Price NPR ${selected.marketPrice.toFixed(1)} (${selected.marketPriceDate ?? 'latest'})` : ' · Price not synced'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sym = selected.symbol;
                    setSelected(null);
                    onLoadStatements(sym);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Load Statements
                </button>
                {selected.latestDocumentId && (
                  <a
                    href={`/api/annual-analysis/pdf/${encodeURIComponent(selected.latestDocumentId)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Latest PDF
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close inspector"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-5">
              {/* Data Quality & Audit Warnings */}
              {(selected.dataQualityFlags.length > 0 || selected.auditFlags.length > 0) && (
                <div className="rounded-lg border border-amber-300/60 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25 p-3 space-y-1">
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Data Quality & Audit Review Notes
                  </div>
                  <ul className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5 pl-5 list-disc">
                    {selected.dataQualityFlags.map((f, i) => <li key={`dq_${i}`}>{f}</li>)}
                    {selected.auditFlags.map((f, i) => <li key={`af_${i}`}>{f}</li>)}
                  </ul>
                </div>
              )}

              {/* 4-Pillar Score + Valuation Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-zinc-800 pb-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      Four-Pillar Fundamental Score
                    </h4>
                    <span className="font-mono tabular-nums text-sm font-semibold">
                      {selected.totalScore !== null ? `${selected.totalScore} / 100` : 'N/A'}
                      <span className="ml-2 text-xs font-normal text-slate-500 dark:text-zinc-400">
                        {selected.dataConfidencePct}% factor coverage
                      </span>
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    <PillarBar label="Valuation (MoS, P/E, P/B, Yield)" value={selected.pillars.valuation} />
                    <PillarBar label="Growth (Multi-year CAGR & YoY)" value={selected.pillars.growth} />
                    <PillarBar label="Quality (ROE, ROA, Cash Conversion)" value={selected.pillars.quality} />
                    <PillarBar label="Safety (Balance Sheet & Audit)" value={selected.pillars.safety} />
                  </div>
                  {selected.highlights.length > 0 && (
                    <div className="pt-2 text-xs text-slate-600 dark:text-zinc-400">
                      {selected.highlights.join(' · ')}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="border-b border-slate-100 dark:border-zinc-800 pb-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                      Valuation Models & Buy Zone
                    </h4>
                  </div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">Intrinsic Avg</span>
                      <span className="font-mono tabular-nums font-medium">{fmtNum(selected.intrinsicValue, 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">Margin of Safety</span>
                      <span className="font-mono tabular-nums font-medium">{fmtPct(selected.marginOfSafetyPct)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">DCF Value</span>
                      <span className="font-mono tabular-nums">{fmtNum(selected.dcfValue, 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">DDM Value</span>
                      <span className="font-mono tabular-nums">{fmtNum(selected.ddmValue, 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">Residual Income</span>
                      <span className="font-mono tabular-nums">{fmtNum(selected.residualIncomeValue, 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-zinc-400">Justified P/B</span>
                      <span className="font-mono tabular-nums">{selected.justifiedPb !== null ? `${fmtNum(selected.justifiedPb, 2)}x` : '—'}</span>
                    </div>
                    <div className="flex justify-between col-span-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                      <span className="text-slate-500 dark:text-zinc-400">Buy Zone (15–35% MoS)</span>
                      <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                        {selected.buyZoneLow && selected.buyZoneHigh
                          ? `NPR ${selected.buyZoneLow.toFixed(0)} – ${selected.buyZoneHigh.toFixed(0)}`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Piotroski-style Annual Health Checklist */}
              <div className="space-y-2">
                <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-zinc-800 pb-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    Annual Financial Health Checklist
                  </h4>
                  <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-zinc-400">
                    Passed {selected.fScore} of {selected.fScoreMax} verifiable checks
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
                  {selected.checks.map((c) => (
                    <div key={c.key} className="flex items-center justify-between gap-2 py-1 border-b border-slate-50 dark:border-zinc-900">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-zinc-300">
                        {c.passed === true ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : c.passed === false ? (
                          <X className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        ) : (
                          <Minus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span>{c.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {c.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Multi-Year Annual History Table */}
              <div className="space-y-2">
                <div className="border-b border-slate-100 dark:border-zinc-800 pb-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    Multi-Year Annual History
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                        <th className="py-1.5 pr-2 text-left font-medium">FY</th>
                        <th className="py-1.5 px-2 text-right font-medium">Revenue</th>
                        <th className="py-1.5 px-2 text-right font-medium">PAT</th>
                        <th className="py-1.5 px-2 text-right font-medium">OCF</th>
                        <th className="py-1.5 px-2 text-right font-medium">EPS</th>
                        <th className="py-1.5 px-2 text-right font-medium">BVPS</th>
                        <th className="py-1.5 px-2 text-right font-medium">ROE</th>
                        <th className="py-1.5 px-2 text-right font-medium">Net Margin</th>
                        <th className="py-1.5 px-2 text-right font-medium">D/E</th>
                        <th className="py-1.5 pl-2 text-right font-medium">Div %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-900 font-mono tabular-nums">
                      {selected.history.map((h) => (
                        <tr key={h.fiscalYear}>
                          <td className="py-1.5 pr-2 text-left font-semibold">{h.fiscalYear}</td>
                          <td className="py-1.5 px-2 text-right">{fmtCr(h.revenue)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtCr(h.profitAfterTax)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtCr(h.operatingCashFlow)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtNum(h.eps)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtNum(h.bvps)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtPct(h.roePct)}</td>
                          <td className="py-1.5 px-2 text-right">{fmtPct(h.netMarginPct)}</td>
                          <td className="py-1.5 px-2 text-right">{h.debtToEquity !== null ? `${fmtNum(h.debtToEquity)}x` : '—'}</td>
                          <td className="py-1.5 pl-2 text-right">{fmtPct(h.dividendTotalPct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
