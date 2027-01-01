import React, { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, Play, Square, Terminal } from 'lucide-react';

interface BackfillStatusPayload {
  status: 'idle' | 'running' | 'completed' | 'stopped' | 'error';
  mode: 'missing_only' | 'all' | 'symbols';
  startedAt: string | null;
  finishedAt: string | null;
  totalSymbols: number;
  processedSymbols: number;
  succeededSymbols: number;
  skippedSymbols: number;
  failedSymbols: number;
  totalRowsInserted: number;
  currentSymbol: string | null;
  lastError: string | null;
  stopRequested: boolean;
  recentLogs: Array<{
    timestamp: string;
    symbol: string | null;
    level: 'info' | 'success' | 'skip' | 'error';
    message: string;
  }>;
  coverage: {
    totalSymbolsInDb: number;
    symbolsWithHistory: number;
    symbolsMissingHistory: number;
    totalPriceRows: number;
    minDate: string | null;
    maxDate: string | null;
  };
}

interface ShareSansarPriceHistoryPanelProps {
  onDataChanged?: () => void;
}

export const ShareSansarPriceHistoryPanel: React.FC<ShareSansarPriceHistoryPanelProps> = ({
  onDataChanged,
}) => {
  const [data, setData] = useState<BackfillStatusPayload | null>(null);
  const [symbolInput, setSymbolInput] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/scheduler/sharesansar-history/status');
      if (!r.ok) return;
      const json = (await r.json()) as BackfillStatusPayload;
      setData(json);
    } catch {
      // silent retry on next poll
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (data?.status !== 'running') return;
    const t = window.setInterval(() => {
      void loadStatus();
    }, 2000);
    return () => window.clearInterval(t);
  }, [data?.status, loadStatus]);

  const startJob = async (mode: 'missing_only' | 'all' | 'symbols') => {
    setBusy(true);
    setError(null);
    try {
      const symbols =
        mode === 'symbols'
          ? symbolInput
              .split(/[\s,;]+/)
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean)
          : undefined;
      if (mode === 'symbols' && (!symbols || symbols.length === 0)) {
        throw new Error('Enter at least one symbol (e.g. SNLI or SNLI, NABIL).');
      }
      const r = await fetch('/api/scheduler/sharesansar-history/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          symbols,
          overwriteExisting: overwrite,
          delayMs: 350,
        }),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || `HTTP ${r.status}`);
      setData(json as BackfillStatusPayload);
      if (onDataChanged) onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to start backfill');
    } finally {
      setBusy(false);
    }
  };

  const stopJob = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/scheduler/sharesansar-history/stop', { method: 'POST' });
      const json = await r.json();
      if (r.ok) setData(json as BackfillStatusPayload);
    } finally {
      setBusy(false);
    }
  };

  const isRunning = data?.status === 'running';
  const pct =
    data && data.totalSymbols > 0
      ? Math.min(100, Math.round((data.processedSymbols / data.totalSymbols) * 100))
      : 0;

  return (
    <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ShareSansar Price History Backfill &amp; Migration (All Companies)
            </h3>
            {isRunning && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold">
                <Loader2 className="w-3 h-3 animate-spin" />
                RUNNING {data.currentSymbol ? `· ${data.currentSymbol}` : ''}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
            Pulls full historical daily OHLCV directly from{' '}
            <span className="font-mono">sharesansar.com/company/&lt;symbol&gt;</span> (Price History tab)
            in the background and migrates straight into SQLite <span className="font-mono">daily_prices</span>{' '}
            so SMC Analyzer, 1D/1W/1M charts, and Quant Lab populate immediately. Already-synced dates are skipped automatically.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center shrink-0">
          <div className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase text-slate-500">With History</div>
            <div className="text-sm font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {data?.coverage.symbolsWithHistory ?? 0}/{data?.coverage.totalSymbolsInDb ?? 0}
            </div>
          </div>
          <div className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase text-slate-500">Missing</div>
            <div className="text-sm font-mono font-bold text-amber-600 dark:text-amber-400">
              {data?.coverage.symbolsMissingHistory ?? 0}
            </div>
          </div>
          <div className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="text-[10px] uppercase text-slate-500">Daily Bars</div>
            <div className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100">
              {(data?.coverage.totalPriceRows ?? 0).toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={symbolInput}
          onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
          placeholder="Symbol(s), e.g. SNLI or SNLI, NABIL"
          className="w-64 px-2.5 py-1.5 text-xs font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
        />
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={overwrite}
            onChange={(e) => setOverwrite(e.target.checked)}
          />
          Overwrite existing dates
        </label>

        <button
          type="button"
          disabled={busy || isRunning}
          onClick={() => void startJob('symbols')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
        >
          <Play className="w-3.5 h-3.5" />
          Pull Symbol(s)
        </button>

        <button
          type="button"
          disabled={busy || isRunning}
          onClick={() => void startJob('missing_only')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          <Play className="w-3.5 h-3.5" />
          Pull Missing Only
        </button>

        <button
          type="button"
          disabled={busy || isRunning}
          onClick={() => void startJob('all')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 cursor-pointer disabled:opacity-50"
        >
          <Database className="w-3.5 h-3.5" />
          Pull All Companies
        </button>

        {isRunning && (
          <button
            type="button"
            disabled={busy || data?.stopRequested}
            onClick={() => void stopJob()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-red-600 text-white text-xs font-bold hover:bg-red-700 cursor-pointer disabled:opacity-50"
          >
            <Square className="w-3.5 h-3.5" />
            Stop
          </button>
        )}
      </div>

      {error && (
        <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">
          {error}
        </div>
      )}

      {data && (data.status !== 'idle' || data.totalSymbols > 0) && (
        <div className="space-y-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span>
              Status: <b className="uppercase">{data.status}</b> · {data.processedSymbols}/{data.totalSymbols} ({pct}%)
            </span>
            <span>
              Updated: <b className="text-emerald-600 dark:text-emerald-400">{data.succeededSymbols}</b> ·
              Skipped: <b>{data.skippedSymbols}</b> ·
              Failed: <b className={data.failedSymbols > 0 ? 'text-red-500' : ''}>{data.failedSymbols}</b> ·
              Migrated: <b className="text-blue-600 dark:text-blue-400">+{data.totalRowsInserted.toLocaleString()}</b> bars
            </span>
          </div>
          <div className="w-full h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all ${
                data.status === 'error'
                  ? 'bg-red-500'
                  : data.status === 'completed'
                    ? 'bg-emerald-500'
                    : 'bg-blue-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          {data.recentLogs.length > 0 && (
            <div className="max-h-36 overflow-y-auto font-mono text-[11px] space-y-0.5 pt-1">
              {data.recentLogs.slice(0, 15).map((log, i) => (
                <div
                  key={`${log.timestamp}-${i}`}
                  className={
                    log.level === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : log.level === 'success'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-400'
                  }
                >
                  [{log.symbol ?? 'ALL'}] {log.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-950 rounded px-3 py-2 overflow-x-auto">
        <Terminal className="w-3.5 h-3.5 shrink-0" />
        <span className="whitespace-nowrap">
          Production CLI: <code>npx tsx scripts/pull-sharesansar-price-history.ts --missing-only</code> (or <code>--all</code> / <code>--symbol SNLI</code>)
        </span>
      </div>
    </section>
  );
};
