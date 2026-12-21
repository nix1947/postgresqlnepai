-- CreateTable
CREATE TABLE IF NOT EXISTS "strategy_auto_trades" (
    "id" SERIAL NOT NULL,
    "plan_id" TEXT NOT NULL,
    "plan_label" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'live_auto',
    "entry_date" TEXT NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "stop_loss" DOUBLE PRECISION NOT NULL,
    "active_stop_loss" DOUBLE PRECISION NOT NULL,
    "target1" DOUBLE PRECISION NOT NULL,
    "target2" DOUBLE PRECISION,
    "close_horizon" TEXT NOT NULL DEFAULT 'weekly',
    "max_hold_sessions" INTEGER NOT NULL DEFAULT 5,
    "ratchet_mode" INTEGER NOT NULL DEFAULT 0,
    "partial_t1_hit" INTEGER NOT NULL DEFAULT 0,
    "partial_exit_price" DOUBLE PRECISION,
    "partial_exit_date" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "exit_date" TEXT,
    "exit_price" DOUBLE PRECISION,
    "exit_reason" TEXT,
    "hold_sessions" INTEGER NOT NULL DEFAULT 0,
    "gross_return_pct" DOUBLE PRECISION,
    "net_return_pct" DOUBLE PRECISION,
    "confidence_pct" DOUBLE PRECISION,
    "setup_note" TEXT,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "strategy_auto_trades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "strategy_auto_runs" (
    "id" SERIAL NOT NULL,
    "trading_date" TEXT NOT NULL,
    "close_horizon" TEXT NOT NULL,
    "run_type" TEXT NOT NULL DEFAULT 'daily_auto',
    "opened_count" INTEGER NOT NULL DEFAULT 0,
    "closed_count" INTEGER NOT NULL DEFAULT 0,
    "updated_count" INTEGER NOT NULL DEFAULT 0,
    "recommended_plan_id" TEXT,
    "summary_note" TEXT,
    "run_at" TEXT NOT NULL,

    CONSTRAINT "strategy_auto_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "strategy_auto_trades_natural_key"
    ON "strategy_auto_trades"("plan_id", "symbol", "entry_date", "close_horizon", "source");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "strategy_auto_trades_status_plan_id_idx"
    ON "strategy_auto_trades"("status", "plan_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "strategy_auto_trades_exit_date_idx"
    ON "strategy_auto_trades"("exit_date" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "strategy_auto_trades_entry_date_idx"
    ON "strategy_auto_trades"("entry_date" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "strategy_auto_runs_trading_date_run_at_idx"
    ON "strategy_auto_runs"("trading_date" DESC, "run_at" DESC);
