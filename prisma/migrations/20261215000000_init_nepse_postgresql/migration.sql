-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "app_kv_meta" (
    "key" TEXT NOT NULL,
    "value_json" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "app_kv_meta_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "symbols" (
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "sector" TEXT NOT NULL DEFAULT 'Other',
    "is_equity" INTEGER NOT NULL DEFAULT 1,
    "last_date" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "symbols_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "company_profiles" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL DEFAULT 'Other',
    "sector_group" TEXT NOT NULL DEFAULT 'Other',
    "industry" TEXT,
    "business_overview" TEXT,
    "company_id" TEXT,
    "paid_up_capital_npr" DOUBLE PRECISION,
    "listed_shares" BIGINT,
    "face_value" DOUBLE PRECISION,
    "promoter_pct" DOUBLE PRECISION,
    "public_pct" DOUBLE PRECISION,
    "promoter_shares" BIGINT,
    "public_shares" BIGINT,
    "registrar" TEXT,
    "website" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "listing_date" TEXT,
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "profile_json" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "company_profiles_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "daily_prices" (
    "trading_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "conf" DOUBLE PRECISION,
    "open" DOUBLE PRECISION NOT NULL,
    "high" DOUBLE PRECISION NOT NULL,
    "low" DOUBLE PRECISION NOT NULL,
    "close" DOUBLE PRECISION NOT NULL,
    "ltp" DOUBLE PRECISION NOT NULL,
    "close_ltp" DOUBLE PRECISION,
    "close_ltp_pct" DOUBLE PRECISION,
    "vwap" DOUBLE PRECISION,
    "volume" BIGINT NOT NULL DEFAULT 0,
    "prev_close" DOUBLE PRECISION NOT NULL,
    "turnover" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "trans" INTEGER NOT NULL DEFAULT 0,
    "diff" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "price_range" DOUBLE PRECISION,
    "diff_pct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "range_pct" DOUBLE PRECISION,
    "vwap_pct" DOUBLE PRECISION,
    "d120" DOUBLE PRECISION,
    "d180" DOUBLE PRECISION,
    "w52_high" DOUBLE PRECISION,
    "w52_low" DOUBLE PRECISION,

    CONSTRAINT "daily_prices_pkey" PRIMARY KEY ("trading_date","symbol")
);

-- CreateTable
CREATE TABLE "daily_market_aggregates" (
    "trading_date" TEXT NOT NULL,
    "turnover" DOUBLE PRECISION NOT NULL,
    "volume" BIGINT NOT NULL,
    "companies" INTEGER NOT NULL,
    "advancers" INTEGER NOT NULL,
    "decliners" INTEGER NOT NULL,
    "unchanged" INTEGER NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "daily_market_aggregates_pkey" PRIMARY KEY ("trading_date")
);

-- CreateTable
CREATE TABLE "daily_symbol_indicators" (
    "trading_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "avg_vol_20" DOUBLE PRECISION,
    "avg_turn_20" DOUBLE PRECISION,
    "sma20" DOUBLE PRECISION,
    "sma50" DOUBLE PRECISION,
    "rsi14" DOUBLE PRECISION,
    "atr14" DOUBLE PRECISION,
    "ret_5d" DOUBLE PRECISION,
    "ret_20d" DOUBLE PRECISION,
    "up_down_vol_ratio_20" DOUBLE PRECISION,
    "close_pos_pct" DOUBLE PRECISION,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "daily_symbol_indicators_pkey" PRIMARY KEY ("trading_date","symbol")
);

-- CreateTable
CREATE TABLE "today_price_snapshots" (
    "trading_date" TEXT NOT NULL,
    "fetched_at" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "market_status" TEXT NOT NULL,
    "total_market_cap_npr" DOUBLE PRECISION,
    "row_count" INTEGER NOT NULL,
    "rows_json" TEXT NOT NULL,

    CONSTRAINT "today_price_snapshots_pkey" PRIMARY KEY ("trading_date")
);

-- CreateTable
CREATE TABLE "floorsheet_sessions" (
    "trading_date" TEXT NOT NULL,
    "collected_at" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_url" TEXT,
    "raw_row_count" INTEGER NOT NULL,
    "valid_row_count" INTEGER NOT NULL,
    "duplicate_contract_count" INTEGER NOT NULL,
    "rejected_row_count" INTEGER NOT NULL,
    "missing_fields_count" INTEGER NOT NULL,
    "missing_fields_notes_json" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "total_volume" BIGINT NOT NULL,
    "total_turnover" DOUBLE PRECISION NOT NULL,
    "total_transactions" INTEGER NOT NULL,
    "unique_symbols" INTEGER NOT NULL,
    "unique_buy_brokers" INTEGER NOT NULL,
    "unique_sell_brokers" INTEGER NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "floorsheet_sessions_pkey" PRIMARY KEY ("trading_date")
);

-- CreateTable
CREATE TABLE "floorsheet_contracts" (
    "trading_date" TEXT NOT NULL,
    "contract_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "buyer_broker_id" TEXT NOT NULL,
    "seller_broker_id" TEXT NOT NULL,
    "quantity" BIGINT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "traded_at" TEXT,

    CONSTRAINT "floorsheet_contracts_pkey" PRIMARY KEY ("trading_date","contract_id")
);

-- CreateTable
CREATE TABLE "floorsheet_stock_summaries" (
    "trading_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "ltp" DOUBLE PRECISION NOT NULL,
    "change_pct" DOUBLE PRECISION,
    "total_qty" BIGINT NOT NULL,
    "total_value" DOUBLE PRECISION NOT NULL,
    "tx_count" INTEGER NOT NULL,
    "active_buy_brokers" INTEGER NOT NULL,
    "active_sell_brokers" INTEGER NOT NULL,
    "net_top5_flow_value" DOUBLE PRECISION NOT NULL,
    "bnf_norm" DOUBLE PRECISION NOT NULL,
    "nas" DOUBLE PRECISION NOT NULL,
    "bsi" DOUBLE PRECISION NOT NULL,
    "bci" DOUBLE PRECISION NOT NULL,
    "smap" DOUBLE PRECISION NOT NULL,
    "vwbf" DOUBLE PRECISION NOT NULL,
    "uas" DOUBLE PRECISION NOT NULL,
    "drs" DOUBLE PRECISION NOT NULL,
    "pvbc" DOUBLE PRECISION NOT NULL,
    "top3_buyer_pct" DOUBLE PRECISION NOT NULL,
    "top5_buyer_pct" DOUBLE PRECISION NOT NULL,
    "top10_buyer_pct" DOUBLE PRECISION NOT NULL,
    "top3_seller_pct" DOUBLE PRECISION NOT NULL,
    "top5_seller_pct" DOUBLE PRECISION NOT NULL,
    "top10_seller_pct" DOUBLE PRECISION NOT NULL,
    "buyer_hhi" INTEGER NOT NULL,
    "seller_hhi" INTEGER NOT NULL,
    "self_match_tx_count" INTEGER NOT NULL,
    "self_match_qty" BIGINT NOT NULL,
    "self_match_value" DOUBLE PRECISION NOT NULL,
    "large_block_value_pct" DOUBLE PRECISION NOT NULL,
    "payload_json" TEXT NOT NULL,
    "large_contracts_json" TEXT NOT NULL,
    "repeated_brokers_json" TEXT NOT NULL,

    CONSTRAINT "floorsheet_stock_summaries_pkey" PRIMARY KEY ("trading_date","symbol")
);

-- CreateTable
CREATE TABLE "floorsheet_broker_summaries" (
    "trading_date" TEXT NOT NULL,
    "broker_id" TEXT NOT NULL,
    "buy_qty" BIGINT NOT NULL,
    "buy_value" DOUBLE PRECISION NOT NULL,
    "sell_qty" BIGINT NOT NULL,
    "sell_value" DOUBLE PRECISION NOT NULL,
    "net_qty" BIGINT NOT NULL,
    "net_value" DOUBLE PRECISION NOT NULL,
    "total_turnover" DOUBLE PRECISION NOT NULL,
    "tx_count" INTEGER NOT NULL,
    "securities_traded_count" INTEGER NOT NULL,
    "self_match_tx_count" INTEGER NOT NULL,
    "self_match_qty" BIGINT NOT NULL,
    "self_match_value" DOUBLE PRECISION NOT NULL,
    "matched_turnover_pct" DOUBLE PRECISION NOT NULL,
    "positions_json" TEXT NOT NULL,
    "top_bought_json" TEXT NOT NULL,
    "top_sold_json" TEXT NOT NULL,

    CONSTRAINT "floorsheet_broker_summaries_pkey" PRIMARY KEY ("trading_date","broker_id")
);

-- CreateTable
CREATE TABLE "floorsheet_collection_logs" (
    "id" TEXT NOT NULL,
    "timestamp" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "trading_date" TEXT,
    "rows_saved" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "message" TEXT NOT NULL,

    CONSTRAINT "floorsheet_collection_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "floorsheet_alerts" (
    "id" TEXT NOT NULL,
    "alert_type" TEXT NOT NULL,
    "trading_date" TEXT NOT NULL,
    "symbol" TEXT,
    "payload_json" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "floorsheet_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phase2_market_memory" (
    "memory_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "phase2_market_memory_pkey" PRIMARY KEY ("memory_key")
);

-- CreateTable
CREATE TABLE "financial_snapshots" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "scraped_at" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "periods_json" TEXT NOT NULL,
    "tabs_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "financial_snapshots_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "fundamental_ledgers" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "sector_group" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "official_sources_json" TEXT NOT NULL,

    CONSTRAINT "fundamental_ledgers_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "fundamental_statements" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "period_label" TEXT NOT NULL,
    "sort_key" INTEGER NOT NULL,
    "publication_date" TEXT,
    "collection_date" TEXT NOT NULL,
    "data_source" TEXT NOT NULL,
    "source_url" TEXT,
    "validation_status" TEXT NOT NULL,
    "eps" DOUBLE PRECISION,
    "net_profit" DOUBLE PRECISION,
    "revenue" DOUBLE PRECISION,
    "operating_profit" DOUBLE PRECISION,
    "roe_pct" DOUBLE PRECISION,
    "roa_pct" DOUBLE PRECISION,
    "bvps" DOUBLE PRECISION,
    "net_worth" DOUBLE PRECISION,
    "total_assets" DOUBLE PRECISION,
    "debt_to_equity" DOUBLE PRECISION,
    "npl_pct" DOUBLE PRECISION,
    "car_pct" DOUBLE PRECISION,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "fundamental_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_statement_lines" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "statement_type" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "particulars" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "period_label" TEXT NOT NULL,
    "sort_key" INTEGER NOT NULL,
    "raw_value" TEXT,
    "numeric_value" DOUBLE PRECISION,
    "unit" TEXT,
    "source_website" TEXT NOT NULL,
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "reporting_date" TEXT,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "financial_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fundamental_monitor_state" (
    "state_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "fundamental_monitor_state_pkey" PRIMARY KEY ("state_key")
);

-- CreateTable
CREATE TABLE "regulatory_notices" (
    "id" TEXT NOT NULL,
    "agency" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "published_date" TEXT,
    "summary" TEXT NOT NULL,
    "url" TEXT,
    "symbols_json" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "retrieved_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "regulatory_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regulatory_company_kb" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "sector_group" TEXT NOT NULL,
    "rating_grade" TEXT,
    "regulatory_standing" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "regulatory_company_kb_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "corporate_announcements" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "published_date" TEXT,
    "body_text" TEXT,
    "attachment_urls_json" TEXT NOT NULL DEFAULT '[]',
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "corporate_announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dividend_history" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "bonus_pct" DOUBLE PRECISION,
    "cash_pct" DOUBLE PRECISION,
    "total_pct" DOUBLE PRECISION,
    "announcement_date" TEXT,
    "book_closure_date" TEXT,
    "distribution_date" TEXT,
    "bonus_listing_date" TEXT,
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "dividend_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agm_history" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "agm_label" TEXT NOT NULL,
    "fiscal_year" TEXT,
    "meeting_date" TEXT,
    "book_closure_date" TEXT,
    "venue_time" TEXT,
    "agenda" TEXT,
    "resolutions" TEXT,
    "notice_url" TEXT,
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "agm_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "right_share_history" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "ratio_value" TEXT NOT NULL,
    "ratio_pct" DOUBLE PRECISION,
    "total_units" DOUBLE PRECISION,
    "issue_price" DOUBLE PRECISION,
    "opening_date" TEXT,
    "closing_date" TEXT,
    "book_closure_date" TEXT,
    "listing_date" TEXT,
    "approval_status" TEXT,
    "allotment_details" TEXT,
    "issue_manager" TEXT,
    "announcement_url" TEXT,
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "right_share_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auction_history" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "share_type" TEXT NOT NULL,
    "total_auction_units" DOUBLE PRECISION,
    "total_allotted" DOUBLE PRECISION,
    "cut_off_price" DOUBLE PRECISION,
    "bid_opening_date" TEXT,
    "opening_date" TEXT,
    "closing_date" TEXT,
    "issue_manager" TEXT,
    "announcement_url" TEXT,
    "source_website" TEXT NOT NULL DEFAULT 'sharesansar.com',
    "source_url" TEXT,
    "source_priority" INTEGER NOT NULL DEFAULT 40,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',

    CONSTRAINT "auction_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corporate_actions" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "fiscal_year" TEXT,
    "action_type" TEXT NOT NULL,
    "book_closure_date" TEXT,
    "announcement_date" TEXT,
    "headline" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "corporate_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lock_in_events" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "unlock_date" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "lock_in_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_intel_snapshots" (
    "symbol" TEXT NOT NULL,
    "share_sansar_json" TEXT,
    "articles_cache_json" TEXT,
    "nepse_alpha_json" TEXT,
    "distilled_json" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "company_intel_snapshots_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "knowledge_archive_manifest" (
    "doc_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "doc_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source_url" TEXT,
    "sha256" TEXT,
    "archived_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "knowledge_archive_manifest_pkey" PRIMARY KEY ("doc_id")
);

-- CreateTable
CREATE TABLE "knowledge_archive_misc" (
    "store_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "knowledge_archive_misc_pkey" PRIMARY KEY ("store_key")
);

-- CreateTable
CREATE TABLE "annual_reports" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "publication_year" INTEGER,
    "title" TEXT NOT NULL,
    "document_url" TEXT NOT NULL,
    "local_archive_path" TEXT,
    "sha256" TEXT,
    "source_type" TEXT NOT NULL DEFAULT 'company_official',
    "source_priority" INTEGER NOT NULL DEFAULT 100,
    "annual_financials_json" TEXT,
    "mda_summary" TEXT,
    "auditor_report_summary" TEXT,
    "corporate_governance_summary" TEXT,
    "business_performance_summary" TEXT,
    "risk_disclosures_json" TEXT,
    "future_outlook_summary" TEXT,
    "extraction_status" TEXT NOT NULL DEFAULT 'indexed',
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "annual_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "valuation_company_metadata" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "sector_group" TEXT NOT NULL,
    "latest_available_fy" TEXT,
    "updated_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "valuation_company_metadata_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "valuation_fy_records" (
    "symbol" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "fy_slug" TEXT NOT NULL,
    "summary_json" TEXT,
    "valuation_json" TEXT,
    "statements_json" TEXT,
    "intelligence_json" TEXT,
    "sources_json" TEXT,
    "markdown_note" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "valuation_fy_records_pkey" PRIMARY KEY ("symbol","fiscal_year")
);

-- CreateTable
CREATE TABLE "valuation_history" (
    "symbol" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "recorded_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "valuation_history_pkey" PRIMARY KEY ("symbol","snapshot_id")
);

-- CreateTable
CREATE TABLE "valuation_registry_state" (
    "state_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "valuation_registry_state_pkey" PRIMARY KEY ("state_key")
);

-- CreateTable
CREATE TABLE "regulatory_archive_docs" (
    "doc_id" TEXT NOT NULL,
    "agency_code" TEXT NOT NULL,
    "published_date_ad" TEXT,
    "market_impact_score" DOUBLE PRECISION,
    "title" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "regulatory_archive_docs_pkey" PRIMARY KEY ("doc_id")
);

-- CreateTable
CREATE TABLE "regulatory_daily_reports" (
    "report_date" TEXT NOT NULL,
    "generated_at" TEXT NOT NULL,
    "headline" TEXT,
    "markdown_content" TEXT,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "regulatory_daily_reports_pkey" PRIMARY KEY ("report_date")
);

-- CreateTable
CREATE TABLE "regulatory_run_history" (
    "run_id" TEXT NOT NULL,
    "report_date" TEXT NOT NULL,
    "started_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "regulatory_run_history_pkey" PRIMARY KEY ("run_id")
);

-- CreateTable
CREATE TABLE "macro_indicators" (
    "id" TEXT NOT NULL,
    "indicator_key" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value_numeric" DOUBLE PRECISION,
    "value_text" TEXT,
    "unit" TEXT,
    "period_label" TEXT,
    "published_date" TEXT,
    "source_agency" TEXT NOT NULL,
    "source_website" TEXT NOT NULL,
    "source_url" TEXT,
    "is_official" INTEGER NOT NULL DEFAULT 1,
    "source_priority" INTEGER NOT NULL DEFAULT 90,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'Verified',
    "payload_json" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "macro_indicators_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "macro_snapshots" (
    "snapshot_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "macro_snapshots_pkey" PRIMARY KEY ("snapshot_key")
);

-- CreateTable
CREATE TABLE "research_analytics" (
    "id" TEXT NOT NULL,
    "symbol" TEXT,
    "sector" TEXT,
    "analytics_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "published_date" TEXT,
    "reporting_period" TEXT,
    "source_website" TEXT NOT NULL,
    "source_url" TEXT,
    "is_official" INTEGER NOT NULL DEFAULT 0,
    "source_priority" INTEGER NOT NULL DEFAULT 25,
    "collected_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,
    "validation_status" TEXT NOT NULL DEFAULT 'CrossChecked',
    "payload_json" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "research_analytics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intraday_ticks" (
    "trading_date" TEXT NOT NULL,
    "timestamp" TEXT NOT NULL,
    "nepse_index" DOUBLE PRECISION,
    "total_turnover" DOUBLE PRECISION NOT NULL,
    "total_volume" BIGINT NOT NULL,
    "total_transactions" INTEGER NOT NULL,
    "advancers" INTEGER NOT NULL,
    "decliners" INTEGER NOT NULL,
    "unchanged" INTEGER NOT NULL,
    "stocks_json" TEXT NOT NULL,

    CONSTRAINT "intraday_ticks_pkey" PRIMARY KEY ("trading_date","timestamp")
);

-- CreateTable
CREATE TABLE "intraday_kv_state" (
    "state_key" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "intraday_kv_state_pkey" PRIMARY KEY ("state_key")
);

-- CreateTable
CREATE TABLE "paper_trading_accounts" (
    "account_id" TEXT NOT NULL,
    "starting_capital_npr" DOUBLE PRECISION NOT NULL,
    "cash_balance_npr" DOUBLE PRECISION NOT NULL,
    "risk_config_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "paper_trading_accounts_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "paper_open_positions" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "opened_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "paper_open_positions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_closed_trades" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "exit_price" DOUBLE PRECISION NOT NULL,
    "net_pnl_npr" DOUBLE PRECISION NOT NULL,
    "closed_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "paper_closed_trades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_equity_history" (
    "id" SERIAL NOT NULL,
    "account_id" TEXT NOT NULL,
    "timestamp" TEXT NOT NULL,
    "equity_npr" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "paper_equity_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_portfolio_profiles" (
    "account_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "strategy_focus" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "auto_execute" INTEGER NOT NULL DEFAULT 0,
    "require_approval" INTEGER NOT NULL DEFAULT 1,
    "target_tabs_json" TEXT NOT NULL DEFAULT '[]',
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "paper_portfolio_profiles_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "recommendation_signal_snapshots" (
    "id" TEXT NOT NULL,
    "trading_date" TEXT NOT NULL,
    "observed_at" TEXT NOT NULL,
    "data_freshness" TEXT NOT NULL,
    "tab_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "stop_loss" DOUBLE PRECISION NOT NULL,
    "target_1" DOUBLE PRECISION NOT NULL,
    "target_2" DOUBLE PRECISION NOT NULL,
    "consolidated_score" DOUBLE PRECISION NOT NULL,
    "breakout_stage" TEXT NOT NULL,
    "action_status" TEXT NOT NULL DEFAULT 'PENDING',
    "portfolio_account_id" TEXT,
    "resolved_at" TEXT,
    "resolved_price" DOUBLE PRECISION,
    "outcome_status" TEXT NOT NULL DEFAULT 'OPEN',
    "net_return_pct" DOUBLE PRECISION,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "recommendation_signal_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_approval_queue" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "tab_id" TEXT NOT NULL,
    "signal_snapshot_id" TEXT,
    "shares" INTEGER NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "stop_loss" DOUBLE PRECISION NOT NULL,
    "target_1" DOUBLE PRECISION NOT NULL,
    "target_2" DOUBLE PRECISION NOT NULL,
    "consolidated_score" DOUBLE PRECISION NOT NULL,
    "rationale" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TEXT NOT NULL,
    "decided_at" TEXT,
    "decision_note" TEXT,

    CONSTRAINT "paper_approval_queue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portfolio_audit_logs" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "symbol" TEXT,
    "summary" TEXT NOT NULL,
    "payload_json" TEXT,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "portfolio_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_ai_market_briefs" (
    "id" TEXT NOT NULL,
    "trading_date" TEXT NOT NULL,
    "observed_at" TEXT NOT NULL,
    "data_mode" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "daily_ai_market_briefs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_signal_ledger" (
    "id" TEXT NOT NULL,
    "trading_date" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "entry_price" DOUBLE PRECISION NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "timestamp" TEXT NOT NULL,

    CONSTRAINT "live_signal_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fundamental_audits" (
    "symbol" TEXT NOT NULL,
    "retrieved_at" TEXT NOT NULL,
    "verdict" TEXT,
    "payload_json" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "fundamental_audits_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "research_ai_cache" (
    "cache_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "symbol" TEXT,
    "searched_date" TEXT,
    "expires_at" BIGINT NOT NULL,
    "saved_at" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,

    CONSTRAINT "research_ai_cache_pkey" PRIMARY KEY ("cache_key")
);

-- CreateTable
CREATE TABLE "scheduler_state" (
    "state_key" TEXT NOT NULL,
    "config_json" TEXT NOT NULL,
    "last_kb_crawl_date" TEXT,
    "last_github_push_date" TEXT,
    "last_github_push_at" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "scheduler_state_pkey" PRIMARY KEY ("state_key")
);

-- CreateTable
CREATE TABLE "scheduler_logs" (
    "id" TEXT NOT NULL,
    "timestamp" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "trading_date" TEXT,
    "rows_saved" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "message" TEXT NOT NULL,

    CONSTRAINT "scheduler_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "phase5_companies" (
    "symbol" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "sector_group" TEXT NOT NULL,
    "listed_status" TEXT NOT NULL DEFAULT 'Active',
    "earliest_record_date" TEXT,
    "latest_record_date" TEXT,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "phase5_companies_pkey" PRIMARY KEY ("symbol")
);

-- CreateTable
CREATE TABLE "phase5_company_aliases" (
    "alias_normalized" TEXT NOT NULL,
    "alias_raw" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "source" TEXT NOT NULL,
    "verified_by_human" INTEGER NOT NULL DEFAULT 0,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "phase5_company_aliases_pkey" PRIMARY KEY ("alias_normalized")
);

-- CreateTable
CREATE TABLE "phase5_source_documents" (
    "doc_id" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "symbol" TEXT,
    "company_name" TEXT,
    "match_confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "match_status" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "published_date_ad" TEXT,
    "fiscal_year" TEXT,
    "quarter" TEXT,
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "raw_file_path" TEXT,
    "extracted_text_path" TEXT,
    "extracted_table_path" TEXT,
    "attachment_urls_json" TEXT NOT NULL DEFAULT '[]',
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TEXT NOT NULL,
    "last_checked_at" TEXT NOT NULL,
    "last_changed_at" TEXT NOT NULL,

    CONSTRAINT "phase5_source_documents_pkey" PRIMARY KEY ("doc_id")
);

-- CreateTable
CREATE TABLE "phase5_document_versions" (
    "version_id" TEXT NOT NULL,
    "doc_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "snapshot_path" TEXT,
    "change_summary" TEXT NOT NULL,
    "recorded_at" TEXT NOT NULL,

    CONSTRAINT "phase5_document_versions_pkey" PRIMARY KEY ("version_id")
);

-- CreateTable
CREATE TABLE "phase5_company_news" (
    "news_id" TEXT NOT NULL,
    "doc_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "published_date_ad" TEXT,
    "source_url" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "provenance" TEXT NOT NULL,
    "importance_score" INTEGER NOT NULL DEFAULT 50,
    "sentiment_bias" TEXT NOT NULL DEFAULT 'Neutral',
    "tags_json" TEXT NOT NULL DEFAULT '[]',
    "attachment_urls_json" TEXT NOT NULL DEFAULT '[]',
    "content_hash" TEXT NOT NULL,
    "recorded_at" TEXT NOT NULL,

    CONSTRAINT "phase5_company_news_pkey" PRIMARY KEY ("news_id")
);

-- CreateTable
CREATE TABLE "phase5_financial_statements" (
    "statement_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "fiscal_year" TEXT NOT NULL,
    "quarter" TEXT NOT NULL,
    "period_label" TEXT NOT NULL,
    "statement_scope" TEXT NOT NULL DEFAULT 'Unknown',
    "period_basis" TEXT NOT NULL DEFAULT 'Unknown',
    "extraction_method" TEXT NOT NULL DEFAULT 'Reported',
    "restated" INTEGER NOT NULL DEFAULT 0,
    "version_number" INTEGER NOT NULL DEFAULT 1,
    "publication_date" TEXT,
    "source_url" TEXT,
    "content_hash" TEXT NOT NULL,
    "metrics_json" TEXT NOT NULL,
    "notes_json" TEXT NOT NULL DEFAULT '[]',
    "recorded_at" TEXT NOT NULL,

    CONSTRAINT "phase5_financial_statements_pkey" PRIMARY KEY ("statement_id")
);

-- CreateTable
CREATE TABLE "phase5_corporate_actions" (
    "action_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "action_type" TEXT NOT NULL,
    "fiscal_year" TEXT,
    "announced_date_ad" TEXT,
    "book_closure_date_ad" TEXT,
    "meeting_date_ad" TEXT,
    "bonus_pct" DOUBLE PRECISION,
    "cash_pct" DOUBLE PRECISION,
    "right_ratio_pct" DOUBLE PRECISION,
    "issue_units" DOUBLE PRECISION,
    "headline" TEXT NOT NULL,
    "source_url" TEXT,
    "provenance" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "recorded_at" TEXT NOT NULL,

    CONSTRAINT "phase5_corporate_actions_pkey" PRIMARY KEY ("action_id")
);

-- CreateTable
CREATE TABLE "phase5_knowledge_facts" (
    "fact_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "provenance" TEXT NOT NULL,
    "confidence" INTEGER NOT NULL DEFAULT 75,
    "source_portal" TEXT NOT NULL,
    "source_url" TEXT,
    "doc_id" TEXT,
    "as_of_date" TEXT,
    "recorded_at" TEXT NOT NULL,

    CONSTRAINT "phase5_knowledge_facts_pkey" PRIMARY KEY ("fact_id")
);

-- CreateTable
CREATE TABLE "phase5_unmatched_queue" (
    "queue_id" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detected_company_name" TEXT,
    "candidate_symbols_json" TEXT NOT NULL DEFAULT '[]',
    "reason" TEXT NOT NULL,
    "published_date_ad" TEXT,
    "excerpt" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "resolved_symbol" TEXT,
    "created_at" TEXT NOT NULL,
    "resolved_at" TEXT,

    CONSTRAINT "phase5_unmatched_queue_pkey" PRIMARY KEY ("queue_id")
);

-- CreateTable
CREATE TABLE "phase5_collection_runs" (
    "run_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "started_at" TEXT NOT NULL,
    "finished_at" TEXT,
    "status" TEXT NOT NULL,
    "sources_attempted_json" TEXT NOT NULL,
    "documents_discovered" INTEGER NOT NULL DEFAULT 0,
    "documents_archived" INTEGER NOT NULL DEFAULT 0,
    "documents_updated" INTEGER NOT NULL DEFAULT 0,
    "documents_skipped_unchanged" INTEGER NOT NULL DEFAULT 0,
    "unmatched_queued" INTEGER NOT NULL DEFAULT 0,
    "failures_count" INTEGER NOT NULL DEFAULT 0,
    "source_stats_json" TEXT NOT NULL DEFAULT '{}',
    "notes_json" TEXT NOT NULL DEFAULT '[]',

    CONSTRAINT "phase5_collection_runs_pkey" PRIMARY KEY ("run_id")
);

-- CreateTable
CREATE TABLE "phase5_source_cursors" (
    "cursor_key" TEXT NOT NULL,
    "source_portal" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "last_page" INTEGER NOT NULL DEFAULT 0,
    "last_url" TEXT,
    "completed" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "phase5_source_cursors_pkey" PRIMARY KEY ("cursor_key")
);

-- CreateTable
CREATE TABLE "phase5_source_health" (
    "source_portal" TEXT NOT NULL,
    "base_url" TEXT NOT NULL,
    "last_run_at" TEXT,
    "last_success_at" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Idle',
    "total_documents" INTEGER NOT NULL DEFAULT 0,
    "total_failures" INTEGER NOT NULL DEFAULT 0,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "backoff_until" TEXT,
    "last_http_status" INTEGER,
    "last_error" TEXT,
    "cursor_page" INTEGER NOT NULL DEFAULT 0,
    "cursor_completed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "phase5_source_health_pkey" PRIMARY KEY ("source_portal")
);

-- CreateTable
CREATE TABLE "phase5_event_studies" (
    "study_id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "event_category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "event_date_ad" TEXT NOT NULL,
    "baseline_anchor_date" TEXT,
    "first_reaction_session" TEXT,
    "source_portal" TEXT NOT NULL,
    "source_url" TEXT,
    "horizons_json" TEXT NOT NULL,
    "strictly_causal_verified" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TEXT NOT NULL,

    CONSTRAINT "phase5_event_studies_pkey" PRIMARY KEY ("study_id")
);

-- CreateTable
CREATE TABLE "phase5_sync_watermarks" (
    "entity_key" TEXT NOT NULL,
    "mtime_ms" DOUBLE PRECISION NOT NULL,
    "synced_at" TEXT NOT NULL,

    CONSTRAINT "phase5_sync_watermarks_pkey" PRIMARY KEY ("entity_key")
);

-- CreateTable
CREATE TABLE "data_quality_logs" (
    "id" TEXT NOT NULL,
    "dataset" TEXT NOT NULL,
    "record_key" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "rule_code" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "source_website" TEXT,
    "created_at" TEXT NOT NULL,

    CONSTRAINT "data_quality_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "db_sync_runs" (
    "run_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "started_at" TEXT NOT NULL,
    "finished_at" TEXT,
    "tables_total" INTEGER NOT NULL DEFAULT 0,
    "tables_completed" INTEGER NOT NULL DEFAULT 0,
    "rows_validated" INTEGER NOT NULL DEFAULT 0,
    "rows_upserted" INTEGER NOT NULL DEFAULT 0,
    "rows_skipped" INTEGER NOT NULL DEFAULT 0,
    "verification_passed" INTEGER NOT NULL DEFAULT 0,
    "report_json" TEXT NOT NULL DEFAULT '{}',
    "error_message" TEXT,

    CONSTRAINT "db_sync_runs_pkey" PRIMARY KEY ("run_id")
);

-- CreateTable
CREATE TABLE "db_sync_watermarks" (
    "table_name" TEXT NOT NULL,
    "last_run_id" TEXT,
    "last_cursor" TEXT,
    "last_synced_at" TEXT NOT NULL,
    "sqlite_row_count" INTEGER NOT NULL DEFAULT 0,
    "postgres_row_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'synced',
    "error_message" TEXT,

    CONSTRAINT "db_sync_watermarks_pkey" PRIMARY KEY ("table_name")
);

-- CreateTable
CREATE TABLE "schema_migrations" (
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "applied_at" TEXT NOT NULL,

    CONSTRAINT "schema_migrations_pkey" PRIMARY KEY ("version")
);

-- CreateIndex
CREATE INDEX "company_profiles_sector_idx" ON "company_profiles"("sector");

-- CreateIndex
CREATE INDEX "daily_prices_symbol_trading_date_idx" ON "daily_prices"("symbol", "trading_date");

-- CreateIndex
CREATE INDEX "daily_prices_trading_date_turnover_idx" ON "daily_prices"("trading_date", "turnover" DESC);

-- CreateIndex
CREATE INDEX "daily_prices_trading_date_diff_pct_idx" ON "daily_prices"("trading_date", "diff_pct" DESC);

-- CreateIndex
CREATE INDEX "daily_symbol_indicators_symbol_trading_date_idx" ON "daily_symbol_indicators"("symbol", "trading_date");

-- CreateIndex
CREATE INDEX "floorsheet_contracts_trading_date_symbol_amount_idx" ON "floorsheet_contracts"("trading_date", "symbol", "amount" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_contracts_trading_date_buyer_broker_id_idx" ON "floorsheet_contracts"("trading_date", "buyer_broker_id");

-- CreateIndex
CREATE INDEX "floorsheet_contracts_trading_date_seller_broker_id_idx" ON "floorsheet_contracts"("trading_date", "seller_broker_id");

-- CreateIndex
CREATE INDEX "floorsheet_contracts_symbol_trading_date_idx" ON "floorsheet_contracts"("symbol", "trading_date");

-- CreateIndex
CREATE INDEX "floorsheet_stock_summaries_trading_date_total_value_idx" ON "floorsheet_stock_summaries"("trading_date", "total_value" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_stock_summaries_trading_date_nas_idx" ON "floorsheet_stock_summaries"("trading_date", "nas" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_stock_summaries_trading_date_drs_idx" ON "floorsheet_stock_summaries"("trading_date", "drs" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_stock_summaries_symbol_trading_date_idx" ON "floorsheet_stock_summaries"("symbol", "trading_date");

-- CreateIndex
CREATE INDEX "floorsheet_broker_summaries_trading_date_net_value_idx" ON "floorsheet_broker_summaries"("trading_date", "net_value" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_broker_summaries_broker_id_trading_date_idx" ON "floorsheet_broker_summaries"("broker_id", "trading_date");

-- CreateIndex
CREATE INDEX "floorsheet_collection_logs_timestamp_idx" ON "floorsheet_collection_logs"("timestamp" DESC);

-- CreateIndex
CREATE INDEX "floorsheet_alerts_alert_type_trading_date_idx" ON "floorsheet_alerts"("alert_type", "trading_date" DESC);

-- CreateIndex
CREATE INDEX "fundamental_statements_symbol_sort_key_idx" ON "fundamental_statements"("symbol", "sort_key" DESC);

-- CreateIndex
CREATE INDEX "fundamental_statements_fiscal_year_quarter_idx" ON "fundamental_statements"("fiscal_year", "quarter");

-- CreateIndex
CREATE UNIQUE INDEX "fundamental_statements_symbol_fiscal_year_quarter_key" ON "fundamental_statements"("symbol", "fiscal_year", "quarter");

-- CreateIndex
CREATE INDEX "financial_statement_lines_symbol_sort_key_idx" ON "financial_statement_lines"("symbol", "sort_key" DESC);

-- CreateIndex
CREATE INDEX "financial_statement_lines_symbol_statement_type_idx" ON "financial_statement_lines"("symbol", "statement_type");

-- CreateIndex
CREATE UNIQUE INDEX "financial_statement_lines_symbol_statement_type_section_par_key" ON "financial_statement_lines"("symbol", "statement_type", "section", "particulars", "fiscal_year", "quarter");

-- CreateIndex
CREATE INDEX "regulatory_notices_agency_published_date_idx" ON "regulatory_notices"("agency", "published_date" DESC);

-- CreateIndex
CREATE INDEX "corporate_announcements_symbol_published_date_idx" ON "corporate_announcements"("symbol", "published_date" DESC);

-- CreateIndex
CREATE INDEX "corporate_announcements_category_published_date_idx" ON "corporate_announcements"("category", "published_date" DESC);

-- CreateIndex
CREATE INDEX "dividend_history_symbol_fiscal_year_idx" ON "dividend_history"("symbol", "fiscal_year" DESC);

-- CreateIndex
CREATE INDEX "agm_history_symbol_meeting_date_idx" ON "agm_history"("symbol", "meeting_date" DESC);

-- CreateIndex
CREATE INDEX "right_share_history_symbol_book_closure_date_idx" ON "right_share_history"("symbol", "book_closure_date" DESC);

-- CreateIndex
CREATE INDEX "auction_history_symbol_opening_date_idx" ON "auction_history"("symbol", "opening_date" DESC);

-- CreateIndex
CREATE INDEX "corporate_actions_symbol_book_closure_date_idx" ON "corporate_actions"("symbol", "book_closure_date" DESC);

-- CreateIndex
CREATE INDEX "lock_in_events_symbol_unlock_date_idx" ON "lock_in_events"("symbol", "unlock_date");

-- CreateIndex
CREATE INDEX "knowledge_archive_manifest_symbol_doc_type_idx" ON "knowledge_archive_manifest"("symbol", "doc_type");

-- CreateIndex
CREATE INDEX "annual_reports_symbol_fiscal_year_idx" ON "annual_reports"("symbol", "fiscal_year" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "annual_reports_symbol_fiscal_year_document_url_key" ON "annual_reports"("symbol", "fiscal_year", "document_url");

-- CreateIndex
CREATE INDEX "valuation_fy_records_symbol_fy_slug_idx" ON "valuation_fy_records"("symbol", "fy_slug");

-- CreateIndex
CREATE INDEX "regulatory_archive_docs_published_date_ad_agency_code_idx" ON "regulatory_archive_docs"("published_date_ad" DESC, "agency_code");

-- CreateIndex
CREATE INDEX "regulatory_run_history_report_date_started_at_idx" ON "regulatory_run_history"("report_date" DESC, "started_at" DESC);

-- CreateIndex
CREATE INDEX "macro_indicators_category_published_date_idx" ON "macro_indicators"("category", "published_date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "macro_indicators_indicator_key_period_label_source_agency_key" ON "macro_indicators"("indicator_key", "period_label", "source_agency");

-- CreateIndex
CREATE INDEX "research_analytics_symbol_analytics_type_idx" ON "research_analytics"("symbol", "analytics_type");

-- CreateIndex
CREATE INDEX "intraday_ticks_trading_date_timestamp_idx" ON "intraday_ticks"("trading_date", "timestamp");

-- CreateIndex
CREATE INDEX "paper_open_positions_account_id_symbol_idx" ON "paper_open_positions"("account_id", "symbol");

-- CreateIndex
CREATE INDEX "paper_closed_trades_account_id_closed_at_idx" ON "paper_closed_trades"("account_id", "closed_at" DESC);

-- CreateIndex
CREATE INDEX "paper_equity_history_account_id_id_idx" ON "paper_equity_history"("account_id", "id" DESC);

-- CreateIndex
CREATE INDEX "recommendation_signal_snapshots_trading_date_tab_id_idx" ON "recommendation_signal_snapshots"("trading_date" DESC, "tab_id");

-- CreateIndex
CREATE INDEX "recommendation_signal_snapshots_symbol_trading_date_idx" ON "recommendation_signal_snapshots"("symbol", "trading_date" DESC);

-- CreateIndex
CREATE INDEX "recommendation_signal_snapshots_outcome_status_action_statu_idx" ON "recommendation_signal_snapshots"("outcome_status", "action_status");

-- CreateIndex
CREATE UNIQUE INDEX "recommendation_signal_snapshots_trading_date_tab_id_symbol_key" ON "recommendation_signal_snapshots"("trading_date", "tab_id", "symbol");

-- CreateIndex
CREATE INDEX "paper_approval_queue_account_id_status_created_at_idx" ON "paper_approval_queue"("account_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "portfolio_audit_logs_account_id_created_at_idx" ON "portfolio_audit_logs"("account_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "daily_ai_market_briefs_trading_date_created_at_idx" ON "daily_ai_market_briefs"("trading_date" DESC, "created_at" DESC);

-- CreateIndex
CREATE INDEX "live_signal_ledger_trading_date_timestamp_idx" ON "live_signal_ledger"("trading_date" DESC, "timestamp" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "live_signal_ledger_trading_date_symbol_category_key" ON "live_signal_ledger"("trading_date", "symbol", "category");

-- CreateIndex
CREATE INDEX "research_ai_cache_kind_symbol_saved_at_idx" ON "research_ai_cache"("kind", "symbol", "saved_at" DESC);

-- CreateIndex
CREATE INDEX "scheduler_logs_timestamp_idx" ON "scheduler_logs"("timestamp" DESC);

-- CreateIndex
CREATE INDEX "phase5_company_aliases_symbol_idx" ON "phase5_company_aliases"("symbol");

-- CreateIndex
CREATE INDEX "phase5_source_documents_symbol_idx" ON "phase5_source_documents"("symbol");

-- CreateIndex
CREATE INDEX "phase5_source_documents_source_url_idx" ON "phase5_source_documents"("source_url");

-- CreateIndex
CREATE INDEX "phase5_source_documents_source_portal_idx" ON "phase5_source_documents"("source_portal");

-- CreateIndex
CREATE INDEX "phase5_document_versions_doc_id_idx" ON "phase5_document_versions"("doc_id");

-- CreateIndex
CREATE INDEX "phase5_company_news_symbol_idx" ON "phase5_company_news"("symbol");

-- CreateIndex
CREATE INDEX "phase5_company_news_published_date_ad_idx" ON "phase5_company_news"("published_date_ad");

-- CreateIndex
CREATE INDEX "phase5_financial_statements_symbol_idx" ON "phase5_financial_statements"("symbol");

-- CreateIndex
CREATE INDEX "phase5_corporate_actions_symbol_idx" ON "phase5_corporate_actions"("symbol");

-- CreateIndex
CREATE INDEX "phase5_knowledge_facts_symbol_idx" ON "phase5_knowledge_facts"("symbol");

-- CreateIndex
CREATE INDEX "phase5_unmatched_queue_status_idx" ON "phase5_unmatched_queue"("status");

-- CreateIndex
CREATE INDEX "phase5_event_studies_symbol_idx" ON "phase5_event_studies"("symbol");

-- CreateIndex
CREATE INDEX "data_quality_logs_dataset_created_at_idx" ON "data_quality_logs"("dataset", "created_at" DESC);

-- CreateIndex
CREATE INDEX "db_sync_runs_started_at_idx" ON "db_sync_runs"("started_at" DESC);

-- AddForeignKey
ALTER TABLE "daily_prices" ADD CONSTRAINT "daily_prices_symbol_fkey" FOREIGN KEY ("symbol") REFERENCES "symbols"("symbol") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_symbol_indicators" ADD CONSTRAINT "daily_symbol_indicators_symbol_fkey" FOREIGN KEY ("symbol") REFERENCES "symbols"("symbol") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floorsheet_contracts" ADD CONSTRAINT "floorsheet_contracts_trading_date_fkey" FOREIGN KEY ("trading_date") REFERENCES "floorsheet_sessions"("trading_date") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floorsheet_stock_summaries" ADD CONSTRAINT "floorsheet_stock_summaries_trading_date_fkey" FOREIGN KEY ("trading_date") REFERENCES "floorsheet_sessions"("trading_date") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floorsheet_broker_summaries" ADD CONSTRAINT "floorsheet_broker_summaries_trading_date_fkey" FOREIGN KEY ("trading_date") REFERENCES "floorsheet_sessions"("trading_date") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fundamental_statements" ADD CONSTRAINT "fundamental_statements_symbol_fkey" FOREIGN KEY ("symbol") REFERENCES "fundamental_ledgers"("symbol") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_open_positions" ADD CONSTRAINT "paper_open_positions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "paper_trading_accounts"("account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_closed_trades" ADD CONSTRAINT "paper_closed_trades_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "paper_trading_accounts"("account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_equity_history" ADD CONSTRAINT "paper_equity_history_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "paper_trading_accounts"("account_id") ON DELETE CASCADE ON UPDATE CASCADE;

