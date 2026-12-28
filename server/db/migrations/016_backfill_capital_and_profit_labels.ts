import type { QuarterlyStatementRecord } from '../../../src/types/fundamental.ts';
import { computeNormalizedStatementCols } from '../../fundamental/normalizedMetricsHelper.ts';
import type { DbAdapter, MigrationDefinition } from '../types.ts';

function isShareCapitalLabel(pLower: string): boolean {
  if (pLower.includes('advance')) return false;
  return (
    pLower === 'share capital' ||
    pLower === 'paid up capital' ||
    pLower === 'paid-up capital' ||
    pLower === 'equity share capital' ||
    pLower === 'paid up share capital' ||
    pLower === 'paid-up share capital' ||
    pLower === 'paid-up capital/share capital' ||
    pLower === 'ordinary share capital'
  );
}

function isNetWorthLabel(pLower: string): boolean {
  if (pLower.includes('liabilit')) return false;
  return (
    pLower.includes("total shareholder's equity") ||
    pLower === 'total equity' ||
    pLower === 'net worth' ||
    pLower.includes('total equity attributable to equity shareholders')
  );
}

function isNetProfitLabel(pLower: string): boolean {
  if (pLower.includes('before') || pLower.includes('margin') || pLower.includes('non-controlling')) {
    return false;
  }
  return (
    pLower === 'profit for the period' ||
    pLower === 'profit for the year' ||
    pLower === 'net profit' ||
    pLower === 'net profit for the period' ||
    pLower === 'net profit for the year' ||
    pLower === 'net profit after tax' ||
    pLower === 'profit/(loss) for the period' ||
    pLower === 'net profit/(loss) for the period' ||
    pLower === 'profit/(loss) for the year' ||
    pLower.includes('net profit/(loss) for the year') ||
    pLower.includes('net profit/ (loss) for the year')
  );
}

export const migration016BackfillCapitalAndProfitLabels: MigrationDefinition = {
  version: 16,
  name: '016_backfill_capital_and_profit_labels',
  up(db: DbAdapter) {
    const rows = db.query<{ id: string; symbol: string; payload_json: string }>(
      `SELECT id, symbol, payload_json
       FROM fundamental_statements
       ORDER BY symbol ASC, sort_key DESC`
    );

    const bySymbol = new Map<string, Array<{ id: string; rec: QuarterlyStatementRecord; changed: boolean }>>();

    for (const row of rows) {
      try {
        const rec = JSON.parse(row.payload_json) as QuarterlyStatementRecord;
        const lines = Array.isArray(rec.rawLineItems) ? rec.rawLineItems : [];
        let changed = false;

        for (const li of lines) {
          const val = li?.numericValue;
          if (typeof val !== 'number' || !Number.isFinite(val)) continue;
          const pLower = String(li.particulars || '').replace(/\s+/g, ' ').trim().toLowerCase();

          if (rec.metrics.shareCapital.value === null && isShareCapitalLabel(pLower) && val > 0) {
            rec.metrics.shareCapital = {
              value: val,
              unit: 'NPR',
              provenance: 'Reported',
              period: rec.periodLabel,
              source: 'ShareSansar',
            };
            changed = true;
          } else if (rec.metrics.netWorth.value === null && isNetWorthLabel(pLower)) {
            rec.metrics.netWorth = {
              value: val,
              unit: 'NPR',
              provenance: 'Reported',
              period: rec.periodLabel,
              source: 'ShareSansar',
            };
            changed = true;
          } else if (rec.metrics.netProfit.value === null && isNetProfitLabel(pLower)) {
            rec.metrics.netProfit = {
              value: val,
              unit: 'NPR',
              provenance: 'Reported',
              period: rec.periodLabel,
              source: 'ShareSansar',
            };
            changed = true;
          }
        }

        const arr = bySymbol.get(row.symbol) ?? [];
        arr.push({ id: row.id, rec, changed });
        bySymbol.set(row.symbol, arr);
      } catch {
        // leave unparseable legacy rows untouched
      }
    }

    const nowIso = new Date().toISOString();
    for (const items of bySymbol.values()) {
      if (!items.some((x) => x.changed)) continue;
      const peerRecords = items.map((x) => x.rec);
      for (const item of items) {
        const norm = computeNormalizedStatementCols(item.rec, peerRecords, nowIso);
        db.run(
          `UPDATE fundamental_statements SET
             net_profit = ?,
             net_worth = ?,
             share_capital = ?,
             reserves = ?,
             retained_earnings = ?,
             outstanding_shares = ?,
             eps_raw_quarter = ?,
             eps_ttm = ?,
             re_to_paid_up_pct = ?,
             updated_at = ?,
             payload_json = ?
           WHERE id = ?`,
          [
            item.rec.metrics.netProfit.value ?? null,
            item.rec.metrics.netWorth.value ?? null,
            norm.shareCapital,
            norm.reserves,
            norm.retainedEarnings,
            norm.outstandingShares,
            norm.epsRawQuarter,
            norm.epsTtm,
            norm.reToPaidUpPct,
            norm.updatedAt,
            JSON.stringify(item.rec),
            item.id,
          ]
        );
      }
    }
  },
};
