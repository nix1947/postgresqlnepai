import path from 'path';
import { fileURLToPath } from 'url';
import { NepseLiveClient } from '../server/live/nepseLiveClient.ts';
import { isValidDateStr, MarketStore } from '../server/marketStore.ts';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import { MarginTradeService } from '../server/margin/marginTradeService.ts';
import { getPgPool, isPostgresConfigured } from '../server/db/postgresClient.ts';
import {
  acquireDistributedJobLease,
  completeDistributedJobLease,
  failDistributedJobLease,
  resolveWorkerOwnerId,
} from '../server/db/postgresJobCoordinator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = process.env.NEPSE_DATA
  ? path.resolve(process.env.NEPSE_DATA)
  : path.resolve(__dirname, '..', 'data');

function getKathmanduNow(): { dateStr: string; weekday: string; timeStr: string } {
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
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hh = Number(map.hour || '0') % 24;
  const mm = Number(map.minute || '0');
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    weekday: map.weekday || '',
    timeStr: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

function parseCliArgs(argv: string[]) {
  let targetDate: string | undefined;
  let backfillDays = Number(process.env.NEPSE_MARGIN_BACKFILL_DAYS ?? 0);
  let waitMinutes = Number(process.env.NEPSE_WAIT_MINUTES ?? 0);
  let pollSeconds = Number(process.env.NEPSE_POLL_SECONDS ?? 90);
  let force = false;
  let once = false;
  let writeCsv = true;
  let skipRaw = false;
  let skipIfLeased = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--date' && argv[i + 1]) {
      targetDate = argv[++i].trim();
    } else if (arg === '--backfill-days' && argv[i + 1]) {
      backfillDays = Math.max(0, Math.min(45, Number(argv[++i]) || 0));
    } else if (arg === '--wait-minutes' && argv[i + 1]) {
      waitMinutes = Math.max(0, Number(argv[++i]) || 0);
    } else if (arg === '--poll-seconds' && argv[i + 1]) {
      pollSeconds = Math.max(20, Number(argv[++i]) || 90);
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--once') {
      once = true;
    } else if (arg === '--no-csv') {
      writeCsv = false;
    } else if (arg === '--write-csv') {
      writeCsv = true;
    } else if (arg === '--skip-raw') {
      skipRaw = true;
    } else if (arg === '--skip-if-leased') {
      skipIfLeased = true;
    }
  }

  if (once) waitMinutes = 0;
  return { targetDate, backfillDays, waitMinutes, pollSeconds, force, once, writeCsv, skipRaw, skipIfLeased };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const { dateStr: nptToday, weekday, timeStr } = getKathmanduNow();

  if (args.targetDate && !isValidDateStr(args.targetDate)) {
    throw new Error(`Invalid --date "${args.targetDate}" (expected YYYY-MM-DD).`);
  }

  const expectedDate = args.targetDate ?? nptToday;
  const isOffDay = !args.targetDate && (weekday === 'Sat' || weekday === 'Sun');
  const effectiveWaitMinutes = isOffDay ? 0 : args.waitMinutes;

  const marketStore = new MarketStore(dataDir);
  const nepseClient = new NepseLiveClient();
  const appDb = getAppDb(dataDir);
  const marginService = new MarginTradeService({
    db: appDb,
    store: marketStore,
    dataDir,
    nepseClient,
  });

  const pgPool = isPostgresConfigured() ? getPgPool() : null;
  const leaseOwner = resolveWorkerOwnerId();
  let leaseAcquired = false;

  if (args.skipIfLeased || pgPool) {
    const lease = await acquireDistributedJobLease({
      jobName: 'margin_trades_daily',
      scopeKey: expectedDate,
      ownerId: leaseOwner,
      ttlMs: Math.max(30 * 60_000, (effectiveWaitMinutes + 15) * 60_000),
      force: args.force,
      pg: pgPool,
      sqliteDb: appDb,
    });
    if (!lease.acquired && args.skipIfLeased) {
      console.log(
        `[Margin Collector] Skipping ${expectedDate}: ${lease.reason} (held by ${lease.lease?.owner_id ?? 'other worker'}).`
      );
      closeAllAppDbs();
      return;
    }
    leaseAcquired = lease.acquired;
  }

  console.log(
    `[Margin Collector] Target=${expectedDate} (Kathmandu ${nptToday} ${timeStr} ${weekday}) · waitBudget=${effectiveWaitMinutes}m · backfillDays=${args.backfillDays} · writeCsv=${args.writeCsv}`
  );

  let settled = false;
  let lastSavedDate: string | null = null;
  let lastRowCount = 0;

  try {
    // Optional rolling backfill to ensure no missed prior trading days
    if (args.backfillDays > 0) {
      const bf = await marginService.backfillRecentSessions({
        days: args.backfillDays,
        trigger: 'github_backfill',
        force: args.force,
        writeCsv: args.writeCsv,
        skipRaw: args.skipRaw,
      });
      console.log(
        `[Margin Backfill] Checked ${bf.checked} weekdays -> saved=${bf.savedSessions}, skipped=${bf.skippedSessions}, empty=${bf.emptySessions}, errors=${bf.errors}, eligible=${bf.eligibleCount}, latest=${bf.latestDate ?? 'none'}`
      );
      if (bf.latestDate) lastSavedDate = bf.latestDate;
    }

    const deadlineMs = Date.now() + effectiveWaitMinutes * 60_000;
    let attempt = 0;

    do {
      attempt++;
      const nowNpt = getKathmanduNow();
      console.log(`\n[Attempt ${attempt}] Fetching official NEPSE margin trades at ${nowNpt.dateStr} ${nowNpt.timeStr} NPT...`);

      const out = await marginService.collectFromOfficialNepse({
        businessDate: args.targetDate,
        trigger: 'github_actions',
        force: args.force,
        writeCsv: args.writeCsv,
        skipRaw: args.skipRaw,
      });
      console.log(`[Margin] ${out.status.toUpperCase()}: ${out.message}`);

      if (out.status === 'saved' || out.status === 'skipped') {
        lastSavedDate = out.businessDate ?? lastSavedDate;
        lastRowCount = out.rowCount;
        // If NEPSE has already published the expected session (or explicit --date/off-day/once), finish cleanly
        if (
          (out.businessDate && out.businessDate >= expectedDate) ||
          Boolean(args.targetDate) ||
          isOffDay ||
          args.once
        ) {
          settled = true;
          break;
        }
      }

      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 5_000) {
        break;
      }

      const sleepMs = Math.min(args.pollSeconds * 1000, remainingMs);
      console.log(
        `[Retry Wait] Waiting ${Math.round(sleepMs / 1000)}s (latest published=${lastSavedDate ?? 'none'}, target=${expectedDate})...`
      );
      await sleep(sleepMs);
    } while (Date.now() < deadlineMs);

    if (leaseAcquired) {
      if (settled || lastSavedDate) {
        await completeDistributedJobLease({
          jobName: 'margin_trades_daily',
          scopeKey: expectedDate,
          ownerId: leaseOwner,
          summary: { lastSavedDate, lastRowCount, settled },
          pg: pgPool,
          sqliteDb: appDb,
        });
      } else {
        await failDistributedJobLease({
          jobName: 'margin_trades_daily',
          scopeKey: expectedDate,
          ownerId: leaseOwner,
          errorMessage: `Pending margin trades publication for ${expectedDate}`,
          pg: pgPool,
          sqliteDb: appDb,
        });
      }
    }

    const totalDates = marginService.getAvailableDates().length;
    console.log(
      `\n[Done] Permanent margin archive now holds ${totalDates} session(s) (latest: ${lastSavedDate ?? 'none'}, settled=${settled}).`
    );
  } finally {
    closeAllAppDbs();
  }
}

main().catch((err) => {
  console.error('[Margin Collector] Fatal error:', err);
  process.exit(1);
});
