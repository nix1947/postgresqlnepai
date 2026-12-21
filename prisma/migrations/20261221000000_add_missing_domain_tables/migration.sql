-- Add 13 domain tables from SQLite migrations 006 through 010 so PostgreSQL matches SQLite 1:1

-- Mutual Fund Holdings & NAVs (006 + 007)
CREATE TABLE IF NOT EXISTS "mutual_fund_schemes" (
    "scheme_symbol" TEXT NOT NULL,
    "scheme_name" TEXT NOT NULL,
    "fund_type" TEXT,
    "total_paid_up" DOUBLE PRECISION,
    "expense_ratio" DOUBLE PRECISION,
    "pe_ratio" DOUBLE PRECISION,
    "date_of_maturity" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "mutual_fund_schemes_pkey" PRIMARY KEY ("scheme_symbol")
);

CREATE TABLE IF NOT EXISTS "mutual_fund_monthly_navs" (
    "scheme_symbol" TEXT NOT NULL,
    "month_key" TEXT NOT NULL,
    "month_label" TEXT NOT NULL,
    "bs_year" INTEGER NOT NULL,
    "bs_month" INTEGER NOT NULL,
    "bs_ordinal" INTEGER NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "monthly_nav" DOUBLE PRECISION,
    "weekly_nav" DOUBLE PRECISION,
    "market_price" DOUBLE PRECISION,
    "asset_stock_market_pct" DOUBLE PRECISION,
    "asset_cash_pct" DOUBLE PRECISION,
    "asset_fixed_income_pct" DOUBLE PRECISION,
    "asset_stock_market_amt" DOUBLE PRECISION,
    "asset_cash_amt" DOUBLE PRECISION,
    "asset_fixed_income_amt" DOUBLE PRECISION,
    "expected_dividend" TEXT,
    "monthly_nav_date" TEXT,
    "scraped_at" TEXT NOT NULL,

    CONSTRAINT "mutual_fund_monthly_navs_pkey" PRIMARY KEY ("scheme_symbol", "month_key")
);

CREATE INDEX IF NOT EXISTS "idx_mf_navs_month_ord"
    ON "mutual_fund_monthly_navs"("bs_ordinal" DESC, "scheme_symbol");

CREATE TABLE IF NOT EXISTS "mutual_fund_monthly_holdings" (
    "scheme_symbol" TEXT NOT NULL,
    "month_key" TEXT NOT NULL,
    "stock_symbol" TEXT NOT NULL,
    "stock_name" TEXT,
    "shares" DOUBLE PRECISION NOT NULL,
    "month_label" TEXT NOT NULL,
    "bs_ordinal" INTEGER NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "ltp_at_snapshot" DOUBLE PRECISION,
    "market_value_rs" DOUBLE PRECISION,
    "avg_cost_price" DOUBLE PRECISION,
    "source_url" TEXT,
    "scraped_at" TEXT NOT NULL,

    CONSTRAINT "mutual_fund_monthly_holdings_pkey" PRIMARY KEY ("scheme_symbol", "month_key", "stock_symbol")
);

CREATE INDEX IF NOT EXISTS "idx_mf_holdings_month_stock"
    ON "mutual_fund_monthly_holdings"("month_key", "stock_symbol");
CREATE INDEX IF NOT EXISTS "idx_mf_holdings_stock_ord"
    ON "mutual_fund_monthly_holdings"("stock_symbol", "bs_ordinal" DESC);
CREATE INDEX IF NOT EXISTS "idx_mf_holdings_scheme_ord"
    ON "mutual_fund_monthly_holdings"("scheme_symbol", "bs_ordinal" DESC);

CREATE TABLE IF NOT EXISTS "mutual_fund_scrape_runs" (
    "run_id" TEXT NOT NULL,
    "triggered_by" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "schemes_total" INTEGER NOT NULL DEFAULT 0,
    "schemes_succeeded" INTEGER NOT NULL DEFAULT 0,
    "holdings_upserted" INTEGER NOT NULL DEFAULT 0,
    "months_detected_json" TEXT NOT NULL DEFAULT '[]',
    "errors_json" TEXT NOT NULL DEFAULT '[]',
    "started_at" TEXT NOT NULL,
    "finished_at" TEXT,

    CONSTRAINT "mutual_fund_scrape_runs_pkey" PRIMARY KEY ("run_id")
);

CREATE INDEX IF NOT EXISTS "idx_mf_runs_started"
    ON "mutual_fund_scrape_runs"("started_at" DESC);

-- AI Agent Run History (008)
CREATE TABLE IF NOT EXISTS "ai_agent_runs" (
    "id" TEXT NOT NULL,
    "persona" TEXT NOT NULL,
    "symbol" TEXT,
    "compare_symbol" TEXT,
    "prompt" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "consensus_label" TEXT,
    "trader_verdict" TEXT,
    "trader_conviction" INTEGER,
    "value_verdict" TEXT,
    "value_conviction" INTEGER,
    "response_json" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "ai_agent_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_ai_agent_runs_created_at"
    ON "ai_agent_runs"("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_ai_agent_runs_symbol"
    ON "ai_agent_runs"("symbol", "created_at" DESC);

-- Pro Platform Features (009)
CREATE TABLE IF NOT EXISTS "signal_calls" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "archetype" TEXT,
    "verdict" TEXT,
    "conviction" INTEGER,
    "entry_price" DOUBLE PRECISION,
    "entry_date" TEXT NOT NULL,
    "nepse_entry" DOUBLE PRECISION,
    "early_score" INTEGER,
    "confidence_score" INTEGER,
    "notes" TEXT,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "signal_calls_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_signal_calls_symbol_date"
    ON "signal_calls"("symbol", "entry_date" DESC);
CREATE INDEX IF NOT EXISTS "idx_signal_calls_created_at"
    ON "signal_calls"("created_at" DESC);

CREATE TABLE IF NOT EXISTS "user_alerts" (
    "id" TEXT NOT NULL,
    "symbol" TEXT,
    "rule_type" TEXT NOT NULL,
    "threshold" DOUBLE PRECISION,
    "label" TEXT NOT NULL,
    "enabled" INTEGER NOT NULL DEFAULT 1,
    "last_triggered_at" TEXT,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "user_alerts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_user_alerts_enabled"
    ON "user_alerts"("enabled");

CREATE TABLE IF NOT EXISTS "alert_events" (
    "id" TEXT NOT NULL,
    "alert_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "rule_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "metric_value" DOUBLE PRECISION,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "read_flag" INTEGER NOT NULL DEFAULT 0,
    "triggered_date" TEXT NOT NULL,
    "triggered_at" TEXT NOT NULL,

    CONSTRAINT "alert_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_alert_events_read"
    ON "alert_events"("read_flag", "triggered_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_alert_events_dedup"
    ON "alert_events"("alert_id", "symbol", "triggered_date");

CREATE TABLE IF NOT EXISTS "daily_valuation_snapshots" (
    "snapshot_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "ltp" DOUBLE PRECISION,
    "pe" DOUBLE PRECISION,
    "pb" DOUBLE PRECISION,
    "roe_pct" DOUBLE PRECISION,
    "eps" DOUBLE PRECISION,
    "margin_of_safety_pct" DOUBLE PRECISION,
    "early_score" INTEGER,
    "nas" DOUBLE PRECISION,
    "confidence_score" INTEGER,
    "sector_median_pe" DOUBLE PRECISION,
    "sector_median_pb" DOUBLE PRECISION,
    "nepse_index" DOUBLE PRECISION,

    CONSTRAINT "daily_valuation_snapshots_pkey" PRIMARY KEY ("snapshot_date", "symbol")
);

CREATE INDEX IF NOT EXISTS "idx_val_snap_symbol_date"
    ON "daily_valuation_snapshots"("symbol", "snapshot_date" DESC);

CREATE TABLE IF NOT EXISTS "screener_presets" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "filters_json" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "screener_presets_pkey" PRIMARY KEY ("id")
);

-- Margin Trades (010)
CREATE TABLE IF NOT EXISTS "margin_trade_snapshots" (
    "business_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "security_id" INTEGER,
    "security_name" TEXT NOT NULL,
    "share_type" TEXT,
    "quantity" BIGINT NOT NULL DEFAULT 0,
    "amount_invested" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "avg_margin_price" DOUBLE PRECISION,
    "source" TEXT NOT NULL DEFAULT 'nepse_official',
    "source_url" TEXT,
    "raw_json" TEXT,
    "collected_at" TEXT NOT NULL,

    CONSTRAINT "margin_trade_snapshots_pkey" PRIMARY KEY ("business_date", "symbol")
);

CREATE INDEX IF NOT EXISTS "idx_margin_trades_symbol_date"
    ON "margin_trade_snapshots"("symbol", "business_date" DESC);
CREATE INDEX IF NOT EXISTS "idx_margin_trades_date_amt"
    ON "margin_trade_snapshots"("business_date" DESC, "amount_invested" DESC);

CREATE TABLE IF NOT EXISTS "margin_eligible_securities" (
    "symbol" TEXT NOT NULL,
    "security_id" INTEGER,
    "company_name" TEXT NOT NULL,
    "security_name" TEXT,
    "sector_name" TEXT,
    "regulatory_body" TEXT,
    "instrument_type" TEXT,
    "status" TEXT,
    "first_seen_date" TEXT NOT NULL,
    "last_seen_date" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "margin_eligible_securities_pkey" PRIMARY KEY ("symbol")
);

CREATE INDEX IF NOT EXISTS "idx_margin_eligible_sector"
    ON "margin_eligible_securities"("sector_name");

CREATE TABLE IF NOT EXISTS "margin_collection_logs" (
    "id" SERIAL NOT NULL,
    "business_date" TEXT,
    "trigger_source" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "eligible_count" INTEGER NOT NULL DEFAULT 0,
    "total_amount_invested" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "error_message" TEXT,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "collected_at" TEXT NOT NULL,

    CONSTRAINT "margin_collection_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_margin_logs_collected_at"
    ON "margin_collection_logs"("collected_at" DESC);
