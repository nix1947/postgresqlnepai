import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart2,
  CheckCircle2,
  Database,
  FileBarChart2,
  FileText,
  RefreshCw,
  Scale,
  Search,
  TrendingUp,
} from 'lucide-react';
import {
  FundamentalMenuBar,
  type FundamentalMenuId,
} from '../components/FundamentalMenuBar';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';
import { useSessionMode } from '../context/SessionModeContext';
import type {
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlyVerdict,
} from '../types/quarterlyReports';

interface QuarterlyReportsViewProps {
  equityOnly: boolean;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol?: string) => void;
  onOpenAnnualReports: (symbol?: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

type SortKey =
  | 'undervaluedScore'
  | 'netProfitYoyPct'
  | 'revenueYoyPct'
  | 'operatingProfitYoyPct'
  | 'epsYoyPct'
  | 'marginOfSafetyPct'
  | 'pe';

const QUARTER_OPTIONS = ['ALL', 'Q4', 'Q3', 'Q2', 'Q1', 'Annual'] as const;
const VERDICT_OPTIONS: Array<'ALL' | QuarterlyVerdict> = [
  'ALL',
  'Undervalued & Improving',
  'Improving Watch',
  'Fair / Mixed',
  'Weak / Overvalued',
  'Insufficient Data',
];

function fmtOpt(v: number | null | undefined, suffix = '', digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

function fmtCr(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)} Cr`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-slate-500 dark:text-slate-400';
  if (v >= 10) return 'text-emerald-700 dark:text-emerald-400';
  if (v > 0) return 'text-emerald-600/80 dark:text-emerald-400/80';
  if (v <= -10) return 'text-red-700 dark:text-red-400';
  if (v < 0) return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-300';
}

function verdictTone(verdict: QuarterlyVerdict): string {
  switch (verdict) {
    case 'Undervalued & Improving':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Improving Watch':
      return 'text-blue-700 dark:text-blue-400';
    case 'Fair / Mixed':
      return 'text-slate-700 dark:text-slate-300';
    case 'Weak / Overvalued':
      return 'text-red-700 dark:text-red-400';
    case 'Insufficient Data':
      return 'text-slate-500 dark:text-slate-400';
  }
}

function isBfi(group: string): boolean {
  return group === 'Banking' || group === 'Microfinance';
}

export const QuarterlyReportsView: React.FC<QuarterlyReportsViewProps> = ({
  equityOnly,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onOpenAnnualReports,
  onSelectFundamentalMenu,
}) => {
  const { sessionMode } = useSessionMode();
  const [data, setData] = useState<QuarterlyReportsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [quarterFilter, setQuarterFilter] = useState<(typeof QUARTER_OPTIONS)[number]>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | QuarterlyVerdict>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortKey, setSortKey] = useState<SortKey>('undervaluedScore');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        equityOnly: String(equityOnly),
        sessionMode,
      });
      const res = await fetch(`/api/fundamental/quarterly-reports?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to load quarterly reports analysis');
      const payload = json as QuarterlyReportsResponse;
      setData(payload);
      setSelectedSymbol((prev) => {
        if (prev && payload.rows.some((r) => r.symbol === prev)) return prev;
        return payload.rows[0]?.symbol ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze quarterly reports');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, sessionMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (quarterFilter !== 'ALL' && r.quarter !== quarterFilter) return false;
      if (sectorFilter !== 'ALL' && r.sector !== sectorFilter) return false;
      if (verdictFilter !== 'ALL' && r.verdict !== verdictFilter) return false;
      if (
        q &&
        !r.symbol.toLowerCase().includes(q) &&
        !r.companyName.toLowerCase().includes(q) &&
        !r.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      if (sortKey === 'pe') {
        const av = a.pe !== null && a.pe > 0 ? a.pe : Number.POSITIVE_INFINITY;
        const bv = b.pe !== null && b.pe > 0 ? b.pe : Number.POSITIVE_INFINITY;
        return av - bv;
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      const an = av !== null && av !== undefined && Number.isFinite(av) ? av : Number.NEGATIVE_INFINITY;
      const bn = bv !== null && bv !== undefined && Number.isFinite(bv) ? bv : Number.NEGATIVE_INFINITY;
      return bn - an;
    });
    return sorted;
  }, [data?.rows, quarterFilter, sectorFilter, verdictFilter, search, sortKey]);

  const selected: QuarterlyReportRow | null = useMemo(() => {
    if (!selectedSymbol) return filteredRows[0] ?? null;
    return filteredRows.find((r) => r.symbol === selectedSymbol) ?? filteredRows[0] ?? null;
  }, [filteredRows, selectedSymbol]);

  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <FundamentalMenuBar
        active="quarterly-reports"
        activeSymbol={selected?.symbol ?? null}
        onSelect={onSelectFundamentalMenu}
      />

      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileBarChart2 className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Quarterly Report Analyzer &amp; Undervalued Finder
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Sabi company ko Q1–Q4 report lai automatically padera Operating Revenue, Operating Profit, Net Profit, EPS, BVPS, ROE, Cash Flow / NPL, ra sector-relative valuation bata undervalued ra sudhrirako stocks chhuttyauchha.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('monitor')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Pull / Monitor Reports</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Reports Analyzed
            </div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {summary?.totalEvaluated ?? 0}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Undervalued &amp; Improving
            </div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {summary?.undervaluedImprovingCount ?? 0}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-blue-700 dark:text-blue-400">
              Improving Watch
            </div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
              {summary?.improvingWatchCount ?? 0}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-red-700 dark:text-red-400">
              Weak / Overvalued
            </div>
            <div className="mt-1 text-lg font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
              {summary?.weakOvervaluedCount ?? 0}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Median Net Profit YoY
            </div>
            <div className={`mt-1 text-lg font-bold font-mono tabular-nums ${pctTone(summary?.medianNetProfitYoyPct)}`}>
              {fmtSignedPct(summary?.medianNetProfitYoyPct)}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Price Basis
            </div>
            <div className="mt-1 text-sm font-semibold font-mono text-slate-900 dark:text-slate-100">
              {summary?.sessionMode ?? sessionMode}
              {summary?.asOfDate ? (
                <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                  {summary.asOfDate}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search symbol or sector..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <select
            aria-label="Filter by quarter"
            value={quarterFilter}
            onChange={(e) => setQuarterFilter(e.target.value as (typeof QUARTER_OPTIONS)[number])}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            {QUARTER_OPTIONS.map((q) => (
              <option key={q} value={q}>
                {q === 'ALL' ? 'All Quarters' : q}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by sector"
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[200px]"
          >
            <option value="ALL">All Sectors</option>
            {(summary?.sectors ?? []).map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verdict"
            value={verdictFilter}
            onChange={(e) => setVerdictFilter(e.target.value as 'ALL' | QuarterlyVerdict)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            {VERDICT_OPTIONS.map((v) => (
              <option key={v} value={v}>
                {v === 'ALL' ? 'All Verdicts' : v}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 ml-auto">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              aria-label="Sort quarterly reports"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="undervaluedScore">Sort: Undervalued Score</option>
              <option value="netProfitYoyPct">Sort: Net Profit YoY%</option>
              <option value="revenueYoyPct">Sort: Operating Revenue YoY%</option>
              <option value="operatingProfitYoyPct">Sort: Operating Profit YoY%</option>
              <option value="epsYoyPct">Sort: EPS YoY%</option>
              <option value="marginOfSafetyPct">Sort: Margin of Safety%</option>
              <option value="pe">Sort: Lowest P/E</option>
            </select>
          </label>
        </div>

        {error && (
          <div className="border border-red-200 dark:border-red-900/70 rounded-md p-3 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Analyzing quarterly financial reports across all companies…
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-8 text-center space-y-2.5 bg-slate-50/50 dark:bg-slate-950/40">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {summary?.totalEvaluated === 0
                ? 'No quarterly financial reports loaded yet.'
                : 'No companies match your selected filters.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {summary?.totalEvaluated === 0
                ? 'Open Quarterly Monitor to pull Q1–Q4 financial statements from ShareSansar into the local vault. Once loaded, this page automatically compares Operating Revenue, Operating Profit, Net Profit, EPS, and sector-relative valuation.'
                : 'Try resetting the quarter, sector, or verdict filters.'}
            </p>
            {summary?.totalEvaluated === 0 && (
              <button
                type="button"
                onClick={() => onSelectFundamentalMenu('monitor')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Go to Quarterly Monitor</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-3 font-medium">Stock</th>
                  <th className="py-2 px-2.5 font-medium">Period</th>
                  <th className="py-2 px-2.5 font-medium text-right">LTP</th>
                  <th className="py-2 px-2.5 font-medium">Verdict</th>
                  <th className="py-2 px-2.5 font-medium text-right">Score</th>
                  <th className="py-2 px-2.5 font-medium text-right">Op. Revenue (YoY)</th>
                  <th className="py-2 px-2.5 font-medium text-right">Op. Profit (YoY)</th>
                  <th className="py-2 px-2.5 font-medium text-right">Net Profit (YoY)</th>
                  <th className="py-2 px-2.5 font-medium text-right">EPS (YoY)</th>
                  <th className="py-2 px-2.5 font-medium text-right">ROE</th>
                  <th className="py-2 px-2.5 font-medium text-right">P/E (%ile)</th>
                  <th className="py-2 px-2.5 font-medium text-right">MoS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredRows.map((row) => {
                  const isSelected = selected?.symbol === row.symbol;
                  return (
                    <tr
                      key={row.symbol}
                      onClick={() => setSelectedSymbol(row.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <WatchlistStarButton symbol={row.symbol} size="sm" />
                          <div>
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {row.symbol}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[130px]">
                              {row.sector}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {row.fiscalYear} {row.quarter}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtOpt(row.ltp, '', 1)}
                        {row.isLiveLtp && (
                          <span className="ml-1 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                            LIVE
                          </span>
                        )}
                      </td>
                      <td className={`py-2 px-2.5 whitespace-nowrap font-medium ${verdictTone(row.verdict)}`}>
                        {row.verdict}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {row.undervaluedScore.toFixed(0)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.revenueCr)}</div>
                        <div className={`text-[10px] ${pctTone(row.revenueYoyPct)}`}>
                          {fmtSignedPct(row.revenueYoyPct)}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.operatingProfitCr)}</div>
                        <div className={`text-[10px] ${pctTone(row.operatingProfitYoyPct)}`}>
                          {fmtSignedPct(row.operatingProfitYoyPct)}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.netProfitCr)}</div>
                        <div className={`text-[10px] ${pctTone(row.netProfitYoyPct)}`}>
                          {fmtSignedPct(row.netProfitYoyPct)}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtOpt(row.eps, '', 2)}</div>
                        <div className={`text-[10px] ${pctTone(row.epsYoyPct)}`}>
                          {fmtSignedPct(row.epsYoyPct)}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {fmtOpt(row.roePct, '%', 1)}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtOpt(row.pe, 'x', 1)}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {row.sectorPePercentile !== null ? `${row.sectorPePercentile.toFixed(0)}th %ile` : '—'}
                        </div>
                      </td>
                      <td className={`py-2 px-2.5 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.marginOfSafetyPct)}`}>
                        {fmtSignedPct(row.marginOfSafetyPct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Selected Company Plain-Language Digest & Multi-Quarter History */}
      {selected && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selected.symbol}
                </span>
                <span className="text-sm text-slate-600 dark:text-slate-300">
                  {selected.companyName}
                </span>
                <span className={`text-xs font-semibold ${verdictTone(selected.verdict)}`}>
                  {selected.verdict}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {selected.periodLabel} summary:
                </span>{' '}
                {selected.plainSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelectFundamentalMenu('financials-vault', selected.symbol)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Raw Vault</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenValuation(selected.symbol)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Valuation</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAnnualReports(selected.symbol)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Annual Reports</span>
              </button>
              <button
                type="button"
                onClick={() => onInspectInAnalyzer(selected.symbol)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <BarChart2 className="w-3.5 h-3.5" />
                <span>Chart</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Score breakdown */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Score Breakdown</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
                <div>
                  <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {selected.undervaluedScore.toFixed(0)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Overall</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-blue-700 dark:text-blue-400">
                    {selected.reportQualityScore.toFixed(0)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Report 55%</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {selected.valuationScore.toFixed(0)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Value 45%</div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Peer basis: {selected.sectorPeerBasis === 'sector' ? `${selected.sectorGroup} (${selected.sectorPeerCount} peers)` : `${selected.sectorPeerBasis} (${selected.sectorPeerCount})`} · Data coverage {selected.dataCoveragePct.toFixed(0)}%
              </div>
            </div>

            {/* Strengths */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Strengths</span>
              </div>
              {selected.strengths.length > 0 ? (
                <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                  {selected.strengths.map((s) => (
                    <li key={s}>• {s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No strong positive breakout metrics detected in this quarter.
                </p>
              )}
            </div>

            {/* Watchouts */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Watchouts / Risks</span>
              </div>
              {selected.watchouts.length > 0 ? (
                <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                  {selected.watchouts.map((w) => (
                    <li key={w}>• {w}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No major red flags triggered from the loaded quarterly numbers.
                </p>
              )}
            </div>
          </div>

          {/* Key Ratios Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
            {[
              { label: 'Fair Value', val: fmtOpt(selected.intrinsicValue, '', 1) },
              { label: 'P/B (%ile)', val: `${fmtOpt(selected.pb, 'x', 2)} (${selected.sectorPbPercentile !== null ? `${selected.sectorPbPercentile.toFixed(0)}%` : '—'})` },
              { label: 'PEG', val: fmtOpt(selected.peg, '', 2) },
              { label: 'BVPS', val: `${fmtOpt(selected.bvps, '', 1)} (${fmtSignedPct(selected.bvpsYoyPct)})` },
              { label: 'Op. Margin', val: fmtOpt(selected.operatingMarginPct, '%', 1) },
              { label: 'Net Margin', val: fmtOpt(selected.netMarginPct, '%', 1) },
              isBfi(selected.sectorGroup)
                ? { label: 'NPL / CAR', val: `${fmtOpt(selected.nplPct, '%', 2)} / ${fmtOpt(selected.carPct, '%', 1)}` }
                : { label: 'OCF / D-E', val: `${fmtCr(selected.ocfCr)} / ${fmtOpt(selected.debtToEquity, 'x', 2)}` },
              { label: 'Published', val: selected.publicationDate ?? '—' },
            ].map((item) => (
              <div
                key={item.label}
                className="border border-slate-200 dark:border-slate-800 rounded p-2 bg-white dark:bg-slate-950/60"
              >
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {item.val}
                </div>
              </div>
            ))}
          </div>

          {/* Multi-Quarter History */}
          {selected.quarterlyHistory.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Recent Quarters Trend ({selected.symbol})
                </h3>
                <button
                  type="button"
                  onClick={() => onInspectSymbol(selected.symbol)}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Open Stock Explorer →
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-1.5 px-3 font-medium">Period</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Op. Revenue</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Op. Profit</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Net Profit</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">EPS</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">BVPS</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">ROE</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">
                        {isBfi(selected.sectorGroup) ? 'NPL%' : 'OCF'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {selected.quarterlyHistory.map((pt) => (
                      <tr key={pt.periodLabel}>
                        <td className="py-1.5 px-3 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {pt.periodLabel}
                        </td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.revenueCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.operatingProfitCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.netProfitCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.eps, '', 2)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.bvps, '', 1)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.roePct, '%', 1)}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          {isBfi(selected.sectorGroup) ? fmtOpt(pt.nplPct, '%', 2) : fmtCr(pt.ocfCr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {data?.caveats?.length ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50/60 dark:bg-slate-950/40 px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
          {data.caveats.map((c) => (
            <p key={c}>• {c}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
};
