import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration011StrategyAutoLab: MigrationDefinition = {
  version: 11,
  name: '011_strategy_auto_lab',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS strategy_auto_trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id TEXT NOT NULL,
        plan_label TEXT NOT NULL,
        symbol TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'live_auto',
        entry_date TEXT NOT NULL,
        entry_price REAL NOT NULL,
        stop_loss REAL NOT NULL,
        active_stop_loss REAL NOT NULL,
        target1 REAL NOT NULL,
        target2 REAL,
        close_horizon TEXT NOT NULL DEFAULT 'weekly',
        max_hold_sessions INTEGER NOT NULL DEFAULT 5,
        ratchet_mode INTEGER NOT NULL DEFAULT 0,
        partial_t1_hit INTEGER NOT NULL DEFAULT 0,
        partial_exit_price REAL,
        partial_exit_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        exit_date TEXT,
        exit_price REAL,
        exit_reason TEXT,
        hold_sessions INTEGER NOT NULL DEFAULT 0,
        gross_return_pct REAL,
        net_return_pct REAL,
        confidence_pct REAL,
        setup_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(plan_id, symbol, entry_date, close_horizon, source)
      );
      CREATE INDEX IF NOT EXISTS idx_auto_trades_status_plan
        ON strategy_auto_trades(status, plan_id);
      CREATE INDEX IF NOT EXISTS idx_auto_trades_exit_date
        ON strategy_auto_trades(exit_date DESC);
      CREATE INDEX IF NOT EXISTS idx_auto_trades_entry_date
        ON strategy_auto_trades(entry_date DESC);

      CREATE TABLE IF NOT EXISTS strategy_auto_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trading_date TEXT NOT NULL,
        close_horizon TEXT NOT NULL,
        run_type TEXT NOT NULL DEFAULT 'daily_auto',
        opened_count INTEGER NOT NULL DEFAULT 0,
        closed_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        recommended_plan_id TEXT,
        summary_note TEXT,
        run_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_auto_runs_date
        ON strategy_auto_runs(trading_date DESC, run_at DESC);
    `);
  },
};
