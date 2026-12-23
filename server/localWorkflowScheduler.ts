import cron, { type ScheduledTask } from 'node-cron';
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { getAppDb } from './db/bootstrap.ts';
import { getDatabaseEngineMode, getPgPool, isPostgresConfigured } from './db/postgresClient.ts';
import type {
  DatabaseHealthReport,
  DatabaseHealthTableStat,
  LocalWorkflowCategory,
  LocalWorkflowJobStatus,
  LocalWorkflowReportResponse,
  LocalWorkflowRunLog,
  LocalWorkflowStatus,
  LocalWorkflowTrigger,
} from '../src/types/localWorkflows.ts';

interface WorkflowStepCmd {
  cmd: string;
  args: string[];
  label: string;
  timeoutMs: number;
  requirePostgres?: boolean;
  requirePython?: boolean;
  allowFail?: boolean;
}

interface WorkflowSpec {
  id: string;
  name: string;
  workflowFile: string;
  category: LocalWorkflowCategory;
  scheduleLabel: string;
  cronExpression: string;
  requiresPostgres: boolean;
  requiresPython: boolean;
  /** When true and DATABASE_URL is set, sync SQLite -> Postgres then delete verified local files */
  syncAndCleanupPg?: boolean;
  pgSyncTables?: string;
  steps: WorkflowStepCmd[];
}

const TIMEZONE = 'Asia/Kathmandu';
const KV_STATE_KEY = 'local_workflow_scheduler_v1';
const MAX_LOGS = 80;

/**
 * Local mirror of ALL 13 GitHub Actions workflows in `.github/workflows/*.yml`.
 * Commands are strictly allowlisted arrays executed with `shell: false`.
 * Schedules are staggered in Asia/Kathmandu (NPT) so heavy jobs never collide.
 */
const WORKFLOW_SPECS: WorkflowSpec[] = [
  {
    id: 'daily_nepse_eod_floorsheet',
    name: 'Daily NEPSE EOD & Floor Sheet',
    workflowFile: 'daily-nepse-eod-floorsheet.yml',
    category: 'Market Data',
    scheduleLabel: '15:12 NPT (Mon–Fri)',
    cronExpression: '12 15 * * 1-5',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'symbols,daily_prices,daily_market_aggregates,daily_symbol_indicators,today_price_snapshots,floorsheet_sessions,floorsheet_contracts,floorsheet_stock_summaries,floorsheet_broker_summaries,floorsheet_collection_logs,floorsheet_alerts',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-daily-eod-floorsheet.ts', '--wait-minutes', '1', '--poll-seconds', '15', '--skip-raw', '--gzip', '--skip-if-leased'],
        label: 'Pull EOD & floorsheet',
        timeoutMs: 180_000,
      },
    ],
  },
  {
    id: 'daily_sharesansar',
    name: 'Daily ShareSansar Fallback',
    workflowFile: 'daily-sharesansar.yml',
    category: 'Market Data',
    scheduleLabel: '16:58 NPT (Mon–Fri)',
    cronExpression: '58 16 * * 1-5',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'symbols,daily_prices,daily_market_aggregates,daily_symbol_indicators',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-sharesansar.ts'],
        label: 'ShareSansar EOD fallback',
        timeoutMs: 150_000,
      },
    ],
  },
  {
    id: 'daily_nepse_margin_trades',
    name: 'Daily NEPSE Margin Trades',
    workflowFile: 'daily-nepse-margin-trades.yml',
    category: 'Market Data',
    scheduleLabel: '15:25 NPT (Mon–Fri)',
    cronExpression: '25 15 * * 1-5',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'margin_trade_snapshots,margin_eligible_securities,margin_collection_logs',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-margin-trades.ts', '--backfill-days', '1', '--wait-minutes', '1', '--poll-seconds', '15', '--skip-raw', '--skip-if-leased'],
        label: 'Pull margin trades',
        timeoutMs: 150_000,
      },
    ],
  },
  {
    id: 'phase5_company_intel_monitor',
    name: 'Phase 5 Company Intel Archive',
    workflowFile: 'phase5-company-intel-monitor.yml',
    category: 'Regulatory & Intel',
    scheduleLabel: '08:02 & 15:02 NPT (Daily)',
    cronExpression: '2 8,15 * * *',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'phase5_companies,phase5_company_aliases,phase5_source_documents,phase5_document_versions,phase5_company_news,phase5_financial_statements,phase5_corporate_actions,phase5_knowledge_facts,phase5_unmatched_queue,phase5_collection_runs,phase5_source_cursors,phase5_source_health,phase5_event_studies,phase5_sync_watermarks,company_intel_snapshots,knowledge_archive_manifest,knowledge_archive_misc',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/run-phase5-archive.ts', '--mode=incremental', '--max-companies=12', '--max-pages=2'],
        label: 'Phase 5 incremental crawl',
        timeoutMs: 420_000,
      },
    ],
  },
  {
    id: 'quarterly_fundamentals',
    name: 'Quarterly Fundamentals',
    workflowFile: 'quarterly-fundamentals.yml',
    category: 'Fundamentals',
    scheduleLabel: '17:12 NPT (Mon, Thu)',
    cronExpression: '12 17 * * 1,4',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'financial_snapshots,fundamental_ledgers,fundamental_statements,financial_statement_lines,fundamental_monitor_state,regulatory_notices,regulatory_company_kb,corporate_actions,lock_in_events',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-fundamentals.ts', '--mode=due', '--limit=20', '--delay-days=15', '--concurrency=2'],
        label: 'Pull due quarterly reports',
        timeoutMs: 240_000,
      },
    ],
  },
  {
    id: 'knowledge_base_crawl',
    name: 'Daily Knowledge Base & Fundamentals Crawl',
    workflowFile: 'knowledge-base-crawl.yml',
    category: 'Regulatory & Intel',
    scheduleLabel: '18:08 NPT (Daily)',
    cronExpression: '8 18 * * *',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'financial_snapshots,fundamental_ledgers,fundamental_statements,financial_statement_lines,fundamental_monitor_state,regulatory_notices,regulatory_company_kb,corporate_actions,lock_in_events,knowledge_archive_manifest,knowledge_archive_misc,company_intel_snapshots',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-fundamentals.ts', '--mode=due', '--limit=15', '--delay-days=15', '--concurrency=2'],
        label: 'Refresh due fundamentals',
        timeoutMs: 180_000,
        allowFail: true,
      },
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/harvest-knowledge-base.ts', '--agencies=ALL', '--enrich-limit=8', '--distill-annual=2', '--intel-limit=6'],
        label: 'Harvest KB & regulatory notices',
        timeoutMs: 360_000,
      },
    ],
  },
  {
    id: 'daily_nepse_postgres_sync',
    name: 'Company, Annual Reports, Macro & PG Sync',
    workflowFile: 'daily-nepse-postgres-sync.yml',
    category: 'Database & Backup',
    scheduleLabel: '16:42 NPT (Mon–Fri)',
    cronExpression: '42 16 * * 1-5',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-company-comprehensive.ts', '--limit=15', '--include-nepsealpha', '--skip-if-leased'],
        label: 'Company comprehensive scrape',
        timeoutMs: 180_000,
        allowFail: true,
      },
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-annual-reports.ts', '--limit=10', '--skip-if-leased'],
        label: 'Annual reports scrape',
        timeoutMs: 180_000,
        allowFail: true,
      },
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/pull-macro-and-research.ts'],
        label: 'Macro & research indicators',
        timeoutMs: 120_000,
        allowFail: true,
      },
    ],
  },
  {
    id: 'nepal_regulatory_intelligence',
    name: 'Nepal Regulatory Intelligence',
    workflowFile: 'nepal-regulatory-intelligence.yml',
    category: 'Regulatory & Intel',
    scheduleLabel: '06:00 NPT (Daily)',
    cronExpression: '0 6 * * *',
    requiresPostgres: false,
    requiresPython: true,
    syncAndCleanupPg: true,
    pgSyncTables: 'regulatory_archive_docs,regulatory_daily_reports,regulatory_run_history,regulatory_notices,regulatory_company_kb,macro_indicators,macro_snapshots,research_analytics',
    steps: [
      {
        cmd: 'python3',
        args: ['scripts/collect_regulatory_intelligence.py'],
        label: 'Collect regulatory documents',
        timeoutMs: 180_000,
        requirePython: true,
      },
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/sync-regulatory-phase4.ts', '--ai=false'],
        label: 'Sync Phase 4 regulatory DB',
        timeoutMs: 120_000,
      },
    ],
  },
  {
    id: 'annual_valuation_research',
    name: 'Annual Valuation Research',
    workflowFile: 'annual-valuation-research.yml',
    category: 'Valuation & AI KB',
    scheduleLabel: '18:15 NPT (Sun)',
    cronExpression: '15 18 * * 0',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    pgSyncTables: 'valuation_company_metadata,valuation_fy_records,valuation_history,valuation_registry_state,daily_valuation_snapshots',
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/run-valuation-research.ts', '--mode=incremental', '--limit=15'],
        label: 'Run valuation research',
        timeoutMs: 240_000,
      },
    ],
  },
  {
    id: 'daily_financial_distillation',
    name: 'Daily Financial Distillation',
    workflowFile: 'daily_financial_distillation.yml',
    category: 'Valuation & AI KB',
    scheduleLabel: '23:00 NPT (Daily)',
    cronExpression: '0 23 * * *',
    requiresPostgres: false,
    requiresPython: true,
    syncAndCleanupPg: true,
    pgSyncTables: 'valuation_company_metadata,valuation_fy_records,valuation_history,valuation_registry_state,knowledge_archive_manifest,knowledge_archive_misc',
    steps: [
      {
        cmd: 'python3',
        args: ['scripts/distill_financial_knowledge.py'],
        label: 'Distill financial knowledge',
        timeoutMs: 180_000,
        requirePython: true,
      },
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/run-valuation-research.ts', '--mode=rebuild-index', '--seed-top=20'],
        label: 'Rebuild valuation index',
        timeoutMs: 120_000,
      },
    ],
  },
  {
    id: 'weekly_financial_gathering',
    name: 'Weekly Financial Gathering',
    workflowFile: 'weekly_financial_gathering.yml',
    category: 'Valuation & AI KB',
    scheduleLabel: '01:45 NPT (Sun)',
    cronExpression: '45 1 * * 0',
    requiresPostgres: false,
    requiresPython: true,
    syncAndCleanupPg: true,
    pgSyncTables: 'valuation_company_metadata,valuation_fy_records,valuation_history,valuation_registry_state,knowledge_archive_manifest,knowledge_archive_misc',
    steps: [
      {
        cmd: 'python3',
        args: ['scripts/gather_financial_knowledge.py'],
        label: 'Weekly financial gather',
        timeoutMs: 240_000,
        requirePython: true,
      },
    ],
  },
  {
    id: 'sync_sqlite_to_main',
    name: 'SQLite Bundle & DB Reconciliation',
    workflowFile: 'sync-sqlite-to-main.yml',
    category: 'Database & Backup',
    scheduleLabel: '00:32 NPT (Daily)',
    cronExpression: '32 0 * * *',
    requiresPostgres: false,
    requiresPython: false,
    syncAndCleanupPg: true,
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/sync-sqlite-bundle.ts'],
        label: 'Compress & checksum SQLite bundle',
        timeoutMs: 180_000,
      },
    ],
  },
  {
    id: 'backup_postgres_branch',
    name: 'PostgreSQL Rolling Backup',
    workflowFile: 'backup-postgres-branch.yml',
    category: 'Database & Backup',
    scheduleLabel: '17:42 NPT (Mon–Fri)',
    cronExpression: '42 17 * * 1-5',
    requiresPostgres: true,
    requiresPython: false,
    steps: [
      {
        cmd: 'npx',
        args: ['tsx', 'scripts/backup-postgres-to-branch.ts', '--keep-days=2', '--branch=postgresql', '--require-db'],
        label: 'Backup Postgres (2D retention)',
        timeoutMs: 480_000,
        requirePostgres: true,
      },
    ],
  },
];

interface PersistedJobState {
  enabled: boolean;
  lastRunAt: string | null;
  lastFinishedAt: string | null;
  lastDurationMs: number | null;
  lastStatus: Exclude<LocalWorkflowStatus, 'running' | 'queued'>;
  lastTrigger: LocalWorkflowTrigger | null;
  lastMessage: string;
  lastExitCode: number | null;
  runCount: number;
  successCount: number;
  skipCount: number;
  failCount: number;
}

interface PersistedLocalWorkflowsState {
  schedulerEnabled: boolean;
  jobs: Record<string, PersistedJobState>;
  logs: LocalWorkflowRunLog[];
}

function defaultJobState(): PersistedJobState {
  return {
    enabled: true,
    lastRunAt: null,
    lastFinishedAt: null,
    lastDurationMs: null,
    lastStatus: 'idle',
    lastTrigger: null,
    lastMessage: 'Not run yet from local scheduler',
    lastExitCode: null,
    runCount: 0,
    successCount: 0,
    skipCount: 0,
    failCount: 0,
  };
}

function hasPython3(): boolean {
  try {
    const res = spawnSync('python3', ['--version'], { stdio: 'ignore', timeout: 3000 });
    return res.status === 0;
  } catch {
    return false;
  }
}

function isNoiseLogLine(line: string): boolean {
  return (
    /^\(node:\d+\)\s*(?:ExperimentalWarning|DeprecationWarning|Warning):/i.test(line) ||
    /^\(Use `node --trace-warnings/i.test(line) ||
    /^SQLite is an experimental feature/i.test(line) ||
    /^npm warn\b/i.test(line)
  );
}

function trySummarizeJsonReport(raw: string): string | null {
  // Scan from the last '{' backwards for a valid JSON report object
  let end = raw.lastIndexOf('}');
  while (end >= 0) {
    let start = raw.lastIndexOf('{', end);
    let attempts = 0;
    while (start >= 0 && attempts < 12) {
      attempts += 1;
      const candidate = raw.slice(start, end + 1);
      if (candidate.length >= 10 && candidate.length <= 24_000) {
        try {
          const parsed = JSON.parse(candidate) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            const parts: string[] = [];
            if (typeof parsed.errorMessage === 'string' && parsed.errorMessage.trim()) {
              parts.push(parsed.errorMessage.trim());
            } else if (typeof parsed.error === 'string' && parsed.error.trim()) {
              parts.push(parsed.error.trim());
            }
            if (Array.isArray(parsed.mismatches) && parsed.mismatches.length > 0) {
              const sample = parsed.mismatches
                .slice(0, 3)
                .map((m) => {
                  const rec = m as Record<string, unknown>;
                  const tbl = String(rec.tableName ?? '?');
                  const sq = rec.sqliteCount ?? '?';
                  const pg = rec.postgresCount ?? '?';
                  const extra = typeof rec.sampleMismatch === 'string' ? ` (${rec.sampleMismatch})` : '';
                  return `${tbl}: pg=${pg}<sq=${sq}${extra}`;
                })
                .join(', ');
              const more = parsed.mismatches.length > 3 ? ` +${parsed.mismatches.length - 3} more` : '';
              parts.push(`mismatches(${parsed.mismatches.length}): ${sample}${more}`);
            }
            if (parts.length > 0) return parts.join(' | ');
            if (typeof parsed.message === 'string' && parsed.message.trim()) {
              return parsed.message.trim();
            }
          }
        } catch {
          // try earlier opening brace
        }
      }
      start = raw.lastIndexOf('{', start - 1);
    }
    end = raw.lastIndexOf('}', end - 1);
  }
  return null;
}

export function trimOutput(raw: string, maxLen = 450): string {
  const jsonSummary = trySummarizeJsonReport(raw);
  if (jsonSummary) {
    return jsonSummary.length <= maxLen ? jsonSummary : `${jsonSummary.slice(0, maxLen - 1)}…`;
  }

  const lines = raw
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !isNoiseLogLine(l));

  if (lines.length === 0) return '';

  const errorPattern =
    /(?:fatal error|error:|typeerror:|referenceerror:|syntaxerror:|pg_dump:|permission denied|econnrefused|etimedout|enotfound|sqlite_error|sqlstate|failed:|mismatch|cannot |invalid )/i;
  const meaningful = lines.filter((l) => !/^[\}\]\),;]+$/.test(l) && !/^at\s+/.test(l));
  const errorLines = meaningful.filter((l) => errorPattern.test(l));

  const picked =
    errorLines.length > 0
      ? errorLines.slice(-3)
      : meaningful.length > 0
        ? meaningful.slice(-3)
        : lines.slice(-3);

  const cleaned = picked.join(' | ');
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

export class LocalWorkflowScheduler {
  private readonly projectRoot: string;
  private readonly dataDir: string;
  private readonly tasks = new Map<string, ScheduledTask>();
  private readonly queue: Array<{ jobId: string; trigger: LocalWorkflowTrigger }> = [];
  private activeJobId: string | null = null;
  private processingQueue = false;
  private pythonAvailable: boolean;
  private state: PersistedLocalWorkflowsState;

  constructor(opts: { projectRoot: string; dataDir: string }) {
    this.projectRoot = opts.projectRoot;
    this.dataDir = opts.dataDir;
    this.pythonAvailable = hasPython3();
    this.state = this.loadState();
  }

  private loadState(): PersistedLocalWorkflowsState {
    const fallback: PersistedLocalWorkflowsState = {
      schedulerEnabled: process.env.DISABLE_LOCAL_WORKFLOWS !== 'true',
      jobs: {},
      logs: [],
    };
    try {
      const db = getAppDb(this.dataDir);
      const row = db
        .prepare('SELECT value_json FROM app_kv_meta WHERE key = ?')
        .get<{ value_json: string }>(KV_STATE_KEY);
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json) as Partial<PersistedLocalWorkflowsState>;
        fallback.schedulerEnabled =
          typeof parsed.schedulerEnabled === 'boolean'
            ? parsed.schedulerEnabled
            : fallback.schedulerEnabled;
        if (parsed.jobs && typeof parsed.jobs === 'object') {
          fallback.jobs = parsed.jobs;
        }
        if (Array.isArray(parsed.logs)) {
          fallback.logs = parsed.logs.slice(0, MAX_LOGS);
        }
      }
    } catch {
      // Fresh DB or missing table
    }
    for (const spec of WORKFLOW_SPECS) {
      if (!fallback.jobs[spec.id]) {
        fallback.jobs[spec.id] = defaultJobState();
      }
    }
    return fallback;
  }

  private saveState(): void {
    try {
      const db = getAppDb(this.dataDir);
      db.prepare(
        `INSERT INTO app_kv_meta (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(KV_STATE_KEY, JSON.stringify(this.state), new Date().toISOString());
    } catch {
      // Non-fatal
    }
  }

  public start(): void {
    this.stop();
    if (!this.state.schedulerEnabled) return;
    for (const spec of WORKFLOW_SPECS) {
      const st = this.state.jobs[spec.id] ?? defaultJobState();
      if (!st.enabled) continue;
      if (!cron.validate(spec.cronExpression)) continue;
      const task = cron.schedule(
        spec.cronExpression,
        () => {
          this.enqueue(spec.id, 'cron');
        },
        { timezone: TIMEZONE }
      );
      this.tasks.set(spec.id, task);
    }
  }

  public stop(): void {
    for (const task of this.tasks.values()) {
      try {
        task.stop();
      } catch {
        // ignore
      }
    }
    this.tasks.clear();
  }

  public setGlobalEnabled(enabled: boolean): void {
    this.state.schedulerEnabled = enabled;
    this.saveState();
    this.start();
  }

  public setJobEnabled(jobId: string, enabled: boolean): boolean {
    const spec = WORKFLOW_SPECS.find((s) => s.id === jobId);
    if (!spec) return false;
    const st = this.state.jobs[spec.id] ?? defaultJobState();
    st.enabled = enabled;
    this.state.jobs[spec.id] = st;
    this.saveState();
    this.start();
    return true;
  }

  public enqueue(jobId: string, trigger: LocalWorkflowTrigger): boolean {
    const spec = WORKFLOW_SPECS.find((s) => s.id === jobId);
    if (!spec) return false;
    const alreadyActive = this.activeJobId === jobId;
    const alreadyQueued = this.queue.some((q) => q.jobId === jobId);
    if (!alreadyActive && !alreadyQueued) {
      this.queue.push({ jobId, trigger });
    }
    void this.processQueue();
    return true;
  }

  public enqueueAll(onlyEnabled = true): number {
    let added = 0;
    for (const spec of WORKFLOW_SPECS) {
      const st = this.state.jobs[spec.id] ?? defaultJobState();
      if (onlyEnabled && !st.enabled) continue;
      if (this.activeJobId === spec.id || this.queue.some((q) => q.jobId === spec.id)) continue;
      this.queue.push({ jobId: spec.id, trigger: 'run_all' });
      added += 1;
    }
    void this.processQueue();
    return added;
  }

  private async processQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        const spec = WORKFLOW_SPECS.find((s) => s.id === next.jobId);
        if (!spec) continue;
        this.activeJobId = spec.id;
        await this.executeSpec(spec, next.trigger);
        this.activeJobId = null;
      }
    } finally {
      this.activeJobId = null;
      this.processingQueue = false;
    }
  }

  private resolveSpawnTarget(step: WorkflowStepCmd): { cmd: string; args: string[] } {
    if (step.cmd === 'npx' && step.args[0] === 'tsx') {
      const localTsx = path.join(this.projectRoot, 'node_modules', '.bin', 'tsx');
      if (fs.existsSync(localTsx)) {
        return { cmd: localTsx, args: step.args.slice(1) };
      }
    }
    return { cmd: step.cmd, args: step.args };
  }

  private runCommand(step: WorkflowStepCmd): Promise<{ exitCode: number | null; output: string }> {
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;
      let killTimer: ReturnType<typeof setTimeout> | null = null;
      let forceResolveTimer: ReturnType<typeof setTimeout> | null = null;

      const target = this.resolveSpawnTarget(step);
      const useDetached = process.platform !== 'win32';
      const child = spawn(target.cmd, target.args, {
        cwd: this.projectRoot,
        shell: false,
        detached: useDetached,
        env: { ...process.env, CI: 'true', NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0' },
      });

      const killTree = (signal: NodeJS.Signals) => {
        try {
          if (useDetached && child.pid) {
            process.kill(-child.pid, signal);
            return;
          }
        } catch {
          // Process group already exited or inaccessible — fall back to direct kill
        }
        try {
          child.kill(signal);
        } catch {
          // ignore
        }
      };

      const finish = (exitCode: number | null, output: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (killTimer) clearTimeout(killTimer);
        if (forceResolveTimer) clearTimeout(forceResolveTimer);
        child.stdout?.removeAllListeners('data');
        child.stderr?.removeAllListeners('data');
        resolve({ exitCode, output });
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killTree('SIGTERM');
        killTimer = setTimeout(() => {
          killTree('SIGKILL');
        }, 5_000);
        // Never allow a lingering grandchild pipe to wedge the sequential workflow queue
        forceResolveTimer = setTimeout(() => {
          const tail = trimOutput(`${stderr}\n${stdout}`, 220);
          finish(
            -2,
            `Timed out after ${Math.round(step.timeoutMs / 1000)}s${tail ? ` (${tail})` : ''}`
          );
        }, 8_000);
      }, step.timeoutMs);

      const MAX_BUF = 32_000;
      child.stdout?.on('data', (chunk) => {
        stdout = (stdout + String(chunk)).slice(-MAX_BUF);
      });
      child.stderr?.on('data', (chunk) => {
        stderr = (stderr + String(chunk)).slice(-MAX_BUF);
      });

      child.on('error', (err) => {
        finish(-1, err.message);
      });

      child.on('close', (code) => {
        const combined = timedOut
          ? (() => {
              const tail = trimOutput(`${stderr}\n${stdout}`, 220);
              return `Timed out after ${Math.round(step.timeoutMs / 1000)}s${tail ? ` (${tail})` : ''}`;
            })()
          : trimOutput(`${stdout}\n${stderr}`);
        finish(timedOut ? -2 : code, combined);
      });
    });
  }

  private async executeSpec(spec: WorkflowSpec, trigger: LocalWorkflowTrigger): Promise<void> {
    const startedAtMs = Date.now();
    const startedAt = new Date(startedAtMs).toISOString();
    const st = this.state.jobs[spec.id] ?? defaultJobState();
    st.lastRunAt = startedAt;
    st.lastTrigger = trigger;
    st.runCount += 1;
    this.state.jobs[spec.id] = st;

    const pgConfigured = isPostgresConfigured();

    // Fast honest preflight checks
    if (spec.requiresPostgres && !pgConfigured) {
      this.finishJob(spec, st, trigger, startedAtMs, startedAt, 'skipped', 0, 'Skipped: DATABASE_URL not configured (running in local SQLite mode).');
      return;
    }
    if (spec.requiresPython && !this.pythonAvailable) {
      this.finishJob(spec, st, trigger, startedAtMs, startedAt, 'skipped', 0, 'Skipped: python3 is not installed in this runtime.');
      return;
    }

    const stepNotes: string[] = [];
    let anySuccess = false;
    let hardFailMsg: string | null = null;
    let lastCode: number | null = 0;

    for (const step of spec.steps) {
      if (step.requirePostgres && !pgConfigured) {
        stepNotes.push(`${step.label}: skipped (no PG)`);
        continue;
      }
      if (step.requirePython && !this.pythonAvailable) {
        stepNotes.push(`${step.label}: skipped (no python3)`);
        continue;
      }

      const res = await this.runCommand(step);
      lastCode = res.exitCode;
      if (res.exitCode === 0) {
        anySuccess = true;
        stepNotes.push(`${step.label}: OK${res.output ? ` (${res.output.slice(0, 90)})` : ''}`);
      } else if (step.allowFail) {
        stepNotes.push(`${step.label}: warn exit ${res.exitCode}${res.output ? ` (${res.output.slice(0, 90)})` : ''}`);
      } else {
        hardFailMsg = `${step.label} failed (exit ${res.exitCode})${res.output ? `: ${res.output}` : ''}`;
        stepNotes.push(hardFailMsg);
        break;
      }
    }

    // Verified PostgreSQL sync + space-saving cleanup (only runs when DATABASE_URL is configured and collection succeeded)
    if (!hardFailMsg && anySuccess && spec.syncAndCleanupPg) {
      if (!pgConfigured) {
        stepNotes.push('PG sync & cleanup: skipped (no DATABASE_URL)');
      } else {
        const syncArgs = ['tsx', 'scripts/sync-sqlite-to-postgres.ts', '--require-db'];
        if (spec.pgSyncTables) syncArgs.push(`--tables=${spec.pgSyncTables}`);
        const syncRes = await this.runCommand({
          cmd: 'npx',
          args: syncArgs,
          label: 'Sync SQLite → Postgres',
          timeoutMs: 300_000,
        });
        if (syncRes.exitCode === 0) {
          stepNotes.push('PG sync: OK');
          const cleanRes = await this.runCommand({
            cmd: 'npx',
            args: ['tsx', 'scripts/cleanup-synced-data.ts', '--apply', '--verify-pg', '--keep-days=2', '--include-bundle'],
            label: 'Cleanup verified synced files',
            timeoutMs: 120_000,
          });
          if (cleanRes.exitCode === 0) {
            stepNotes.push('Cleanup synced files: OK');
          } else {
            stepNotes.push(`Cleanup warn (exit ${cleanRes.exitCode})`);
          }
        } else {
          hardFailMsg = `PG sync failed (exit ${syncRes.exitCode}) — skipped local cleanup to protect data: ${syncRes.output}`;
          stepNotes.push(hardFailMsg);
        }
      }
    }

    const finalStatus: Exclude<LocalWorkflowStatus, 'idle' | 'running' | 'queued'> = hardFailMsg
      ? 'failed'
      : anySuccess
        ? 'success'
        : 'skipped';

    const message = hardFailMsg ?? (stepNotes.join(' · ') || 'Completed');
    this.finishJob(spec, st, trigger, startedAtMs, startedAt, finalStatus, lastCode, message);
  }

  private finishJob(
    spec: WorkflowSpec,
    st: PersistedJobState,
    trigger: LocalWorkflowTrigger,
    startedAtMs: number,
    startedAt: string,
    status: Exclude<LocalWorkflowStatus, 'idle' | 'running' | 'queued'>,
    exitCode: number | null,
    message: string
  ): void {
    const finishedAtMs = Date.now();
    const finishedAt = new Date(finishedAtMs).toISOString();
    const durationMs = Math.max(0, finishedAtMs - startedAtMs);

    st.lastFinishedAt = finishedAt;
    st.lastDurationMs = durationMs;
    st.lastStatus = status;
    st.lastExitCode = exitCode;
    st.lastMessage = message.slice(0, 500);
    if (status === 'success') st.successCount += 1;
    else if (status === 'skipped') st.skipCount += 1;
    else if (status === 'failed') st.failCount += 1;

    this.state.jobs[spec.id] = st;
    this.state.logs.unshift({
      id: `${spec.id}-${finishedAtMs}`,
      jobId: spec.id,
      jobName: spec.name,
      workflowFile: spec.workflowFile,
      trigger,
      status,
      startedAt,
      finishedAt,
      durationMs,
      exitCode,
      message: st.lastMessage,
    });
    if (this.state.logs.length > MAX_LOGS) {
      this.state.logs.length = MAX_LOGS;
    }
    this.saveState();
  }

  public async buildDatabaseHealth(): Promise<DatabaseHealthReport> {
    const sqlitePath = path.join(this.dataDir, 'nepse.sqlite');
    const walPath = `${sqlitePath}-wal`;
    const sqliteExists = fs.existsSync(sqlitePath);
    const sqliteSizeMb = sqliteExists ? Math.round((fs.statSync(sqlitePath).size / 1024 / 1024) * 100) / 100 : 0;
    const walSizeMb = fs.existsSync(walPath) ? Math.round((fs.statSync(walPath).size / 1024 / 1024) * 100) / 100 : 0;

    const db = getAppDb(this.dataDir);
    let integrityQuickCheck: string | null = null;
    try {
      const qc = db.prepare('PRAGMA quick_check(1)').get<{ quick_check?: string }>();
      integrityQuickCheck = qc?.quick_check ?? 'ok';
    } catch (err) {
      integrityQuickCheck = err instanceof Error ? `error: ${err.message}` : 'error';
    }

    const pgConfigured = isPostgresConfigured();
    let postgresReachable: boolean | null = null;
    let postgresLatencyMs: number | null = null;
    let postgresError: string | null = null;
    if (pgConfigured) {
      const t0 = Date.now();
      try {
        await getPgPool().query('SELECT 1');
        postgresReachable = true;
        postgresLatencyMs = Date.now() - t0;
      } catch (err) {
        postgresReachable = false;
        postgresError = err instanceof Error ? err.message : 'Postgres connection failed';
      }
    }

    const TABLE_CHECKS: Array<{
      table: string;
      label: string;
      domain: string;
      dateCol?: string;
      minDatesWarn?: number;
    }> = [
      { table: 'symbols', label: 'Symbols Master', domain: 'Market Data' },
      { table: 'daily_prices', label: 'Daily EOD Prices', domain: 'Market Data', dateCol: 'trading_date', minDatesWarn: 30 },
      { table: 'daily_market_aggregates', label: 'Market Aggregates', domain: 'Market Data', dateCol: 'trading_date', minDatesWarn: 30 },
      { table: 'daily_symbol_indicators', label: 'Technical Indicators', domain: 'Market Data', dateCol: 'trading_date' },
      { table: 'floorsheet_sessions', label: 'Floorsheet Sessions', domain: 'Floorsheet', dateCol: 'trading_date', minDatesWarn: 5 },
      { table: 'floorsheet_contracts', label: 'Floorsheet Contracts', domain: 'Floorsheet', dateCol: 'trading_date' },
      { table: 'floorsheet_broker_summaries', label: 'Broker Summaries', domain: 'Floorsheet', dateCol: 'trading_date' },
      { table: 'margin_trade_snapshots', label: 'Margin Trade Snapshots', domain: 'Margin', dateCol: 'business_date' },
      { table: 'financial_snapshots', label: 'Quarterly Financials', domain: 'Fundamentals', dateCol: 'updated_at' },
      { table: 'fundamental_statements', label: 'Fundamental Statements', domain: 'Fundamentals', dateCol: 'scraped_at' },
      { table: 'corporate_actions', label: 'Corporate Actions', domain: 'Fundamentals', dateCol: 'announcement_date' },
      { table: 'lock_in_events', label: 'Lock-In Events', domain: 'Risk', dateCol: 'unlock_date' },
      { table: 'regulatory_notices', label: 'Regulatory Notices', domain: 'Regulatory', dateCol: 'published_date' },
      { table: 'regulatory_archive_docs', label: 'Regulatory Archive Docs', domain: 'Regulatory', dateCol: 'published_date' },
      { table: 'valuation_company_metadata', label: 'Valuation Metadata', domain: 'Valuation' },
      { table: 'daily_valuation_snapshots', label: 'Daily Valuation Snapshots', domain: 'Valuation', dateCol: 'trading_date' },
      { table: 'mutual_fund_schemes', label: 'Mutual Fund Schemes', domain: 'Institutional' },
      { table: 'mutual_fund_monthly_holdings', label: 'MF Holdings', domain: 'Institutional', dateCol: 'report_month' },
      { table: 'phase5_companies', label: 'Phase 5 Companies', domain: 'Phase 5' },
      { table: 'phase5_company_news', label: 'Phase 5 News', domain: 'Phase 5', dateCol: 'published_at' },
      { table: 'strategy_auto_trades', label: 'Auto-Lab Trades', domain: 'Trade Desk', dateCol: 'entry_date' },
      { table: 'paper_open_positions', label: 'Paper Open Positions', domain: 'Trade Desk', dateCol: 'entry_date' },
    ];

    const tables: DatabaseHealthTableStat[] = [];
    const warnings: string[] = [];
    let totalRowsTracked = 0;

    for (const def of TABLE_CHECKS) {
      try {
        const exists = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
          .get<{ name: string }>(def.table);
        if (!exists) {
          tables.push({
            table: def.table,
            label: def.label,
            domain: def.domain,
            rows: 0,
            distinctDates: null,
            latestDate: null,
            status: 'empty',
            note: 'Table not created',
          });
          continue;
        }
        const cntRow = db.prepare(`SELECT COUNT(*) AS c FROM "${def.table}"`).get<{ c: number }>();
        const rows = Number(cntRow?.c ?? 0);
        totalRowsTracked += rows;

        let latestDate: string | null = null;
        let distinctDates: number | null = null;
        if (def.dateCol && rows > 0) {
          try {
            const dRow = db
              .prepare(`SELECT MAX("${def.dateCol}") AS mx, COUNT(DISTINCT "${def.dateCol}") AS dc FROM "${def.table}"`)
              .get<{ mx: string | null; dc: number }>();
            latestDate = dRow?.mx ? String(dRow.mx).slice(0, 10) : null;
            distinctDates = Number(dRow?.dc ?? 0);
          } catch {
            // Optional date column mismatch
          }
        }

        let status: DatabaseHealthTableStat['status'] = rows > 0 ? 'healthy' : 'empty';
        let note = rows > 0 ? 'OK' : 'No records yet';
        if (rows > 0 && def.minDatesWarn && distinctDates !== null && distinctDates < def.minDatesWarn) {
          status = 'warning';
          note = `Only ${distinctDates} archived date(s) (recommend >=${def.minDatesWarn})`;
          warnings.push(`${def.label}: only ${distinctDates} archived date(s) locally.`);
        }
        tables.push({
          table: def.table,
          label: def.label,
          domain: def.domain,
          rows,
          distinctDates,
          latestDate,
          status,
          note,
        });
      } catch (err) {
        tables.push({
          table: def.table,
          label: def.label,
          domain: def.domain,
          rows: 0,
          distinctDates: null,
          latestDate: null,
          status: 'empty',
          note: err instanceof Error ? err.message : 'Query error',
        });
      }
    }

    if (integrityQuickCheck && integrityQuickCheck.toLowerCase() !== 'ok') {
      warnings.unshift(`SQLite integrity check warning: ${integrityQuickCheck}`);
    }
    if (!pgConfigured) {
      warnings.push('PostgreSQL (DATABASE_URL) not configured — running in local SQLite mode; PG backup/sync jobs auto-skip.');
    } else if (postgresReachable === false) {
      warnings.unshift(`PostgreSQL unreachable: ${postgresError ?? 'unknown error'}`);
    }
    if (!this.pythonAvailable) {
      warnings.push('python3 is unavailable — Python-based regulatory/distillation workflows auto-skip.');
    }

    const overallStatus: DatabaseHealthReport['overallStatus'] =
      (integrityQuickCheck && integrityQuickCheck.toLowerCase() !== 'ok') || postgresReachable === false || !sqliteExists
        ? 'critical'
        : warnings.length > 0
          ? 'warning'
          : 'healthy';

    return {
      overallStatus,
      engineMode: getDatabaseEngineMode() === 'postgres' ? 'postgres' : 'sqlite',
      postgresConfigured: pgConfigured,
      postgresReachable,
      postgresLatencyMs,
      postgresError,
      sqlitePath,
      sqliteExists,
      sqliteSizeMb,
      walSizeMb,
      integrityQuickCheck,
      totalRowsTracked,
      tables,
      warnings,
    };
  }

  public async getReport(): Promise<LocalWorkflowReportResponse> {
    const databaseHealth = await this.buildDatabaseHealth();
    const queuedSet = new Set(this.queue.map((q) => q.jobId));

    const jobs: LocalWorkflowJobStatus[] = WORKFLOW_SPECS.map((spec) => {
      const st = this.state.jobs[spec.id] ?? defaultJobState();
      const running = this.activeJobId === spec.id;
      const queued = !running && queuedSet.has(spec.id);
      const lastStatus: LocalWorkflowStatus = running ? 'running' : queued ? 'queued' : st.lastStatus;
      return {
        id: spec.id,
        name: spec.name,
        workflowFile: spec.workflowFile,
        category: spec.category,
        scheduleLabel: spec.scheduleLabel,
        cronExpression: spec.cronExpression,
        enabled: st.enabled,
        requiresPostgres: spec.requiresPostgres,
        requiresPython: spec.requiresPython,
        running,
        queued,
        lastRunAt: st.lastRunAt,
        lastFinishedAt: st.lastFinishedAt,
        lastDurationMs: st.lastDurationMs,
        lastStatus,
        lastTrigger: st.lastTrigger,
        lastMessage: st.lastMessage,
        lastExitCode: st.lastExitCode,
        runCount: st.runCount,
        successCount: st.successCount,
        skipCount: st.skipCount,
        failCount: st.failCount,
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      schedulerEnabled: this.state.schedulerEnabled,
      timezone: TIMEZONE,
      queueLength: this.queue.length,
      activeJobId: this.activeJobId,
      summary: {
        totalJobs: jobs.length,
        enabledJobs: jobs.filter((j) => j.enabled).length,
        runningJobs: jobs.filter((j) => j.running).length,
        queuedJobs: jobs.filter((j) => j.queued).length,
        successJobs: jobs.filter((j) => j.lastStatus === 'success').length,
        skippedJobs: jobs.filter((j) => j.lastStatus === 'skipped').length,
        failedJobs: jobs.filter((j) => j.lastStatus === 'failed').length,
        neverRunJobs: jobs.filter((j) => j.lastStatus === 'idle').length,
      },
      jobs,
      recentLogs: this.state.logs.slice(0, 40),
      databaseHealth,
    };
  }
}
