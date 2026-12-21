import type { MigrationDefinition } from '../types.ts';

export const migration004ComprehensiveNepseConsolidation: MigrationDefinition = {
  version: 4,
  name: 'comprehensive_nepse_consolidation',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS company_profiles (
        symbol TEXT PRIMARY KEY,
        company_name TEXT NOT NULL,
        sector TEXT NOT NULL DEFAULT 'Other',
        sector_group TEXT NOT NULL DEFAULT 'Other',
        industry TEXT,
        business_overview TEXT,
        company_id TEXT,
        paid_up_capital_npr REAL,
        listed_shares INTEGER,
        face_value REAL,
        promoter_pct REAL,
        public_pct REAL,
        promoter_shares INTEGER,
        public_shares INTEGER,
        registrar TEXT,
        website TEXT,
        email TEXT,
        phone TEXT,
        address TEXT,
        listing_date TEXT,
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified',
        source_priority INTEGER NOT NULL DEFAULT 40,
        profile_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX IF NOT EXISTS idx_company_profiles_sector ON company_profiles(sector);

      CREATE TABLE IF NOT EXISTS financial_statement_lines (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        statement_type TEXT NOT NULL,
        section TEXT NOT NULL,
        particulars TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        quarter TEXT NOT NULL,
        period_label TEXT NOT NULL,
        sort_key INTEGER NOT NULL,
        raw_value TEXT,
        numeric_value REAL,
        unit TEXT,
        source_website TEXT NOT NULL,
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        reporting_date TEXT,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified',
        UNIQUE(symbol, statement_type, section, particulars, fiscal_year, quarter)
      );
      CREATE INDEX IF NOT EXISTS idx_fsl_symbol_sort ON financial_statement_lines(symbol, sort_key DESC);
      CREATE INDEX IF NOT EXISTS idx_fsl_symbol_type ON financial_statement_lines(symbol, statement_type);

      CREATE TABLE IF NOT EXISTS corporate_announcements (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        slug TEXT,
        published_date TEXT,
        body_text TEXT,
        attachment_urls_json TEXT NOT NULL DEFAULT '[]',
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified'
      );
      CREATE INDEX IF NOT EXISTS idx_corp_ann_symbol_date ON corporate_announcements(symbol, published_date DESC);
      CREATE INDEX IF NOT EXISTS idx_corp_ann_cat_date ON corporate_announcements(category, published_date DESC);

      CREATE TABLE IF NOT EXISTS dividend_history (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        bonus_pct REAL,
        cash_pct REAL,
        total_pct REAL,
        announcement_date TEXT,
        book_closure_date TEXT,
        distribution_date TEXT,
        bonus_listing_date TEXT,
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified'
      );
      CREATE INDEX IF NOT EXISTS idx_div_hist_symbol_fy ON dividend_history(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS agm_history (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        agm_label TEXT NOT NULL,
        fiscal_year TEXT,
        meeting_date TEXT,
        book_closure_date TEXT,
        venue_time TEXT,
        agenda TEXT,
        resolutions TEXT,
        notice_url TEXT,
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified'
      );
      CREATE INDEX IF NOT EXISTS idx_agm_hist_symbol_date ON agm_history(symbol, meeting_date DESC);

      CREATE TABLE IF NOT EXISTS right_share_history (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        ratio_value TEXT NOT NULL,
        ratio_pct REAL,
        total_units REAL,
        issue_price REAL,
        opening_date TEXT,
        closing_date TEXT,
        book_closure_date TEXT,
        listing_date TEXT,
        approval_status TEXT,
        allotment_details TEXT,
        issue_manager TEXT,
        announcement_url TEXT,
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified'
      );
      CREATE INDEX IF NOT EXISTS idx_right_share_symbol_bc ON right_share_history(symbol, book_closure_date DESC);

      CREATE TABLE IF NOT EXISTS auction_history (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        share_type TEXT NOT NULL,
        total_auction_units REAL,
        total_allotted REAL,
        cut_off_price REAL,
        bid_opening_date TEXT,
        opening_date TEXT,
        closing_date TEXT,
        issue_manager TEXT,
        announcement_url TEXT,
        source_website TEXT NOT NULL DEFAULT 'sharesansar.com',
        source_url TEXT,
        source_priority INTEGER NOT NULL DEFAULT 40,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified'
      );
      CREATE INDEX IF NOT EXISTS idx_auction_hist_symbol_open ON auction_history(symbol, opening_date DESC);

      CREATE TABLE IF NOT EXISTS annual_reports (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        publication_year INTEGER,
        title TEXT NOT NULL,
        document_url TEXT NOT NULL,
        local_archive_path TEXT,
        sha256 TEXT,
        source_type TEXT NOT NULL DEFAULT 'company_official',
        source_priority INTEGER NOT NULL DEFAULT 100,
        annual_financials_json TEXT,
        mda_summary TEXT,
        auditor_report_summary TEXT,
        corporate_governance_summary TEXT,
        business_performance_summary TEXT,
        risk_disclosures_json TEXT,
        future_outlook_summary TEXT,
        extraction_status TEXT NOT NULL DEFAULT 'indexed',
        validation_status TEXT NOT NULL DEFAULT 'Verified',
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year, document_url)
      );
      CREATE INDEX IF NOT EXISTS idx_annual_rep_symbol_fy ON annual_reports(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS macro_indicators (
        id TEXT PRIMARY KEY,
        indicator_key TEXT NOT NULL,
        category TEXT NOT NULL,
        label TEXT NOT NULL,
        value_numeric REAL,
        value_text TEXT,
        unit TEXT,
        period_label TEXT,
        published_date TEXT,
        source_agency TEXT NOT NULL,
        source_website TEXT NOT NULL,
        source_url TEXT,
        is_official INTEGER NOT NULL DEFAULT 1,
        source_priority INTEGER NOT NULL DEFAULT 90,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'Verified',
        payload_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE(indicator_key, period_label, source_agency)
      );
      CREATE INDEX IF NOT EXISTS idx_macro_ind_cat_date ON macro_indicators(category, published_date DESC);

      CREATE TABLE IF NOT EXISTS research_analytics (
        id TEXT PRIMARY KEY,
        symbol TEXT,
        sector TEXT,
        analytics_type TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        published_date TEXT,
        reporting_period TEXT,
        source_website TEXT NOT NULL,
        source_url TEXT,
        is_official INTEGER NOT NULL DEFAULT 0,
        source_priority INTEGER NOT NULL DEFAULT 25,
        collected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'CrossChecked',
        payload_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX IF NOT EXISTS idx_res_analytics_sym_type ON research_analytics(symbol, analytics_type);

      CREATE TABLE IF NOT EXISTS data_quality_logs (
        id TEXT PRIMARY KEY,
        dataset TEXT NOT NULL,
        record_key TEXT NOT NULL,
        severity TEXT NOT NULL,
        rule_code TEXT NOT NULL,
        message TEXT NOT NULL,
        source_website TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_dq_logs_dataset_date ON data_quality_logs(dataset, created_at DESC);

      CREATE TABLE IF NOT EXISTS db_sync_runs (
        run_id TEXT PRIMARY KEY,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        tables_total INTEGER NOT NULL DEFAULT 0,
        tables_completed INTEGER NOT NULL DEFAULT 0,
        rows_validated INTEGER NOT NULL DEFAULT 0,
        rows_upserted INTEGER NOT NULL DEFAULT 0,
        rows_skipped INTEGER NOT NULL DEFAULT 0,
        verification_passed INTEGER NOT NULL DEFAULT 0,
        report_json TEXT NOT NULL DEFAULT '{}',
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_db_sync_runs_started ON db_sync_runs(started_at DESC);

      CREATE TABLE IF NOT EXISTS db_sync_watermarks (
        table_name TEXT PRIMARY KEY,
        last_run_id TEXT,
        last_cursor TEXT,
        last_synced_at TEXT NOT NULL,
        sqlite_row_count INTEGER NOT NULL DEFAULT 0,
        postgres_row_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'synced',
        error_message TEXT
      );
    `);
  },
};
