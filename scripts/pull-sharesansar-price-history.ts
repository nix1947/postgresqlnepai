#!/usr/bin/env tsx
/**
 * Standalone Production CLI: Pull historical daily OHLCV from ShareSansar company Price History
 * (https://www.sharesansar.com/company/<symbol>) and migrate directly into SQLite `daily_prices`.
 *
 * Usage:
 *   npx tsx scripts/pull-sharesansar-price-history.ts --symbol SNLI
 *   npx tsx scripts/pull-sharesansar-price-history.ts --symbols SNLI,NABIL,API
 *   npx tsx scripts/pull-sharesansar-price-history.ts --missing-only --delay 350
 *   npx tsx scripts/pull-sharesansar-price-history.ts --all --overwrite
 */

import path from 'node:path';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { ShareSansarPriceHistoryBackfillService } from '../server/sharesansar/priceHistoryBackfill.ts';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const dataDir = path.resolve(process.cwd(), getArg('--data-dir') ?? 'data');
  const dbPath = path.join(dataDir, 'nepse.sqlite');
  const db = getAppDb(dbPath);
  const service = new ShareSansarPriceHistoryBackfillService(db);

  const single = getArg('--symbol');
  const multi = getArg('--symbols');
  const all = hasFlag('--all');
  const overwrite = hasFlag('--overwrite');
  const delayMs = Math.max(100, Number(getArg('--delay') ?? 350));
  const maxPages = Math.max(1, Number(getArg('--max-pages') ?? 100));

  let symbols: string[];
  if (single) {
    symbols = [single.trim().toUpperCase()];
  } else if (multi) {
    symbols = multi
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
  } else if (all) {
    symbols = service.collectTargetSymbols('all');
  } else {
    symbols = service.collectTargetSymbols('missing_only');
  }

  console.log(`[ShareSansar History] DB: ${dbPath}`);
  console.log(`[ShareSansar History] Target symbols: ${symbols.length} (overwrite=${overwrite}, delay=${delayMs}ms)`);

  let updated = 0;
  let skipped = 0;
  let failed = 0;
  let totalInserted = 0;

  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i];
    try {
      const res = await service.syncOneCompany(sym, {
        overwriteExisting: overwrite,
        maxPages,
        pageDelayMs: 120,
      });
      totalInserted += res.rowsInserted;
      if (res.skipped || res.rowsInserted === 0) {
        skipped++;
        console.log(`[${i + 1}/${symbols.length}] ${sym}: skip (already synced, remote=${res.recordsTotal})`);
      } else {
        updated++;
        console.log(`[${i + 1}/${symbols.length}] ${sym}: +${res.rowsInserted} bars (fetched ${res.rowsFetched}/${res.recordsTotal})`);
      }
    } catch (err) {
      failed++;
      console.error(`[${i + 1}/${symbols.length}] ${sym}: ERROR - ${err instanceof Error ? err.message : err}`);
    }
    if (i < symbols.length - 1 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  const cov = service.getDbCoverageSummary();
  console.log(`\nDone: updated=${updated}, skipped=${skipped}, failed=${failed}, totalInserted=${totalInserted}`);
  console.log(`DB Coverage: ${cov.symbolsWithHistory}/${cov.totalSymbolsInDb} symbols, ${cov.totalPriceRows} bars (${cov.minDate ?? '—'} → ${cov.maxDate ?? '—'})`);
  closeAllAppDbs();
}

main().catch((err) => {
  console.error('[ShareSansar History] Fatal:', err);
  closeAllAppDbs();
  process.exit(1);
});
