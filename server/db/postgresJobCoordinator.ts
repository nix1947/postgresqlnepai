import crypto from 'node:crypto';
import os from 'node:os';
import type { SqliteDatabase } from './sqliteAdapter.ts';
import type { PgQueryable } from './postgresSyncService.ts';
import { validatePublicHttpUrl } from '../valuation/reportPipeline.ts';

export type JobLeaseStatus = 'running' | 'completed' | 'failed' | 'expired';

export interface JobLeaseRecord {
  lease_key: string;
  job_name: string;
  owner_id: string;
  status: JobLeaseStatus | string;
  acquired_at: string;
  expires_at: string;
  completed_at: string | null;
  result_summary_json: string;
  error_message: string | null;
  updated_at: string;
}

export interface AcquireLeaseResult {
  acquired: boolean;
  reason: 'acquired' | 'already_completed' | 'locked_by_other';
  lease: JobLeaseRecord | null;
}

export type RetryJobType =
  | 'company_comprehensive'
  | 'annual_report'
  | 'macro_portal'
  | 'regulatory_doc'
  | 'floorsheet_session';

export interface ScrapeRetryQueueRow {
  id: string;
  job_type: RetryJobType | string;
  target_key: string;
  source_website: string;
  payload_json: string;
  attempts: number;
  max_attempts: number;
  status: 'pending' | 'retrying' | 'succeeded' | 'dead_letter' | string;
  last_error: string | null;
  next_retry_at: string;
  last_attempt_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CircuitStateSnapshot {
  host: string;
  state: 'closed' | 'open';
  consecutiveFailures: number;
  lastFailureAt: string | null;
  lastError: string | null;
  openUntil: string | null;
}

export function resolveWorkerOwnerId(): string {
  const explicit = process.env.WORKER_INSTANCE_ID?.trim();
  if (explicit) return explicit;
  const ghaRun = process.env.GITHUB_RUN_ID?.trim();
  if (ghaRun) {
    const attempt = process.env.GITHUB_RUN_ATTEMPT?.trim() || '1';
    return `gha:${ghaRun}:${attempt}`;
  }
  return `srv:${os.hostname()}:${process.pid}`;
}

export function buildJobLeaseKey(jobName: string, scopeKey: string): string {
  const j = jobName.trim().toLowerCase().replace(/[^a-z0-9:_-]/g, '_');
  const s = scopeKey.trim().replace(/[^a-zA-Z0-9:_-]/g, '_');
  return `${j}:${s}`;
}

/**
 * Acquires an atomic distributed lease for (jobName, scopeKey).
 * Uses PostgreSQL conditional UPSERT when available so 24/7 servers and GitHub Actions
 * workers share a single coordination lock, with local SQLite fallback when offline.
 */
export async function acquireDistributedJobLease(opts: {
  jobName: string;
  scopeKey: string;
  ownerId?: string;
  ttlMs?: number;
  force?: boolean;
  now?: Date;
  pg?: PgQueryable | null;
  sqliteDb?: SqliteDatabase | null;
}): Promise<AcquireLeaseResult> {
  const nowDate = opts.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const ttlMs = Math.max(60_000, opts.ttlMs ?? 45 * 60_000);
  const expiresIso = new Date(nowDate.getTime() + ttlMs).toISOString();
  const ownerId = opts.ownerId ?? resolveWorkerOwnerId();
  const leaseKey = buildJobLeaseKey(opts.jobName, opts.scopeKey);
  const force = Boolean(opts.force);

  if (opts.pg) {
    const res = await opts.pg.query<JobLeaseRecord>(
      `INSERT INTO "job_leases" (
        "lease_key", "job_name", "owner_id", "status",
        "acquired_at", "expires_at", "completed_at", "result_summary_json", "error_message", "updated_at"
      ) VALUES ($1, $2, $3, 'running', $4, $5, NULL, '{}', NULL, $4)
      ON CONFLICT ("lease_key") DO UPDATE SET
        "owner_id" = EXCLUDED."owner_id",
        "status" = 'running',
        "acquired_at" = EXCLUDED."acquired_at",
        "expires_at" = EXCLUDED."expires_at",
        "completed_at" = NULL,
        "error_message" = NULL,
        "updated_at" = EXCLUDED."updated_at"
      WHERE ($6 = true OR "job_leases"."status" <> 'completed')
        AND (
          "job_leases"."status" <> 'running'
          OR "job_leases"."expires_at" <= $4
          OR "job_leases"."owner_id" = $3
        )
      RETURNING *`,
      [leaseKey, opts.jobName, ownerId, nowIso, expiresIso, force]
    );

    if (res.rows.length > 0) {
      const lease = res.rows[0];
      mirrorLeaseToSqlite(opts.sqliteDb, lease);
      return { acquired: true, reason: 'acquired', lease };
    }

    const existingRes = await opts.pg.query<JobLeaseRecord>(
      `SELECT * FROM "job_leases" WHERE "lease_key" = $1 LIMIT 1`,
      [leaseKey]
    );
    const existing = existingRes.rows[0] ?? null;
    if (existing) mirrorLeaseToSqlite(opts.sqliteDb, existing);
    return {
      acquired: false,
      reason: existing?.status === 'completed' ? 'already_completed' : 'locked_by_other',
      lease: existing,
    };
  }

  // SQLite-only fallback
  if (opts.sqliteDb && !opts.sqliteDb.isReadOnly()) {
    let outcome: AcquireLeaseResult = { acquired: false, reason: 'locked_by_other', lease: null };
    opts.sqliteDb.transaction(() => {
      const existing = opts.sqliteDb!.get<JobLeaseRecord>(
        'SELECT * FROM job_leases WHERE lease_key = ?',
        [leaseKey]
      );
      if (existing) {
        if (existing.status === 'completed' && !force) {
          outcome = { acquired: false, reason: 'already_completed', lease: existing };
          return;
        }
        if (existing.status === 'running' && existing.expires_at > nowIso && existing.owner_id !== ownerId) {
          outcome = { acquired: false, reason: 'locked_by_other', lease: existing };
          return;
        }
      }
      opts.sqliteDb!.run(
        `INSERT INTO job_leases (
          lease_key, job_name, owner_id, status, acquired_at, expires_at,
          completed_at, result_summary_json, error_message, updated_at
        ) VALUES (?, ?, ?, 'running', ?, ?, NULL, '{}', NULL, ?)
        ON CONFLICT(lease_key) DO UPDATE SET
          owner_id = excluded.owner_id,
          status = 'running',
          acquired_at = excluded.acquired_at,
          expires_at = excluded.expires_at,
          completed_at = NULL,
          error_message = NULL,
          updated_at = excluded.updated_at`,
        [leaseKey, opts.jobName, ownerId, nowIso, expiresIso, nowIso]
      );
      const updated = opts.sqliteDb!.get<JobLeaseRecord>(
        'SELECT * FROM job_leases WHERE lease_key = ?',
        [leaseKey]
      );
      outcome = { acquired: true, reason: 'acquired', lease: updated ?? null };
    });
    return outcome;
  }

  return { acquired: true, reason: 'acquired', lease: null };
}

function mirrorLeaseToSqlite(sqliteDb: SqliteDatabase | null | undefined, lease: JobLeaseRecord): void {
  if (!sqliteDb || sqliteDb.isReadOnly()) return;
  try {
    sqliteDb.run(
      `INSERT INTO job_leases (
        lease_key, job_name, owner_id, status, acquired_at, expires_at,
        completed_at, result_summary_json, error_message, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(lease_key) DO UPDATE SET
        owner_id = excluded.owner_id,
        status = excluded.status,
        acquired_at = excluded.acquired_at,
        expires_at = excluded.expires_at,
        completed_at = excluded.completed_at,
        result_summary_json = excluded.result_summary_json,
        error_message = excluded.error_message,
        updated_at = excluded.updated_at`,
      [
        lease.lease_key,
        lease.job_name,
        lease.owner_id,
        lease.status,
        lease.acquired_at,
        lease.expires_at,
        lease.completed_at ?? null,
        lease.result_summary_json ?? '{}',
        lease.error_message ?? null,
        lease.updated_at,
      ]
    );
  } catch {
    // Non-fatal SQLite mirror
  }
}

export async function completeDistributedJobLease(opts: {
  jobName: string;
  scopeKey: string;
  ownerId?: string;
  summary?: Record<string, unknown>;
  pg?: PgQueryable | null;
  sqliteDb?: SqliteDatabase | null;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const leaseKey = buildJobLeaseKey(opts.jobName, opts.scopeKey);
  const ownerId = opts.ownerId ?? resolveWorkerOwnerId();
  const summaryJson = JSON.stringify(opts.summary ?? {});

  if (opts.pg) {
    const res = await opts.pg.query<JobLeaseRecord>(
      `UPDATE "job_leases"
       SET "status" = 'completed',
           "completed_at" = $2,
           "result_summary_json" = $3,
           "error_message" = NULL,
           "updated_at" = $2
       WHERE "lease_key" = $1 AND ("owner_id" = $4 OR "status" <> 'running')
       RETURNING *`,
      [leaseKey, nowIso, summaryJson, ownerId]
    );
    if (res.rows[0]) {
      mirrorLeaseToSqlite(opts.sqliteDb, res.rows[0]);
      return;
    }
  }

  if (opts.sqliteDb && !opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `UPDATE job_leases
       SET status = 'completed', completed_at = ?, result_summary_json = ?, error_message = NULL, updated_at = ?
       WHERE lease_key = ?`,
      [nowIso, summaryJson, nowIso, leaseKey]
    );
  }
}

export async function failDistributedJobLease(opts: {
  jobName: string;
  scopeKey: string;
  ownerId?: string;
  errorMessage: string;
  pg?: PgQueryable | null;
  sqliteDb?: SqliteDatabase | null;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const leaseKey = buildJobLeaseKey(opts.jobName, opts.scopeKey);
  const ownerId = opts.ownerId ?? resolveWorkerOwnerId();
  const trimmedErr = opts.errorMessage.slice(0, 1000);

  if (opts.pg) {
    const res = await opts.pg.query<JobLeaseRecord>(
      `UPDATE "job_leases"
       SET "status" = 'failed',
           "error_message" = $2,
           "updated_at" = $3
       WHERE "lease_key" = $1 AND "owner_id" = $4
       RETURNING *`,
      [leaseKey, trimmedErr, nowIso, ownerId]
    );
    if (res.rows[0]) {
      mirrorLeaseToSqlite(opts.sqliteDb, res.rows[0]);
      return;
    }
  }

  if (opts.sqliteDb && !opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `UPDATE job_leases
       SET status = 'failed', error_message = ?, updated_at = ?
       WHERE lease_key = ? AND owner_id = ?`,
      [trimmedErr, nowIso, leaseKey, ownerId]
    );
  }
}

export async function listJobLeases(opts: {
  pg?: PgQueryable | null;
  sqliteDb?: SqliteDatabase | null;
  limit?: number;
}): Promise<JobLeaseRecord[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 40, 200));
  if (opts.pg) {
    try {
      const res = await opts.pg.query<JobLeaseRecord>(
        `SELECT * FROM "job_leases" ORDER BY "updated_at" DESC LIMIT $1`,
        [limit]
      );
      return res.rows;
    } catch {
      // Fallback to SQLite
    }
  }
  if (opts.sqliteDb) {
    return opts.sqliteDb.query<JobLeaseRecord>(
      'SELECT * FROM job_leases ORDER BY updated_at DESC LIMIT ?',
      [limit]
    );
  }
  return [];
}

/**
 * Per-host circuit breaker & adaptive rate-limit delay tracker.
 */
export class DomainCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly states = new Map<
    string,
    {
      consecutiveFailures: number;
      lastFailureAt: number | null;
      lastError: string | null;
      openUntil: number | null;
      lastRequestAt: number;
    }
  >();

  constructor(opts?: { failureThreshold?: number; cooldownMs?: number }) {
    this.failureThreshold = Math.max(2, opts?.failureThreshold ?? 5);
    this.cooldownMs = Math.max(10_000, opts?.cooldownMs ?? 30 * 60_000);
  }

  private normalizeHost(hostOrUrl: string): string {
    const raw = hostOrUrl.trim().toLowerCase();
    if (!raw) return 'unknown';
    try {
      if (raw.startsWith('http://') || raw.startsWith('https://')) {
        return new URL(raw).hostname.replace(/^www\./, '');
      }
    } catch {
      // ignore URL parse error
    }
    return raw.replace(/^www\./, '');
  }

  canRequest(hostOrUrl: string, nowMs = Date.now()): boolean {
    const host = this.normalizeHost(hostOrUrl);
    const entry = this.states.get(host);
    if (!entry || !entry.openUntil) return true;
    if (nowMs >= entry.openUntil) {
      // Half-open recovery
      entry.openUntil = null;
      entry.consecutiveFailures = 0;
      return true;
    }
    return false;
  }

  recordSuccess(hostOrUrl: string): void {
    const host = this.normalizeHost(hostOrUrl);
    this.states.set(host, {
      consecutiveFailures: 0,
      lastFailureAt: null,
      lastError: null,
      openUntil: null,
      lastRequestAt: Date.now(),
    });
  }

  recordFailure(hostOrUrl: string, errorMessage: string, httpStatus?: number, nowMs = Date.now()): boolean {
    const host = this.normalizeHost(hostOrUrl);
    const prev = this.states.get(host) ?? {
      consecutiveFailures: 0,
      lastFailureAt: null,
      lastError: null,
      openUntil: null,
      lastRequestAt: nowMs,
    };
    const isRateLimit = httpStatus === 403 || httpStatus === 429 || /429|403|cloudflare|rate limit|timeout/i.test(errorMessage);
    const weight = isRateLimit ? 2 : 1;
    const nextFailures = prev.consecutiveFailures + weight;
    const tripped = nextFailures >= this.failureThreshold;
    this.states.set(host, {
      consecutiveFailures: nextFailures,
      lastFailureAt: nowMs,
      lastError: errorMessage.slice(0, 400),
      openUntil: tripped ? nowMs + this.cooldownMs : prev.openUntil,
      lastRequestAt: nowMs,
    });
    return tripped;
  }

  async paceHost(hostOrUrl: string, minGapMs = 350, jitterMs = 450): Promise<void> {
    const host = this.normalizeHost(hostOrUrl);
    const entry = this.states.get(host);
    const now = Date.now();
    const waitBase = entry ? Math.max(0, entry.lastRequestAt + minGapMs - now) : 0;
    const jitter = jitterMs > 0 ? Math.floor(Math.random() * jitterMs) : 0;
    if (waitBase + jitter > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitBase + jitter));
    }
    const updated = this.states.get(host) ?? {
      consecutiveFailures: 0,
      lastFailureAt: null,
      lastError: null,
      openUntil: null,
      lastRequestAt: Date.now(),
    };
    updated.lastRequestAt = Date.now();
    this.states.set(host, updated);
  }

  getSnapshots(nowMs = Date.now()): CircuitStateSnapshot[] {
    const out: CircuitStateSnapshot[] = [];
    for (const [host, st] of this.states.entries()) {
      const isOpen = st.openUntil !== null && nowMs < st.openUntil;
      out.push({
        host,
        state: isOpen ? 'open' : 'closed',
        consecutiveFailures: st.consecutiveFailures,
        lastFailureAt: st.lastFailureAt ? new Date(st.lastFailureAt).toISOString() : null,
        lastError: st.lastError,
        openUntil: isOpen && st.openUntil ? new Date(st.openUntil).toISOString() : null,
      });
    }
    return out.sort((a, b) => a.host.localeCompare(b.host));
  }
}

export const sharedDomainCircuitBreaker = new DomainCircuitBreaker();

function buildRetryItemId(jobType: string, targetKey: string, sourceWebsite: string): string {
  return crypto
    .createHash('sha256')
    .update(`${jobType}|${targetKey}|${sourceWebsite}`)
    .digest('hex')
    .slice(0, 32);
}

export function computeRetryNextAtIso(attempts: number, now = new Date(), maxJitterMs = 30_000): string {
  const baseMs = 5 * 60_000; // 5m -> 15m -> 45m -> 135m -> 360m
  const backoffMs = Math.min(6 * 60 * 60_000, baseMs * Math.pow(3, Math.max(0, attempts - 1)));
  const jitter = maxJitterMs > 0 ? Math.floor(Math.random() * maxJitterMs) : 0;
  return new Date(now.getTime() + backoffMs + jitter).toISOString();
}

export async function enqueueScrapeFailure(opts: {
  sqliteDb?: SqliteDatabase | null;
  pg?: PgQueryable | null;
  jobType: RetryJobType | string;
  targetKey: string;
  sourceWebsite: string;
  errorMessage: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  now?: Date;
  maxJitterMs?: number;
}): Promise<ScrapeRetryQueueRow | null> {
  const nowDate = opts.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const targetKey = opts.targetKey.trim().toUpperCase();
  const sourceWebsite = opts.sourceWebsite.trim().toLowerCase() || 'unknown';
  const id = buildRetryItemId(opts.jobType, targetKey, sourceWebsite);
  const maxAttempts = Math.max(1, Math.min(opts.maxAttempts ?? 5, 15));
  const payloadJson = JSON.stringify(opts.payload ?? {});
  const errTrimmed = opts.errorMessage.slice(0, 1000);

  let existingAttempts = 0;
  if (opts.pg) {
    const prev = await opts.pg
      .query<{ attempts: number; status: string }>(
        `SELECT "attempts", "status" FROM "scrape_retry_queue" WHERE "id" = $1 LIMIT 1`,
        [id]
      )
      .catch(() => ({ rows: [] as Array<{ attempts: number; status: string }> }));
    if (prev.rows[0] && prev.rows[0].status !== 'succeeded') {
      existingAttempts = Number(prev.rows[0].attempts || 0);
    }
  } else if (opts.sqliteDb) {
    const prev = opts.sqliteDb.get<{ attempts: number; status: string }>(
      'SELECT attempts, status FROM scrape_retry_queue WHERE id = ?',
      [id]
    );
    if (prev && prev.status !== 'succeeded') {
      existingAttempts = Number(prev.attempts || 0);
    }
  }

  const nextAttempts = existingAttempts + 1;
  const nextStatus = nextAttempts >= maxAttempts ? 'dead_letter' : 'pending';
  const nextRetryAt = computeRetryNextAtIso(nextAttempts, nowDate, opts.maxJitterMs ?? 30_000);

  const row: ScrapeRetryQueueRow = {
    id,
    job_type: opts.jobType,
    target_key: targetKey,
    source_website: sourceWebsite,
    payload_json: payloadJson,
    attempts: nextAttempts,
    max_attempts: maxAttempts,
    status: nextStatus,
    last_error: errTrimmed,
    next_retry_at: nextRetryAt,
    last_attempt_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  if (opts.sqliteDb && !opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `INSERT INTO scrape_retry_queue (
        id, job_type, target_key, source_website, payload_json, attempts, max_attempts,
        status, last_error, next_retry_at, last_attempt_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        payload_json = excluded.payload_json,
        attempts = excluded.attempts,
        max_attempts = excluded.max_attempts,
        status = excluded.status,
        last_error = excluded.last_error,
        next_retry_at = excluded.next_retry_at,
        last_attempt_at = excluded.last_attempt_at,
        updated_at = excluded.updated_at`,
      [
        row.id,
        row.job_type,
        row.target_key,
        row.source_website,
        row.payload_json,
        row.attempts,
        row.max_attempts,
        row.status,
        row.last_error,
        row.next_retry_at,
        row.last_attempt_at,
        row.created_at,
        row.updated_at,
      ]
    );
  }

  if (opts.pg) {
    await opts.pg.query(
      `INSERT INTO "scrape_retry_queue" (
        "id", "job_type", "target_key", "source_website", "payload_json", "attempts", "max_attempts",
        "status", "last_error", "next_retry_at", "last_attempt_at", "created_at", "updated_at"
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      ON CONFLICT ("id") DO UPDATE SET
        "payload_json" = EXCLUDED."payload_json",
        "attempts" = EXCLUDED."attempts",
        "max_attempts" = EXCLUDED."max_attempts",
        "status" = EXCLUDED."status",
        "last_error" = EXCLUDED."last_error",
        "next_retry_at" = EXCLUDED."next_retry_at",
        "last_attempt_at" = EXCLUDED."last_attempt_at",
        "updated_at" = EXCLUDED."updated_at"`,
      [
        row.id,
        row.job_type,
        row.target_key,
        row.source_website,
        row.payload_json,
        row.attempts,
        row.max_attempts,
        row.status,
        row.last_error,
        row.next_retry_at,
        row.last_attempt_at,
        row.created_at,
        row.updated_at,
      ]
    );
  }

  return row;
}

export async function markScrapeRetrySucceeded(opts: {
  sqliteDb?: SqliteDatabase | null;
  pg?: PgQueryable | null;
  jobType: RetryJobType | string;
  targetKey: string;
  sourceWebsite: string;
}): Promise<void> {
  const targetKey = opts.targetKey.trim().toUpperCase();
  const sourceWebsite = opts.sourceWebsite.trim().toLowerCase() || 'unknown';
  const id = buildRetryItemId(opts.jobType, targetKey, sourceWebsite);
  const nowIso = new Date().toISOString();

  if (opts.sqliteDb && !opts.sqliteDb.isReadOnly()) {
    opts.sqliteDb.run(
      `UPDATE scrape_retry_queue
       SET status = 'succeeded', last_error = NULL, last_attempt_at = ?, updated_at = ?
       WHERE id = ?`,
      [nowIso, nowIso, id]
    );
  }
  if (opts.pg) {
    await opts.pg
      .query(
        `UPDATE "scrape_retry_queue"
         SET "status" = 'succeeded', "last_error" = NULL, "last_attempt_at" = $2, "updated_at" = $2
         WHERE "id" = $1`,
        [id, nowIso]
      )
      .catch(() => {});
  }
}

export async function listDueRetryItems(opts: {
  sqliteDb?: SqliteDatabase | null;
  pg?: PgQueryable | null;
  nowIso?: string;
  limit?: number;
}): Promise<ScrapeRetryQueueRow[]> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 100));

  if (opts.pg) {
    try {
      const res = await opts.pg.query<ScrapeRetryQueueRow>(
        `SELECT * FROM "scrape_retry_queue"
         WHERE "status" IN ('pending', 'retrying') AND "next_retry_at" <= $1
         ORDER BY "next_retry_at" ASC
         LIMIT $2`,
        [nowIso, limit]
      );
      return res.rows;
    } catch {
      // fallback to SQLite
    }
  }

  if (opts.sqliteDb) {
    return opts.sqliteDb.query<ScrapeRetryQueueRow>(
      `SELECT * FROM scrape_retry_queue
       WHERE status IN ('pending', 'retrying') AND next_retry_at <= ?
       ORDER BY next_retry_at ASC
       LIMIT ?`,
      [nowIso, limit]
    );
  }
  return [];
}

export async function getRetryQueueSummary(opts: {
  sqliteDb?: SqliteDatabase | null;
  pg?: PgQueryable | null;
}) {
  const counts: Record<string, number> = {
    pending: 0,
    retrying: 0,
    succeeded: 0,
    dead_letter: 0,
  };
  let recent: ScrapeRetryQueueRow[] = [];

  if (opts.pg) {
    try {
      const grp = await opts.pg.query<{ status: string; cnt: string | number }>(
        `SELECT "status", COUNT(*) AS cnt FROM "scrape_retry_queue" GROUP BY "status"`
      );
      for (const r of grp.rows) counts[r.status] = Number(r.cnt || 0);
      const rec = await opts.pg.query<ScrapeRetryQueueRow>(
        `SELECT * FROM "scrape_retry_queue" ORDER BY "updated_at" DESC LIMIT 30`
      );
      recent = rec.rows;
      return { counts, recent };
    } catch {
      // fallback to SQLite
    }
  }

  if (opts.sqliteDb) {
    const grp = opts.sqliteDb.query<{ status: string; cnt: number }>(
      'SELECT status, COUNT(*) AS cnt FROM scrape_retry_queue GROUP BY status'
    );
    for (const r of grp) counts[r.status] = Number(r.cnt || 0);
    recent = opts.sqliteDb.query<ScrapeRetryQueueRow>(
      'SELECT * FROM scrape_retry_queue ORDER BY updated_at DESC LIMIT 30'
    );
  }

  return { counts, recent };
}

export async function processDueRetryQueue(opts: {
  sqliteDb?: SqliteDatabase | null;
  pg?: PgQueryable | null;
  limit?: number;
  now?: Date;
  circuitBreaker?: DomainCircuitBreaker;
  handlers: Partial<Record<RetryJobType | string, (item: ScrapeRetryQueueRow) => Promise<void>>>;
}): Promise<{
  checked: number;
  succeeded: number;
  rescheduled: number;
  deadLettered: number;
  skippedCircuitOpen: number;
}> {
  const now = opts.now ?? new Date();
  const breaker = opts.circuitBreaker ?? sharedDomainCircuitBreaker;
  const due = await listDueRetryItems({
    sqliteDb: opts.sqliteDb,
    pg: opts.pg,
    nowIso: now.toISOString(),
    limit: opts.limit ?? 15,
  });

  let succeeded = 0;
  let rescheduled = 0;
  let deadLettered = 0;
  let skippedCircuitOpen = 0;

  for (const item of due) {
    const handler = opts.handlers[item.job_type];
    if (!handler) continue;
    if (!breaker.canRequest(item.source_website, now.getTime())) {
      skippedCircuitOpen++;
      continue;
    }
    try {
      await handler(item);
      breaker.recordSuccess(item.source_website);
      await markScrapeRetrySucceeded({
        sqliteDb: opts.sqliteDb,
        pg: opts.pg,
        jobType: item.job_type,
        targetKey: item.target_key,
        sourceWebsite: item.source_website,
      });
      succeeded++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      breaker.recordFailure(item.source_website, msg);
      const updated = await enqueueScrapeFailure({
        sqliteDb: opts.sqliteDb,
        pg: opts.pg,
        jobType: item.job_type,
        targetKey: item.target_key,
        sourceWebsite: item.source_website,
        errorMessage: msg,
        maxAttempts: item.max_attempts,
        now,
      });
      if (updated?.status === 'dead_letter') deadLettered++;
      else rescheduled++;
    }
  }

  return {
    checked: due.length,
    succeeded,
    rescheduled,
    deadLettered,
    skippedCircuitOpen,
  };
}

let lastWebhookAlertSentMs = 0;

export async function dispatchDataAlertWebhook(params: {
  title: string;
  severity: 'info' | 'warning' | 'critical';
  details: Record<string, unknown>;
  cooldownMs?: number;
}): Promise<{ sent: boolean; reason?: string }> {
  const rawUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!rawUrl) return { sent: false, reason: 'ALERT_WEBHOOK_URL not configured' };

  const cooldownMs = Math.max(60_000, params.cooldownMs ?? 30 * 60_000);
  const now = Date.now();
  if (now - lastWebhookAlertSentMs < cooldownMs) {
    return { sent: false, reason: 'cooldown active' };
  }

  try {
    const safeUrl = (await validatePublicHttpUrl(rawUrl)).toString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(safeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: 'nepse-intelligence',
          severity: params.severity,
          title: params.title,
          timestamp: new Date().toISOString(),
          details: params.details,
        }),
        signal: controller.signal,
      });
      if (res.ok) {
        lastWebhookAlertSentMs = now;
        return { sent: true };
      }
      return { sent: false, reason: `HTTP ${res.status}` };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function getDataFreshnessHealthReport(opts: {
  sqliteDb: SqliteDatabase;
  pg?: PgQueryable | null;
}) {
  const latestEod = opts.sqliteDb.get<{ trading_date: string }>(
    'SELECT MAX(trading_date) AS trading_date FROM daily_prices'
  )?.trading_date ?? null;
  const latestFloorsheet = opts.sqliteDb.get<{ trading_date: string }>(
    'SELECT MAX(trading_date) AS trading_date FROM floorsheet_sessions'
  )?.trading_date ?? null;
  const latestSync = opts.sqliteDb.get<{ status: string; finished_at: string | null }>(
    'SELECT status, finished_at FROM db_sync_runs ORDER BY started_at DESC LIMIT 1'
  ) ?? null;

  const retrySummary = await getRetryQueueSummary({ sqliteDb: opts.sqliteDb, pg: opts.pg });
  const recentLeases = await listJobLeases({ pg: opts.pg, sqliteDb: opts.sqliteDb, limit: 15 });
  const circuits = sharedDomainCircuitBreaker.getSnapshots();

  return {
    latestEodDate: latestEod,
    latestFloorsheetDate: latestFloorsheet,
    latestSyncStatus: latestSync?.status ?? null,
    latestSyncFinishedAt: latestSync?.finished_at ?? null,
    retryQueueCounts: retrySummary.counts,
    recentLeases,
    circuits,
  };
}
