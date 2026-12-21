import { getAppDb } from './bootstrap.ts';
import { getPgPool, isPostgresConfigured } from './postgresClient.ts';
import {
  acquireDistributedJobLease,
  completeDistributedJobLease,
  enqueueScrapeFailure,
  failDistributedJobLease,
  markScrapeRetrySucceeded,
  processDueRetryQueue,
  resolveWorkerOwnerId,
  sharedDomainCircuitBreaker,
  type ScrapeRetryQueueRow,
} from './postgresJobCoordinator.ts';
import { collectAndIndexAnnualReportsForSymbol } from '../fundamental/annualReportCollector.ts';
import { FundamentalVault } from '../fundamental/fundamentalVault.ts';
import {
  extractAndArchiveNepseAlphaIntel,
  scrapeCompanyNewsAndDisclosuresFromShareSansar,
} from '../fundamental/shareSansarCompanyFeed.ts';
import { collectMacroAndRegulatoryIndicators } from '../macro/macroCollectorService.ts';
import { MarketStore } from '../marketStore.ts';

export async function runRetryQueuePass(opts: {
  dataDir: string;
  limit?: number;
}) {
  const db = getAppDb(opts.dataDir);
  const pg = isPostgresConfigured() ? getPgPool() : null;
  const store = new MarketStore(opts.dataDir);
  const vault = new FundamentalVault(opts.dataDir);
  vault.initIfNeeded();

  return processDueRetryQueue({
    sqliteDb: db,
    pg,
    limit: opts.limit ?? 15,
    circuitBreaker: sharedDomainCircuitBreaker,
    handlers: {
      company_comprehensive: async (item: ScrapeRetryQueueRow) => {
        const sym = item.target_key.trim().toUpperCase();
        await sharedDomainCircuitBreaker.paceHost(item.source_website, 500, 600);
        if (item.source_website.includes('nepsealpha')) {
          await extractAndArchiveNepseAlphaIntel(store, vault, {
            symbol: sym,
            dataDir: opts.dataDir,
          });
          return;
        }
        await scrapeCompanyNewsAndDisclosuresFromShareSansar(store, vault, {
          symbol: sym,
          dataDir: opts.dataDir,
          fetchArticles: true,
          maxArticlesToFetch: 5,
          maxNewsRows: 40,
          syncQuarterlyWidget: true,
        });
      },
      annual_report: async (item: ScrapeRetryQueueRow) => {
        const sym = item.target_key.trim().toUpperCase();
        await sharedDomainCircuitBreaker.paceHost(item.source_website, 500, 600);
        let payload: { fiscalYear?: string } = {};
        try {
          payload = JSON.parse(item.payload_json || '{}');
        } catch {
          payload = {};
        }
        const res = await collectAndIndexAnnualReportsForSymbol({
          dataDir: opts.dataDir,
          symbol: sym,
          fiscalYear: payload.fiscalYear,
        });
        if (res.indexedCount === 0 && res.errors.length > 0) {
          throw new Error(res.errors[0]);
        }
      },
      macro_portal: async (_item: ScrapeRetryQueueRow) => {
        await sharedDomainCircuitBreaker.paceHost('nrb.org.np', 500, 500);
        const res = await collectMacroAndRegulatoryIndicators({ dataDir: opts.dataDir });
        if (res.officialMacroUpserted === 0 && res.errors.length > 0) {
          throw new Error(res.errors.join('; '));
        }
      },
    },
  });
}

function getKathmanduClock(): { dateStr: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    hour: Number(map.hour || '0') % 24,
  };
}

let inProcessCycleRunning = false;

/**
 * Single-node friendly collection cycle for deployments running only Node.js + SQL.
 * Yields between symbols, respects per-host circuit breakers, coordinates via PostgreSQL
 * job_leases so GitHub Actions catch-ups never collide, and drains due retry items.
 */
export async function runLightweightServerCollectionCycle(opts: {
  dataDir: string;
  companyBatchLimit?: number;
  retryLimit?: number;
}): Promise<{ skippedBusy?: boolean; macroRan?: boolean; companyBatchRan?: boolean; retryChecked: number }> {
  if (inProcessCycleRunning) {
    return { skippedBusy: true, retryChecked: 0 };
  }
  inProcessCycleRunning = true;
  try {
    const db = getAppDb(opts.dataDir);
    const pg = isPostgresConfigured() ? getPgPool() : null;
    const ownerId = resolveWorkerOwnerId();
    const npt = getKathmanduClock();

    // 1. Drain any due failed-symbol retries
    const retryRes = await runRetryQueuePass({
      dataDir: opts.dataDir,
      limit: opts.retryLimit ?? 10,
    });

    let macroRan = false;
    let companyBatchRan = false;

    // 2. Daily Macro Refresh (MoF, NRB, SEBON, NEPSE)
    const macroLease = await acquireDistributedJobLease({
      jobName: 'macro_daily_refresh',
      scopeKey: npt.dateStr,
      ownerId,
      ttlMs: 25 * 60_000,
      pg,
      sqliteDb: db,
    });
    if (macroLease.acquired) {
      macroRan = true;
      try {
        const out = await collectMacroAndRegulatoryIndicators({ dataDir: opts.dataDir });
        await completeDistributedJobLease({
          jobName: 'macro_daily_refresh',
          scopeKey: npt.dateStr,
          ownerId,
          summary: out,
          pg,
          sqliteDb: db,
        });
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

    // 3. Staggered evening ShareSansar + Annual Report refresh (after 17:00 NPT)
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
        companyBatchRan = true;
        try {
          const store = new MarketStore(opts.dataDir);
          const vault = new FundamentalVault(opts.dataDir);
          vault.initIfNeeded();
          const dates = store.getDates();
          const latest = dates[dates.length - 1];
          const batchLimit = Math.max(1, Math.min(opts.companyBatchLimit ?? 12, 40));
          const syms = latest
            ? store
                .getDayPrices(latest, true)
                .filter((r) => r.close > 0 && r.volume > 0)
                .sort((a, b) => (b.turnover || 0) - (a.turnover || 0))
                .slice(0, batchLimit)
                .map((r) => r.symbol.toUpperCase())
            : [];

          let okCount = 0;
          for (const sym of syms) {
            if (!sharedDomainCircuitBreaker.canRequest('sharesansar.com')) break;
            try {
              await sharedDomainCircuitBreaker.paceHost('sharesansar.com', 450, 500);
              await scrapeCompanyNewsAndDisclosuresFromShareSansar(store, vault, {
                symbol: sym,
                dataDir: opts.dataDir,
                fetchArticles: true,
                maxArticlesToFetch: 4,
                maxNewsRows: 30,
                syncQuarterlyWidget: true,
              });
              sharedDomainCircuitBreaker.recordSuccess('sharesansar.com');
              await markScrapeRetrySucceeded({
                sqliteDb: db,
                pg,
                jobType: 'company_comprehensive',
                targetKey: sym,
                sourceWebsite: 'sharesansar.com',
              });
              await collectAndIndexAnnualReportsForSymbol({ dataDir: opts.dataDir, symbol: sym });
              okCount++;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              sharedDomainCircuitBreaker.recordFailure('sharesansar.com', msg);
              await enqueueScrapeFailure({
                sqliteDb: db,
                pg,
                jobType: 'company_comprehensive',
                targetKey: sym,
                sourceWebsite: 'sharesansar.com',
                errorMessage: msg,
              });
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

    return {
      macroRan,
      companyBatchRan,
      retryChecked: retryRes.checked,
    };
  } finally {
    inProcessCycleRunning = false;
  }
}
