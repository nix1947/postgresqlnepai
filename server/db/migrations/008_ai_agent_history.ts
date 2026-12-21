import type { DbAdapter, MigrationDefinition } from '../types.ts';

export const migration008AiAgentHistory: MigrationDefinition = {
  version: 8,
  name: '008_ai_agent_history',
  up(db: DbAdapter) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ai_agent_runs (
        id TEXT PRIMARY KEY,
        persona TEXT NOT NULL,
        symbol TEXT,
        compare_symbol TEXT,
        prompt TEXT NOT NULL,
        model TEXT NOT NULL,
        consensus_label TEXT,
        trader_verdict TEXT,
        trader_conviction INTEGER,
        value_verdict TEXT,
        value_conviction INTEGER,
        response_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_created_at ON ai_agent_runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_symbol ON ai_agent_runs(symbol, created_at DESC);
    `);
  },
};
