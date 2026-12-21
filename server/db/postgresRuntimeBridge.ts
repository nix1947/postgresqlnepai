import { execFileSync } from 'node:child_process';
import { getAppDb } from './bootstrap.ts';
import {
  closePostgresConnections,
  getDatabaseEngineMode,
  getPgPool,
  getPostgresUrl,
  isPostgresConfigured,
  pingPostgres,
} from './postgresClient.ts';
import {
  hydrateSqliteFromPostgres,
  pullUpdatedFromPostgres,
  runSqliteToPostgresSync,
  type SyncRunResult,
} from './postgresSyncService.ts';

interface BridgeState {
  enabled: boolean;
  hydratedTables: number;
  hydratedRows: number;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastPullAt: string | null;
  lastPullRows: number;
  lastError: string | null;
  pendingTables: Set<string>;
  flushTimer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<SyncRunResult | null> | null;
  pullInFlight: Promise<{ pulledTables: number; pulledRows: number; changedTables: string[] } | null> | null;
  externalChangeListeners: Set<(changedTables: string[]) => void>;
}

const state: BridgeState = {
  enabled: false,
  hydratedTables: 0,
  hydratedRows: 0,
  lastSyncAt: null,
  lastSyncStatus: null,
  lastPullAt: null,
  lastPullRows: 0,
  lastError: null,
  pendingTables: new Set(),
  flushTimer: null,
  inFlight: null,
  pullInFlight: null,
  externalChangeListeners: new Set(),
};

export function registerPostgresExternalPullListener(
  listener: (changedTables: string[]) => void
): () => void {
  state.externalChangeListeners.add(listener);
  return () => {
    state.externalChangeListeners.delete(listener);
  };
}

export async function bootstrapPostgresRuntimeIfConfigured(dataDir: string): Promise<{
  enabled: boolean;
  mode: 'postgres' | 'sqlite';
  hydratedTables: number;
  hydratedRows: number;
  error?: string;
}> {
  if (!isPostgresConfigured() || getDatabaseEngineMode() !== 'postgres') {
    state.enabled = false;
    return { enabled: false, mode: 'sqlite', hydratedTables: 0, hydratedRows: 0 };
  }

  const health = await pingPostgres();
  if (!health.ok) {
    state.enabled = false;
    state.lastError = health.error ?? 'PostgreSQL unreachable at startup';
    console.warn(`[postgres-bridge] Falling back to local SQLite runtime: ${state.lastError}`);
    return {
      enabled: false,
      mode: 'sqlite',
      hydratedTables: 0,
      hydratedRows: 0,
      error: state.lastError,
    };
  }

  state.enabled = true;
  state.lastError = null;

  if (process.env.PG_HYDRATE_ON_BOOT !== 'false') {
    try {
      const db = getAppDb(dataDir);
      const pool = getPgPool();

      // 1. Ensure Prisma schema migrations are deployed on a brand-new or behind PostgreSQL database
      const requiredCheck = await pool
        .query<{
          symbols_tbl: string | null;
          val_tbl: string | null;
          auto_tbl: string | null;
          margin_tbl: string | null;
        }>(
          `SELECT
             to_regclass('public.symbols') AS symbols_tbl,
             to_regclass('public.daily_valuation_snapshots') AS val_tbl,
             to_regclass('public.strategy_auto_trades') AS auto_tbl,
             to_regclass('public.margin_trade_snapshots') AS margin_tbl`
        )
        .catch(() => ({
          rows: [{ symbols_tbl: null, val_tbl: null, auto_tbl: null, margin_tbl: null }],
        }));
      const r0 = requiredCheck.rows[0];
      const schemaMissing = !r0?.symbols_tbl || !r0?.val_tbl || !r0?.auto_tbl || !r0?.margin_tbl;

      if (schemaMissing && process.env.PG_AUTO_MIGRATE_ON_BOOT !== 'false') {
        const directUrl = getPostgresUrl();
        if (directUrl) {
          console.log('[postgres-bridge] Missing PostgreSQL tables detected; running `prisma migrate deploy`...');
          try {
            execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
              cwd: process.cwd(),
              stdio: 'inherit',
              env: { ...process.env, DATABASE_URL: directUrl },
            });
            console.log('[postgres-bridge] Prisma migrations deployed successfully.');
          } catch (migErr) {
            console.warn(
              '[postgres-bridge] Automatic `prisma migrate deploy` warning:',
              migErr instanceof Error ? migErr.message : String(migErr)
            );
          }
        }
      }

      // 2. If PostgreSQL is empty while local SQLite has data, seed PostgreSQL asynchronously so /healthz stays instant
      const pgSymbolsRes = await pool
        .query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "symbols"`)
        .catch(() => ({ rows: [{ cnt: 0 }] }));
      const pgSymbolsCount = Number(pgSymbolsRes.rows[0]?.cnt ?? 0);
      const sqSymbolsRow = db
        .get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "symbols"`);
      const sqSymbolsCount = Number(sqSymbolsRow?.cnt ?? 0);

      if (
        pgSymbolsCount === 0 &&
        sqSymbolsCount > 0 &&
        process.env.PG_AUTO_SEED_FROM_SQLITE !== 'false'
      ) {
        console.log(
          `[postgres-bridge] PostgreSQL is empty while local SQLite has ${sqSymbolsCount} symbols. Starting background full SQLite -> PostgreSQL migration...`
        );
        state.inFlight = runSqliteToPostgresSync({
          sqliteDb: db,
          pg: pool,
          mode: 'full',
          batchSize: 500,
          verifyAfterSync: true,
        })
          .then((res) => {
            state.lastSyncAt = res.finishedAt;
            state.lastSyncStatus = res.status;
            state.lastError = res.errorMessage ?? null;
            console.log(
              `[postgres-bridge] Background SQLite -> PostgreSQL migration ${res.status}: ${res.rowsUpserted} rows across ${res.tablesCompleted}/${res.tablesTotal} tables (verified=${res.verificationPassed}).`
            );
            return res;
          })
          .catch((seedErr) => {
            state.lastError = seedErr instanceof Error ? seedErr.message : String(seedErr);
            state.lastSyncStatus = 'failed';
            console.error(`[postgres-bridge] Background SQLite -> PostgreSQL migration failed: ${state.lastError}`);
            return null;
          })
          .finally(() => {
            state.inFlight = null;
          });
      } else {
        const hydrated = await hydrateSqliteFromPostgres({
          sqliteDb: db,
          pg: pool,
          onlyIfSqliteEmpty: true,
        });
        state.hydratedTables = hydrated.hydratedTables;
        state.hydratedRows = hydrated.hydratedRows;
        if (hydrated.hydratedRows > 0) {
          console.log(
            `[postgres-bridge] Hydrated ${hydrated.hydratedRows} rows across ${hydrated.hydratedTables} tables from PostgreSQL into local SQLite runtime.`
          );
        }
        // Also pull any recent incremental updates written by external CI workers if local SQLite wasn't empty
        const pulled = await pullUpdatedFromPostgres({ sqliteDb: db, pg: pool });
        if (pulled.pulledRows > 0) {
          state.lastPullAt = pulled.cursorIso;
          state.lastPullRows = pulled.pulledRows;
          console.log(
            `[postgres-bridge] Pulled ${pulled.pulledRows} recent external updates across ${pulled.pulledTables} tables.`
          );
        }
      }
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err);
      console.warn(`[postgres-bridge] Startup hydration warning: ${state.lastError}`);
    }
  }

  return {
    enabled: true,
    mode: 'postgres',
    hydratedTables: state.hydratedTables,
    hydratedRows: state.hydratedRows,
  };
}

export async function flushPostgresWriteThrough(
  dataDir: string,
  explicitTables?: string[]
): Promise<SyncRunResult | null> {
  if (!isPostgresConfigured() || getDatabaseEngineMode() !== 'postgres') return null;

  if (explicitTables) {
    for (const t of explicitTables) state.pendingTables.add(t);
  }
  if (state.inFlight) {
    return state.inFlight;
  }

  const tablesToSync = Array.from(state.pendingTables);
  state.pendingTables.clear();

  state.inFlight = (async () => {
    try {
      const db = getAppDb(dataDir);
      const pool = getPgPool();
      const res = await runSqliteToPostgresSync({
        sqliteDb: db,
        pg: pool,
        mode: 'incremental',
        tables: tablesToSync.length > 0 ? tablesToSync : undefined,
        verifyAfterSync: false,
      });
      state.lastSyncAt = res.finishedAt;
      state.lastSyncStatus = res.status;
      state.lastError = res.errorMessage ?? null;
      return res;
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err);
      state.lastSyncStatus = 'failed';
      return null;
    } finally {
      state.inFlight = null;
    }
  })();

  return state.inFlight;
}

export async function pullPostgresUpdatesToSqlite(
  dataDir: string,
  opts?: { tables?: string[]; sinceIso?: string }
): Promise<{ pulledTables: number; pulledRows: number; changedTables: string[] } | null> {
  if (!isPostgresConfigured() || getDatabaseEngineMode() !== 'postgres') return null;
  if (state.pullInFlight) return state.pullInFlight;

  state.pullInFlight = (async () => {
    try {
      const db = getAppDb(dataDir);
      const pool = getPgPool();
      const res = await pullUpdatedFromPostgres({
        sqliteDb: db,
        pg: pool,
        tables: opts?.tables,
        sinceIso: opts?.sinceIso,
      });
      state.lastPullAt = res.cursorIso;
      state.lastPullRows = res.pulledRows;
      if (res.changedTables.length > 0) {
        for (const listener of state.externalChangeListeners) {
          try {
            listener(res.changedTables);
          } catch {
            // non-fatal listener error
          }
        }
      }
      return {
        pulledTables: res.pulledTables,
        pulledRows: res.pulledRows,
        changedTables: res.changedTables,
      };
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err);
      return null;
    } finally {
      state.pullInFlight = null;
    }
  })();

  return state.pullInFlight;
}

export async function runBidirectionalPostgresSync(dataDir: string): Promise<{
  pushed: SyncRunResult | null;
  pulled: { pulledTables: number; pulledRows: number; changedTables: string[] } | null;
}> {
  const pushed = await flushPostgresWriteThrough(dataDir);
  const pulled = await pullPostgresUpdatesToSqlite(dataDir);
  return { pushed, pulled };
}

export function schedulePostgresWriteThrough(dataDir: string, tables: string[]): void {
  if (!isPostgresConfigured() || getDatabaseEngineMode() !== 'postgres') return;
  for (const t of tables) state.pendingTables.add(t);
  if (state.flushTimer) return;
  state.flushTimer = setTimeout(() => {
    state.flushTimer = null;
    void flushPostgresWriteThrough(dataDir);
  }, 3000);
  state.flushTimer.unref();
}

export async function getPostgresBridgeStatus() {
  const configured = isPostgresConfigured();
  const mode = getDatabaseEngineMode();
  const health = configured ? await pingPostgres() : { ok: false, latencyMs: 0 };
  return {
    mode,
    postgresConfigured: configured,
    connected: health.ok,
    latencyMs: health.latencyMs,
    hydratedTables: state.hydratedTables,
    hydratedRows: state.hydratedRows,
    pendingTables: Array.from(state.pendingTables),
    lastSyncAt: state.lastSyncAt,
    lastSyncStatus: state.lastSyncStatus,
    lastPullAt: state.lastPullAt,
    lastPullRows: state.lastPullRows,
    error: health.ok ? state.lastError : (health as { error?: string }).error || state.lastError,
  };
}

export async function shutdownPostgresBridge(dataDir: string): Promise<void> {
  if (state.flushTimer) {
    clearTimeout(state.flushTimer);
    state.flushTimer = null;
  }
  if (state.pendingTables.size > 0 && isPostgresConfigured()) {
    await Promise.race([
      flushPostgresWriteThrough(dataDir),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  }
  await closePostgresConnections();
}
