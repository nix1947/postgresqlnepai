import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Play,
  RefreshCw,
  Server,
  SkipForward,
  XCircle,
} from 'lucide-react';
import type {
  LocalWorkflowJobStatus,
  LocalWorkflowReportResponse,
  LocalWorkflowStatus,
} from '../../types/localWorkflows';

interface LocalWorkflowsHealthPanelProps {
  onDataChanged?: () => void;
}

function fmtDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

function fmtShortTime(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusMeta(st: LocalWorkflowStatus): {
  label: string;
  textClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  switch (st) {
    case 'running':
      return { label: 'Running', textClass: 'text-blue-700 dark:text-blue-400', Icon: RefreshCw };
    case 'queued':
      return { label: 'Queued', textClass: 'text-indigo-700 dark:text-indigo-400', Icon: Clock };
    case 'success':
      return { label: 'Success', textClass: 'text-emerald-700 dark:text-emerald-400', Icon: CheckCircle2 };
    case 'skipped':
      return { label: 'Skipped', textClass: 'text-amber-700 dark:text-amber-400', Icon: SkipForward };
    case 'failed':
      return { label: 'Failed', textClass: 'text-rose-700 dark:text-rose-400', Icon: XCircle };
    default:
      return { label: 'Idle', textClass: 'text-slate-500 dark:text-slate-400', Icon: Clock };
  }
}

export const LocalWorkflowsHealthPanel: React.FC<LocalWorkflowsHealthPanelProps> = ({
  onDataChanged,
}) => {
  const [report, setReport] = useState<LocalWorkflowReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [showAllTables, setShowAllTables] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    try {
      const res = await fetch('/api/local-workflows/report');
      if (!res.ok) return;
      const json = (await res.json()) as LocalWorkflowReportResponse;
      setReport(json);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  // Live poll every 3s while any job is running or queued
  useEffect(() => {
    if (!report) return;
    const active = report.summary.runningJobs > 0 || report.summary.queuedJobs > 0;
    if (!active) return;
    const t = setInterval(() => {
      void loadReport();
    }, 3000);
    return () => clearInterval(t);
  }, [report?.summary.runningJobs, report?.summary.queuedJobs, loadReport]);

  const runJob = async (job: LocalWorkflowJobStatus) => {
    setBusyAction(job.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/local-workflows/run/${encodeURIComponent(job.id)}`, {
        method: 'POST',
      });
      if (res.ok) {
        setNotice(`Queued "${job.name}" on local server scheduler.`);
        await loadReport();
        onDataChanged?.();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const runAll = async () => {
    setBusyAction('all');
    setNotice(null);
    try {
      const res = await fetch('/api/local-workflows/run-all', { method: 'POST' });
      if (res.ok) {
        const j = await res.json();
        setNotice(`Queued ${j.queuedCount ?? 0} enabled workflow jobs sequentially.`);
        await loadReport();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const toggleJob = async (job: LocalWorkflowJobStatus) => {
    const res = await fetch(`/api/local-workflows/${encodeURIComponent(job.id)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !job.enabled }),
    });
    if (res.ok) await loadReport();
  };

  const toggleGlobal = async () => {
    if (!report) return;
    const res = await fetch('/api/local-workflows/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schedulerEnabled: !report.schedulerEnabled }),
    });
    if (res.ok) await loadReport();
  };

  if (loading && !report) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Loading local workflow scheduler &amp; database health report…</span>
      </div>
    );
  }

  if (!report) return null;

  const { summary, databaseHealth: db } = report;
  const dbOverallClass =
    db.overallStatus === 'healthy'
      ? 'text-emerald-700 dark:text-emerald-400'
      : db.overallStatus === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-rose-700 dark:text-rose-400';

  const visibleTables = showAllTables ? db.tables : db.tables.slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Header & Executive KPIs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Local GitHub Workflows &amp; Database Health Report
              </h3>
              <span
                className={`text-[10px] font-semibold uppercase tracking-wide ${
                  report.schedulerEnabled
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500'
                }`}
              >
                {report.schedulerEnabled ? 'Auto-Cron Active' : 'Paused'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              All {summary.totalJobs} GitHub Actions workflows scheduled locally ({report.timezone}) with live SQLite/PostgreSQL health monitoring.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleGlobal}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {report.schedulerEnabled ? 'Pause Auto-Cron' : 'Enable Auto-Cron'}
            </button>
            <button
              type="button"
              onClick={() => void loadReport()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void runAll()}
              disabled={busyAction === 'all'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" />
              {report.queueLength > 0 || report.activeJobId ? `Running (${report.queueLength} queued)` : 'Run All Jobs'}
            </button>
          </div>
        </div>

        {notice && (
          <div className="text-[11px] text-blue-700 dark:text-blue-400 font-medium">{notice}</div>
        )}

        {/* Calm summary metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums">
          <div>
            <div className="font-sans text-[10px] text-slate-500">Total Workflows</div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {summary.totalJobs}{' '}
              <span className="text-[10px] font-normal text-slate-500">({summary.enabledJobs} on)</span>
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-slate-500">Succeeded</div>
            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{summary.successJobs}</div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-slate-500">Skipped / Idle</div>
            <div className="text-sm font-bold text-amber-700 dark:text-amber-400">
              {summary.skippedJobs} <span className="text-[10px] font-normal text-slate-500">/ {summary.neverRunJobs}</span>
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-slate-500">Failed</div>
            <div className={`text-sm font-bold ${summary.failedJobs > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>
              {summary.failedJobs}
            </div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-slate-500">Database Health</div>
            <div className={`text-sm font-bold uppercase ${dbOverallClass}`}>{db.overallStatus}</div>
          </div>
          <div>
            <div className="font-sans text-[10px] text-slate-500">DB Size (SQLite / WAL)</div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {db.sqliteSizeMb.toFixed(1)} MB <span className="text-[10px] font-normal text-slate-500">/ {db.walSizeMb.toFixed(1)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Database Health Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-slate-100">
              Database Health
            </h4>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              Mode: {db.engineMode.toUpperCase()} · Integrity: {db.integrityQuickCheck ?? '—'} · PG:{' '}
              {!db.postgresConfigured
                ? 'Not configured'
                : db.postgresReachable
                  ? `Online (${db.postgresLatencyMs}ms)`
                  : 'Offline'}
              {' · '}Rows: {db.totalRowsTracked.toLocaleString()}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowAllTables((v) => !v)}
            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            {showAllTables ? 'Show Core (10)' : `Show All (${db.tables.length})`}
          </button>
        </div>

        {db.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2 space-y-1">
            {db.warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wide text-slate-500">
                <th className="py-1.5 pr-3">Domain</th>
                <th className="py-1.5 pr-3">Table</th>
                <th className="py-1.5 pr-3 text-right">Rows</th>
                <th className="py-1.5 pr-3 text-right">Dates</th>
                <th className="py-1.5 pr-3">Latest</th>
                <th className="py-1.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
              {visibleTables.map((t) => (
                <tr key={t.table}>
                  <td className="py-1.5 pr-3 font-sans text-slate-500 dark:text-slate-400">{t.domain}</td>
                  <td className="py-1.5 pr-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                    {t.label}
                  </td>
                  <td className="py-1.5 pr-3 text-right text-slate-800 dark:text-slate-200">
                    {t.rows.toLocaleString()}
                  </td>
                  <td className="py-1.5 pr-3 text-right text-slate-500">
                    {t.distinctDates !== null ? t.distinctDates : '—'}
                  </td>
                  <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-300">
                    {t.latestDate ?? '—'}
                  </td>
                  <td
                    className={`py-1.5 font-sans font-semibold ${
                      t.status === 'healthy'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : t.status === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {t.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* All 13 Local Workflow Jobs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-900 dark:text-slate-100">
              Scheduled Workflows ({report.jobs.length})
            </h4>
          </div>
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <span>{showLogs ? 'Hide Run Logs' : `Recent Logs (${report.recentLogs.length})`}</span>
            {showLogs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wide text-slate-500">
                <th className="py-1.5 pr-3">Job</th>
                <th className="py-1.5 pr-3">Schedule</th>
                <th className="py-1.5 pr-3">Status</th>
                <th className="py-1.5 pr-3">Last Run</th>
                <th className="py-1.5 pr-3 text-right">Time</th>
                <th className="py-1.5 pr-3">Message</th>
                <th className="py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.jobs.map((job) => {
                const { label, textClass, Icon } = statusMeta(job.lastStatus);
                return (
                  <tr key={job.id} className={!job.enabled ? 'opacity-60' : ''}>
                    <td className="py-2 pr-3 min-w-[200px]">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{job.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {job.workflowFile}
                        {job.requiresPostgres ? ' · PG' : ''}
                        {job.requiresPython ? ' · Python' : ''}
                      </div>
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {job.scheduleLabel}
                    </td>
                    <td className={`py-2 pr-3 font-semibold whitespace-nowrap ${textClass}`}>
                      <span className="inline-flex items-center gap-1">
                        <Icon className={`w-3.5 h-3.5 ${job.running ? 'animate-spin' : ''}`} />
                        {label}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {fmtShortTime(job.lastFinishedAt ?? job.lastRunAt)}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-[10px] text-right text-slate-500 whitespace-nowrap">
                      {fmtDuration(job.lastDurationMs)}
                    </td>
                    <td className="py-2 pr-3 text-[10px] text-slate-600 dark:text-slate-400 max-w-[280px] truncate" title={job.lastMessage}>
                      {job.lastMessage}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleJob(job)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        {job.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void runJob(job)}
                        disabled={job.running || job.queued || busyAction === job.id}
                        className="px-2 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 text-[10px] font-semibold"
                      >
                        {job.running ? 'Running' : job.queued ? 'Queued' : 'Run'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {showLogs && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
            {report.recentLogs.length === 0 ? (
              <div className="text-[11px] text-slate-500">No execution logs yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums text-[10px]">
                {report.recentLogs.slice(0, 20).map((log) => (
                  <div key={log.id} className="py-1 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span
                        className={`font-semibold uppercase mr-1.5 ${
                          log.status === 'success'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.status === 'skipped'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        [{log.status}]
                      </span>
                      <span className="font-sans font-semibold text-slate-800 dark:text-slate-200 mr-2">
                        {log.jobName}
                      </span>
                      <span className="text-slate-500">{log.message}</span>
                    </div>
                    <span className="text-slate-400 whitespace-nowrap">
                      {fmtShortTime(log.finishedAt)} · {fmtDuration(log.durationMs)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
