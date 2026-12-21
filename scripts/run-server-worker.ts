import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { getPgPool, isPostgresConfigured } from '../server/db/postgresClient.ts';
import {
  acquireDistributedJobLease,
  completeDistributedJobLease,
  dispatchDataAlertWebhook,
  failDistributedJobLease,
  getDataFreshnessHealthReport,
  resolveWorkerOwnerId,
} from '../server/db/postgresJobCoordinator.ts';
import {
  bootstrapPostgresRuntimeIfConfigured,
  runBidirectionalPostgresSync,
  shutdownPostgresBridge,
} from '../server/db/postgresRuntimeBridge.ts';
import { runRetryQueuePass } from '../server/db/retryWorkerService.ts';
import { resolveDataDirForProjectRoot } from '../server/db/sqliteAdapter.ts';
import { collectAndIndexAnnualReportsForSymbol } from '../server/fundamental/annualReportCollector.ts';
import { FundamentalVault } from '../server/fundamental/fundamentalVault.ts';
import { scrapeCompanyNewsAndDisclosuresFromShareSansar } from '../server/fundamental/shareSansarCompanyFeed.ts';
import { collectMacroAndRegulatoryIndicators } from '../server/macro/macroCollectorService.ts';
import { MarketStore } from '../server/marketStore.ts';

function getKathmanduDate(): { dateStr: string; hour: number; minute: number; weekday: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour || '0') % 24,
    minute: Number(map.minute || '0'),
    weekday: map.weekday || '',
  };
}

async function runWorkerCycle(dataDir: string): Promise<void> {
  const db = getAppDb(dataDir);
  const pg = isPostgresConfigured() ? getPgPool() : null;
  const ownerId = resolveWorkerOwnerId();
  const npt = getKathmanduDate();

  // 1. Retry any previously failed symbols/portals whose backoff window is due
  const retryOut = await runRetryQueuePass({ dataDir, limit: 15 });
  if (retryOut.checked > 0) {
    console.log('[worker] Retry queue pass:', JSON.stringify(retryOut));
  }

  // 2. Daily macro refresh (coordinated via PostgreSQL lease)
  const macroLease = await acquireDistributedJobLease({
    jobName: 'macro_daily_refresh',
    scopeKey: npt.dateStr,
    ownerId,
    ttlMs: 30 * 60_000,
    pg,
    sqliteDb: db,
  });
  if (macroLease.acquired) {
    try {
      const macroOut = await collectMacroAndRegulatoryIndicators({ dataDir });
      await completeDistributedJobLease({
        jobName: 'macro_daily_refresh',
        scopeKey: npt.dateStr,
        ownerId,
        summary: macroOut,
        pg,
        sqliteDb: db,
      });
      console.log('[worker] Macro daily refresh:', JSON.stringify(macroOut));
    } catch (err) {
      await failDistributedJobLease({
        jobName: 'macro_daily_refresh',
        scopeKey: npt.dateStr,
        ownerId,
        errorMessage: err instanceof Error ? err.message : String(err),
        pg,
        sqliteDb: db,
      });
    }
  }

  // 3. Evening incremental company & annual report refresh (after 17:00 NPT)
  if (npt.hour >= 17) {
    const companyLease = await acquireDistributedJobLease({
      jobName: 'worker_company_daily_batch',
      scopeKey: npt.dateStr,
      ownerId,
      ttlMs: 45 * 60_000,
      pg,
      sqliteDb: db,
    });
    if (companyLease.acquired) {
      try {
        const store = new MarketStore(dataDir);
        const vault = new FundamentalVault(dataDir);
        vault.initIfNeeded();
        const dates = store.getDates();
        const latest = dates[dates.length - 1];
        const syms = latest
          ? store
              .getDayPrices(latest, true)
              .filter((r) => r.close > 0 && r.volume > 0)
              .sort((a, b) => (b.turnover || 0) - (a.turnover || 0))
              .slice(0, 20)
              .map((r) => r.symbol.toUpperCase())
          : [];
        let okCount = 0;
        for (const sym of syms) {
          try {
            await scrapeCompanyNewsAndDisclosuresFromShareSansar(store, vault, {
              symbol: sym,
              dataDir,
              fetchArticles: true,
              maxArticlesToFetch: 4,
              maxNewsRows: 30,
              syncQuarterlyWidget: true,
            });
            await collectAndIndexAnnualReportsForSymbol({ dataDir, symbol: sym });
            okCount++;
          } catch {
            // individual failures remain isolated / queued cleanly
          }
        }
        await completeDistributedJobLease({
          jobName: 'worker_company_daily_batch',
          scopeKey: npt.dateStr,
          ownerId,
          summary: { attempted: syms.length, okCount },
          pg,
          sqliteDb: db,
        });
        console.log(`[worker] Evening batch complete: ${okCount}/${syms.length}`);
      } catch (err) {
        await failDistributedJobLease({
          jobName: 'worker_company_daily_batch',
          scopeKey: npt.dateStr,
          ownerId,
          errorMessage: err instanceof Error ? err.message : String(err),
          pg,
          sqliteDb: db,
        });
      }
    }
  }

  // 4. Bidirectional sync + Dead-man's-switch freshness health check
  if (pg) {
    await runBidirectionalPostgresSync(dataDir);
  }

  const health = await getDataFreshnessHealthReport({ sqliteDb: db, pg });
  if (
    npt.weekday !== 'Sat' &&
    npt.weekday !== 'Sun' &&
    npt.hour >= 17 &&
    health.latestEodDate !== npt.dateStr
  ) {
    await dispatchDataAlertWebhook({
      title: `NEPSE EOD missing past 17:00 NPT for ${npt.dateStr}`,
      severity: 'warning',
      details: {
        expectedDate: npt.dateStr,
        latestEodDate: health.latestEodDate,
        latestFloorsheetDate: health.latestFloorsheetDate,
        retryQueueCounts: health.retryQueueCounts,
      },
    });
  }
}

async function main() {
  const once = process.argv.includes('--once');
  const intervalMs = Math.max(60_000, Number(process.env.WORKER_INTERVAL_MS || 15 * 60_000));
  const dataDir = process.env.NEPSE_DATA || resolveDataDirForProjectRoot(process.cwd());

  await bootstrapPostgresRuntimeIfConfigured(dataDir);
  console.log(`[worker] Started background worker (owner=${resolveWorkerOwnerId()}, once=${once})`);

  await runWorkerCycle(dataDir);
  if (once) {
    await shutdownPostgresBridge(dataDir);
    closeAllAppDbs();
    return;
  }

  let shuttingDown = false;
  const timer = setInterval(() => {
    if (!shuttingDown) {
      void runWorkerCycle(dataDir).catch((err) => {
        console.error('[worker] Cycle error:', err);
      });
    }
  }, intervalMs);

  const shutdown = async () => {
    shuttingDown = true;
    clearInterval(timer);
    await shutdownPostgresBridge(dataDir);
    closeAllAppDbs();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[worker] Fatal error:', err);
  closeAllAppDbs();
  process.exit(1);
});
