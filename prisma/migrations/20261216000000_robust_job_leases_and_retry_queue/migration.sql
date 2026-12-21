-- CreateTable
CREATE TABLE "job_leases" (
    "lease_key" TEXT NOT NULL,
    "job_name" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "acquired_at" TEXT NOT NULL,
    "expires_at" TEXT NOT NULL,
    "completed_at" TEXT,
    "result_summary_json" TEXT NOT NULL DEFAULT '{}',
    "error_message" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "job_leases_pkey" PRIMARY KEY ("lease_key")
);

-- CreateTable
CREATE TABLE "scrape_retry_queue" (
    "id" TEXT NOT NULL,
    "job_type" TEXT NOT NULL,
    "target_key" TEXT NOT NULL,
    "source_website" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL DEFAULT '{}',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "last_error" TEXT,
    "next_retry_at" TEXT NOT NULL,
    "last_attempt_at" TEXT,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "scrape_retry_queue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_leases_job_name_status_idx" ON "job_leases"("job_name", "status");

-- CreateIndex
CREATE INDEX "scrape_retry_queue_status_next_retry_at_idx" ON "scrape_retry_queue"("status", "next_retry_at");

-- CreateIndex
CREATE UNIQUE INDEX "scrape_retry_queue_job_type_target_key_source_website_key" ON "scrape_retry_queue"("job_type", "target_key", "source_website");
