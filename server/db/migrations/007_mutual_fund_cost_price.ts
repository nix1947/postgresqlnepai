import type { MigrationDefinition } from '../types.ts';

export const migration007MutualFundCostPrice: MigrationDefinition = {
  version: 7,
  name: 'mutual_fund_cost_price',
  up(db) {
    const cols = db.query<{ name: string }>(`PRAGMA table_info(mutual_fund_monthly_holdings)`);
    const hasCost = cols.some((c) => c.name === 'avg_cost_price');
    if (!hasCost) {
      db.exec(`ALTER TABLE mutual_fund_monthly_holdings ADD COLUMN avg_cost_price REAL;`);
    }
  },
};
