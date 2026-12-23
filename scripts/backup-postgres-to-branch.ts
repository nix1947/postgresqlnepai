import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFileSync, spawn, spawnSync } from 'child_process';
import {
  closePostgresConnections,
  getPgPool,
  getPostgresUrl,
  isPostgresConfigured,
} from '../server/db/postgresClient.ts';

interface BackupOptions {
  keepDays: number;
  branch: string;
  outDir: string;
  dryRun: boolean;
  noPush: boolean;
  requireDb: boolean;
}

interface BackupManifest {
  generatedAt: string;
  backupDate: string;
  format: 'pg_dump_sql_gz' | 'node_pg_ndjson_gz';
  fileName: string;
  sizeBytes: number;
  sha256: string;
  totalTables: number;
  totalRows: number;
  keepDays: number;
  retainedDates: string[];
  prunedFiles: string[];
  tableCounts: Record<string, number>;
}

const BACKUP_FILE_RE = /^nepse-pg-(\d{4}-\d{2}-\d{2})\.(sql|json)\.gz(\.sha256)?$/;
const BRANCH_NAME_RE = /^[A-Za-z0-9._/-]+$/;

function parseArgs(argv: string[]): BackupOptions {
  let keepDays = 2;
  let branch = process.env.PG_BACKUP_BRANCH?.trim() || 'postgresql';
  let outDir = path.resolve(process.cwd(), 'data', 'backups', 'postgres');
  let dryRun = false;
  let noPush = false;
  let requireDb = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--no-push') {
      noPush = true;
    } else if (arg === '--require-db') {
      requireDb = true;
    } else if (arg.startsWith('--keep-days=')) {
      const n = Number(arg.slice('--keep-days='.length));
      if (Number.isInteger(n) && n >= 1 && n <= 30) {
        keepDays = n;
      } else {
        throw new Error('--keep-days must be an integer between 1 and 30');
      }
    } else if (arg.startsWith('--branch=')) {
      const raw = arg.slice('--branch='.length).trim();
      if (!raw || !BRANCH_NAME_RE.test(raw) || raw.includes('..')) {
        throw new Error(`Invalid backup branch name: ${raw}`);
      }
      branch = raw;
    } else if (arg.startsWith('--out-dir=')) {
      outDir = path.resolve(process.cwd(), arg.slice('--out-dir='.length).trim());
    }
  }

  return { keepDays, branch, outDir, dryRun, noPush, requireDb };
}

function getTodayNepalDate(): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(new Date());
}

function hasPgDump(): boolean {
  const res = spawnSync('pg_dump', ['--version'], { stdio: 'ignore' });
  return res.status === 0;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

async function collectTableCounts(): Promise<{
  tableNames: string[];
  tableCounts: Record<string, number>;
  totalRows: number;
}> {
  const pool = getPgPool();
  const tablesRes = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name ASC`
  );
  const tableNames = tablesRes.rows.map((r) => r.table_name);
  const tableCounts: Record<string, number> = {};
  let totalRows = 0;
  for (const tbl of tableNames) {
    const countRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.${quoteIdent(tbl)}`
    );
    const cnt = Number(countRes.rows[0]?.cnt ?? 0);
    tableCounts[tbl] = cnt;
    totalRows += cnt;
  }
  return { tableNames, tableCounts, totalRows };
}

export function normalizePgDumpUrl(dbUrl: string): string {
  try {
    const parsed = new URL(dbUrl);
    for (const key of ['schema', 'connection_limit', 'pool_timeout', 'pgbouncer', 'statement_cache_size', 'sslaccept']) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return dbUrl;
  }
}

async function dumpWithPgDump(dbUrl: string, targetFile: string): Promise<void> {
  const tmpRaw = `${targetFile}.tmp`;
  const cleanUrl = normalizePgDumpUrl(dbUrl);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      'pg_dump',
      ['--no-owner', '--no-privileges', '--clean', '--if-exists', '--format=plain'],
      {
        env: { ...process.env, PGDATABASE: cleanUrl },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    const gzip = zlib.createGzip({ level: 6 });
    const out = fs.createWriteStream(tmpRaw);
    let stderrBuf = '';
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        fs.rmSync(tmpRaw, { force: true });
      } catch {
        // ignore cleanup error
      }
      reject(err);
    };

    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 2000) stderrBuf += chunk.toString('utf-8');
    });
    child.on('error', (err) => fail(err));
    gzip.on('error', (err) => fail(err));
    out.on('error', (err) => fail(err));

    let exitCode: number | null = null;
    let outFinished = false;
    const maybeDone = () => {
      if (settled || exitCode === null || !outFinished) return;
      if (exitCode !== 0) {
        const sanitized = stderrBuf.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted-db-url]');
        fail(new Error(`pg_dump exited with code ${exitCode}: ${sanitized.slice(0, 300)}`));
        return;
      }
      settled = true;
      resolve();
    };

    child.on('close', (code) => {
      exitCode = code ?? 1;
      maybeDone();
    });
    out.on('finish', () => {
      outFinished = true;
      maybeDone();
    });

    child.stdout.pipe(gzip).pipe(out);
  });
  fs.renameSync(tmpRaw, targetFile);
}

async function dumpWithNodePg(tableNames: string[], targetFile: string): Promise<void> {
  const pool = getPgPool();
  const tmpRaw = `${targetFile}.tmp`;
  const gzip = zlib.createGzip({ level: 9 });
  const out = fs.createWriteStream(tmpRaw);

  await new Promise<void>((resolve, reject) => {
    out.on('error', reject);
    gzip.on('error', reject);
    out.on('finish', resolve);
    gzip.pipe(out);

    void (async () => {
      try {
        const writeLine = async (obj: unknown) => {
          const line = `${JSON.stringify(obj)}\n`;
          if (!gzip.write(line)) {
            await new Promise<void>((r) => gzip.once('drain', r));
          }
        };

        await writeLine({
          type: 'meta',
          format: 'node_pg_ndjson_gz',
          exportedAt: new Date().toISOString(),
          tables: tableNames,
        });

        const pageSize = 1000;
        for (const tbl of tableNames) {
          let offset = 0;
          while (true) {
            const page = await pool.query(
              `SELECT * FROM public.${quoteIdent(tbl)} LIMIT $1 OFFSET $2`,
              [pageSize, offset]
            );
            if (page.rows.length === 0) break;
            for (const row of page.rows) {
              await writeLine({ type: 'row', table: tbl, data: row });
            }
            if (page.rows.length < pageSize) break;
            offset += pageSize;
          }
        }
        gzip.end();
      } catch (err) {
        gzip.destroy(err instanceof Error ? err : new Error(String(err)));
        reject(err);
      }
    })();
  });

  fs.renameSync(tmpRaw, targetFile);
}

function pruneOldBackups(dir: string, keepDays: number): {
  retainedDates: string[];
  prunedFiles: string[];
} {
  if (!fs.existsSync(dir)) {
    return { retainedDates: [], prunedFiles: [] };
  }
  const entries = fs.readdirSync(dir);
  const dateSet = new Set<string>();
  for (const name of entries) {
    const match = BACKUP_FILE_RE.exec(name);
    if (match) dateSet.add(match[1]);
  }
  const sortedDates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));
  const retainedDates = sortedDates.slice(0, keepDays);
  const keepSet = new Set(retainedDates);
  const prunedFiles: string[] = [];

  for (const name of entries) {
    const match = BACKUP_FILE_RE.exec(name);
    if (!match) continue;
    if (!keepSet.has(match[1])) {
      fs.unlinkSync(path.join(dir, name));
      prunedFiles.push(name);
    }
  }

  return { retainedDates, prunedFiles };
}

function runGit(cwd: string, args: string[], envExtra?: Record<string, string>): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    timeout: 60_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...envExtra },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function resolvePushAuthEnv(): {
  authArgs: string[];
  envExtra: Record<string, string>;
  canPush: boolean;
  reason?: string;
} {
  const token = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
  const isGitHubActions = process.env.GITHUB_ACTIONS === 'true';

  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    return {
      authArgs: ['-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}`],
      envExtra: { GIT_TERMINAL_PROMPT: '0' },
      canPush: true,
    };
  }
  if (isGitHubActions) {
    return {
      authArgs: [],
      envExtra: { GIT_TERMINAL_PROMPT: '0' },
      canPush: true,
    };
  }
  return {
    authArgs: [],
    envExtra: { GIT_TERMINAL_PROMPT: '0' },
    canPush: false,
    reason: 'GITHUB_TOKEN is not set (backup kept locally only)',
  };
}

function pushBackupToBranch(
  branch: string,
  keepDays: number,
  backupFilePath: string,
  shaFilePath: string,
  manifest: BackupManifest
): { pushed: boolean; message: string; remotePruned: string[] } {
  const repoRoot = process.cwd();
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    return { pushed: false, message: 'No .git repository detected; backup kept locally.', remotePruned: [] };
  }

  let originUrl = '';
  try {
    originUrl = runGit(repoRoot, ['remote', 'get-url', 'origin']);
  } catch {
    return { pushed: false, message: 'No git origin remote configured; backup kept locally.', remotePruned: [] };
  }
  if (!originUrl) {
    return { pushed: false, message: 'Empty git origin remote; backup kept locally.', remotePruned: [] };
  }

  const auth = resolvePushAuthEnv();
  if (!auth.canPush) {
    return { pushed: false, message: auth.reason || 'Push skipped (missing auth).', remotePruned: [] };
  }

  const tmpWt = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-pg-backup-'));
  let worktreeAdded = false;
  try {
    let remoteHasBranch = false;
    try {
      const ls = runGit(repoRoot, [...auth.authArgs, 'ls-remote', '--heads', 'origin', branch], auth.envExtra);
      remoteHasBranch = Boolean(ls);
    } catch {
      remoteHasBranch = false;
    }

    if (remoteHasBranch) {
      runGit(repoRoot, [...auth.authArgs, 'fetch', '--depth', '2', 'origin', branch], auth.envExtra);
      runGit(repoRoot, ['worktree', 'add', '--detach', tmpWt, 'FETCH_HEAD'], auth.envExtra);
      worktreeAdded = true;
    } else {
      runGit(repoRoot, ['worktree', 'add', '--detach', tmpWt], auth.envExtra);
      worktreeAdded = true;
      runGit(tmpWt, ['checkout', '--orphan', branch], auth.envExtra);
      runGit(tmpWt, ['rm', '-rf', '--ignore-unmatch', '.'], auth.envExtra);
    }

    const branchBackupDir = path.join(tmpWt, 'backups', 'postgres');
    fs.mkdirSync(branchBackupDir, { recursive: true });

    const readmePath = path.join(tmpWt, 'README.md');
    fs.writeFileSync(
      readmePath,
      [
        '# PostgreSQL Rolling Backups',
        '',
        `This branch stores automated compressed PostgreSQL backups with **${keepDays}-day rolling retention**.`,
        'Older backup archives are automatically deleted after each verified sync.',
        '',
        `- Latest backup date: \`${manifest.backupDate}\``,
        `- Format: \`${manifest.format}\``,
        `- Total tables: \`${manifest.totalTables}\``,
        `- Total rows: \`${manifest.totalRows.toLocaleString()}\``,
        '',
      ].join('\n')
    );

    const fileName = path.basename(backupFilePath);
    fs.copyFileSync(backupFilePath, path.join(branchBackupDir, fileName));
    fs.copyFileSync(shaFilePath, path.join(branchBackupDir, `${fileName}.sha256`));

    const pruned = pruneOldBackups(branchBackupDir, keepDays);
    const updatedManifest: BackupManifest = {
      ...manifest,
      retainedDates: pruned.retainedDates,
      prunedFiles: pruned.prunedFiles,
    };
    fs.writeFileSync(
      path.join(branchBackupDir, 'manifest.json'),
      JSON.stringify(updatedManifest, null, 2) + '\n'
    );

    runGit(tmpWt, ['config', 'user.name', 'github-actions[bot]'], auth.envExtra);
    runGit(tmpWt, ['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com'], auth.envExtra);
    runGit(tmpWt, ['add', '-A', 'README.md', 'backups/postgres'], auth.envExtra);

    const status = runGit(tmpWt, ['status', '--porcelain'], auth.envExtra);
    if (!status) {
      return {
        pushed: false,
        message: `Branch '${branch}' is already up to date for ${manifest.backupDate}.`,
        remotePruned: pruned.prunedFiles,
      };
    }

    const commitMsg = `chore(backup): postgres snapshot ${manifest.backupDate} (keep ${keepDays}d) [skip ci]`;
    runGit(tmpWt, ['commit', '-m', commitMsg], auth.envExtra);
    runGit(tmpWt, [...auth.authArgs, 'push', 'origin', `HEAD:refs/heads/${branch}`], auth.envExtra);

    const pruneNote =
      pruned.prunedFiles.length > 0 ? `, pruned ${pruned.prunedFiles.length} older file(s)` : '';
    return {
      pushed: true,
      message: `Pushed ${fileName} to '${branch}' (retained: ${pruned.retainedDates.join(', ')}${pruneNote}).`,
      remotePruned: pruned.prunedFiles,
    };
  } finally {
    if (worktreeAdded) {
      try {
        runGit(repoRoot, ['worktree', 'remove', '--force', tmpWt]);
      } catch {
        // Best-effort cleanup
      }
    }
    try {
      fs.rmSync(tmpWt, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const backupDate = getTodayNepalDate();
  const pgConfigured = isPostgresConfigured();
  const pgDumpAvailable = hasPgDump();

  if (!pgConfigured) {
    const msg =
      `PostgreSQL (DATABASE_URL/DIRECT_URL) is not configured — skipping backup to '${opts.branch}'.`;
    if (opts.requireDb && !opts.dryRun) {
      console.error(JSON.stringify({ ok: false, error: msg }));
      process.exit(1);
    }
    console.log(JSON.stringify({ ok: true, skipped: true, dryRun: opts.dryRun, message: msg }));
    return;
  }

  if (opts.dryRun) {
    const { tableNames, totalRows } = await collectTableCounts();
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          backupDate,
          branch: opts.branch,
          keepDays: opts.keepDays,
          format: pgDumpAvailable ? 'pg_dump_sql_gz' : 'node_pg_ndjson_gz',
          totalTables: tableNames.length,
          totalRows,
          outDir: opts.outDir,
          wouldPush: !opts.noPush && resolvePushAuthEnv().canPush,
        },
        null,
        2
      )
    );
    return;
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  const { tableNames, tableCounts, totalRows } = await collectTableCounts();
  const dbUrl = getPostgresUrl()!;

  const usePgDump = pgDumpAvailable;
  const format: BackupManifest['format'] = usePgDump ? 'pg_dump_sql_gz' : 'node_pg_ndjson_gz';
  const fileName = usePgDump
    ? `nepse-pg-${backupDate}.sql.gz`
    : `nepse-pg-${backupDate}.json.gz`;
  const targetFile = path.join(opts.outDir, fileName);
  const shaFile = `${targetFile}.sha256`;

  if (usePgDump) {
    await dumpWithPgDump(dbUrl, targetFile);
  } else {
    await dumpWithNodePg(tableNames, targetFile);
  }

  const stat = fs.statSync(targetFile);
  const sha256 = sha256File(targetFile);
  fs.writeFileSync(shaFile, `${sha256}  ${fileName}\n`);

  const localPruned = pruneOldBackups(opts.outDir, opts.keepDays);
  const manifest: BackupManifest = {
    generatedAt: new Date().toISOString(),
    backupDate,
    format,
    fileName,
    sizeBytes: stat.size,
    sha256,
    totalTables: tableNames.length,
    totalRows,
    keepDays: opts.keepDays,
    retainedDates: localPruned.retainedDates,
    prunedFiles: localPruned.prunedFiles,
    tableCounts,
  };
  fs.writeFileSync(path.join(opts.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  let pushResult = {
    pushed: false,
    message: 'Skipped push (--no-push)',
    remotePruned: [] as string[],
  };
  if (!opts.noPush) {
    try {
      pushResult = pushBackupToBranch(opts.branch, opts.keepDays, targetFile, shaFile, manifest);
    } catch (pushErr) {
      const sanitized = (pushErr instanceof Error ? pushErr.message : String(pushErr)).replace(
        /gh[pousr]_[A-Za-z0-9_]+|x-access-token:[^@\s]+/gi,
        '[redacted-token]'
      );
      pushResult = {
        pushed: false,
        message: `Local backup saved, Git push failed: ${sanitized.slice(0, 240)}`,
        remotePruned: [],
      };
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        backupDate,
        format,
        fileName,
        sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
        sha256: sha256.slice(0, 12),
        totalTables: tableNames.length,
        totalRows,
        keepDays: opts.keepDays,
        localRetainedDates: localPruned.retainedDates,
        localPrunedFiles: localPruned.prunedFiles,
        pushedToBranch: pushResult.pushed,
        branch: opts.branch,
        remotePrunedFiles: pushResult.remotePruned,
        message: pushResult.message,
      },
      null,
      2
    )
  );
}

const isCliMain =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'backup-postgres-to-branch.ts'));

if (isCliMain) {
  main()
    .catch((err) => {
      const raw = err instanceof Error ? err.message : String(err);
      const sanitized = raw
        .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted-db-url]')
        .replace(/gh[pousr]_[A-Za-z0-9_]+/gi, '[redacted-token]');
      console.error(JSON.stringify({ ok: false, error: sanitized }));
      process.exit(1);
    })
    .finally(async () => {
      await closePostgresConnections().catch(() => {});
    });
}
