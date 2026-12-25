import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration012EarlyCompounderSnapshots: MigrationDefinition = {
  version: 12,
  name: '012_early_compounder_snapshots',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS early_compounder_snapshots (
        snapshot_date TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sector TEXT NOT NULL,
        sector_group TEXT NOT NULL,
        score REAL NOT NULL,
        stage TEXT NOT NULL,
        ltp REAL,
        pe REAL,
        pb REAL,
        roe_pct REAL,
        eps_yoy_pct REAL,
        ret_60d_pct REAL,
        divergence_score REAL NOT NULL DEFAULT 0,
        sector_pct_score REAL NOT NULL DEFAULT 0,
        leverage_score REAL NOT NULL DEFAULT 0,
        broker_confluence_score REAL NOT NULL DEFAULT 0,
        kb_score REAL NOT NULL DEFAULT 0,
        pe_sector_pct REAL,
        pb_sector_pct REAL,
        peg_sector_pct REAL,
        sup_to_ltp_cost REAL,
        wash_risk_level TEXT,
        peer_basis TEXT NOT NULL DEFAULT 'sector',
        pillars_json TEXT,
        ret_3m_pct REAL,
        ret_6m_pct REAL,
        ret_12m_pct REAL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (snapshot_date, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_early_comp_snap_date
        ON early_compounder_snapshots(snapshot_date DESC, score DESC);
      CREATE INDEX IF NOT EXISTS idx_early_comp_snap_symbol
        ON early_compounder_snapshots(symbol, snapshot_date DESC);
    `);
  },
};
