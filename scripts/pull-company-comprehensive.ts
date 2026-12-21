import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { getPgPool, isPostgresConfigured } from '../server/db/postgresClient.ts';
import {
  acquireDistributedJobLease,
  completeDistributedJobLease,
  enqueueScrapeFailure,
  failDistributedJobLease,
  markScrapeRetrySucceeded,
  resolveWorkerOwnerId,
  sharedDomainCircuitBreaker,
} from '../server/db/postgresJobCoordinator.ts';
import { resolveDataDirForProjectRoot } from '../server/db/sqliteAdapter.ts';
import { FundamentalVault } from '../server/fundamental/fundamentalVault.ts';
import {
  extractAndArchiveNepseAlphaIntel,
  scrapeCompanyNewsAndDisclosuresFromShareSansar,
} from '../server/fundamental/shareSansarCompanyFeed.ts';
import { MarketStore } from '../server/marketStore.ts';

function parseArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function getKathmanduDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function main() {
  const dataDir = parseArg('data-dir') || resolveDataDirForProjectRoot(process.cwd());
  const limit = Math.max(1, Math.min(Number(parseArg('limit') || 35), 350));
  const includeNepseAlpha = process.argv.includes('--include-nepsealpha');
  const skipIfLeased = process.argv.includes('--skip-if-leased');
  const force = process.argv.includes('--force');
  const symbolsArg = parseArg('symbols');

  const db = getAppDb(dataDir);
  const pg = isPostgresConfigured() ? getPgPool() : null;
  const ownerId = resolveWorkerOwnerId();
  const todayNpt = getKathmanduDateStr();
  let leaseAcquired = false;

  if (skipIfLeased || pg) {
    const lease = await acquireDistributedJobLease({
      jobName: 'company_comprehensive_batch',
      scopeKey: symbolsArg ? `${todayNpt}:${symbolsArg}` : todayNpt,
      ownerId,
      ttlMs: 45 * 60_000,
      force,
      pg,
      sqliteDb: db,
    });
    if (!lease.acquired && skipIfLeased) {
      console.log(
        JSON.stringify({
          skipped: true,
          reason: lease.reason,
          heldBy: lease.lease?.owner_id ?? null,
          status: lease.lease?.status ?? null,
        })
      );
      return;
    }
    leaseAcquired = lease.acquired;
  }

  const store = new MarketStore(dataDir);
  const vault = new FundamentalVault(dataDir);
  vault.initIfNeeded();

  let symbols: string[] = [];
  if (symbolsArg) {
    symbols = symbolsArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  } else {
    const dates = store.getDates();
    const latestDate = dates.length > 0 ? dates[dates.length - 1] : null;
    if (latestDate) {
      symbols = store
        .getDayPrices(latestDate, true)
        .filter((r) => r.close > 0 && r.volume > 0)
        .sort((a, b) => (b.turnover || 0) - (a.turnover || 0))
        .map((r) => r.symbol.toUpperCase());
    }
    if (symbols.length === 0) {
      symbols = db
        .query<{ symbol: string }>('SELECT symbol FROM symbols WHERE is_equity = 1 ORDER BY symbol ASC')
        .map((r) => r.symbol);
    }
  }

  const targetSymbols = Array.from(new Set(symbols)).slice(0, limit);
  const succeeded: string[] = [];
  const failed: Array<{ symbol: string; error: string }> = [];
  let circuitSkipped = 0;

  try {
    for (const sym of targetSymbols) {
      if (!sharedDomainCircuitBreaker.canRequest('sharesansar.com')) {
        circuitSkipped++;
        await enqueueScrapeFailure({
          sqliteDb: db,
          pg,
          jobType: 'company_comprehensive',
          targetKey: sym,
          sourceWebsite: 'sharesansar.com',
          errorMessage: 'Circuit breaker open for sharesansar.com',
        });
        continue;
      }

      try {
        await sharedDomainCircuitBreaker.paceHost('sharesansar.com', 350, 450);
        await scrapeCompanyNewsAndDisclosuresFromShareSansar(store, vault, {
          symbol: sym,
          dataDir,
          fetchArticles: true,
          maxArticlesToFetch: 6,
          maxNewsRows: 50,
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

        if (includeNepseAlpha && sharedDomainCircuitBreaker.canRequest('nepsealpha.com')) {
          try {
            await sharedDomainCircuitBreaker.paceHost('nepsealpha.com', 450, 550);
            await extractAndArchiveNepseAlphaIntel(store, vault, {
              symbol: sym,
              dataDir,
            });
            sharedDomainCircuitBreaker.recordSuccess('nepsealpha.com');
            await markScrapeRetrySucceeded({
              sqliteDb: db,
              pg,
              jobType: 'company_comprehensive',
              targetKey: sym,
              sourceWebsite: 'nepsealpha.com',
            });
          } catch (naErr) {
            const msg = naErr instanceof Error ? naErr.message : String(naErr);
            sharedDomainCircuitBreaker.recordFailure('nepsealpha.com', msg);
            await enqueueScrapeFailure({
              sqliteDb: db,
              pg,
              jobType: 'company_comprehensive',
              targetKey: sym,
              sourceWebsite: 'nepsealpha.com',
              errorMessage: msg,
            });
          }
        }
        succeeded.push(sym);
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
        failed.push({ symbol: sym, error: msg });
      }
    }

    if (leaseAcquired) {
      await completeDistributedJobLease({
        jobName: 'company_comprehensive_batch',
        scopeKey: symbolsArg ? `${todayNpt}:${symbolsArg}` : todayNpt,
        ownerId,
        summary: { attempted: targetSymbols.length, succeededCount: succeeded.length, failedCount: failed.length },
        pg,
        sqliteDb: db,
      });
    }
  } catch (fatal) {
    if (leaseAcquired) {
      await failDistributedJobLease({
        jobName: 'company_comprehensive_batch',
        scopeKey: symbolsArg ? `${todayNpt}:${symbolsArg}` : todayNpt,
        ownerId,
        errorMessage: fatal instanceof Error ? fatal.message : String(fatal),
        pg,
        sqliteDb: db,
      });
    }
    throw fatal;
  }

  db.checkpointWal();
  console.log(
    JSON.stringify(
      {
        dataDir,
        attempted: targetSymbols.length,
        succeededCount: succeeded.length,
        failedCount: failed.length,
        circuitSkipped,
        failed: failed.slice(0, 20),
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[pull-company-comprehensive] Fatal error:', err);
    process.exit(1);
  })
  .finally(() => {
    closeAllAppDbs();
  });
