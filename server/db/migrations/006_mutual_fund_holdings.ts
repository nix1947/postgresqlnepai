import type { MigrationDefinition } from '../types.ts';

export const migration006MutualFundHoldings: MigrationDefinition = {
  version: 6,
  name: 'mutual_fund_monthly_holdings',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS mutual_fund_schemes (
        scheme_symbol TEXT PRIMARY KEY,
        scheme_name TEXT NOT NULL,
        fund_type TEXT,
        total_paid_up REAL,
        expense_ratio REAL,
        pe_ratio REAL,
        date_of_maturity TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mutual_fund_monthly_navs (
        scheme_symbol TEXT NOT NULL,
        month_key TEXT NOT NULL,
        month_label TEXT NOT NULL,
        bs_year INTEGER NOT NULL,
        bs_month INTEGER NOT NULL,
        bs_ordinal INTEGER NOT NULL,
        fiscal_year TEXT NOT NULL,
        monthly_nav REAL,
        weekly_nav REAL,
        market_price REAL,
        asset_stock_market_pct REAL,
        asset_cash_pct REAL,
        asset_fixed_income_pct REAL,
        asset_stock_market_amt REAL,
        asset_cash_amt REAL,
        asset_fixed_income_amt REAL,
        expected_dividend TEXT,
        monthly_nav_date TEXT,
        scraped_at TEXT NOT NULL,
        PRIMARY KEY (scheme_symbol, month_key)
      );
      CREATE INDEX IF NOT EXISTS idx_mf_navs_month_ord ON mutual_fund_monthly_navs(bs_ordinal DESC, scheme_symbol);

      CREATE TABLE IF NOT EXISTS mutual_fund_monthly_holdings (
        scheme_symbol TEXT NOT NULL,
        month_key TEXT NOT NULL,
        stock_symbol TEXT NOT NULL,
        stock_name TEXT,
        shares REAL NOT NULL,
        month_label TEXT NOT NULL,
        bs_ordinal INTEGER NOT NULL,
        fiscal_year TEXT NOT NULL,
        ltp_at_snapshot REAL,
        market_value_rs REAL,
        source_url TEXT,
        scraped_at TEXT NOT NULL,
        PRIMARY KEY (scheme_symbol, month_key, stock_symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_mf_holdings_month_stock ON mutual_fund_monthly_holdings(month_key, stock_symbol);
      CREATE INDEX IF NOT EXISTS idx_mf_holdings_stock_ord ON mutual_fund_monthly_holdings(stock_symbol, bs_ordinal DESC);
      CREATE INDEX IF NOT EXISTS idx_mf_holdings_scheme_ord ON mutual_fund_monthly_holdings(scheme_symbol, bs_ordinal DESC);

      CREATE TABLE IF NOT EXISTS mutual_fund_scrape_runs (
        run_id TEXT PRIMARY KEY,
        triggered_by TEXT NOT NULL,
        status TEXT NOT NULL,
        schemes_total INTEGER NOT NULL DEFAULT 0,
        schemes_succeeded INTEGER NOT NULL DEFAULT 0,
        holdings_upserted INTEGER NOT NULL DEFAULT 0,
        months_detected_json TEXT NOT NULL DEFAULT '[]',
        errors_json TEXT NOT NULL DEFAULT '[]',
        started_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_mf_runs_started ON mutual_fund_scrape_runs(started_at DESC);
    `);
  },
};
