import type { SqliteDatabase } from './sqliteAdapter.ts';
import {
  getDatabaseEngineMode,
  getPostgresUrl,
  getPrismaClient,
  isPostgresConfigured,
} from './postgresClient.ts';
import { getPostgresBridgeStatus } from './postgresRuntimeBridge.ts';

export type PrismaDiagnosticTestId =
  | 'ping'
  | 'symbols_count'
  | 'latest_prices'
  | 'migrations'
  | 'auto_lab';

export interface DiagnosticTableComparison {
  tableName: string;
  postgresCount: number | null;
  sqliteCount: number;
  inSync: boolean | null;
}

export interface PrismaDiagnosticsReport {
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
  tables: DiagnosticTableComparison[];
  bridge: Awaited<ReturnType<typeof getPostgresBridgeStatus>>;
  error: string | null;
}

export interface PrismaTestQueryResult {
  ok: boolean;
  testId: PrismaDiagnosticTestId;
  label: string;
  executedAt: string;
  latencyMs: number;
  rowCount: number;
  columns: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  error?: string;
}

const KEY_TABLES = [
  'symbols',
  'daily_prices',
  'daily_symbol_indicators',
  'floorsheet_contracts',
  'floorsheet_stock_summaries',
  'daily_valuation_snapshots',
  'fundamental_statements',
  'corporate_actions',
  'strategy_auto_trades',
  'mutual_fund_monthly_holdings',
  'margin_trade_snapshots',
] as const;

export const ALLOWED_DIAGNOSTIC_TESTS: Array<{
  id: PrismaDiagnosticTestId;
  label: string;
  description: string;
}> = [
  { id: 'ping', label: 'Ping / Server Time', description: 'Verify live Prisma $queryRaw round-trip & PostgreSQL version.' },
  { id: 'symbols_count', label: 'Core Table Totals', description: 'Aggregate row counts across market, floorsheet, valuation, and MF tables.' },
  { id: 'latest_prices', label: 'Latest Prices', description: 'Fetch top 5 most recent sessions by turnover from daily_prices.' },
  { id: 'migrations', label: 'Prisma Migrations', description: 'Inspect applied records in _prisma_migrations.' },
  { id: 'auto_lab', label: 'Auto Lab Trades', description: 'Fetch latest 5 tracked rows from strategy_auto_trades.' },
];

function detectUrlSource(): PrismaDiagnosticsReport['urlSource'] {
  const raw = String(process.env.DATABASE_URL || '').trim();
  const direct = String(process.env.DIRECT_URL || '').trim();
  if (/^postgres(ql)?:\/\//i.test(raw)) return 'DATABASE_URL';
  if (/^postgres(ql)?:\/\//i.test(direct)) return 'DIRECT_URL_FALLBACK';
  if (/^prisma(\+postgres)?:\/\//i.test(raw)) return 'ACCELERATE_ONLY';
  return 'NONE';
}

function getSafeHostLabel(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return null;
  }
}

function sanitizeDbError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/postgres(ql)?:\/\/[^\s'"]+/gi, 'postgres://[REDACTED]')
    .replace(/prisma(\+postgres)?:\/\/[^\s'"]+/gi, 'prisma://[REDACTED]')
    .replace(/sk_[A-Za-z0-9_-]+/g, 'sk_[REDACTED]')
    .slice(0, 280);
}

function normalizeCellValue(val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'bigint') return Number.isSafeInteger(Number(val)) ? Number(val) : val.toString();
  if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function getSqliteCount(sqliteDb: SqliteDatabase, tableName: string): number {
  try {
    const row = sqliteDb.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

export async function runPrismaDiagnostics(
  sqliteDb: SqliteDatabase
): Promise<PrismaDiagnosticsReport> {
  const checkedAt = new Date().toISOString();
  const engineMode = getDatabaseEngineMode();
  const postgresConfigured = isPostgresConfigured();
  const urlSource = detectUrlSource();
  const directUrl = getPostgresUrl();
  const hostLabel = getSafeHostLabel(directUrl);
  const bridge = await getPostgresBridgeStatus();

  const baseTables: DiagnosticTableComparison[] = KEY_TABLES.map((tableName) => ({
    tableName,
    postgresCount: null,
    sqliteCount: getSqliteCount(sqliteDb, tableName),
    inSync: null,
  }));

  if (!postgresConfigured) {
    return {
      checkedAt,
      engineMode,
      postgresConfigured: false,
      urlSource,
      connected: false,
      prismaLatencyMs: null,
      pgVersion: null,
      databaseName: null,
      hostLabel,
      migrationsApplied: null,
      migrationsFailed: null,
      latestMigration: null,
      lastSyncRun: null,
      tables: baseTables,
      bridge,
      error:
        urlSource === 'ACCELERATE_ONLY'
          ? 'DATABASE_URL uses prisma+postgres://. Add DIRECT_URL (postgres://...) for direct PostgreSQL diagnostics.'
          : 'DATABASE_URL is not configured in this environment. Running on local SQLite fallback.',
    };
  }

  try {
    const prisma = getPrismaClient();
    const t0 = Date.now();
    const infoRows = await prisma.$queryRaw<
      Array<{ db_name: string; pg_version: string }>
    >`SELECT current_database() AS db_name, version() AS pg_version`;
    const prismaLatencyMs = Date.now() - t0;
    const rawVersion = String(infoRows[0]?.pg_version || '');
    const pgVersion = rawVersion.split(' ').slice(0, 2).join(' ') || null;
    const databaseName = infoRows[0]?.db_name ? String(infoRows[0].db_name) : null;

    let migrationsApplied: number | null = null;
    let migrationsFailed: number | null = null;
    let latestMigration: string | null = null;
    try {
      const migSummary = await prisma.$queryRaw<
        Array<{ applied_cnt: bigint | number; failed_cnt: bigint | number }>
      >`SELECT
          COUNT(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied_cnt,
          COUNT(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS failed_cnt
        FROM "_prisma_migrations"`;
      migrationsApplied = Number(migSummary[0]?.applied_cnt ?? 0);
      migrationsFailed = Number(migSummary[0]?.failed_cnt ?? 0);

      const latestMig = await prisma.$queryRaw<
        Array<{ migration_name: string }>
      >`SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1`;
      latestMigration = latestMig[0]?.migration_name ?? null;
    } catch {
      // _prisma_migrations table may not exist yet
    }

    let lastSyncRun: PrismaDiagnosticsReport['lastSyncRun'] = null;
    try {
      const syncRows = await prisma.$queryRaw<
        Array<{
          run_id: string;
          mode: string;
          status: string;
          finished_at: string | null;
          rows_upserted: number;
          verification_passed: number;
        }>
      >`SELECT run_id, mode, status, finished_at, rows_upserted, verification_passed
        FROM "db_sync_runs" ORDER BY started_at DESC LIMIT 1`;
      if (syncRows[0]) {
        lastSyncRun = {
          runId: syncRows[0].run_id,
          mode: syncRows[0].mode,
          status: syncRows[0].status,
          finishedAt: syncRows[0].finished_at,
          rowsUpserted: Number(syncRows[0].rows_upserted ?? 0),
          verificationPassed: Boolean(syncRows[0].verification_passed),
        };
      }
    } catch {
      // db_sync_runs may not exist yet
    }

    const pgCounts = new Map<string, number>();
    await Promise.all(
      KEY_TABLES.map(async (tbl) => {
        try {
          const rows = await prisma.$queryRawUnsafe<Array<{ cnt: bigint | number }>>(
            `SELECT COUNT(*) AS cnt FROM "${tbl}"`
          );
          pgCounts.set(tbl, Number(rows[0]?.cnt ?? 0));
        } catch {
          // leave missing table null
        }
      })
    );

    const tables: DiagnosticTableComparison[] = baseTables.map((t) => {
      const pgCount = pgCounts.has(t.tableName) ? (pgCounts.get(t.tableName) ?? null) : null;
      return {
        ...t,
        postgresCount: pgCount,
        inSync: pgCount === null ? null : pgCount >= t.sqliteCount,
      };
    });

    return {
      checkedAt,
      engineMode,
      postgresConfigured: true,
      urlSource,
      connected: true,
      prismaLatencyMs,
      pgVersion,
      databaseName,
      hostLabel,
      migrationsApplied,
      migrationsFailed,
      latestMigration,
      lastSyncRun,
      tables,
      bridge,
      error: null,
    };
  } catch (err) {
    return {
      checkedAt,
      engineMode,
      postgresConfigured: true,
      urlSource,
      connected: false,
      prismaLatencyMs: null,
      pgVersion: null,
      databaseName: null,
      hostLabel,
      migrationsApplied: null,
      migrationsFailed: null,
      latestMigration: null,
      lastSyncRun: null,
      tables: baseTables,
      bridge,
      error: sanitizeDbError(err),
    };
  }
}

export async function runPrismaTestQuery(
  testId: PrismaDiagnosticTestId
): Promise<PrismaTestQueryResult> {
  const executedAt = new Date().toISOString();
  const meta = ALLOWED_DIAGNOSTIC_TESTS.find((t) => t.id === testId);
  const label = meta?.label ?? testId;

  if (!isPostgresConfigured()) {
    return {
      ok: false,
      testId,
      label,
      executedAt,
      latencyMs: 0,
      rowCount: 0,
      columns: [],
      rows: [],
      error: 'DATABASE_URL is not configured for PostgreSQL in this environment.',
    };
  }

  const started = Date.now();
  try {
    const prisma = getPrismaClient();
    let rawRows: Array<Record<string, unknown>> = [];

    switch (testId) {
      case 'ping':
        rawRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT 1 AS ok, current_database() AS database_name, NOW()::text AS server_time,
                 split_part(version(), ' ', 1) || ' ' || split_part(version(), ' ', 2) AS pg_version
        `;
        break;
      case 'symbols_count':
        rawRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT 'symbols' AS table_name, COUNT(*)::int AS row_count FROM "symbols"
          UNION ALL SELECT 'daily_prices', COUNT(*)::int FROM "daily_prices"
          UNION ALL SELECT 'floorsheet_contracts', COUNT(*)::int FROM "floorsheet_contracts"
          UNION ALL SELECT 'daily_valuation_snapshots', COUNT(*)::int FROM "daily_valuation_snapshots"
          UNION ALL SELECT 'mutual_fund_monthly_holdings', COUNT(*)::int FROM "mutual_fund_monthly_holdings"
          UNION ALL SELECT 'margin_trade_snapshots', COUNT(*)::int FROM "margin_trade_snapshots"
        `;
        break;
      case 'latest_prices':
        rawRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT trading_date, symbol, close, volume::text AS volume, ROUND(turnover::numeric, 2)::text AS turnover
          FROM "daily_prices"
          ORDER BY trading_date DESC, turnover DESC
          LIMIT 5
        `;
        break;
      case 'migrations':
        rawRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT migration_name, finished_at::text AS finished_at, applied_steps_count
          FROM "_prisma_migrations"
          ORDER BY finished_at DESC NULLS FIRST
          LIMIT 10
        `;
        break;
      case 'auto_lab':
        rawRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
          SELECT entry_date, plan_id, symbol, status, entry_price, net_return_pct
          FROM "strategy_auto_trades"
          ORDER BY entry_date DESC, id DESC
          LIMIT 5
        `;
        break;
    }

    const latencyMs = Date.now() - started;
    const columns = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];
    const rows = rawRows.map((row) => {
      const normalized: Record<string, string | number | boolean | null> = {};
      for (const col of columns) {
        normalized[col] = normalizeCellValue(row[col]);
      }
      return normalized;
    });

    return {
      ok: true,
      testId,
      label,
      executedAt,
      latencyMs,
      rowCount: rows.length,
      columns,
      rows,
    };
  } catch (err) {
    return {
      ok: false,
      testId,
      label,
      executedAt,
      latencyMs: Date.now() - started,
      rowCount: 0,
      columns: [],
      rows: [],
      error: sanitizeDbError(err),
    };
  }
}
