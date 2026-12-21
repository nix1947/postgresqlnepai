import { getAppDb } from './bootstrap.ts';
import {
  closePostgresConnections,
  getDatabaseEngineMode,
  getPgPool,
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
      await pool.query(`
        CREATE TABLE IF NOT EXISTS "strategy_auto_trades" (
          "id" SERIAL NOT NULL,
          "plan_id" TEXT NOT NULL,
          "plan_label" TEXT NOT NULL,
          "symbol" TEXT NOT NULL,
          "source" TEXT NOT NULL DEFAULT 'live_auto',
          "entry_date" TEXT NOT NULL,
          "entry_price" DOUBLE PRECISION NOT NULL,
          "stop_loss" DOUBLE PRECISION NOT NULL,
          "active_stop_loss" DOUBLE PRECISION NOT NULL,
          "target1" DOUBLE PRECISION NOT NULL,
          "target2" DOUBLE PRECISION,
          "close_horizon" TEXT NOT NULL DEFAULT 'weekly',
          "max_hold_sessions" INTEGER NOT NULL DEFAULT 5,
          "ratchet_mode" INTEGER NOT NULL DEFAULT 0,
          "partial_t1_hit" INTEGER NOT NULL DEFAULT 0,
          "partial_exit_price" DOUBLE PRECISION,
          "partial_exit_date" TEXT,
          "status" TEXT NOT NULL DEFAULT 'OPEN',
          "exit_date" TEXT,
          "exit_price" DOUBLE PRECISION,
          "exit_reason" TEXT,
          "hold_sessions" INTEGER NOT NULL DEFAULT 0,
          "gross_return_pct" DOUBLE PRECISION,
          "net_return_pct" DOUBLE PRECISION,
          "confidence_pct" DOUBLE PRECISION,
          "setup_note" TEXT,
          "created_at" TEXT NOT NULL,
          "updated_at" TEXT NOT NULL,
          CONSTRAINT "strategy_auto_trades_pkey" PRIMARY KEY ("id")
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "strategy_auto_trades_natural_key"
          ON "strategy_auto_trades"("plan_id", "symbol", "entry_date", "close_horizon", "source");
        CREATE INDEX IF NOT EXISTS "strategy_auto_trades_status_plan_id_idx"
          ON "strategy_auto_trades"("status", "plan_id");
        CREATE INDEX IF NOT EXISTS "strategy_auto_trades_exit_date_idx"
          ON "strategy_auto_trades"("exit_date" DESC);
        CREATE INDEX IF NOT EXISTS "strategy_auto_trades_entry_date_idx"
          ON "strategy_auto_trades"("entry_date" DESC);

        CREATE TABLE IF NOT EXISTS "strategy_auto_runs" (
          "id" SERIAL NOT NULL,
          "trading_date" TEXT NOT NULL,
          "close_horizon" TEXT NOT NULL,
          "run_type" TEXT NOT NULL DEFAULT 'daily_auto',
          "opened_count" INTEGER NOT NULL DEFAULT 0,
          "closed_count" INTEGER NOT NULL DEFAULT 0,
          "updated_count" INTEGER NOT NULL DEFAULT 0,
          "recommended_plan_id" TEXT,
          "summary_note" TEXT,
          "run_at" TEXT NOT NULL,
          CONSTRAINT "strategy_auto_runs_pkey" PRIMARY KEY ("id")
        );
        CREATE INDEX IF NOT EXISTS "strategy_auto_runs_trading_date_run_at_idx"
          ON "strategy_auto_runs"("trading_date" DESC, "run_at" DESC);
      `);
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
