import type { MigrationDefinition } from '../types.ts';

/**
 * Migration 017: Dedicated, strictly isolated Annual Report Analysis tables.
 * Zero changes to any existing quarterly analysis table or existing annual_reports table.
 */
export const migration017AnnualReportAnalysisSuite: MigrationDefinition = {
  version: 17,
  name: 'annual_report_analysis_suite',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS annual_company_registry (
        symbol TEXT PRIMARY KEY,
        company_name TEXT NOT NULL,
        company_id TEXT,
        security_id TEXT,
        sector TEXT NOT NULL DEFAULT 'Others',
        sub_sector TEXT,
        official_website TEXT,
        ir_url TEXT,
        status TEXT NOT NULL DEFAULT 'Active',
        source TEXT NOT NULL DEFAULT 'nepse_directory',
        last_discovered_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS annual_report_documents (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        report_type TEXT NOT NULL DEFAULT 'Annual Report',
        title TEXT NOT NULL,
        source_priority INTEGER NOT NULL DEFAULT 1,
        source_type TEXT NOT NULL DEFAULT 'nepse_official',
        source_url TEXT,
        local_path TEXT,
        sha256_hash TEXT,
        publication_date TEXT,
        download_status TEXT NOT NULL DEFAULT 'pending',
        extraction_status TEXT NOT NULL DEFAULT 'pending',
        validation_status TEXT NOT NULL DEFAULT 'pending',
        is_consolidated INTEGER NOT NULL DEFAULT 0,
        is_audited INTEGER NOT NULL DEFAULT 1,
        reporting_currency TEXT NOT NULL DEFAULT 'NPR',
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        page_count INTEGER,
        version INTEGER NOT NULL DEFAULT 1,
        error_message TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        last_checked_at TEXT NOT NULL,
        downloaded_at TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year, version)
      );
      CREATE INDEX IF NOT EXISTS idx_ard_sym_fy ON annual_report_documents(symbol, fiscal_year DESC);
      CREATE INDEX IF NOT EXISTS idx_ard_status ON annual_report_documents(download_status, extraction_status);
      CREATE INDEX IF NOT EXISTS idx_ard_sha ON annual_report_documents(sha256_hash);

      CREATE TABLE IF NOT EXISTS annual_report_download_logs (
        id TEXT PRIMARY KEY,
        symbol TEXT,
        fiscal_year TEXT,
        document_id TEXT,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        source_url TEXT,
        message TEXT,
        duration_ms INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ardl_created ON annual_report_download_logs(created_at DESC);

      CREATE TABLE IF NOT EXISTS annual_financial_statements (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        statement_scope TEXT NOT NULL DEFAULT 'standalone',
        is_consolidated INTEGER NOT NULL DEFAULT 0,
        is_audited INTEGER NOT NULL DEFAULT 1,
        reporting_currency TEXT NOT NULL DEFAULT 'NPR',
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        source_url TEXT,
        extracted_at TEXT NOT NULL,
        validation_status TEXT NOT NULL DEFAULT 'pending',
        manual_review INTEGER NOT NULL DEFAULT 0,
        UNIQUE(symbol, fiscal_year, statement_scope)
      );

      CREATE TABLE IF NOT EXISTS annual_balance_sheet (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        is_consolidated INTEGER NOT NULL DEFAULT 0,
        is_audited INTEGER NOT NULL DEFAULT 1,
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        total_assets REAL,
        current_assets REAL,
        non_current_assets REAL,
        cash_and_equivalents REAL,
        investments REAL,
        loans_and_receivables REAL,
        property_plant_equipment REAL,
        intangible_assets REAL,
        total_liabilities REAL,
        borrowings REAL,
        deposits REAL,
        current_liabilities REAL,
        non_current_liabilities REAL,
        share_capital REAL,
        reserves REAL,
        retained_earnings REAL,
        total_equity REAL,
        raw_labels_json TEXT NOT NULL DEFAULT '{}',
        page_refs_json TEXT NOT NULL DEFAULT '{}',
        validation_status TEXT NOT NULL DEFAULT 'pending',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year, is_consolidated)
      );
      CREATE INDEX IF NOT EXISTS idx_abs_sym_fy ON annual_balance_sheet(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS annual_income_statement (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        is_consolidated INTEGER NOT NULL DEFAULT 0,
        is_audited INTEGER NOT NULL DEFAULT 1,
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        revenue REAL,
        operating_revenue REAL,
        other_income REAL,
        investment_income REAL,
        interest_income REAL,
        net_interest_income REAL,
        premium_income REAL,
        operating_expenses REAL,
        employee_expenses REAL,
        finance_costs REAL,
        depreciation REAL,
        impairment REAL,
        tax_expenses REAL,
        ebitda REAL,
        profit_before_tax REAL,
        profit_after_tax REAL,
        eps REAL,
        raw_labels_json TEXT NOT NULL DEFAULT '{}',
        page_refs_json TEXT NOT NULL DEFAULT '{}',
        validation_status TEXT NOT NULL DEFAULT 'pending',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year, is_consolidated)
      );
      CREATE INDEX IF NOT EXISTS idx_ais_sym_fy ON annual_income_statement(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS annual_cash_flow (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        is_consolidated INTEGER NOT NULL DEFAULT 0,
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        operating_cash_flow REAL,
        investing_cash_flow REAL,
        financing_cash_flow REAL,
        net_cash_change REAL,
        opening_cash REAL,
        closing_cash REAL,
        raw_labels_json TEXT NOT NULL DEFAULT '{}',
        page_refs_json TEXT NOT NULL DEFAULT '{}',
        validation_status TEXT NOT NULL DEFAULT 'pending',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year, is_consolidated)
      );

      CREATE TABLE IF NOT EXISTS annual_changes_in_equity (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        reporting_unit TEXT NOT NULL DEFAULT 'rupees',
        opening_share_capital REAL,
        share_issuance REAL,
        bonus_shares REAL,
        rights_shares REAL,
        dividend_distribution REAL,
        reserve_movements REAL,
        retained_earnings REAL,
        profit_for_year REAL,
        closing_equity REAL,
        raw_labels_json TEXT NOT NULL DEFAULT '{}',
        page_refs_json TEXT NOT NULL DEFAULT '{}',
        validation_status TEXT NOT NULL DEFAULT 'pending',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year)
      );

      CREATE TABLE IF NOT EXISTS annual_financial_notes (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        investments_note TEXT,
        borrowings_note TEXT,
        related_party_note TEXT,
        contingent_liabilities_note TEXT,
        provisions_note TEXT,
        npl_pct REAL,
        car_pct REAL,
        cost_of_funds_pct REAL,
        net_interest_margin_pct REAL,
        claims_ratio_pct REAL,
        solvency_ratio REAL,
        insurance_contract_liabilities REAL,
        generation_capacity_mw REAL,
        segment_reporting_note TEXT,
        accounting_policies_note TEXT,
        risk_exposures_note TEXT,
        auditor_name TEXT,
        audit_opinion TEXT,
        emphasis_of_matter TEXT,
        key_audit_matters TEXT,
        going_concern_obs TEXT,
        page_refs_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year)
      );

      CREATE TABLE IF NOT EXISTS annual_financial_ratios (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        sector_group TEXT NOT NULL,
        roe_pct REAL,
        roa_pct REAL,
        roic_pct REAL,
        gross_margin_pct REAL,
        operating_margin_pct REAL,
        net_margin_pct REAL,
        roi_pct REAL,
        revenue_growth_pct REAL,
        eps_growth_pct REAL,
        net_profit_growth_pct REAL,
        book_value_growth_pct REAL,
        dividend_growth_pct REAL,
        cagr_3y_profit_pct REAL,
        cagr_5y_profit_pct REAL,
        cagr_10y_profit_pct REAL,
        debt_to_equity REAL,
        current_ratio REAL,
        quick_ratio REAL,
        interest_coverage REAL,
        ocf_to_net_profit REAL,
        cash_flow_growth_pct REAL,
        asset_turnover REAL,
        inventory_turnover REAL,
        receivables_turnover REAL,
        working_capital_efficiency REAL,
        not_applicable_fields_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year)
      );
      CREATE INDEX IF NOT EXISTS idx_afr_sym_fy ON annual_financial_ratios(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS annual_company_valuation (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        sector_group TEXT NOT NULL,
        sector_method TEXT NOT NULL,
        market_price REAL,
        market_price_date TEXT,
        outstanding_shares REAL,
        eps REAL,
        bvps REAL,
        pe_ratio REAL,
        pb_ratio REAL,
        ev_to_ebitda REAL,
        dividend_yield_pct REAL,
        market_cap_npr REAL,
        enterprise_value_npr REAL,
        dcf_value REAL,
        ddm_value REAL,
        residual_income_value REAL,
        intrinsic_value REAL,
        margin_of_safety_pct REAL,
        assumptions_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year)
      );
      CREATE INDEX IF NOT EXISTS idx_acv_sym_fy ON annual_company_valuation(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS annual_dividend_history (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        bonus_pct REAL,
        cash_pct REAL,
        total_pct REAL,
        rights_pct REAL,
        announcement_date TEXT,
        book_closure_date TEXT,
        source_document_id TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(symbol, fiscal_year)
      );

      CREATE TABLE IF NOT EXISTS annual_data_validation (
        id TEXT PRIMARY KEY,
        document_id TEXT,
        symbol TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        check_name TEXT NOT NULL,
        status TEXT NOT NULL,
        expected_value REAL,
        actual_value REAL,
        diff_value REAL,
        message TEXT NOT NULL,
        checked_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_adv_sym_fy ON annual_data_validation(symbol, fiscal_year DESC);

      CREATE TABLE IF NOT EXISTS annual_monitor_state (
        state_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },
};
