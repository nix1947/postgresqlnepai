import type { MigrationDefinition } from '../types.ts';

export const migration005RobustSyncAndRetryQueue: MigrationDefinition = {
  version: 5,
  name: 'robust_sync_and_retry_queue',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS job_leases (
        lease_key TEXT PRIMARY KEY,
        job_name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'running',
        acquired_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        completed_at TEXT,
        result_summary_json TEXT NOT NULL DEFAULT '{}',
        error_message TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_job_leases_job_status ON job_leases(job_name, status);

      CREATE TABLE IF NOT EXISTS scrape_retry_queue (
        id TEXT PRIMARY KEY,
        job_type TEXT NOT NULL,
        target_key TEXT NOT NULL,
        source_website TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        status TEXT NOT NULL DEFAULT 'pending',
        last_error TEXT,
        next_retry_at TEXT NOT NULL,
        last_attempt_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(job_type, target_key, source_website)
      );
      CREATE INDEX IF NOT EXISTS idx_retry_queue_status_next ON scrape_retry_queue(status, next_retry_at);
    `);
  },
};
