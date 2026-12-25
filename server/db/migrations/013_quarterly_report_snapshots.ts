import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration013QuarterlyReportSnapshots: MigrationDefinition = {
  version: 13,
  name: '013_quarterly_report_snapshots',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS quarterly_report_snapshots (
        snapshot_date TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sector TEXT NOT NULL,
        sector_group TEXT NOT NULL,
        period_label TEXT NOT NULL,
        quarter TEXT NOT NULL,
        verdict TEXT NOT NULL,
        undervalued_score REAL NOT NULL,
        report_quality_score REAL NOT NULL,
        valuation_score REAL NOT NULL,
        earnings_quality_flag TEXT,
        dilution_status TEXT,
        inflection_label TEXT,
        entry_ltp REAL,
        pe REAL,
        pb REAL,
        margin_of_safety_pct REAL,
        price_ret_60d_pct REAL,
        reaction_gap_pct REAL,
        smart_broker_label TEXT,
        own_pe_discount_pct REAL,
        session_mode TEXT NOT NULL DEFAULT 'EOD',
        ret_3m_pct REAL,
        ret_6m_pct REAL,
        ret_12m_pct REAL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (snapshot_date, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_qtr_rep_snap_date
        ON quarterly_report_snapshots(snapshot_date DESC, undervalued_score DESC);
      CREATE INDEX IF NOT EXISTS idx_qtr_rep_snap_symbol
        ON quarterly_report_snapshots(symbol, snapshot_date DESC);
    `);
  },
};
