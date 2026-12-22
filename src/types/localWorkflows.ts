export type LocalWorkflowStatus = 'idle' | 'running' | 'queued' | 'success' | 'skipped' | 'failed';

export type LocalWorkflowTrigger = 'cron' | 'manual' | 'run_all';

export type LocalWorkflowCategory =
  | 'Market Data'
  | 'Fundamentals'
  | 'Regulatory & Intel'
  | 'Valuation & AI KB'
  | 'Database & Backup';

export interface LocalWorkflowJobStatus {
  id: string;
  name: string;
  workflowFile: string;
  category: LocalWorkflowCategory;
  scheduleLabel: string;
  cronExpression: string;
  enabled: boolean;
  requiresPostgres: boolean;
  requiresPython: boolean;
  running: boolean;
  queued: boolean;
  lastRunAt: string | null;
  lastFinishedAt: string | null;
  lastDurationMs: number | null;
  lastStatus: LocalWorkflowStatus;
  lastTrigger: LocalWorkflowTrigger | null;
  lastMessage: string;
  lastExitCode: number | null;
  runCount: number;
  successCount: number;
  skipCount: number;
  failCount: number;
}

export interface LocalWorkflowRunLog {
  id: string;
  jobId: string;
  jobName: string;
  workflowFile: string;
  trigger: LocalWorkflowTrigger;
  status: Exclude<LocalWorkflowStatus, 'idle' | 'running' | 'queued'>;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  exitCode: number | null;
  message: string;
}

export interface DatabaseHealthTableStat {
  table: string;
  label: string;
  domain: string;
  rows: number;
  distinctDates: number | null;
  latestDate: string | null;
  status: 'healthy' | 'warning' | 'empty';
  note: string;
}

export interface DatabaseHealthReport {
  overallStatus: 'healthy' | 'warning' | 'critical';
  engineMode: 'sqlite' | 'postgres';
  postgresConfigured: boolean;
  postgresReachable: boolean | null;
  postgresLatencyMs: number | null;
  postgresError: string | null;
  sqlitePath: string;
  sqliteExists: boolean;
  sqliteSizeMb: number;
  walSizeMb: number;
  integrityQuickCheck: string | null;
  totalRowsTracked: number;
  tables: DatabaseHealthTableStat[];
  warnings: string[];
}

export interface LocalWorkflowReportResponse {
  generatedAt: string;
  schedulerEnabled: boolean;
  timezone: string;
  queueLength: number;
  activeJobId: string | null;
  summary: {
    totalJobs: number;
    enabledJobs: number;
    runningJobs: number;
    queuedJobs: number;
    successJobs: number;
    skippedJobs: number;
    failedJobs: number;
    neverRunJobs: number;
  };
  jobs: LocalWorkflowJobStatus[];
  recentLogs: LocalWorkflowRunLog[];
  databaseHealth: DatabaseHealthReport;
}
