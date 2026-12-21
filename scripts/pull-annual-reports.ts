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
import { collectAndIndexAnnualReportsForSymbol } from '../server/fundamental/annualReportCollector.ts';
import { getNepalFiscalYearCalendarContext } from '../server/fundamental/nepalCalendar.ts';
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
  const limit = Math.max(1, Math.min(Number(parseArg('limit') || 25), 250));
  const fiscalYear = parseArg('fy') || getNepalFiscalYearCalendarContext().latestCompletedFy;
  const skipIfLeased = process.argv.includes('--skip-if-leased');
  const force = process.argv.includes('--force');
  const symbolsArg = parseArg('symbols');

  const db = getAppDb(dataDir);
  const pg = isPostgresConfigured() ? getPgPool() : null;
  const ownerId = resolveWorkerOwnerId();
  const scopeKey = `${getKathmanduDateStr()}:${fiscalYear}`;
  let leaseAcquired = false;

  if (skipIfLeased || pg) {
    const lease = await acquireDistributedJobLease({
      jobName: 'annual_reports_batch',
      scopeKey,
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
        })
      );
      return;
    }
    leaseAcquired = lease.acquired;
  }

  const store = new MarketStore(dataDir);
  let symbols: string[] = [];
  if (symbolsArg) {
    symbols = symbolsArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  } else {
    const dates = store.getDates();
    const latestDate = dates.length > 0 ? dates[dates.length - 1] : null;
    if (latestDate) {
      symbols = store
        .getDayPrices(latestDate, true)
        .filter((r) => r.close > 0)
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
  const results = [];
  try {
    for (const sym of targetSymbols) {
      try {
        await sharedDomainCircuitBreaker.paceHost('company_official', 350, 400);
        const res = await collectAndIndexAnnualReportsForSymbol({
          dataDir,
          symbol: sym,
          fiscalYear,
        });
        results.push(res);
        if (res.indexedCount > 0) {
          await markScrapeRetrySucceeded({
            sqliteDb: db,
            pg,
            jobType: 'annual_report',
            targetKey: sym,
            sourceWebsite: 'company_official',
          });
        } else if (res.errors.length > 0) {
          await enqueueScrapeFailure({
            sqliteDb: db,
            pg,
            jobType: 'annual_report',
            targetKey: sym,
            sourceWebsite: 'company_official',
            errorMessage: res.errors[0],
            payload: { fiscalYear },
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await enqueueScrapeFailure({
          sqliteDb: db,
          pg,
          jobType: 'annual_report',
          targetKey: sym,
          sourceWebsite: 'company_official',
          errorMessage: msg,
          payload: { fiscalYear },
        });
      }
    }

    if (leaseAcquired) {
      await completeDistributedJobLease({
        jobName: 'annual_reports_batch',
        scopeKey,
        ownerId,
        summary: {
          fiscalYear,
          attempted: targetSymbols.length,
          totalIndexed: results.reduce((acc, r) => acc + r.indexedCount, 0),
        },
        pg,
        sqliteDb: db,
      });
    }
  } catch (fatal) {
    if (leaseAcquired) {
      await failDistributedJobLease({
        jobName: 'annual_reports_batch',
        scopeKey,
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
        fiscalYear,
        attempted: targetSymbols.length,
        totalIndexed: results.reduce((acc, r) => acc + r.indexedCount, 0),
        results: results.slice(0, 30),
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[pull-annual-reports] Fatal error:', err);
    process.exit(1);
  })
  .finally(() => {
    closeAllAppDbs();
  });
