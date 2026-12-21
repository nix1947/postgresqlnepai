import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import {
  closePostgresConnections,
  getPgPool,
  isPostgresConfigured,
  pingPostgres,
} from '../server/db/postgresClient.ts';
import { resolveDataDirForProjectRoot } from '../server/db/sqliteAdapter.ts';

interface CleanupCandidate {
  category: string;
  filePath: string;
  relPath: string;
  sizeBytes: number;
  verified: boolean;
  reason: string;
}

interface CategoryStats {
  filesScanned: number;
  filesVerified: number;
  filesDeleted: number;
  filesSkipped: number;
  bytesReclaimed: number;
  bytesSkipped: number;
}

interface DbSnapshotSets {
  engine: 'postgres' | 'sqlite';
  dailyPriceDates: Set<string>;
  todayPriceDates: Set<string>;
  floorsheetDates: Set<string>;
  floorsheetSummaryDates: Set<string>;
  financialSymbols: Set<string>;
  fundamentalLedgerSymbols: Set<string>;
  knowledgeArchiveCount: number;
  knowledgeSymbols: Set<string>;
  corporateActionCount: number;
  regulatoryNoticeCount: number;
  marginCount: number;
  intradayCount: number;
  phase2MemoryCount: number;
  floorsheetAlertsCount: number;
  valuationCount: number;
  regulatoryArchiveDocCount: number;
}

function parseArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(`--${flag}`);
}

function extractDate(filename: string): string | null {
  const m = filename.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function isOlderThanCutoff(dateStr: string | null, keepDays: number): boolean {
  if (keepDays <= 0 || !dateStr) return true;
  const targetMs = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(targetMs)) return false;
  const cutoffMs = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  return targetMs < cutoffMs;
}

function listFilesRecursive(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        results.push(full);
      }
    }
  }
  return results.sort();
}

function removeEmptyDirs(rootDir: string, preserveRoot = true): number {
  if (!fs.existsSync(rootDir)) return 0;
  let removed = 0;
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
    }
    if (preserveRoot && path.resolve(dir) === path.resolve(rootDir)) return;
    try {
      if (fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
        removed++;
      }
    } catch {
      // ignore non-empty / race
    }
  };
  walk(rootDir);
  return removed;
}

function safeFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

async function querySetPg(
  pg: ReturnType<typeof getPgPool>,
  sql: string,
  col: string
): Promise<Set<string>> {
  try {
    const res = await pg.query<Record<string, unknown>>(sql);
    const set = new Set<string>();
    for (const row of res.rows) {
      const v = row[col];
      if (v !== null && v !== undefined) set.add(String(v).trim());
    }
    return set;
  } catch {
    return new Set<string>();
  }
}

async function queryCountPg(pg: ReturnType<typeof getPgPool>, tableName: string): Promise<number> {
  try {
    const res = await pg.query<{ cnt: string | number }>(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
    return Number(res.rows[0]?.cnt ?? 0);
  } catch {
    return 0;
  }
}

async function loadDbSnapshotFromPostgres(): Promise<DbSnapshotSets> {
  const pg = getPgPool();
  const [
    dailyPriceDates,
    todayPriceDates,
    floorsheetDates,
    floorsheetSummaryDates,
    financialSymbols,
    fundamentalLedgerSymbols,
    knowledgeSymbols,
    knowledgeArchiveCount,
    knowledgeMiscCount,
    companyIntelCount,
    corporateActionCount,
    regulatoryNoticeCount,
    marginSnapshotCount,
    marginEligibleCount,
    intradayKvCount,
    intradayTickCount,
    phase2MemoryCount,
    floorsheetAlertsCount,
    valuationCount,
    regulatoryArchiveDocCount,
  ] = await Promise.all([
    querySetPg(pg, 'SELECT DISTINCT trading_date FROM "daily_prices"', 'trading_date'),
    querySetPg(pg, 'SELECT DISTINCT trading_date FROM "today_price_snapshots"', 'trading_date'),
    querySetPg(pg, 'SELECT DISTINCT trading_date FROM "floorsheet_sessions"', 'trading_date'),
    querySetPg(pg, 'SELECT DISTINCT trading_date FROM "floorsheet_stock_summaries"', 'trading_date'),
    querySetPg(pg, 'SELECT DISTINCT UPPER(symbol) AS sym FROM "financial_snapshots"', 'sym'),
    querySetPg(pg, 'SELECT DISTINCT UPPER(symbol) AS sym FROM "fundamental_ledgers"', 'sym'),
    querySetPg(pg, 'SELECT DISTINCT UPPER(symbol) AS sym FROM "company_intel_snapshots"', 'sym'),
    queryCountPg(pg, 'knowledge_archive_manifest'),
    queryCountPg(pg, 'knowledge_archive_misc'),
    queryCountPg(pg, 'company_intel_snapshots'),
    queryCountPg(pg, 'corporate_actions'),
    queryCountPg(pg, 'regulatory_notices'),
    queryCountPg(pg, 'margin_trade_snapshots'),
    queryCountPg(pg, 'margin_eligible_securities'),
    queryCountPg(pg, 'intraday_kv_state'),
    queryCountPg(pg, 'intraday_ticks'),
    queryCountPg(pg, 'phase2_market_memory'),
    queryCountPg(pg, 'floorsheet_alerts'),
    queryCountPg(pg, 'valuation_history'),
    queryCountPg(pg, 'regulatory_archive_docs'),
  ]);

  return {
    engine: 'postgres',
    dailyPriceDates,
    todayPriceDates,
    floorsheetDates,
    floorsheetSummaryDates,
    financialSymbols,
    fundamentalLedgerSymbols,
    knowledgeArchiveCount: knowledgeArchiveCount + knowledgeMiscCount + companyIntelCount,
    knowledgeSymbols,
    corporateActionCount,
    regulatoryNoticeCount,
    marginCount: marginSnapshotCount + marginEligibleCount,
    intradayCount: intradayKvCount + intradayTickCount,
    phase2MemoryCount,
    floorsheetAlertsCount,
    valuationCount,
    regulatoryArchiveDocCount,
  };
}

function querySetSqlite(db: ReturnType<typeof getAppDb>, sql: string, col: string): Set<string> {
  try {
    const rows = db.query<Record<string, unknown>>(sql);
    const set = new Set<string>();
    for (const r of rows) {
      const v = r[col];
      if (v !== null && v !== undefined) set.add(String(v).trim());
    }
    return set;
  } catch {
    return new Set<string>();
  }
}

function queryCountSqlite(db: ReturnType<typeof getAppDb>, tableName: string): number {
  try {
    const row = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

function loadDbSnapshotFromSqlite(dataDir: string): DbSnapshotSets {
  const db = getAppDb(dataDir);
  return {
    engine: 'sqlite',
    dailyPriceDates: querySetSqlite(db, 'SELECT DISTINCT trading_date FROM daily_prices', 'trading_date'),
    todayPriceDates: querySetSqlite(db, 'SELECT DISTINCT trading_date FROM today_price_snapshots', 'trading_date'),
    floorsheetDates: querySetSqlite(db, 'SELECT DISTINCT trading_date FROM floorsheet_sessions', 'trading_date'),
    floorsheetSummaryDates: querySetSqlite(
      db,
      'SELECT DISTINCT trading_date FROM floorsheet_stock_summaries',
      'trading_date'
    ),
    financialSymbols: querySetSqlite(db, 'SELECT DISTINCT UPPER(symbol) AS sym FROM financial_snapshots', 'sym'),
    fundamentalLedgerSymbols: querySetSqlite(
      db,
      'SELECT DISTINCT UPPER(symbol) AS sym FROM fundamental_ledgers',
      'sym'
    ),
    knowledgeArchiveCount:
      queryCountSqlite(db, 'knowledge_archive_manifest') +
      queryCountSqlite(db, 'knowledge_archive_misc') +
      queryCountSqlite(db, 'company_intel_snapshots'),
    knowledgeSymbols: querySetSqlite(
      db,
      'SELECT DISTINCT UPPER(symbol) AS sym FROM company_intel_snapshots',
      'sym'
    ),
    corporateActionCount: queryCountSqlite(db, 'corporate_actions'),
    regulatoryNoticeCount: queryCountSqlite(db, 'regulatory_notices'),
    marginCount:
      queryCountSqlite(db, 'margin_trade_snapshots') + queryCountSqlite(db, 'margin_eligible_securities'),
    intradayCount: queryCountSqlite(db, 'intraday_kv_state') + queryCountSqlite(db, 'intraday_ticks'),
    phase2MemoryCount: queryCountSqlite(db, 'phase2_market_memory'),
    floorsheetAlertsCount: queryCountSqlite(db, 'floorsheet_alerts'),
    valuationCount: queryCountSqlite(db, 'valuation_history'),
    regulatoryArchiveDocCount: queryCountSqlite(db, 'regulatory_archive_docs'),
  };
}

function collectCandidates(params: {
  projectRoot: string;
  dataDir: string;
  db: DbSnapshotSets;
  keepDays: number;
  rawOnly: boolean;
  includeBundle: boolean;
}): CleanupCandidate[] {
  const { projectRoot, dataDir, db, keepDays, rawOnly, includeBundle } = params;
  const candidates: CleanupCandidate[] = [];

  const push = (category: string, filePath: string, verified: boolean, reason: string) => {
    candidates.push({
      category,
      filePath,
      relPath: path.relative(projectRoot, filePath).replace(/\\/g, '/'),
      sizeBytes: safeFileSize(filePath),
      verified,
      reason,
    });
  };

  // 1. Floor sheet raw uncompressed JSON dumps (~14 MB/day)
  const fsRawDir = path.join(dataDir, 'floorsheet', 'raw');
  for (const filePath of listFilesRecursive(fsRawDir)) {
    const base = path.basename(filePath);
    const dt = extractDate(base);
    if (!isOlderThanCutoff(dt, keepDays)) continue;
    const inDb = dt ? db.floorsheetDates.has(dt) : db.floorsheetDates.size > 0;
    push(
      'floorsheet_raw',
      filePath,
      inDb,
      inDb ? `Verified floorsheet_sessions in ${db.engine} for ${dt ?? 'session'}` : `Missing floorsheet_sessions for ${dt}`
    );
  }

  if (rawOnly) return candidates;

  // 2. Daily EOD CSVs (data/YYYY-MM-DD.csv)
  if (fs.existsSync(dataDir)) {
    for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^\d{4}-\d{2}-\d{2}\.csv$/.test(entry.name)) continue;
      const dt = entry.name.slice(0, 10);
      if (!isOlderThanCutoff(dt, keepDays)) continue;
      const filePath = path.join(dataDir, entry.name);
      const inDb = db.dailyPriceDates.has(dt);
      push(
        'eod_csv',
        filePath,
        inDb,
        inDb ? `Verified daily_prices in ${db.engine} for ${dt}` : `Missing daily_prices rows for ${dt}`
      );
    }
  }

  // 3. Today Price gzip snapshots (data/today-price/YYYY-MM-DD.json.gz)
  for (const filePath of listFilesRecursive(path.join(dataDir, 'today-price'))) {
    const dt = extractDate(path.basename(filePath));
    if (!isOlderThanCutoff(dt, keepDays)) continue;
    const inDb = dt ? db.todayPriceDates.has(dt) : false;
    push(
      'today_price_snapshots',
      filePath,
      inDb,
      inDb
        ? `Verified today_price_snapshots in ${db.engine} for ${dt}`
        : `Missing today_price_snapshots for ${dt}`
    );
  }

  // 4. Floor sheet compressed session archives & mirror JSONs
  const fsDir = path.join(dataDir, 'floorsheet');
  if (fs.existsSync(fsDir)) {
    for (const entry of fs.readdirSync(fsDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const filePath = path.join(fsDir, entry.name);
      if (/^\d{4}-\d{2}-\d{2}\.json(\.gz)?$/.test(entry.name)) {
        const dt = entry.name.slice(0, 10);
        if (!isOlderThanCutoff(dt, keepDays)) continue;
        const inDb = db.floorsheetDates.has(dt);
        push(
          'floorsheet_archives',
          filePath,
          inDb,
          inDb ? `Verified floorsheet_sessions in ${db.engine} for ${dt}` : `Missing floorsheet_sessions for ${dt}`
        );
      } else if (entry.name === '_index.json') {
        const ok = db.floorsheetDates.size > 0;
        push('floorsheet_mirrors', filePath, ok, ok ? 'Index derived from floorsheet_sessions' : 'No sessions in DB');
      } else if (entry.name === 'market-memory.json') {
        const ok = db.phase2MemoryCount > 0;
        push('floorsheet_mirrors', filePath, ok, ok ? 'Verified phase2_market_memory in DB' : 'phase2_market_memory empty');
      } else if (entry.name === 'phase2-alerts.json') {
        const ok = db.floorsheetAlertsCount > 0;
        push('floorsheet_mirrors', filePath, ok, ok ? 'Verified floorsheet_alerts in DB' : 'floorsheet_alerts empty');
      }
    }
  }

  // 5. Financial / Quarterly reports & vault ledgers
  const finDir = path.join(dataDir, 'financial');
  for (const filePath of listFilesRecursive(finDir)) {
    const relFromFin = path.relative(finDir, filePath).replace(/\\/g, '/');
    const base = path.basename(filePath);
    if (relFromFin.startsWith('vault/ledgers/') && base.endsWith('.json')) {
      const sym = base.replace(/\.json$/i, '').toUpperCase();
      const inDb = db.fundamentalLedgerSymbols.has(sym);
      push(
        'financial_vault_ledgers',
        filePath,
        inDb,
        inDb ? `Verified fundamental_ledgers for ${sym}` : `Missing fundamental_ledgers for ${sym}`
      );
    } else if (relFromFin === 'vault/corporate-actions-kb.csv') {
      const ok = db.corporateActionCount > 0;
      push(
        'financial_vault_kb',
        filePath,
        ok,
        ok ? `Verified ${db.corporateActionCount} corporate_actions rows` : 'corporate_actions empty'
      );
    } else if (relFromFin === 'vault/regulatory-kb.json') {
      const ok = db.regulatoryNoticeCount > 0;
      push(
        'financial_vault_kb',
        filePath,
        ok,
        ok ? `Verified ${db.regulatoryNoticeCount} regulatory_notices rows` : 'regulatory_notices empty'
      );
    } else if (relFromFin.startsWith('vault/')) {
      const ok = db.fundamentalLedgerSymbols.size > 0;
      push(
        'financial_vault_kb',
        filePath,
        ok,
        ok ? 'Vault state mirrored in DB fundamental/monitor tables' : 'fundamental_ledgers empty'
      );
    } else if (!relFromFin.includes('/') && /\.(csv|json)$/i.test(base)) {
      const sym = base.replace(/\.(csv|json)$/i, '').toUpperCase();
      const inDb = db.financialSymbols.has(sym);
      push(
        'quarterly_financials',
        filePath,
        inDb,
        inDb ? `Verified financial_snapshots for ${sym}` : `Missing financial_snapshots for ${sym}`
      );
    }
  }

  // 6. Knowledge Base raw archives (NepseAlpha + ShareSansar HTML/JSON/TXT dumps)
  const kbDir = path.join(dataDir, 'knowledge-archive');
  for (const filePath of listFilesRecursive(kbDir)) {
    const relFromKb = path.relative(kbDir, filePath).replace(/\\/g, '/');
    const parts = relFromKb.split('/');
    const maybeSym = parts.length >= 2 && /^[A-Z0-9]{2,12}$/i.test(parts[1]) ? parts[1].toUpperCase() : null;
    const ok =
      db.knowledgeArchiveCount > 0 &&
      (!maybeSym || db.knowledgeSymbols.size === 0 || db.knowledgeSymbols.has(maybeSym));
    push(
      'knowledge_archive',
      filePath,
      ok,
      ok
        ? `Verified knowledge archive rows in ${db.engine} (${db.knowledgeArchiveCount} total)`
        : `Missing DB archive row for ${maybeSym ?? relFromKb}`
    );
  }

  // 7. Margin trade CSV dumps
  for (const filePath of listFilesRecursive(path.join(dataDir, 'margin-trades'))) {
    const ok = db.marginCount > 0;
    push(
      'margin_trades',
      filePath,
      ok,
      ok ? `Verified ${db.marginCount} margin rows in ${db.engine}` : 'Margin tables empty in DB'
    );
  }

  // 8. Live intraday JSON / JSONL mirrors
  for (const filePath of listFilesRecursive(path.join(dataDir, 'live-intraday'))) {
    const ok = db.intradayCount > 0;
    push(
      'live_intraday',
      filePath,
      ok,
      ok ? `Verified ${db.intradayCount} intraday rows in ${db.engine}` : 'Intraday tables empty in DB'
    );
  }

  // 9. Root staging directories (financial/staging, financial/archive, regulatory-archive)
  for (const extraDir of [
    path.join(projectRoot, 'financial', 'staging'),
    path.join(projectRoot, 'financial', 'archive'),
  ]) {
    for (const filePath of listFilesRecursive(extraDir)) {
      const ok = db.valuationCount > 0 || db.knowledgeArchiveCount > 0;
      push(
        'financial_staging',
        filePath,
        ok,
        ok ? 'Staging files verified after DB distillation sync' : 'No valuation/KB rows in DB yet'
      );
    }
  }
  for (const filePath of listFilesRecursive(path.join(projectRoot, 'regulatory-archive'))) {
    const ok = db.regulatoryArchiveDocCount > 0 || db.regulatoryNoticeCount > 0;
    push(
      'regulatory_archive',
      filePath,
      ok,
      ok ? 'Regulatory docs verified in DB' : 'Regulatory tables empty in DB'
    );
  }

  // 10. Optional SQLite compressed bundle (only after verified Postgres sync)
  if (includeBundle) {
    for (const name of ['nepse.sqlite.gz', 'nepse.sqlite.gz.sha256']) {
      const filePath = path.join(dataDir, name);
      if (fs.existsSync(filePath)) {
        const ok = db.engine === 'postgres' && db.dailyPriceDates.size > 0;
        push(
          'sqlite_bundle',
          filePath,
          ok,
          ok
            ? 'Verified PostgreSQL has daily_prices before removing local bundle'
            : 'Bundle removal requires verified PostgreSQL sync'
        );
      }
    }
  }

  return candidates;
}

function pruneOldSqliteFloorsheetContracts(
  dataDir: string,
  keepDays: number,
  apply: boolean
): { eligibleDates: string[]; rowsToPrune: number; rowsPruned: number; skippedNoSummary: string[] } {
  const db = getAppDb(dataDir);
  const cutoffDate = new Date(Date.now() - keepDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const contractDates = db.query<{ trading_date: string; cnt: number }>(
    `SELECT trading_date, COUNT(*) AS cnt FROM floorsheet_contracts WHERE trading_date < ? GROUP BY trading_date ORDER BY trading_date ASC`,
    [cutoffDate]
  );
  const summaryDates = new Set(
    db
      .query<{ trading_date: string }>(`SELECT DISTINCT trading_date FROM floorsheet_stock_summaries`)
      .map((r) => r.trading_date)
  );

  const eligibleDates: string[] = [];
  const skippedNoSummary: string[] = [];
  let rowsToPrune = 0;
  for (const row of contractDates) {
    if (summaryDates.has(row.trading_date)) {
      eligibleDates.push(row.trading_date);
      rowsToPrune += Number(row.cnt || 0);
    } else {
      skippedNoSummary.push(row.trading_date);
    }
  }

  let rowsPruned = 0;
  if (apply && eligibleDates.length > 0) {
    for (const dt of eligibleDates) {
      const del = db.run(`DELETE FROM floorsheet_contracts WHERE trading_date = ?`, [dt]);
      rowsPruned += Number(del.changes || 0);
    }
  }
  return { eligibleDates, rowsToPrune, rowsPruned, skippedNoSummary };
}

function getSqliteTotalBytes(dataDir: string): number {
  return (
    safeFileSize(path.join(dataDir, 'nepse.sqlite')) +
    safeFileSize(path.join(dataDir, 'nepse.sqlite-wal')) +
    safeFileSize(path.join(dataDir, 'nepse.sqlite-shm'))
  );
}

async function main() {
  const projectRoot = process.cwd();
  const dataDir = parseArg('data-dir')
    ? path.resolve(parseArg('data-dir')!)
    : resolveDataDirForProjectRoot(projectRoot);
  const apply = hasFlag('apply');
  const dryRun = !apply || hasFlag('dry-run');
  const verifyPg = hasFlag('verify-pg') || isPostgresConfigured();
  const allowSqliteOnly = hasFlag('allow-sqlite-only');
  const rawOnly = hasFlag('raw-only');
  const includeBundle = hasFlag('include-bundle');
  const keepDays = Math.max(0, Number(parseArg('keep-days') || 0));
  const pruneContractsDaysArg = parseArg('prune-sqlite-contracts-days');
  const pruneContractsDays =
    pruneContractsDaysArg !== undefined ? Math.max(1, Number(pruneContractsDaysArg) || 30) : null;
  const doVacuum = hasFlag('vacuum') || (apply && pruneContractsDays !== null);

  if (apply && !verifyPg && !allowSqliteOnly) {
    console.error(
      '[cleanup-synced-data] SAFETY STOP: DATABASE_URL is not configured. Configure PostgreSQL and pass --verify-pg, or pass --allow-sqlite-only to clean flat files already stored in local SQLite.'
    );
    process.exit(1);
  }

  let dbSnapshot: DbSnapshotSets;
  if (verifyPg) {
    const ping = await pingPostgres();
    if (!ping.ok) {
      console.error(`[cleanup-synced-data] PostgreSQL verification failed: ${ping.error}`);
      process.exit(1);
    }
    dbSnapshot = await loadDbSnapshotFromPostgres();
  } else {
    dbSnapshot = loadDbSnapshotFromSqlite(dataDir);
  }

  const candidates = collectCandidates({
    projectRoot,
    dataDir,
    db: dbSnapshot,
    keepDays,
    rawOnly,
    includeBundle,
  });

  const byCategory: Record<string, CategoryStats> = {};
  const unverifiedSamples: Array<{ relPath: string; reason: string }> = [];
  let totalReclaimed = 0;
  let totalDeleted = 0;
  let totalSkipped = 0;

  for (const c of candidates) {
    if (!byCategory[c.category]) {
      byCategory[c.category] = {
        filesScanned: 0,
        filesVerified: 0,
        filesDeleted: 0,
        filesSkipped: 0,
        bytesReclaimed: 0,
        bytesSkipped: 0,
      };
    }
    const stat = byCategory[c.category];
    stat.filesScanned++;
    if (c.verified) {
      stat.filesVerified++;
      if (!dryRun) {
        try {
          fs.unlinkSync(c.filePath);
          stat.filesDeleted++;
          stat.bytesReclaimed += c.sizeBytes;
          totalDeleted++;
          totalReclaimed += c.sizeBytes;
        } catch (err) {
          stat.filesSkipped++;
          stat.bytesSkipped += c.sizeBytes;
          totalSkipped++;
          if (unverifiedSamples.length < 20) {
            unverifiedSamples.push({
              relPath: c.relPath,
              reason: err instanceof Error ? err.message : String(err),
            });
          }
        }
      } else {
        stat.bytesReclaimed += c.sizeBytes;
        totalReclaimed += c.sizeBytes;
      }
    } else {
      stat.filesSkipped++;
      stat.bytesSkipped += c.sizeBytes;
      totalSkipped++;
      if (unverifiedSamples.length < 20) {
        unverifiedSamples.push({ relPath: c.relPath, reason: c.reason });
      }
    }
  }

  let emptyDirsRemoved = 0;
  if (!dryRun) {
    for (const dir of [
      path.join(dataDir, 'floorsheet', 'raw'),
      path.join(dataDir, 'floorsheet'),
      path.join(dataDir, 'today-price'),
      path.join(dataDir, 'financial'),
      path.join(dataDir, 'knowledge-archive'),
      path.join(dataDir, 'margin-trades'),
      path.join(dataDir, 'live-intraday'),
      path.join(projectRoot, 'financial', 'staging'),
      path.join(projectRoot, 'financial', 'archive'),
      path.join(projectRoot, 'regulatory-archive'),
    ]) {
      emptyDirsRemoved += removeEmptyDirs(dir, path.resolve(dir).startsWith(path.resolve(dataDir)));
    }
  }

  const sqliteBytesBefore = getSqliteTotalBytes(dataDir);
  let contractPruneSummary: ReturnType<typeof pruneOldSqliteFloorsheetContracts> | null = null;
  if (pruneContractsDays !== null) {
    contractPruneSummary = pruneOldSqliteFloorsheetContracts(dataDir, pruneContractsDays, !dryRun);
  }

  if (!dryRun && doVacuum && fs.existsSync(path.join(dataDir, 'nepse.sqlite'))) {
    const db = getAppDb(dataDir);
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;');
    } catch (vacErr) {
      console.warn('[cleanup-synced-data] VACUUM warning:', vacErr instanceof Error ? vacErr.message : vacErr);
    }
  }
  const sqliteBytesAfter = getSqliteTotalBytes(dataDir);

  const report = {
    mode: dryRun ? 'dry-run' : 'apply',
    verificationEngine: dbSnapshot.engine,
    keepDays,
    rawOnly,
    includeBundle,
    filesScanned: candidates.length,
    filesVerified: candidates.filter((c) => c.verified).length,
    filesDeleted: dryRun ? 0 : totalDeleted,
    filesWouldDelete: dryRun ? candidates.filter((c) => c.verified).length : undefined,
    filesSkipped: totalSkipped,
    mbReclaimed: Number((totalReclaimed / 1024 / 1024).toFixed(2)),
    emptyDirsRemoved,
    sqliteSizeMbBefore: Number((sqliteBytesBefore / 1024 / 1024).toFixed(2)),
    sqliteSizeMbAfter: Number((sqliteBytesAfter / 1024 / 1024).toFixed(2)),
    contractPruneSummary,
    byCategory: Object.fromEntries(
      Object.entries(byCategory).map(([k, v]) => [
        k,
        {
          ...v,
          mbReclaimed: Number((v.bytesReclaimed / 1024 / 1024).toFixed(2)),
        },
      ])
    ),
    unverifiedSamples,
  };

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error('[cleanup-synced-data] Fatal error:', err instanceof Error ? err.stack || err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    closeAllAppDbs();
    await closePostgresConnections();
  });
