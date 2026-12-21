import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration009ProPlatformFeatures: MigrationDefinition = {
  version: 9,
  name: '009_pro_platform_features',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS signal_calls (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        source TEXT NOT NULL,
        archetype TEXT,
        verdict TEXT,
        conviction INTEGER,
        entry_price REAL,
        entry_date TEXT NOT NULL,
        nepse_entry REAL,
        early_score INTEGER,
        confidence_score INTEGER,
        notes TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_signal_calls_symbol_date ON signal_calls(symbol, entry_date DESC);
      CREATE INDEX IF NOT EXISTS idx_signal_calls_created_at ON signal_calls(created_at DESC);

      CREATE TABLE IF NOT EXISTS user_alerts (
        id TEXT PRIMARY KEY,
        symbol TEXT,
        rule_type TEXT NOT NULL,
        threshold REAL,
        label TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_triggered_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_user_alerts_enabled ON user_alerts(enabled);

      CREATE TABLE IF NOT EXISTS alert_events (
        id TEXT PRIMARY KEY,
        alert_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        rule_type TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        metric_value REAL,
        severity TEXT NOT NULL DEFAULT 'info',
        read_flag INTEGER NOT NULL DEFAULT 0,
        triggered_date TEXT NOT NULL,
        triggered_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_alert_events_read ON alert_events(read_flag, triggered_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_events_dedup ON alert_events(alert_id, symbol, triggered_date);

      CREATE TABLE IF NOT EXISTS daily_valuation_snapshots (
        snapshot_date TEXT NOT NULL,
        symbol TEXT NOT NULL,
        sector TEXT NOT NULL,
        ltp REAL,
        pe REAL,
        pb REAL,
        roe_pct REAL,
        eps REAL,
        margin_of_safety_pct REAL,
        early_score INTEGER,
        nas REAL,
        confidence_score INTEGER,
        sector_median_pe REAL,
        sector_median_pb REAL,
        nepse_index REAL,
        PRIMARY KEY (snapshot_date, symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_val_snap_symbol_date ON daily_valuation_snapshots(symbol, snapshot_date DESC);

      CREATE TABLE IF NOT EXISTS screener_presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        scope TEXT NOT NULL,
        filters_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  },
};
