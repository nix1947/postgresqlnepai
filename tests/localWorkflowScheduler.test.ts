import assert from 'node:assert/strict';
import test from 'node:test';
import { trimOutput } from '../server/localWorkflowScheduler.ts';
import { normalizePgDumpUrl } from '../scripts/backup-postgres-to-branch.ts';
import { getSyncTableSpec, runSqliteToPostgresSync } from '../server/db/postgresSyncService.ts';
import type { SqliteDatabase } from '../server/db/sqliteAdapter.ts';

test('trimOutput extracts errorMessage and mismatches from PG sync JSON instead of } | (node:...)', () => {
  const raw = [
    JSON.stringify(
      {
        runId: 'pgsync-1760000000-abc123',
        mode: 'incremental',
        status: 'partial_failed',
        tablesTotal: 9,
        tablesCompleted: 8,
        verificationPassed: false,
        mismatchCount: 1,
        mismatches: [
          {
            tableName: 'financial_snapshots',
            sqliteCount: 320,
            postgresCount: 315,
            sampleMismatch: 'column "roe_ttm" does not exist',
          },
        ],
        errorMessage: 'financial_snapshots: column "roe_ttm" does not exist',
      },
      null,
      2
    ),
    '(node:12345) ExperimentalWarning: SQLite is an experimental feature and might change at any time',
    '(Use `node --trace-warnings ...` to show where the warning was created)',
  ].join('\n');

  const out = trimOutput(raw);
  assert.ok(!out.includes('ExperimentalWarning'), `should strip warning: ${out}`);
  assert.ok(!out.startsWith('}'), `should not start with closing brace: ${out}`);
  assert.ok(out.includes('financial_snapshots'), `should include table name: ${out}`);
  assert.ok(out.includes('pg=315<sq=320'), `should include counts: ${out}`);
  assert.ok(out.includes('column "roe_ttm" does not exist'), `should include errorMessage: ${out}`);
});

test('trimOutput extracts real Fatal error line instead of at async main stack frame', () => {
  const raw = [
    '[kb-crawl] Starting Regulatory KB crawl. Agencies=ALL',
    '[kb-crawl] Fatal error: Error: Request timed out fetching SEBON portal',
    '    at fetchHtml (/app/server/fundamental/regulatoryKnowledgeBase.ts:412:11)',
    '    at async main (/app/scripts/harvest-knowledge-base.ts:107:22)',
    '(node:42) ExperimentalWarning: SQLite is an experimental feature and might change at any time',
    '(Use `node --trace-warnings ...` to show where the warning was created)',
  ].join('\n');

  const out = trimOutput(raw);
  assert.ok(out.includes('Fatal error:'), `should include fatal error: ${out}`);
  assert.ok(out.includes('Request timed out fetching SEBON portal'), `should include root cause: ${out}`);
  assert.ok(!out.includes('at async main'), `should omit stack frame: ${out}`);
});

test('trimOutput extracts JSON error field from backup script failure', () => {
  const raw =
    '{"ok":false,"error":"pg_dump exited with code 1: invalid URI query parameter: \\"schema\\""}\n' +
    '(node:99) ExperimentalWarning: SQLite is an experimental feature and might change at any time';
  const out = trimOutput(raw);
  assert.ok(out.includes('pg_dump exited with code 1'), `unexpected output: ${out}`);
  assert.ok(!out.includes('ExperimentalWarning'), `should strip warning: ${out}`);
});

test('trimOutput caps length cleanly with ellipsis', () => {
  const raw = `Error: ${'x'.repeat(800)}`;
  const out = trimOutput(raw, 120);
  assert.equal(out.length, 120);
  assert.ok(out.endsWith('…'));
});

test('trimOutput summarizes multiple mismatches cleanly', () => {
  const raw = JSON.stringify(
    {
      verificationPassed: false,
      mismatches: [
        { tableName: 't1', sqliteCount: 10, postgresCount: 8 },
        { tableName: 't2', sqliteCount: 20, postgresCount: 18 },
        { tableName: 't3', sqliteCount: 30, postgresCount: 29 },
        { tableName: 't4', sqliteCount: 40, postgresCount: 35 },
      ],
      errorMessage: null,
    },
    null,
    2
  );
  const out = trimOutput(raw);
  assert.ok(out.includes('mismatches(4):'), out);
  assert.ok(out.includes('t1: pg=8<sq=10'), out);
  assert.ok(out.includes('+1 more'), out);
});

test('normalizePgDumpUrl strips Prisma-only params while preserving sslmode', () => {
  const cleaned = normalizePgDumpUrl(
    'postgresql://nepse:secret@postgres:5432/nepse_db?schema=public&connection_limit=5&pool_timeout=10&pgbouncer=true&sslmode=require'
  );
  const parsed = new URL(cleaned);
  assert.equal(parsed.searchParams.get('schema'), null);
  assert.equal(parsed.searchParams.get('connection_limit'), null);
  assert.equal(parsed.searchParams.get('pool_timeout'), null);
  assert.equal(parsed.searchParams.get('pgbouncer'), null);
  assert.equal(parsed.searchParams.get('sslmode'), 'require');
  assert.equal(parsed.hostname, 'postgres');
  assert.equal(parsed.pathname, '/nepse_db');
});

test('runSqliteToPostgresSync self-heals when incremental cursor misses older SQLite rows', async () => {
  const sqliteRows = [
    { symbol: 'NABIL', name: 'Nabil Bank', sector: 'Commercial Banks', is_equity: 1, updated_at: '2026-12-20T00:00:00.000Z' },
    { symbol: 'NTC', name: 'Nepal Telecom', sector: 'Others', is_equity: 1, updated_at: '2026-12-23T00:00:00.000Z' },
  ];
  const pgRows = new Map<string, Record<string, unknown>>([
    ['NTC', { ...sqliteRows[1] }],
  ]);

  const fakeSqlite = {
    isReadOnly: () => false,
    exec: () => {},
    run: () => ({ changes: 1, lastInsertRowid: 1 }),
    get: <T>(sql: string) => {
      if (sql.includes('COUNT(*)')) return { cnt: sqliteRows.length } as T;
      if (sql.includes('db_sync_watermarks')) {
        return {
          table_name: 'symbols',
          last_cursor: '2026-12-22T00:00:00.000Z',
          postgres_row_count: 1,
          status: 'synced',
        } as T;
      }
      return undefined;
    },
    query: <T>(sql: string, params: unknown[] = []) => {
      if (sql.includes('WHERE "updated_at" >=')) {
        const cursor = String(params[0]);
        return sqliteRows.filter((r) => r.updated_at >= cursor) as T[];
      }
      return sqliteRows as T[];
    },
  } as unknown as SqliteDatabase;

  const queriesRun: string[] = [];
  const fakePg = {
    query: async <T>(sql: string, params: unknown[] = []) => {
      queriesRun.push(sql);
      if (sql.startsWith('SELECT COUNT(*)')) {
        return { rows: [{ cnt: pgRows.size }] as T[], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO "symbols"') && sql.includes('VALUES')) {
        const stride = getSyncTableSpec('symbols')!.columns.length;
        for (let i = 0; i < params.length; i += stride) {
          const sym = String(params[i]);
          pgRows.set(sym, { symbol: sym });
        }
        return { rows: [] as T[], rowCount: params.length / stride };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const result = await runSqliteToPostgresSync({
    sqliteDb: fakeSqlite,
    pg: fakePg,
    mode: 'incremental',
    tables: ['symbols'],
    verifyAfterSync: true,
  });

  assert.equal(result.verificationPassed, true, `expected self-heal parity pass: ${JSON.stringify(result)}`);
  assert.equal(pgRows.size, 2);
  assert.ok(pgRows.has('NABIL'), 'older row missed by incremental cursor should be backfilled');
});
