import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CalendarRange,
  Clock,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  MarginMarketHistoryPoint,
  MarginRegimeLabel,
  MarginStockMetric,
  MarginSummaryReport,
  MarginSymbolHistoryPoint,
} from '../../server/margin/marginTradeService';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';

interface MarginTradesViewProps {
  onInspectSymbol: (symbol: string) => void;
  onInspectStockFloorSheet?: (symbol: string) => void;
  onOpenLongTrend?: () => void;
}

const REGIME_TABS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All Tracked' },
  { id: 'Accumulation Opportunity', label: 'Opportunities' },
  { id: 'Margin-Call Risk', label: 'Margin-Call Risk' },
  { id: 'Crowded / Caution', label: 'Crowded / Caution' },
  { id: 'Healthy Leverage', label: 'Healthy Leverage' },
  { id: 'Eligible / Quiet', label: 'Eligible / Quiet' },
];

function formatCr(npr: number | null | undefined): string {
  if (npr === null || npr === undefined || !Number.isFinite(npr)) return '—';
  if (Math.abs(npr) >= 1e7) return `Rs ${(npr / 1e7).toFixed(2)} Cr`;
  if (Math.abs(npr) >= 1e5) return `Rs ${(npr / 1e5).toFixed(1)} L`;
  return `Rs ${Math.round(npr).toLocaleString()}`;
}

function regimeBadgeClass(regime: MarginRegimeLabel): string {
  switch (regime) {
    case 'Accumulation Opportunity':
      return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    case 'Healthy Leverage':
      return 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
    case 'Crowded / Caution':
      return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'Margin-Call Risk':
      return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    case 'Eligible / Quiet':
      return 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    default:
      return 'bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
  }
}

function marketRegimeTone(label: string): string {
  if (label === 'Risk-On Healthy') {
    return 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200';
  }
  if (label === 'Forced-Selling Caution') {
    return 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200';
  }
  if (label === 'Elevated Crowding') {
    return 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200';
  }
  return 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-200';
}

function MarketMarginChart({ points }: { points: MarginMarketHistoryPoint[] }) {
  if (points.length === 0) {
    return (
      <div className="text-xs text-slate-400 py-8 text-center">
        No daily margin snapshots stored yet. Click Sync Now or Backfill 15D.
      </div>
    );
  }
  const w = 720;
  const h = 155;
  const padL = 50;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const maxVal = Math.max(1, ...points.map((p) => p.totalAmountInvested));
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const barW = Math.max(6, Math.min(36, (chartW / points.length) * 0.65));

  return (
    <div className="w-full overflow-hidden">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-40">
        {[0, 0.5, 1].map((frac) => {
          const y = padT + (1 - frac) * chartH;
          return (
            <g key={frac}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.12}
                strokeDasharray="3 3"
              />
              <text x={padL - 6} y={y + 3} fontSize="9" textAnchor="end" fill="#94a3b8">
                {((maxVal * frac) / 1e7).toFixed(1)}Cr
              </text>
            </g>
          );
        })}
        {points.map((p, idx) => {
          const cx = padL + ((idx + 0.5) / points.length) * chartW;
          const bh = Math.max(2, (p.totalAmountInvested / maxVal) * chartH);
          const y = padT + chartH - bh;
          return (
            <g key={p.businessDate}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={bh}
                rx={3}
                className="fill-indigo-500/80 hover:fill-indigo-400 transition-colors"
              >
                <title>
                  {p.businessDate}: {formatCr(p.totalAmountInvested)} · {p.activeStocks} scrips
                  {p.topSymbol ? ` (Top: ${p.topSymbol})` : ''}
                </title>
              </rect>
              {(points.length <= 12 || idx % Math.ceil(points.length / 8) === 0 || idx === points.length - 1) && (
                <text x={cx} y={h - 8} fontSize="9" textAnchor="middle" fill="#94a3b8">
                  {p.businessDate.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SymbolMarginChart({ points }: { points: MarginSymbolHistoryPoint[] }) {
  if (points.length === 0) {
    return (
      <div className="text-xs text-slate-400 py-8 text-center">
        No historical margin trades recorded for this symbol yet.
      </div>
    );
  }
  const w = 480;
  const h = 150;
  const padL = 44;
  const padR = 44;
  const padT = 12;
  const padB = 24;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;
  const maxAmt = Math.max(1, ...points.map((p) => p.amountInvested));
  const prices = points.flatMap((p) => [p.closePrice, p.avgMarginPrice]).filter((v): v is number => v !== null && v > 0);
  const minPx = prices.length > 0 ? Math.min(...prices) * 0.97 : 0;
  const maxPx = prices.length > 0 ? Math.max(...prices) * 1.03 : 100;
  const spanPx = Math.max(1, maxPx - minPx);
  const barW = Math.max(5, Math.min(26, (chartW / points.length) * 0.55));
  const xOf = (i: number) => padL + ((i + 0.5) / points.length) * chartW;
  const yPx = (v: number) => padT + (1 - (v - minPx) / spanPx) * chartH;

  let closePath = '';
  points.forEach((p, i) => {
    if (p.closePrice && p.closePrice > 0) {
      closePath += closePath ? ` L ${xOf(i).toFixed(1)} ${yPx(p.closePrice).toFixed(1)}` : `M ${xOf(i).toFixed(1)} ${yPx(p.closePrice).toFixed(1)}`;
    }
  });

  return (
    <div className="w-full overflow-hidden">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36">
        {points.map((p, i) => {
          const cx = xOf(i);
          const bh = Math.max(2, (p.amountInvested / maxAmt) * chartH);
          return (
            <rect
              key={p.businessDate}
              x={cx - barW / 2}
              y={padT + chartH - bh}
              width={bh > 0 ? barW : 0}
              height={bh}
              rx={2}
              className="fill-indigo-500/40"
            >
              <title>
                {p.businessDate}: {formatCr(p.amountInvested)} ({p.quantity.toLocaleString()} sh)
                {p.avgMarginPrice ? ` · Avg Rs ${p.avgMarginPrice}` : ''}
              </title>
            </rect>
          );
        })}
        {closePath && <path d={closePath} fill="none" stroke="#10b981" strokeWidth="2" />}
        <text x={padL - 4} y={padT + 8} fontSize="8.5" textAnchor="end" fill="#818cf8">
          {(maxAmt / 1e5).toFixed(0)}L
        </text>
        {prices.length > 0 && (
          <>
            <text x={w - padR + 4} y={padT + 8} fontSize="8.5" fill="#10b981">
              {maxPx.toFixed(0)}
            </text>
            <text x={w - padR + 4} y={padT + chartH} fontSize="8.5" fill="#10b981">
              {minPx.toFixed(0)}
            </text>
          </>
        )}
        {points.map((p, i) => {
          if (points.length > 8 && i % Math.ceil(points.length / 6) !== 0 && i !== points.length - 1) {
            return null;
          }
          return (
            <text key={`lbl-${p.businessDate}`} x={xOf(i)} y={h - 6} fontSize="8.5" textAnchor="middle" fill="#94a3b8">
              {p.businessDate.slice(5)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function MarginTradesView({
  onInspectSymbol,
  onInspectStockFloorSheet,
  onOpenLongTrend,
}: MarginTradesViewProps) {
  const [report, setReport] = useState<MarginSummaryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [rangeFrom, setRangeFrom] = useState<string>('');
  const [rangeTo, setRangeTo] = useState<string>('');
  const [appliedFrom, setAppliedFrom] = useState<string>('');
  const [appliedTo, setAppliedTo] = useState<string>('');
  const [regimeTab, setRegimeTab] = useState<string>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [onlyActive, setOnlyActive] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<string>('amountInvested');
  const [search, setSearch] = useState<string>('');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [symbolHistory, setSymbolHistory] = useState<MarginSymbolHistoryPoint[]>([]);
  const [subTab, setSubTab] = useState<'table' | 'sectors' | 'logs'>('table');
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  const loadReport = useCallback(
    async (opts?: { date?: string; fromDate?: string; toDate?: string }) => {
      setLoading(true);
      try {
        const q = new URLSearchParams();
        const useFrom = opts?.fromDate !== undefined ? opts.fromDate : appliedFrom;
        const useTo = opts?.toDate !== undefined ? opts.toDate : appliedTo;
        const useDate = opts?.date !== undefined ? opts.date : selectedDate;
        if (useFrom || useTo) {
          if (useFrom) q.set('fromDate', useFrom);
          if (useTo) q.set('toDate', useTo);
        } else if (useDate) {
          q.set('date', useDate);
        }
        q.set('sortBy', sortBy);
        const res = await fetch(`/api/margin-trades/summary?${q.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as MarginSummaryReport;
        setReport(data);
        if (!selectedSymbol && data.stocks.length > 0) {
          setSelectedSymbol(data.stocks[0].symbol);
        }
      } catch (err) {
        setStatusMsg(err instanceof Error ? err.message : 'Failed to load margin report');
      } finally {
        setLoading(false);
      }
    },
    [selectedDate, appliedFrom, appliedTo, sortBy, selectedSymbol]
  );

  useEffect(() => {
    void loadReport();
  }, [selectedDate, appliedFrom, appliedTo, sortBy]);

  useEffect(() => {
    if (!selectedSymbol) return;
    let active = true;
    const hq = new URLSearchParams({ limit: '90' });
    if (appliedFrom) hq.set('fromDate', appliedFrom);
    if (appliedTo) hq.set('toDate', appliedTo);
    fetch(`/api/margin-trades/history/${encodeURIComponent(selectedSymbol)}?${hq.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.points) setSymbolHistory(data.points);
      })
      .catch(() => {
        if (active) setSymbolHistory([]);
      });
    return () => {
      active = false;
    };
  }, [selectedSymbol, appliedFrom, appliedTo]);

  const applyDateRange = (from: string, to: string) => {
    let f = from;
    let t = to;
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    setSelectedDate('');
    setRangeFrom(f);
    setRangeTo(t);
    setAppliedFrom(f);
    setAppliedTo(t);
  };

  const clearDateRange = () => {
    setRangeFrom('');
    setRangeTo('');
    setAppliedFrom('');
    setAppliedTo('');
    setSelectedDate('');
  };

  const applyQuickPreset = (days: number | 'latest' | 'all') => {
    const dates = report?.availableDates ?? []; // DESC
    if (dates.length === 0 || days === 'latest') {
      clearDateRange();
      return;
    }
    const maxD = dates[0];
    const minD = dates[dates.length - 1];
    if (days === 'all') {
      applyDateRange(minD, maxD);
      return;
    }
    const fromD = dates[Math.min(dates.length - 1, days - 1)];
    applyDateRange(fromD, maxD);
  };

  const handleCollectNow = async () => {
    setSyncing(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/margin-trades/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true, writeCsv: true }),
      });
      const data = await res.json();
      setStatusMsg(data.message || `Status: ${data.status}`);
      await loadReport({ date: '', fromDate: appliedFrom, toDate: appliedTo });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Margin sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleBackfill = async (days: number) => {
    setBackfilling(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/margin-trades/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backfillDays: days, writeCsv: true }),
      });
      const data = await res.json();
      setStatusMsg(
        `Backfill checked ${data.checked ?? days} weekdays: saved ${data.savedSessions ?? 0}, skipped ${data.skippedSessions ?? 0}, empty ${data.emptySessions ?? 0}.`
      );
      await loadReport({ date: '', fromDate: appliedFrom, toDate: appliedTo });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Backfill failed');
    } finally {
      setBackfilling(false);
    }
  };

  const handleCreateMarginAlert = async (stock: MarginStockMetric, ruleType: 'margin_risk_high' | 'margin_opportunity') => {
    setAlertFeedback(null);
    try {
      const res = await fetch('/api/pro/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: stock.symbol,
          ruleType,
          threshold: ruleType === 'margin_risk_high' ? 60 : 66,
          label:
            ruleType === 'margin_risk_high'
              ? `${stock.symbol} Margin-Call Risk >= 60`
              : `${stock.symbol} Margin Opportunity >= 66`,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setAlertFeedback(`Alert saved for ${stock.symbol} (${ruleType === 'margin_risk_high' ? 'Risk' : 'Opportunity'}).`);
    } catch (err) {
      setAlertFeedback(err instanceof Error ? err.message : 'Could not create alert');
    }
  };

  const filteredStocks = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    return report.stocks.filter((s) => {
      if (onlyActive && !s.isActiveLatest) return false;
      if (regimeTab !== 'all' && s.regime !== regimeTab) return false;
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false;
      if (q && !s.symbol.toLowerCase().includes(q) && !s.companyName.toLowerCase().includes(q) && !s.sector.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [report, onlyActive, regimeTab, sectorFilter, search]);

  const selectedStock = useMemo(() => {
    if (!report || !selectedSymbol) return null;
    return report.stocks.find((s) => s.symbol === selectedSymbol) ?? null;
  }, [report, selectedSymbol]);

  const kpis = report?.kpis;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
              Margin Trades Intelligence
            </h1>
            {kpis && (
              <span className={`px-2.5 py-0.5 text-xs font-medium rounded-full border ${marketRegimeTone(kpis.marketLeverageRegime)}`}>
                {kpis.marketLeverageRegime}
              </span>
            )}
            {report?.rangeMode && report.fromDate && report.toDate ? (
              <span className="px-2 py-0.5 text-xs rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-mono">
                Range: {report.fromDate} → {report.toDate} ({report.rangeSessionsCount} sessions)
              </span>
            ) : report?.latestDate ? (
              <span className="px-2 py-0.5 text-xs rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                Margin Date: {report.latestDate}
              </span>
            ) : null}
            {report && report.dataLagSessions > 0 && (
              <span className="px-2 py-0.5 text-xs rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                {report.dataLagSessions} session behind market ({report.latestMarketDate})
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            Permanent daily tracker of official NEPSE margin-traded &amp; eligible stocks with leverage crowding, estimated margin-holder P&amp;L, and forced-liquidation risk metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {report && report.availableDates.length > 1 && !appliedFrom && !appliedTo && (
            <select
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <option value="">Latest ({report.availableDates[0]})</option>
              {report.availableDates.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}
          <button
            onClick={() => void handleCollectNow()}
            disabled={syncing || backfilling}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync NEPSE'}
          </button>
          <button
            onClick={() => void handleBackfill(15)}
            disabled={syncing || backfilling}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            <Clock className="w-3.5 h-3.5" />
            {backfilling ? 'Backfilling…' : 'Backfill 15D'}
          </button>
          <a
            href={(() => {
              const ep = new URLSearchParams();
              if (appliedFrom || appliedTo) {
                if (appliedFrom) ep.set('fromDate', appliedFrom);
                if (appliedTo) ep.set('toDate', appliedTo);
              } else if (selectedDate) {
                ep.set('date', selectedDate);
              }
              const s = ep.toString();
              return `/api/margin-trades/export.csv${s ? `?${s}` : ''}`;
            })()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </a>
        </div>
      </div>

      {/* Date Range Selection Bar */}
      {report && report.availableDates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <CalendarRange className="w-3.5 h-3.5 text-indigo-500 mr-1" />
            <span className="text-[11px] font-medium text-slate-500 mr-1">Date Range:</span>
            {([
              { id: 'latest', label: 'Latest' },
              { id: 5, label: '5D' },
              { id: 10, label: '10D' },
              { id: 20, label: '20D' },
              { id: 'all', label: `All (${report.availableDates.length}D)` },
            ] as const).map((preset) => {
              const isAllActive =
                preset.id === 'all' &&
                appliedFrom === report.availableDates[report.availableDates.length - 1] &&
                appliedTo === report.availableDates[0];
              const isLatestActive = preset.id === 'latest' && !appliedFrom && !appliedTo && !selectedDate;
              const isNumActive =
                typeof preset.id === 'number' &&
                report.rangeMode &&
                report.rangeSessionsCount === Math.min(preset.id, report.availableDates.length) &&
                appliedTo === report.availableDates[0];
              const active = isAllActive || isLatestActive || isNumActive;
              return (
                <button
                  key={String(preset.id)}
                  type="button"
                  onClick={() => applyQuickPreset(preset.id)}
                  className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              From
              <input
                type="date"
                value={rangeFrom}
                min={report.availableDates[report.availableDates.length - 1]}
                max={report.availableDates[0]}
                onChange={(e) => setRangeFrom(e.target.value)}
                aria-label="Margin trades from date"
                className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              To
              <input
                type="date"
                value={rangeTo}
                min={report.availableDates[report.availableDates.length - 1]}
                max={report.availableDates[0]}
                onChange={(e) => setRangeTo(e.target.value)}
                aria-label="Margin trades to date"
                className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => applyDateRange(rangeFrom || report.availableDates[report.availableDates.length - 1], rangeTo || report.availableDates[0])}
              disabled={!rangeFrom && !rangeTo}
              className="px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-40"
            >
              Apply
            </button>
            {(appliedFrom || appliedTo) && (
              <button
                type="button"
                onClick={clearDateRange}
                className="px-2 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {statusMsg && (
        <div className="px-4 py-2.5 text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200">
          {statusMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Margin Invested</div>
          <div className="text-lg font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCr(kpis?.totalAmountInvested ?? 0)}
          </div>
          <div className={`text-[11px] mt-1 tabular-nums ${(kpis?.amountDelta1dPct ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {kpis?.amountDelta1dPct !== null && kpis?.amountDelta1dPct !== undefined
              ? `${kpis.amountDelta1dPct >= 0 ? '+' : ''}${kpis.amountDelta1dPct}% vs prev`
              : `${report?.totalSessionsStored ?? 0} session(s) stored`}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Active / Eligible</div>
          <div className="text-lg font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
            {kpis?.activeStocksCount ?? 0} <span className="text-sm font-normal text-slate-400">/ {kpis?.eligibleStocksCount ?? 0}</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            +{kpis?.newEntrantsCount ?? 0} new · -{kpis?.exitsCount ?? 0} exits
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Opportunities
          </div>
          <div className="text-lg font-semibold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
            {kpis?.opportunityCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Stage 2 / healthy leverage</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1">
            <ShieldAlert className="w-3 h-3" /> Call Risk
          </div>
          <div className="text-lg font-semibold text-rose-700 dark:text-rose-300 mt-1 tabular-nums">
            {kpis?.marginCallRiskCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{kpis?.crowdedCount ?? 0} crowded / caution</div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 col-span-2 md:col-span-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">5D Avg Margin</div>
          <div className="text-lg font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCr(kpis?.avgAmount5d ?? null)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {(kpis?.totalQuantity ?? 0).toLocaleString()} shares today
          </div>
        </div>
      </div>

      {/* Market-Wide Daily Margin Flow Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Daily Market-Wide Margin Invested (NPR Cr)
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">
            Stored permanently · auto-updated post-close via scheduler &amp; GitHub Actions
          </span>
        </div>
        <MarketMarginChart points={report?.marketHistory ?? []} />
        {report && (report.newEntrants.length > 0 || report.exits.length > 0) && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-4 text-[11px]">
            {report.newEntrants.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">New Margin Entrants:</span>
                {report.newEntrants.slice(0, 10).map((sym) => (
                  <button
                    key={sym}
                    onClick={() => setSelectedSymbol(sym)}
                    className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-mono hover:underline"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
            {report.exits.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 font-medium">Dropped Off:</span>
                {report.exits.slice(0, 10).map((sym) => (
                  <button
                    key={sym}
                    onClick={() => setSelectedSymbol(sym)}
                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono hover:underline"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          {[
            { id: 'table', label: 'Stocks & Decision Metrics' },
            { id: 'sectors', label: 'Sector Leverage' },
            { id: 'logs', label: `Collection Logs (${report?.recentLogs.length ?? 0})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as 'table' | 'sectors' | 'logs')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                subTab === t.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {onOpenLongTrend && (
          <button
            onClick={onOpenLongTrend}
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Open Long-Trend Catcher <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {subTab === 'table' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left Table */}
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {REGIME_TABS.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setRegimeTab(t.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors ${
                      regimeTab === t.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[170px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter symbol, company, sector…"
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <select
                  value={sectorFilter}
                  onChange={(e) => setSectorFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <option value="all">All Sectors</option>
                  {(report?.sectors ?? []).map((sec) => (
                    <option key={sec.sector} value={sec.sector}>{sec.sector}</option>
                  ))}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <option value="amountInvested">Sort: Margin Invested</option>
                  <option value="opportunity">Sort: Opportunity Score</option>
                  <option value="risk">Sort: Risk Score (High)</option>
                  <option value="turnoverShare">Sort: % of Turnover</option>
                  <option value="surge">Sort: Surge vs 20D Avg</option>
                  <option value="pnl5d">Sort: 5D Margin P&amp;L (Worst)</option>
                  <option value="streak">Sort: Active Streak</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyActive}
                    onChange={(e) => setOnlyActive(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Active only
                </label>
              </div>
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-slate-400">Loading margin intelligence…</div>
            ) : filteredStocks.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No margin stocks match this filter. Try toggling off &ldquo;Active only&rdquo; or click Sync NEPSE.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[580px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 sticky top-0 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2.5">Symbol</th>
                      <th className="text-right px-2.5 py-2.5">Margin Amt</th>
                      <th className="text-right px-2.5 py-2.5">Vol %</th>
                      <th className="text-right px-2.5 py-2.5">5D P&amp;L</th>
                      <th className="text-right px-2.5 py-2.5">Surge</th>
                      <th className="text-right px-2.5 py-2.5">Opp</th>
                      <th className="text-right px-2.5 py-2.5">Risk</th>
                      <th className="text-left px-3 py-2.5">Regime</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredStocks.map((s) => {
                      const isSel = selectedSymbol === s.symbol;
                      return (
                        <tr
                          key={s.symbol}
                          onClick={() => setSelectedSymbol(s.symbol)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-900 dark:text-white font-mono">
                                {s.symbol}
                              </span>
                              {s.isEligible && (
                                <span className="text-[9px] px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                  ELIG
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                              {s.trendStage ? s.trendStage.split(':')[0] : s.sector}
                              {s.rsRank !== null ? ` · RS ${s.rsRank}` : ''}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {s.isActiveLatest ? formatCr(s.amountInvested) : '—'}
                            </div>
                            {s.quantity > 0 && (
                              <div className="text-[10px] text-slate-400">
                                {s.quantity.toLocaleString()} sh
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            <span
                              className={
                                (s.marginTurnoverSharePct ?? 0) > 25
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : 'text-slate-700 dark:text-slate-300'
                              }
                            >
                              {s.marginTurnoverSharePct !== null ? `${s.marginTurnoverSharePct}%` : '—'}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            {s.estMarginPnl5dPct !== null ? (
                              <span
                                className={
                                  s.estMarginPnl5dPct <= -4
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : s.estMarginPnl5dPct > 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                }
                              >
                                {s.estMarginPnl5dPct > 0 ? '+' : ''}
                                {s.estMarginPnl5dPct}%
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">
                            {s.leverageSurgeRatio !== null ? (
                              <span className={s.leverageSurgeRatio >= 2.5 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-600 dark:text-slate-400'}>
                                {s.leverageSurgeRatio}x
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                            {s.marginOpportunityScore}
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                            {s.marginRiskScore}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-block px-2 py-0.5 text-[10px] font-medium rounded-full border whitespace-nowrap ${regimeBadgeClass(s.regime)}`}>
                              {s.regime}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right Inspector Panel */}
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4 h-fit">
            {!selectedStock ? (
              <div className="py-16 text-center text-xs text-slate-400">
                Select any row to inspect margin history, leveraged P&amp;L, and risk drivers.
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white font-mono">
                        {selectedStock.symbol}
                      </h3>
                      <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full border ${regimeBadgeClass(selectedStock.regime)}`}>
                        {selectedStock.regime}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {selectedStock.companyName} · {selectedStock.sector}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                      {selectedStock.ltp !== null ? `Rs ${selectedStock.ltp.toFixed(1)}` : '—'}
                    </div>
                    {selectedStock.dayChangePct !== null && (
                      <div className={`text-[11px] tabular-nums ${selectedStock.dayChangePct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {selectedStock.dayChangePct >= 0 ? '+' : ''}{selectedStock.dayChangePct.toFixed(2)}%
                      </div>
                    )}
                  </div>
                </div>

                {/* Score bars */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/60">
                    <div className="flex justify-between text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                      <span>Opportunity</span>
                      <span className="tabular-nums">{selectedStock.marginOpportunityScore}/100</span>
                    </div>
                    <div className="h-1.5 bg-emerald-200/60 dark:bg-emerald-900 rounded-full mt-1.5 overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${selectedStock.marginOpportunityScore}%` }} />
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50/60 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/60">
                    <div className="flex justify-between text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                      <span>Margin Risk</span>
                      <span className="tabular-nums">{selectedStock.marginRiskScore}/100</span>
                    </div>
                    <div className="h-1.5 bg-rose-200/60 dark:bg-rose-900 rounded-full mt-1.5 overflow-hidden">
                      <div className="h-full bg-rose-500 rounded-full" style={{ width: `${selectedStock.marginRiskScore}%` }} />
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Decision Hint: </span>
                  {selectedStock.decisionHint}
                </div>

                {/* History Chart */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span>Margin Flow (bars) vs Close Price (green)</span>
                    <span>{symbolHistory.length} session(s)</span>
                  </div>
                  <SymbolMarginChart points={symbolHistory} />
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">Avg Margin Entry (5D VWAP)</div>
                    <div className="font-medium text-slate-900 dark:text-white tabular-nums">
                      {selectedStock.avgMarginPrice5d ? `Rs ${selectedStock.avgMarginPrice5d}` : '—'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">5D Margin Buyer P&amp;L</div>
                    <div className={`font-medium tabular-nums ${(selectedStock.estMarginPnl5dPct ?? 0) < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {selectedStock.estMarginPnl5dPct !== null ? `${selectedStock.estMarginPnl5dPct > 0 ? '+' : ''}${selectedStock.estMarginPnl5dPct}%` : '—'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">Implied LTV (Loan / VWAP)</div>
                    <div className="font-medium text-slate-900 dark:text-white tabular-nums">
                      {selectedStock.impliedLtvPct !== null ? `${selectedStock.impliedLtvPct}%` : '—'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">Est. Margin-Call Zone (~80% LTV)</div>
                    <div className="font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                      {selectedStock.estMarginCallPrice ? `Rs ${selectedStock.estMarginCallPrice}` : '—'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">Active Streak / 20D</div>
                    <div className="font-medium text-slate-900 dark:text-white tabular-nums">
                      {selectedStock.streakDays}d streak ({selectedStock.sessionsActive20d} sess)
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40">
                    <div className="text-[10px] text-slate-400">Drawdown from 60D High</div>
                    <div className="font-medium text-slate-900 dark:text-white tabular-nums">
                      {selectedStock.drawdownFrom60dHighPct !== null ? `${selectedStock.drawdownFrom60dHighPct}%` : '—'}
                    </div>
                  </div>
                </div>

                {/* Reasons & Warnings */}
                {(selectedStock.reasons.length > 0 || selectedStock.warnings.length > 0) && (
                  <div className="space-y-2 text-xs">
                    {selectedStock.reasons.map((r, i) => (
                      <div key={`r-${i}`} className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-300">
                        <TrendingUp className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{r}</span>
                      </div>
                    ))}
                    {selectedStock.warnings.map((w, i) => (
                      <div key={`w-${i}`} className="flex items-start gap-1.5 text-rose-700 dark:text-rose-300">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <WatchlistStarButton symbol={selectedStock.symbol} size="sm" showLabel />
                  <button
                    onClick={() => onInspectSymbol(selectedStock.symbol)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    Stock 360
                  </button>
                  {onInspectStockFloorSheet && (
                    <button
                      onClick={() => onInspectStockFloorSheet(selectedStock.symbol)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Floor Sheet
                    </button>
                  )}
                  <button
                    onClick={() => void handleCreateMarginAlert(selectedStock, 'margin_risk_high')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    <Bell className="w-3 h-3" /> Risk Alert
                  </button>
                  <button
                    onClick={() => void handleCreateMarginAlert(selectedStock, 'margin_opportunity')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    <TrendingDown className="w-3 h-3 rotate-180" /> Opp Alert
                  </button>
                </div>
                {alertFeedback && (
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400">{alertFeedback}</div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {subTab === 'sectors' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-4 py-3">Sector</th>
                  <th className="text-right px-3 py-3">Active</th>
                  <th className="text-right px-3 py-3">Eligible</th>
                  <th className="text-right px-3 py-3">Margin Invested</th>
                  <th className="text-right px-3 py-3">Share %</th>
                  <th className="text-right px-3 py-3">Avg Opp</th>
                  <th className="text-right px-3 py-3">Avg Risk</th>
                  <th className="text-right px-4 py-3">Call Risk Scrips</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(report?.sectors ?? []).map((sec) => (
                  <tr
                    key={sec.sector}
                    onClick={() => {
                      setSectorFilter(sec.sector);
                      setSubTab('table');
                    }}
                    className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">{sec.sector}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{sec.activeStocks}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{sec.eligibleStocks}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-medium">{formatCr(sec.totalAmountInvested)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{sec.sharePct}%</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{sec.avgOpportunityScore}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">{sec.avgRiskScore}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{sec.marginCallRiskCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'logs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="text-left px-4 py-3">Timestamp</th>
                  <th className="text-left px-3 py-3">Business Date</th>
                  <th className="text-left px-3 py-3">Trigger</th>
                  <th className="text-right px-3 py-3">Rows</th>
                  <th className="text-right px-3 py-3">Eligible</th>
                  <th className="text-right px-3 py-3">Total NPR</th>
                  <th className="text-left px-3 py-3">Status</th>
                  <th className="text-left px-4 py-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(report?.recentLogs ?? []).map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                      {log.collectedAt.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="px-3 py-2.5 font-mono">{log.businessDate ?? '—'}</td>
                    <td className="px-3 py-2.5">{log.triggerSource}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{log.rowCount}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{log.eligibleCount}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatCr(log.totalAmountInvested)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                          log.status === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : log.status === 'error'
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-xs truncate">{log.errorMessage ?? 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {report?.sourceNote && (
        <p className="text-[11px] text-slate-400 px-1">{report.sourceNote}</p>
      )}
    </div>
  );
}
