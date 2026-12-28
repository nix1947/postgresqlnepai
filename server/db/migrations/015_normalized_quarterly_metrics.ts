import type { QuarterlyStatementRecord } from '../../../src/types/fundamental.ts';
import { computeNormalizedStatementCols } from '../../fundamental/normalizedMetricsHelper.ts';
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

export const migration015NormalizedQuarterlyMetrics: MigrationDefinition = {
  version: 15,
  name: '015_normalized_quarterly_metrics',
  up(db: DbAdapter) {
    addColumnsIfMissing(db, 'fundamental_statements', [
      { name: 'share_capital', ddl: 'REAL' },
      { name: 'reserves', ddl: 'REAL' },
      { name: 'retained_earnings', ddl: 'REAL' },
      { name: 'outstanding_shares', ddl: 'REAL' },
      { name: 'total_liabilities', ddl: 'REAL' },
      { name: 'total_debt', ddl: 'REAL' },
      { name: 'cash_and_equivalents', ddl: 'REAL' },
      { name: 'operating_cash_flow', ddl: 'REAL' },
      { name: 'free_cash_flow', ddl: 'REAL' },
      { name: 'deposits', ddl: 'REAL' },
      { name: 'loans', ddl: 'REAL' },
      { name: 'cd_ratio_pct', ddl: 'REAL' },
      { name: 'eps_raw_quarter', ddl: 'REAL' },
      { name: 'eps_ttm', ddl: 'REAL' },
      { name: 're_to_paid_up_pct', ddl: 'REAL' },
      { name: 'updated_at', ddl: 'TEXT' },
    ]);

    addColumnsIfMissing(db, 'quarterly_report_snapshots', [
      { name: 'retained_earnings_cr', ddl: 'REAL' },
      { name: 'net_profit_cr', ddl: 'REAL' },
      { name: 'reserves_cr', ddl: 'REAL' },
      { name: 're_to_paid_up_pct', ddl: 'REAL' },
      { name: 're_plus_rem_np_pct', ddl: 'REAL' },
      { name: 'est_dividend_pct', ddl: 'REAL' },
      { name: 'eps_active', ddl: 'REAL' },
      { name: 'eps_ttm', ddl: 'REAL' },
      { name: 'eps_raw_quarter', ddl: 'REAL' },
      { name: 'eps_source', ddl: 'TEXT' },
      { name: 'pe_ttm', ddl: 'REAL' },
    ]);

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_fund_stmt_norm_sym_sk
        ON fundamental_statements(symbol, sort_key DESC, fiscal_year, quarter);
      CREATE INDEX IF NOT EXISTS idx_fund_stmt_re_paid
        ON fundamental_statements(re_to_paid_up_pct DESC);
    `);

    // Backfill all existing fundamental_statements rows cleanly from payload_json
    const rows = db.query<{ id: string; symbol: string; payload_json: string }>(
      `SELECT id, symbol, payload_json
       FROM fundamental_statements
       ORDER BY symbol ASC, sort_key DESC`
    );

    const bySymbol = new Map<string, Array<{ id: string; rec: QuarterlyStatementRecord }>>();
    for (const row of rows) {
      try {
        const rec = JSON.parse(row.payload_json) as QuarterlyStatementRecord;
        const arr = bySymbol.get(row.symbol) ?? [];
        arr.push({ id: row.id, rec });
        bySymbol.set(row.symbol, arr);
      } catch {
        // leave unparseable legacy rows untouched
      }
    }

    const nowIso = new Date().toISOString();
    for (const items of bySymbol.values()) {
      const peerRecords = items.map((x) => x.rec);
      for (const item of items) {
        const norm = computeNormalizedStatementCols(item.rec, peerRecords, nowIso);
        db.run(
          `UPDATE fundamental_statements SET
             share_capital = ?,
             reserves = ?,
             retained_earnings = ?,
             outstanding_shares = ?,
             total_liabilities = ?,
             total_debt = ?,
             cash_and_equivalents = ?,
             operating_cash_flow = ?,
             free_cash_flow = ?,
             deposits = ?,
             loans = ?,
             cd_ratio_pct = ?,
             eps_raw_quarter = ?,
             eps_ttm = ?,
             re_to_paid_up_pct = ?,
             updated_at = ?
           WHERE id = ?`,
          [
            norm.shareCapital,
            norm.reserves,
            norm.retainedEarnings,
            norm.outstandingShares,
            norm.totalLiabilities,
            norm.totalDebt,
            norm.cashAndEquivalents,
            norm.operatingCashFlow,
            norm.freeCashFlow,
            norm.deposits,
            norm.loans,
            norm.cdRatioPct,
            norm.epsRawQuarter,
            norm.epsTtm,
            norm.reToPaidUpPct,
            norm.updatedAt,
            item.id,
          ]
        );
      }
    }
  },
};
