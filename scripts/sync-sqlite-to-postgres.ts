import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { resolveDataDirForProjectRoot } from '../server/db/sqliteAdapter.ts';
import {
  closePostgresConnections,
  getPgPool,
  getPostgresUrl,
  isPostgresConfigured,
  pingPostgres,
} from '../server/db/postgresClient.ts';
import {
  runSqliteToPostgresSync,
  verifyPostgresParity,
} from '../server/db/postgresSyncService.ts';

function parseArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(`--${flag}`);
}

async function main() {
  if (!isPostgresConfigured()) {
    console.error('[sync-sqlite-to-postgres] DATABASE_URL is not configured. Skipping PostgreSQL sync.');
    process.exit(hasFlag('require-db') ? 1 : 0);
  }

  const dataDir = parseArg('data-dir') || resolveDataDirForProjectRoot(process.cwd());
  const mode: 'incremental' | 'full' | 'resume' = hasFlag('full')
    ? 'full'
    : hasFlag('resume')
      ? 'resume'
      : 'incremental';
  const verifyOnly = hasFlag('verify-only');
  const deploySchema = hasFlag('deploy-schema');
  const tablesArg = parseArg('tables');
  const tables = tablesArg
    ? tablesArg.split(',').map((t) => t.trim()).filter(Boolean)
    : undefined;
  const batchSize = Number(parseArg('batch-size') || 250);

  if (deploySchema) {
    const directUrl = getPostgresUrl();
    console.log('[sync-sqlite-to-postgres] Running `npx prisma migrate deploy`...');
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: process.cwd(),
      stdio: 'inherit',
      env: { ...process.env, ...(directUrl ? { DATABASE_URL: directUrl } : {}) },
    });
  }

  const health = await pingPostgres();
  if (!health.ok) {
    console.error(`[sync-sqlite-to-postgres] PostgreSQL ping failed: ${health.error}`);
    process.exit(1);
  }

  const sqliteDb = getAppDb(dataDir);
  const pool = getPgPool();

  if (verifyOnly) {
    const verification = await verifyPostgresParity(sqliteDb, pool);
    console.log(JSON.stringify(verification, null, 2));
    process.exit(verification.ok ? 0 : 1);
  }

  const result = await runSqliteToPostgresSync({
    sqliteDb,
    pg: pool,
    mode,
    tables,
    batchSize,
    verifyAfterSync: !hasFlag('no-verify'),
  });

  console.log(
    JSON.stringify(
      {
        runId: result.runId,
        mode: result.mode,
        status: result.status,
        tablesTotal: result.tablesTotal,
        tablesCompleted: result.tablesCompleted,
        rowsValidated: result.rowsValidated,
        rowsUpserted: result.rowsUpserted,
        rowsSkipped: result.rowsSkipped,
        verificationPassed: result.verificationPassed,
        mismatchCount: result.mismatches.length,
        mismatches: result.mismatches,
        errorMessage: result.errorMessage,
      },
      null,
      2
    )
  );

  if (!result.verificationPassed) {
    process.exit(1);
  }
}

main()
  .catch((err) => {
    console.error('[sync-sqlite-to-postgres] Fatal error:', err instanceof Error ? err.stack || err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    closeAllAppDbs();
    await closePostgresConnections();
  });
