import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration010MarginTrades: MigrationDefinition = {
  version: 10,
  name: '010_margin_trades',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS margin_trade_snapshots (
        business_date TEXT NOT NULL,
        symbol TEXT NOT NULL,
        security_id INTEGER,
        security_name TEXT NOT NULL,
        share_type TEXT,
        quantity INTEGER NOT NULL DEFAULT 0,
        amount_invested REAL NOT NULL DEFAULT 0,
        avg_margin_price REAL,
        source TEXT NOT NULL DEFAULT 'nepse_official',
        source_url TEXT,
        raw_json TEXT,
        collected_at TEXT NOT NULL,
        PRIMARY KEY (business_date, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_margin_trades_symbol_date
        ON margin_trade_snapshots(symbol, business_date DESC);
      CREATE INDEX IF NOT EXISTS idx_margin_trades_date_amt
        ON margin_trade_snapshots(business_date DESC, amount_invested DESC);

      CREATE TABLE IF NOT EXISTS margin_eligible_securities (
        symbol TEXT PRIMARY KEY,
        security_id INTEGER,
        company_name TEXT NOT NULL,
        security_name TEXT,
        sector_name TEXT,
        regulatory_body TEXT,
        instrument_type TEXT,
        status TEXT,
        first_seen_date TEXT NOT NULL,
        last_seen_date TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_margin_eligible_sector
        ON margin_eligible_securities(sector_name);

      CREATE TABLE IF NOT EXISTS margin_collection_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        business_date TEXT,
        trigger_source TEXT NOT NULL,
        source TEXT NOT NULL,
        row_count INTEGER NOT NULL DEFAULT 0,
        eligible_count INTEGER NOT NULL DEFAULT 0,
        total_amount_invested REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        error_message TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        collected_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_margin_logs_collected_at
        ON margin_collection_logs(collected_at DESC);
    `);
  },
};
