import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Brain,
  CalendarDays,
  HelpCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AutoLabCloseHorizon,
  AutoLabPlanId,
  AutoLabPlanStatus,
  AutoLabReportResponse,
} from '../../types/strategyAutoLab';

interface StrategyAutoLabPanelProps {
  onSelectPlanTab: (planId: AutoLabPlanId) => void;
  onReportLoaded?: (report: AutoLabReportResponse) => void;
}

function fmtPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function fmtPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `Rs ${val.toFixed(1)}`;
}

function statusTextCls(status: AutoLabPlanStatus): string {
  if (status === 'PRIMARY') return 'text-emerald-700 dark:text-emerald-400 font-bold';
  if (status === 'SECONDARY') return 'text-blue-700 dark:text-blue-400 font-semibold';
  if (status === 'CAUTION') return 'text-amber-700 dark:text-amber-400 font-semibold';
  if (status === 'PAUSED') return 'text-rose-700 dark:text-rose-400 font-semibold';
  return 'text-slate-500 dark:text-slate-400';
}

function exitReasonLabel(reason: string | null): string {
  if (!reason) return '—';
  if (reason === 'TARGET_1') return 'Target 1';
  if (reason === 'TARGET_2') return 'Target 2';
  if (reason === 'RATCHET_BE') return 'BE Ratchet (+2%)';
  if (reason === 'STOP_LOSS') return 'Stop Loss';
  if (reason === 'WEEKLY_CLOSE') return 'Weekly Close';
  if (reason === 'MONTHLY_CLOSE') return 'Monthly Close';
  if (reason === 'MANUAL_CLOSE') return 'Manual Close';
  return reason;
}

export const StrategyAutoLabPanel: React.FC<StrategyAutoLabPanelProps> = ({
  onSelectPlanTab,
  onReportLoaded,
}) => {
  const [horizon, setHorizon] = useState<AutoLabCloseHorizon>('weekly');
  const [report, setReport] = useState<AutoLabReportResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [closingId, setClosingId] = useState<number | null>(null);
  const [filterPlanId, setFilterPlanId] = useState<AutoLabPlanId | 'ALL'>('ALL');
  const [tradeView, setTradeView] = useState<'open' | 'closed'>('open');
  const [showHelpGuide, setShowHelpGuide] = useState<boolean>(true);
  const [convictionOnly, setConvictionOnly] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const fetchReport = useCallback(
    async (h: AutoLabCloseHorizon, pFilter: AutoLabPlanId | 'ALL') => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ horizon: h });
        if (pFilter !== 'ALL') qs.set('planId', pFilter);
        const res = await fetch(`/api/trade-desk/auto-lab?${qs.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as AutoLabReportResponse;
        setReport(json);
        onReportLoaded?.(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load Auto-Lab report');
      } finally {
        setLoading(false);
      }
    },
    [onReportLoaded]
  );

  useEffect(() => {
    void fetchReport(horizon, filterPlanId);
  }, [horizon, filterPlanId, fetchReport]);

  const handleRunCycle = async (seedReplay: boolean) => {
    setRunning(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/trade-desk/auto-lab/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          closeHorizon: horizon,
          seedReplay,
          replaySessions: 45,
          convictionOnly,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as AutoLabReportResponse;
      setReport(json);
      onReportLoaded?.(json);
      const last = json.lastRunSummary;
      setStatusMsg(
        seedReplay
          ? `45D real NEPSE replay + conviction-gated check complete (${json.totalOpenTrades} open, ${json.totalClosedTrades} closed).`
          : last?.summaryNote
            ? last.summaryNote
            : last
              ? `Daily check complete: opened ${last.openedCount}, closed ${last.closedCount}, updated ${last.updatedCount}.`
              : 'Auto-Lab check complete.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-Lab run failed');
    } finally {
      setRunning(false);
    }
  };

  const handleManualClose = async (id: number) => {
    setClosingId(id);
    setError(null);
    try {
      const res = await fetch('/api/trade-desk/auto-lab/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, closeHorizon: horizon }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { report: AutoLabReportResponse };
      setReport(json.report);
      onReportLoaded?.(json.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not close trade');
    } finally {
      setClosingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Daily Auto-Trade Lab &amp; Self-Improving Win-Rate Coach</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              No blind auto-buying: reviews past closed wins &amp; losses, tunes its own buy threshold automatically, skips weak setups to hold cash, and only enters trades when conviction is high.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setConvictionOnly((v) => !v)}
              title="When ON, the coach only buys stocks that pass its self-learned win-conviction bar and holds cash otherwise."
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border font-medium whitespace-nowrap transition-colors ${
                convictionOnly
                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-200'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              <span>{convictionOnly ? 'Only Buy When Confident: ON' : 'Explore All Plans'}</span>
            </button>

            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              <button
                type="button"
                onClick={() => setHorizon('weekly')}
                className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                  horizon === 'weekly'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Weekly Close (5D)
              </button>
              <button
                type="button"
                onClick={() => setHorizon('monthly')}
                className={`px-2.5 py-1 rounded font-medium whitespace-nowrap ${
                  horizon === 'monthly'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Monthly Close (20D)
              </button>
            </div>

            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunCycle(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {running
                  ? 'Evaluating…'
                  : convictionOnly
                    ? 'Check & Buy High-Conviction'
                    : "Run All-Plans Cycle"}
              </span>
            </button>

            <button
              type="button"
              disabled={running}
              onClick={() => void handleRunCycle(true)}
              title="Replay the last 45 real NEPSE sessions through every rule to populate real weekly/monthly closed statistics immediately"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 font-medium whitespace-nowrap"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Seed 45D Real Replay</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchReport(horizon, filterPlanId)}
              disabled={loading}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              title="Refresh saved results"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && (
          <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded px-3 py-2">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 rounded px-3 py-2">
            {statusMsg}
          </div>
        )}

        {/* Recommended Plan Banner */}
        {report && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-[260px] flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {report.recommendation.headline}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  (As of {report.asOfDate})
                </span>
              </div>
              <p className="text-[11px] text-slate-700 dark:text-slate-300">
                {report.recommendation.rationale}
              </p>
              <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                Action Tip: {report.recommendation.actionAdvice}
              </p>
            </div>
            <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
              <div>
                <div className="font-sans text-[10px] uppercase text-slate-500">Live / Replay</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {report.liveAutoTrades} / {report.replayTrades}
                </div>
              </div>
              <div>
                <div className="font-sans text-[10px] uppercase text-slate-500">Open / Closed</div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {report.totalOpenTrades} / {report.totalClosedTrades}
                </div>
              </div>
              <div>
                <div className="font-sans text-[10px] uppercase text-slate-500">Overall WR</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400">
                  {report.overallWinRatePct !== null ? `${report.overallWinRatePct.toFixed(1)}%` : '—'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectPlanTab(report.recommendation.planId)}
                className="font-sans inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
              >
                <span>Use Plan</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Self-Feedback & Adaptive Rule Changes */}
        {report?.learnedProfile && (
          <div className="rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/60 dark:bg-indigo-950/20 px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                <Brain className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Self-Feedback Engine — What I Learned &amp; Changed On My Own</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200">
                  Buy Bar: ≥{report.learnedProfile.minBuyConfidencePct}%
                </span>
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200">
                  Min R:R: {report.learnedProfile.minRewardRiskRatio.toFixed(1)}R
                </span>
                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200">
                  Max Buys/Day: {report.learnedProfile.maxDailyBuys}
                </span>
              </div>
            </div>
            <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
              {report.learnedProfile.selfReviewSummary}
            </p>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              {report.learnedProfile.feedbackLessons.map((lesson, i) => (
                <li key={i}>{lesson}</li>
              ))}
            </ul>
            {report.lastRunSummary?.summaryNote && (
              <div className="text-[10px] font-mono text-indigo-700 dark:text-indigo-300 pt-1 border-t border-indigo-200/60 dark:border-indigo-900/50">
                Latest Run: {report.lastRunSummary.summaryNote}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Win-Rate Help Guide ("When to Use Which Trade Desk Plan") */}
      {report && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowHelpGuide((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <HelpCircle className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Win-Rate Help Guide · Which Trade Desk Tab Should I Use?</span>
            </div>
            <span className="text-[11px] text-slate-500">{showHelpGuide ? 'Hide' : 'Show'}</span>
          </button>
          {showHelpGuide && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-3.5">
              {report.winRateHelpGuide.map((item) => (
                <div
                  key={item.planId}
                  className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 flex flex-col justify-between gap-2"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </span>
                      <span className="font-mono text-[10px] font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        {item.winRateBand}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">Use when:</span>{' '}
                      {item.bestCondition}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      <span className="font-semibold text-rose-600 dark:text-rose-400">Avoid:</span>{' '}
                      {item.avoidCondition}
                    </p>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-500 truncate">{item.exitStyle}</span>
                    <button
                      type="button"
                      onClick={() => onSelectPlanTab(item.planId)}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Open Tab →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Per-Plan Adaptive Self-Improving Scorecard */}
      {report && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Self-Improving Plan Scorecard ({horizon === 'weekly' ? 'Weekly 5D' : 'Monthly 20D'} horizon, net of 0.85% fees)
            </h4>
            {filterPlanId !== 'ALL' && (
              <button
                type="button"
                onClick={() => setFilterPlanId('ALL')}
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
              >
                Show all plans
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] uppercase tracking-wide text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-3 py-2">Plan</th>
                  <th className="text-left px-2 py-2">Status</th>
                  <th className="text-right px-2 py-2">Open</th>
                  <th className="text-right px-2 py-2">Closed</th>
                  <th className="text-right px-2 py-2">Win Rate</th>
                  <th className="text-right px-2 py-2">Avg Net</th>
                  <th className="text-right px-2 py-2">PF</th>
                  <th className="text-right px-2 py-2">Weight</th>
                  <th className="text-left px-3 py-2">Auto-Improvement Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {report.planStats.map((st) => {
                  const wrCls =
                    st.winRatePct === null
                      ? 'text-slate-400'
                      : st.winRatePct >= 55
                        ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                        : st.winRatePct >= 44
                          ? 'text-amber-600 dark:text-amber-400 font-semibold'
                          : 'text-rose-600 dark:text-rose-400 font-semibold';
                  const netCls =
                    st.avgNetReturnPct === null
                      ? 'text-slate-400'
                      : st.avgNetReturnPct > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400';
                  return (
                    <tr
                      key={st.planId}
                      onClick={() => setFilterPlanId(filterPlanId === st.planId ? 'ALL' : st.planId)}
                      className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        filterPlanId === st.planId ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {st.shortLabel}
                        </div>
                        <div className="text-[10px] text-slate-400 whitespace-nowrap">{st.styleTag}</div>
                      </td>
                      <td className={`px-2 py-2 text-[11px] whitespace-nowrap ${statusTextCls(st.status)}`}>
                        {st.status}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {st.openCount}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {st.closedCount}
                      </td>
                      <td className={`px-2 py-2 text-right font-mono tabular-nums ${wrCls}`}>
                        {st.winRatePct !== null ? `${st.winRatePct.toFixed(1)}%` : '—'}
                      </td>
                      <td className={`px-2 py-2 text-right font-mono tabular-nums ${netCls}`}>
                        {fmtPct(st.avgNetReturnPct, 2)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {st.profitFactor !== null ? st.profitFactor.toFixed(2) : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                        {st.adaptiveWeight.toFixed(2)}x
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 max-w-[340px]">
                        {st.improvementNote}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Weekly & Monthly Summary Tables */}
      {report && (report.weeklyBuckets.length > 0 || report.monthlyBuckets.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
              Weekly Closed Results
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="text-left px-3 py-1.5">Week</th>
                  <th className="text-right px-2 py-1.5">Closed</th>
                  <th className="text-right px-2 py-1.5">WR%</th>
                  <th className="text-right px-2 py-1.5">Avg Net</th>
                  <th className="text-left px-3 py-1.5">Best Plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {report.weeklyBuckets.map((b) => (
                  <tr key={b.periodKey}>
                    <td className="px-3 py-1.5 text-slate-800 dark:text-slate-200">{b.periodKey}</td>
                    <td className="px-2 py-1.5 text-right">{b.closedTrades}</td>
                    <td className="px-2 py-1.5 text-right font-semibold">{b.winRatePct.toFixed(1)}%</td>
                    <td
                      className={`px-2 py-1.5 text-right ${
                        b.avgNetReturnPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtPct(b.avgNetReturnPct, 2)}
                    </td>
                    <td className="px-3 py-1.5 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                      {b.bestPlanLabel ? `${b.bestPlanLabel} (${b.bestPlanWinRatePct?.toFixed(0)}%)` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
              Monthly Closed Results
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="text-left px-3 py-1.5">Month</th>
                  <th className="text-right px-2 py-1.5">Closed</th>
                  <th className="text-right px-2 py-1.5">WR%</th>
                  <th className="text-right px-2 py-1.5">Avg Net</th>
                  <th className="text-left px-3 py-1.5">Best Plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {report.monthlyBuckets.map((b) => (
                  <tr key={b.periodKey}>
                    <td className="px-3 py-1.5 text-slate-800 dark:text-slate-200">{b.periodKey}</td>
                    <td className="px-2 py-1.5 text-right">{b.closedTrades}</td>
                    <td className="px-2 py-1.5 text-right font-semibold">{b.winRatePct.toFixed(1)}%</td>
                    <td
                      className={`px-2 py-1.5 text-right ${
                        b.avgNetReturnPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtPct(b.avgNetReturnPct, 2)}
                    </td>
                    <td className="px-3 py-1.5 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                      {b.bestPlanLabel ? `${b.bestPlanLabel} (${b.bestPlanWinRatePct?.toFixed(0)}%)` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Open & Closed Auto-Trade Log */}
      {report && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTradeView('open')}
                className={`px-2.5 py-1 rounded font-medium ${
                  tradeView === 'open'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Open Live Trades ({report.openTrades.length})
              </button>
              <button
                type="button"
                onClick={() => setTradeView('closed')}
                className={`px-2.5 py-1 rounded font-medium ${
                  tradeView === 'closed'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                    : 'text-slate-500'
                }`}
              >
                Closed Results ({report.recentClosedTrades.length})
              </button>
            </div>
            <span className="text-[11px] text-slate-500">
              {filterPlanId === 'ALL' ? 'Showing all plans' : `Filtered: ${filterPlanId}`}
            </span>
          </div>

          <div className="overflow-x-auto">
            {tradeView === 'open' ? (
              report.openTrades.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No open auto-trades yet. Click &ldquo;Run Today&apos;s Auto-Trades&rdquo; to open 1 trade per plan from today&apos;s live market.
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left px-3 py-2">Symbol</th>
                      <th className="text-left px-2 py-2">Plan</th>
                      <th className="text-left px-2 py-2">Entry</th>
                      <th className="text-right px-2 py-2">Entry Px</th>
                      <th className="text-right px-2 py-2">LTP</th>
                      <th className="text-right px-2 py-2">Active SL / T1</th>
                      <th className="text-right px-2 py-2">Days</th>
                      <th className="text-right px-2 py-2">Unreal. Net</th>
                      <th className="text-right px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {report.openTrades.map((t) => {
                      const pnlCls =
                        t.unrealizedNetPct === null
                          ? 'text-slate-400'
                          : t.unrealizedNetPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-rose-600 dark:text-rose-400 font-semibold';
                      return (
                        <tr key={t.id}>
                          <td className="px-3 py-2 font-bold text-slate-900 dark:text-slate-100">
                            {t.symbol}
                            {t.partialT1Hit && (
                              <span className="ml-1.5 text-[10px] text-emerald-600 font-sans">
                                (50% T1 hit)
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                            {t.planLabel}
                            <span className="ml-1 text-[10px] text-slate-400">
                              {t.source === 'db_replay' ? '· replay' : '· live'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-500">{t.entryDate}</td>
                          <td className="px-2 py-2 text-right">{fmtPrice(t.entryPrice)}</td>
                          <td className="px-2 py-2 text-right">{fmtPrice(t.latestPrice)}</td>
                          <td className="px-2 py-2 text-right text-[11px]">
                            <span className="text-rose-600 dark:text-rose-400">{t.activeStopLoss.toFixed(1)}</span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-emerald-600 dark:text-emerald-400">{t.target1.toFixed(1)}</span>
                          </td>
                          <td className="px-2 py-2 text-right text-slate-500">
                            {t.holdSessions}/{t.maxHoldSessions}
                          </td>
                          <td className={`px-2 py-2 text-right ${pnlCls}`}>
                            {fmtPct(t.unrealizedNetPct, 2)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={closingId === t.id}
                              onClick={() => void handleManualClose(t.id)}
                              className="font-sans px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {closingId === t.id ? '…' : 'Close'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : report.recentClosedTrades.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No closed auto-trades yet. Click &ldquo;Seed 45D Real Replay&rdquo; to inspect real weekly/monthly closed results immediately.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left px-3 py-2">Symbol</th>
                    <th className="text-left px-2 py-2">Plan</th>
                    <th className="text-left px-2 py-2">Entry → Exit</th>
                    <th className="text-right px-2 py-2">Entry / Exit Px</th>
                    <th className="text-left px-2 py-2">Reason</th>
                    <th className="text-right px-2 py-2">Hold</th>
                    <th className="text-right px-3 py-2">Net Return</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                  {report.recentClosedTrades.map((t) => {
                    const isWin = (t.netReturnPct ?? 0) > 0;
                    return (
                      <tr key={t.id}>
                        <td className="px-3 py-2 font-bold text-slate-900 dark:text-slate-100">
                          {t.symbol}
                        </td>
                        <td className="px-2 py-2 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                          {t.planLabel}
                          <span className="ml-1 text-[10px] text-slate-400">
                            {t.source === 'db_replay' ? '· replay' : '· live'}
                          </span>
                        </td>
                        <td className="px-2 py-2 text-[11px] text-slate-500 whitespace-nowrap">
                          {t.entryDate} → {t.exitDate}
                        </td>
                        <td className="px-2 py-2 text-right text-[11px] whitespace-nowrap">
                          {t.entryPrice.toFixed(1)} / {t.exitPrice?.toFixed(1) ?? '—'}
                        </td>
                        <td className="px-2 py-2 font-sans text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {exitReasonLabel(t.exitReason)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-500">{t.holdSessions}D</td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            isWin
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1 justify-end">
                            {isWin ? (
                              <TrendingUp className="w-3 h-3" />
                            ) : (
                              <TrendingDown className="w-3 h-3" />
                            )}
                            {fmtPct(t.netReturnPct, 2)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
