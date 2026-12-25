import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Compass,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useSessionMode } from '../../context/SessionModeContext';
import type {
  EarlyCompounderCandidate,
  EarlyCompounderResponse,
  EarlyCompounderStage,
} from '../../types/earlyCompounder';
import { WatchlistStarButton } from '../common/WatchlistStarButton';

interface EarlyCompounderPanelProps {
  equityOnly: boolean;
  annualWeightPct?: number;
  onSelectCompanyDossier: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
}

const STAGE_OPTIONS: Array<'ALL' | EarlyCompounderStage> = [
  'ALL',
  'Pre-Rerating Setup',
  'Early Compounder',
  'Quality Watch',
  'Extended / Wait',
];

function fmtOpt(v: number | null | undefined, suffix = '', digits = 1): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? `${v.toFixed(digits)}${suffix}` : '—';
}

function fmtSigned(v: number | null | undefined, suffix = '%', digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

function stageTextClass(stage: EarlyCompounderStage): string {
  if (stage === 'Pre-Rerating Setup') return 'text-emerald-700 dark:text-emerald-400';
  if (stage === 'Early Compounder') return 'text-blue-700 dark:text-blue-400';
  if (stage === 'Quality Watch') return 'text-slate-700 dark:text-slate-300';
  return 'text-amber-700 dark:text-amber-400';
}

export const EarlyCompounderPanel: React.FC<EarlyCompounderPanelProps> = ({
  equityOnly,
  annualWeightPct = 70,
  onSelectCompanyDossier,
  onInspectInAnalyzer,
}) => {
  const { sessionMode } = useSessionMode();
  const [data, setData] = useState<EarlyCompounderResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<'ALL' | EarlyCompounderStage>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [savingSnapshot, setSavingSnapshot] = useState<boolean>(false);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        equityOnly: String(equityOnly),
        annualWeightPct: String(annualWeightPct),
        sessionMode,
      });
      const res = await fetch(`/api/fundamental/early-compounders?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      const typed = json as EarlyCompounderResponse;
      setData(typed);
      setSelectedSymbol((prev) =>
        prev && typed.candidates.some((c) => c.symbol === prev)
          ? prev
          : typed.candidates[0]?.symbol ?? null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Early Compounder Radar');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, annualWeightPct, sessionMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSnapshot = async () => {
    setSavingSnapshot(true);
    setSnapshotNotice(null);
    try {
      const res = await fetch('/api/fundamental/early-compounders/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equityOnly, sessionMode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Snapshot save failed');
      setSnapshotNotice(
        `Saved ${json.savedCount} scored row(s) for ${json.snapshotDate} (queued for PostgreSQL sync).`
      );
      await loadData();
    } catch (err) {
      setSnapshotNotice(err instanceof Error ? err.message : 'Failed to save snapshot');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const sectors = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.candidates.map((c) => c.sectorGroup))).sort();
  }, [data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.candidates.filter((c) => {
      if (stageFilter !== 'ALL' && c.stage !== stageFilter) return false;
      if (sectorFilter !== 'ALL' && c.sectorGroup !== sectorFilter) return false;
      return true;
    });
  }, [data, stageFilter, sectorFilter]);

  const selected = useMemo<EarlyCompounderCandidate | null>(() => {
    if (filtered.length === 0) return null;
    return filtered.find((c) => c.symbol === selectedSymbol) ?? filtered[0];
  }, [filtered, selectedSymbol]);

  const val = data?.validationSummary;

  return (
    <div className="space-y-4">
      {/* Compact Header & Controls */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Early Compounder / Pre-Rerating Radar
            </h3>
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Zero Hardcode · {data?.sessionMode ?? sessionMode}
              {data?.asOfDate ? ` · ${data.asOfDate}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingSnapshot || loading}
              onClick={() => void handleSaveSnapshot()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50"
            >
              {savingSnapshot ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              <span>Save Snapshot (PG)</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Ranks every company strictly against its own sector peers (P/E, P/B, PEG &amp; Earnings Yield percentiles) combined with 60–120d fundamental-vs-price divergence, sector-adaptive operating leverage, Smart Broker <span className="font-mono">Sup→LTP</span> cost confluence, and lock-in overhang screening.
        </p>

        {snapshotNotice && (
          <div className="rounded border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{snapshotNotice}</span>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1">
            {STAGE_OPTIONS.map((st) => {
              const active = stageFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {st === 'ALL' ? `All (${data?.candidates.length ?? 0})` : st}
                </button>
              );
            })}
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Sectors</option>
            {sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* PostgreSQL Historical Validation Table */}
      {val && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Historical Validation (PostgreSQL-Synced Snapshots)
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {val.totalSnapshots} rows · {val.distinctDates} date(s) ·{' '}
              <span
                className={
                  val.status === 'validated'
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-amber-600 dark:text-amber-400'
                }
              >
                {val.status === 'validated'
                  ? 'Live Forward Returns'
                  : val.status === 'insufficient_history'
                    ? 'Warming Up'
                    : 'No Snapshots Yet'}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{val.note}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="text-left text-[10px] font-sans uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-1.5 pr-3">Score Bucket</th>
                  <th className="py-1.5 px-2 text-right">Rows</th>
                  <th className="py-1.5 px-2 text-right">3M Avg / Hit</th>
                  <th className="py-1.5 px-2 text-right">6M Avg / Hit</th>
                  <th className="py-1.5 pl-2 text-right">12M Avg / Hit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {val.buckets.map((b) => (
                  <tr key={b.bucket}>
                    <td className="py-1.5 pr-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                      {b.label}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-600 dark:text-slate-300">
                      {b.count}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                      {b.matured3mCount > 0
                        ? `${fmtSigned(b.avgRet3mPct, '%', 1)} (${b.hitRate3mPct?.toFixed(0)}%)`
                        : '—'}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                      {b.matured6mCount > 0
                        ? `${fmtSigned(b.avgRet6mPct, '%', 1)} (${b.hitRate6mPct?.toFixed(0)}%)`
                        : '—'}
                    </td>
                    <td className="py-1.5 pl-2 text-right text-slate-700 dark:text-slate-300">
                      {b.matured12mCount > 0
                        ? `${fmtSigned(b.avgRet12mPct, '%', 1)} (${b.hitRate12mPct?.toFixed(0)}%)`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Candidates Table + Selected Breakdown */}
      {error ? (
        <div className="border border-rose-200 dark:border-rose-900 rounded-lg bg-rose-50/70 dark:bg-rose-950/20 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : loading && !data ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-6 text-xs text-slate-500 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Computing sector-relative percentiles &amp; broker confluence…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
          No fundamental/market records available for the current filter. Sync daily prices &amp; quarterly reports to populate rankings.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-[11px] font-mono tabular-nums">
              <thead>
                <tr className="text-left text-[10px] font-sans uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                  <th className="py-2 pl-3 pr-2">Symbol</th>
                  <th className="py-2 px-2 text-right">Score</th>
                  <th className="py-2 px-2">Stage</th>
                  <th className="py-2 px-2 text-right">EPS YoY</th>
                  <th className="py-2 px-2 text-right">60d Ret</th>
                  <th className="py-2 px-2 text-right">P/E (%ile)</th>
                  <th className="py-2 px-2 text-right">Sup→LTP</th>
                  <th className="py-2 pr-3 text-right">Data %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.slice(0, 60).map((c) => {
                  const active = selected?.symbol === c.symbol;
                  return (
                    <tr
                      key={c.symbol}
                      onClick={() => setSelectedSymbol(c.symbol)}
                      className={`cursor-pointer transition-colors ${
                        active
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-1.5 pl-3 pr-2">
                        <div className="flex items-center gap-1.5">
                          <WatchlistStarButton symbol={c.symbol} size="xs" />
                          <div>
                            <div className="font-semibold text-blue-600 dark:text-blue-400">
                              {c.symbol}
                            </div>
                            <div className="font-sans text-[10px] text-slate-500 truncate max-w-[115px]">
                              {c.sectorGroup}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {c.score.toFixed(1)}
                      </td>
                      <td className={`py-1.5 px-2 font-sans text-[10px] font-semibold ${stageTextClass(c.stage)}`}>
                        {c.stage}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right ${
                          (c.epsYoyPct ?? 0) > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : (c.epsYoyPct ?? 0) < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {fmtSigned(c.epsYoyPct, '%', 1)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                        {fmtSigned(c.ret60dPct, '%', 1)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                        {fmtOpt(c.pe, 'x', 1)}
                        {c.peSectorPct !== null && (
                          <span className="ml-1 text-[10px] text-slate-400">
                            ({c.peSectorPct.toFixed(0)}p)
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right text-violet-700 dark:text-violet-400">
                        {c.supportToLtpTop5AvgCost !== null
                          ? `${c.supportToLtpTop5AvgCost.toFixed(0)}`
                          : '—'}
                        {c.distanceToSupCostPct !== null && (
                          <span className="ml-1 text-[10px] text-slate-400">
                            {fmtSigned(c.distanceToSupCostPct, '%', 0)}
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-right text-slate-500">
                        {c.dataCoveragePct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Selected Stock 5-Pillar Detail */}
          {selected && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                      {selected.symbol}
                    </span>
                    <WatchlistStarButton symbol={selected.symbol} size="sm" />
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {selected.companyName} · {selected.sector}
                  </div>
                  <div className={`text-[11px] font-semibold mt-0.5 ${stageTextClass(selected.stage)}`}>
                    {selected.stage} · Score {selected.score.toFixed(1)}/100
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => onInspectInAnalyzer(selected.symbol)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <Compass className="w-3 h-3" />
                    <span>Chart</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectCompanyDossier(selected.symbol)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    Dossier
                  </button>
                </div>
              </div>

              {/* 5 Pillar Score Bars */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                {[
                  { label: 'Fundamental vs Price Divergence', val: selected.pillars.divergence, max: 25 },
                  { label: `Sector-Relative %ile (${selected.peerBasis === 'sector' ? `${selected.peerCount} peers` : 'mkt fallback'})`, val: selected.pillars.sectorRelative, max: 25 },
                  { label: 'Operating Leverage & Balance Sheet', val: selected.pillars.operatingLeverage, max: 20 },
                  { label: 'Smart Broker + Lock-in Confluence', val: selected.pillars.brokerConfluence, max: 20 },
                  { label: 'Rating & Regulatory KB', val: selected.pillars.kbValidation, max: 10 },
                ].map((p) => (
                  <div key={p.label} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-600 dark:text-slate-300">{p.label}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {p.val.toFixed(1)}/{p.max}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 dark:bg-emerald-500"
                        style={{ width: `${Math.min(100, (p.val / p.max) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {selected.reasons.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Why Flagged Early
                  </div>
                  {selected.reasons.map((r, i) => (
                    <div key={i} className="text-[11px] text-slate-700 dark:text-slate-300">
                      • {r}
                    </div>
                  ))}
                </div>
              )}

              {selected.caveats.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                    <ShieldAlert className="w-3 h-3" />
                    <span>Honest Caveats</span>
                  </div>
                  {selected.caveats.map((cv, i) => (
                    <div key={i} className="text-[11px] text-amber-800 dark:text-amber-300">
                      • {cv}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
