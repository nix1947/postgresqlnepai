import type { SqliteDatabase } from '../sqliteAdapter.ts';
import type { MigrationDefinition } from '../types.ts';
import { migration001InitialSchema } from './001_initial_schema.ts';
import { migration002TradeDeskIntelligence } from './002_trade_desk_intelligence.ts';
import { migration003Phase5UnifiedSchema } from './003_phase5_unified_schema.ts';
import { migration004ComprehensiveNepseConsolidation } from './004_comprehensive_nepse_consolidation.ts';
import { migration005RobustSyncAndRetryQueue } from './005_robust_sync_and_retry_queue.ts';
import { migration006MutualFundHoldings } from './006_mutual_fund_holdings.ts';
import { migration007MutualFundCostPrice } from './007_mutual_fund_cost_price.ts';
import { migration008AiAgentHistory } from './008_ai_agent_history.ts';
import { migration009ProPlatformFeatures } from './009_pro_platform_features.ts';
import { migration010MarginTrades } from './010_margin_trades.ts';
import { migration011StrategyAutoLab } from './011_strategy_auto_lab.ts';
import { migration012EarlyCompounderSnapshots } from './012_early_compounder_snapshots.ts';
import { migration013QuarterlyReportSnapshots } from './013_quarterly_report_snapshots.ts';
import { migration014QuarterlySniperAndArchetypeCols } from './014_quarterly_sniper_and_archetype_cols.ts';
import { migration015NormalizedQuarterlyMetrics } from './015_normalized_quarterly_metrics.ts';
import { migration016BackfillCapitalAndProfitLabels } from './016_backfill_capital_and_profit_labels.ts';
import { migration017AnnualReportAnalysisSuite } from './017_annual_report_analysis_suite.ts';

export const ALL_MIGRATIONS: MigrationDefinition[] = [
  migration001InitialSchema,
  migration002TradeDeskIntelligence,
  migration003Phase5UnifiedSchema,
  migration004ComprehensiveNepseConsolidation,
  migration005RobustSyncAndRetryQueue,
  migration006MutualFundHoldings,
  migration007MutualFundCostPrice,
  migration008AiAgentHistory,
  migration009ProPlatformFeatures,
  migration010MarginTrades,
  migration011StrategyAutoLab,
  migration012EarlyCompounderSnapshots,
  migration013QuarterlyReportSnapshots,
  migration014QuarterlySniperAndArchetypeCols,
  migration015NormalizedQuarterlyMetrics,
  migration016BackfillCapitalAndProfitLabels,
  migration017AnnualReportAnalysisSuite,
];

export function runMigrations(db: SqliteDatabase): {
  currentVersion: number;
  appliedThisRun: number[];
} {
  if (db.isMigrated()) {
    return {
      currentVersion: ALL_MIGRATIONS[ALL_MIGRATIONS.length - 1]?.version ?? 0,
      appliedThisRun: [],
    };
  }

  if (db.isReadOnly()) {
    let latest = ALL_MIGRATIONS[ALL_MIGRATIONS.length - 1]?.version ?? 0;
    try {
      const appliedRows = db.query<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version ASC');
      if (appliedRows.length > 0) {
        latest = Math.max(...appliedRows.map((r) => Number(r.version)));
      }
    } catch {
      // schema_migrations may not exist on legacy read-only snapshots
    }
    db.markMigrated();
    return { currentVersion: latest, appliedThisRun: [] };
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.query<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version ASC');
  const appliedSet = new Set(appliedRows.map((r) => Number(r.version)));
  const appliedThisRun: number[] = [];

  for (const mig of ALL_MIGRATIONS) {
    if (appliedSet.has(mig.version)) continue;
    db.transaction(() => {
      mig.up(db);
      db.run(
        `INSERT INTO schema_migrations (version, name, applied_at)
         VALUES (?, ?, ?)
         ON CONFLICT(version) DO NOTHING`,
        [mig.version, mig.name, new Date().toISOString()]
      );
    });
    appliedThisRun.push(mig.version);
  }

  db.markMigrated();
  const latest = ALL_MIGRATIONS[ALL_MIGRATIONS.length - 1]?.version ?? 0;
  return { currentVersion: latest, appliedThisRun };
}
