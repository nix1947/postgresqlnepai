import type { DbAdapter, MigrationDefinition } from '../types.ts';

function addColumnsIfMissing(
  db: DbAdapter,
  tableName: string,
  cols: Array<{ name: string; ddl: string }>
): void {
  const existing = db.query<{ name: string }>(`PRAGMA table_info(${tableName})`);
  const have = new Set(existing.map((c) => c.name));
  for (const col of cols) {
    if (!have.has(col.name)) {
      db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${col.name} ${col.ddl};`);
    }
  }
}

export const migration014QuarterlySniperAndArchetypeCols: MigrationDefinition = {
  version: 14,
  name: '014_quarterly_sniper_and_archetype_cols',
  up(db: DbAdapter) {
    addColumnsIfMissing(db, 'quarterly_report_snapshots', [
      { name: 'paid_up_capital_cr', ddl: 'REAL' },
      { name: 'market_cap_cr', ddl: 'REAL' },
      { name: 'cap_category', ddl: 'TEXT' },
      { name: 'primary_archetype', ddl: 'TEXT' },
      { name: 'early_signal_score', ddl: 'REAL' },
      { name: 'early_signal_count', ddl: 'INTEGER' },
      { name: 'ebitda_cr', ddl: 'REAL' },
      { name: 'interest_coverage', ddl: 'REAL' },
      { name: 'reserve_to_capital_ratio', ddl: 'REAL' },
      { name: 'fcf_yield_pct', ddl: 'REAL' },
      { name: 'net_debt_cr', ddl: 'REAL' },
      { name: 'price_to_ebitda', ddl: 'REAL' },
      { name: 'buy_zone_status', ddl: 'TEXT' },
      { name: 'buy_zone_low', ddl: 'REAL' },
      { name: 'buy_zone_high', ddl: 'REAL' },
      { name: 'drawdown_52w_pct', ddl: 'REAL' },
    ]);

    db.exec(`
      CREATE TABLE IF NOT EXISTS undervalued_sniper_watchlist (
        symbol TEXT PRIMARY KEY,
        target_buy_price REAL,
        thesis_note TEXT,
        primary_archetype TEXT,
        early_signal_score REAL,
        alert_enabled INTEGER NOT NULL DEFAULT 1,
        added_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sniper_watch_updated
        ON undervalued_sniper_watchlist(updated_at DESC);
    `);
  },
};
