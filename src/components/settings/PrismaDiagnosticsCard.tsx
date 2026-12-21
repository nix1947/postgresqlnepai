import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  XCircle,
} from 'lucide-react';

interface DiagnosticTestMeta {
  id: 'ping' | 'symbols_count' | 'latest_prices' | 'migrations' | 'auto_lab';
  label: string;
  description: string;
}

interface DiagnosticTableRow {
  tableName: string;
  postgresCount: number | null;
  sqliteCount: number;
  inSync: boolean | null;
}

interface PrismaDiagnosticsPayload {
  checkedAt: string;
  engineMode: 'postgres' | 'sqlite';
  postgresConfigured: boolean;
  urlSource: 'DATABASE_URL' | 'DIRECT_URL_FALLBACK' | 'ACCELERATE_ONLY' | 'NONE';
  connected: boolean;
  prismaLatencyMs: number | null;
  pgVersion: string | null;
  databaseName: string | null;
  hostLabel: string | null;
  migrationsApplied: number | null;
  migrationsFailed: number | null;
  latestMigration: string | null;
  lastSyncRun: {
    runId: string;
    mode: string;
    status: string;
    finishedAt: string | null;
    rowsUpserted: number;
    verificationPassed: boolean;
  } | null;
  tables: DiagnosticTableRow[];
  bridge?: {
    hydratedTables: number;
    hydratedRows: number;
    pendingTables: string[];
    lastSyncAt: string | null;
    lastSyncStatus: string | null;
  };
  error: string | null;
  availableTests: DiagnosticTestMeta[];
}

interface QueryResultPayload {
  ok: boolean;
  testId: string;
  label: string;
  executedAt: string;
  latencyMs: number;
  rowCount: number;
  columns: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  error?: string;
}

const DEFAULT_TESTS: DiagnosticTestMeta[] = [
  { id: 'ping', label: 'Ping / Server Time', description: 'Verify live Prisma round-trip & PostgreSQL version.' },
  { id: 'symbols_count', label: 'Core Table Totals', description: 'Row counts across key domain tables.' },
  { id: 'latest_prices', label: 'Latest Prices', description: 'Top 5 recent sessions by turnover.' },
  { id: 'migrations', label: 'Prisma Migrations', description: 'Inspect applied records in _prisma_migrations.' },
  { id: 'auto_lab', label: 'Auto Lab Trades', description: 'Latest 5 rows from strategy_auto_trades.' },
];

export const PrismaDiagnosticsCard: React.FC = () => {
  const [status, setStatus] = useState<PrismaDiagnosticsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [runningTestId, setRunningTestId] = useState<string | null>(null);
  const [queryResult, setQueryResult] = useState<QueryResultPayload | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch('/api/db/prisma-diagnostics');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      setStatus(data as PrismaDiagnosticsPayload);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Could not reach diagnostics endpoint.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const runTest = async (testId: DiagnosticTestMeta['id']) => {
    setRunningTestId(testId);
    try {
      const res = await fetch('/api/db/prisma-test-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId }),
      });
      const data = (await res.json()) as QueryResultPayload;
      setQueryResult(data);
    } catch (err) {
      setQueryResult({
        ok: false,
        testId,
        label: testId,
        executedAt: new Date().toISOString(),
        latencyMs: 0,
        rowCount: 0,
        columns: [],
        rows: [],
        error: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setRunningTestId(null);
    }
  };

  const tests = status?.availableTests?.length ? status.availableTests : DEFAULT_TESTS;
  const isConnected = Boolean(status?.connected);
  const isConfigured = Boolean(status?.postgresConfigured);

  return (
    <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-start gap-2.5">
          <Database className="w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                PostgreSQL &amp; Prisma Diagnostics
              </h3>
              {status && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                    isConnected
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                      : isConfigured
                        ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                        : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                  }`}
                >
                  {isConnected ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : isConfigured ? (
                    <XCircle className="w-3 h-3" />
                  ) : (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  <span>
                    {isConnected
                      ? 'Connected'
                      : isConfigured
                        ? 'Connection Failed'
                        : 'SQLite Fallback'}
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live Prisma Client health, migration state, table parity, and safe read-only test queries.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadDiagnostics()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Checking...' : 'Refresh Status'}</span>
        </button>
      </div>

      {fetchError && (
        <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {fetchError}
        </div>
      )}

      {status?.error && (
        <div className="p-3 rounded-md bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          {status.error}
        </div>
      )}

      {/* Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 dark:text-slate-400">Active Engine</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {status ? (status.engineMode === 'postgres' ? 'PostgreSQL' : 'SQLite (local)') : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {status?.hostLabel ? status.hostLabel : `Source: ${status?.urlSource ?? '—'}`}
          </div>
        </div>

        <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 dark:text-slate-400">Prisma Latency</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {status?.prismaLatencyMs !== null && status?.prismaLatencyMs !== undefined
              ? `${status.prismaLatencyMs} ms`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {status?.pgVersion ?? status?.databaseName ?? 'No live PG round-trip'}
          </div>
        </div>

        <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 dark:text-slate-400">Prisma Migrations</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {status?.migrationsApplied !== null && status?.migrationsApplied !== undefined
              ? `${status.migrationsApplied} applied`
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={status?.latestMigration ?? undefined}>
            {status?.migrationsFailed && status.migrationsFailed > 0
              ? `${status.migrationsFailed} failed`
              : status?.latestMigration ?? '—'}
          </div>
        </div>

        <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 dark:text-slate-400">Last Sync Run</div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {status?.lastSyncRun
              ? `${status.lastSyncRun.status} (${status.lastSyncRun.rowsUpserted.toLocaleString()})`
              : status?.bridge?.lastSyncStatus ?? '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {status?.lastSyncRun?.finishedAt
              ? new Date(status.lastSyncRun.finishedAt).toLocaleString()
              : status?.checkedAt
                ? `Checked ${new Date(status.checkedAt).toLocaleTimeString()}`
                : '—'}
          </div>
        </div>
      </div>

      {/* Table Parity Preview */}
      {status && status.tables.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Key Table Parity (PostgreSQL vs Local SQLite)
          </div>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Table</th>
                  <th className="text-right font-medium px-3 py-2">Local SQLite</th>
                  <th className="text-right font-medium px-3 py-2">PostgreSQL</th>
                  <th className="text-right font-medium px-3 py-2">Parity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {status.tables.map((row) => (
                  <tr key={row.tableName} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">
                      {row.tableName}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {row.sqliteCount.toLocaleString()}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {row.postgresCount !== null ? row.postgresCount.toLocaleString() : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {row.inSync === true ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">In sync</span>
                      ) : row.inSync === false ? (
                        <span className="text-amber-600 dark:text-amber-400 font-medium">Behind</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Read-only Test Queries */}
      <div className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
        <div>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Run Test Query (Read-Only via Prisma)
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Executes allowlisted diagnostic queries directly through Prisma Client against PostgreSQL.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tests.map((test) => {
            const busy = runningTestId === test.id;
            return (
              <button
                key={test.id}
                type="button"
                title={test.description}
                disabled={Boolean(runningTestId)}
                onClick={() => void runTest(test.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 disabled:opacity-50 transition-colors"
              >
                {busy ? (
                  <RefreshCw className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{test.label}</span>
              </button>
            );
          })}
        </div>

        {queryResult && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex items-center gap-2">
                {queryResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                )}
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {queryResult.label}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <span>{queryResult.latencyMs} ms</span>
                {queryResult.ok && <span>{queryResult.rowCount} row(s)</span>}
              </div>
            </div>

            {queryResult.error ? (
              <div className="p-3 text-xs text-rose-700 dark:text-rose-300 bg-rose-50/60 dark:bg-rose-950/20">
                {queryResult.error}
              </div>
            ) : queryResult.rows.length === 0 ? (
              <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                Query succeeded and returned 0 rows.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50/60 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <tr>
                      {queryResult.columns.map((col) => (
                        <th key={col} className="text-left font-mono font-medium px-3 py-1.5 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {queryResult.rows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        {queryResult.columns.map((col) => (
                          <td
                            key={col}
                            className="px-3 py-1.5 font-mono text-[11px] text-slate-800 dark:text-slate-200 whitespace-nowrap"
                          >
                            {r[col] === null || r[col] === undefined ? 'null' : String(r[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
