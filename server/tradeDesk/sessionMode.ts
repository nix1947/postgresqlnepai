import type { TradeDeskSessionMode } from '../../src/types/tradeDesk.ts';

export type LiveSnapMarketStatus = 'OPEN' | 'CLOSE' | 'PRE_OPEN' | 'UNKNOWN';

export interface ComputeSessionModeInput {
  rawMode?: unknown;
  headerMode?: string | null;
  queryMode?: unknown;
  now?: Date;
  dbDates: string[];
  snapMarketStatus?: LiveSnapMarketStatus | string | null;
  snapTradingDate?: string | null;
  hasLiveSnapshot: boolean;
}

export interface ComputedSessionMode {
  requestedSessionMode: TradeDeskSessionMode;
  activeSessionMode: 'LIVE' | 'EOD';
  isMarketOpenNow: boolean;
  isPreOpenNow: boolean;
  isNepseRegularDay: boolean;
  isWithinRegularHours: boolean;
  nptDateStr: string;
  nptTotalMinutes: number;
  sessionElapsedRatio: number;
  sessionElapsedPct: number | null;
  volumeProjectionFactor: number | null;
  latestClosedEodDate: string | null;
  tradingDate: string | null;
  sessionModeReason: string;
}

const NEPSE_REGULAR_DAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
const MARKET_OPEN_MIN = 11 * 60; // 11:00 NPT = 660
const MARKET_CLOSE_MIN = 15 * 60; // 15:00 NPT = 900
const SESSION_DURATION_MIN = MARKET_CLOSE_MIN - MARKET_OPEN_MIN; // 240 min

export function getNptClockParts(now: Date = new Date()): {
  nptDateStr: string;
  nptWeekday: string;
  nptHour: number;
  nptMinute: number;
  nptTotalMinutes: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const nptHour = Number(part('hour')) % 24;
  const nptMinute = Number(part('minute'));
  return {
    nptDateStr: `${part('year')}-${part('month')}-${part('day')}`,
    nptWeekday: part('weekday'),
    nptHour,
    nptMinute,
    nptTotalMinutes: nptHour * 60 + nptMinute,
  };
}

/**
 * Pure, deterministic NEPSE session mode resolver.
 *
 * Key invariant:
 *   Until today's market session is actually CLOSED, `latestClosedEodDate`
 *   STRICTLY excludes today (`date < nptDateStr`), even if a live/partial
 *   snapshot for today has already been written into SQLite.
 */
export function computeNepseSessionMode(input: ComputeSessionModeInput): ComputedSessionMode {
  const raw = String(input.rawMode ?? input.headerMode ?? input.queryMode ?? 'AUTO')
    .trim()
    .toUpperCase();
  const requestedSessionMode: TradeDeskSessionMode =
    raw === 'EOD' ? 'EOD' : raw === 'LIVE' ? 'LIVE' : 'AUTO';

  const { nptDateStr, nptWeekday, nptTotalMinutes } = getNptClockParts(input.now);
  const isNepseRegularDay = NEPSE_REGULAR_DAYS.has(nptWeekday);
  const isWithinRegularHours =
    isNepseRegularDay &&
    nptTotalMinutes >= MARKET_OPEN_MIN &&
    nptTotalMinutes < MARKET_CLOSE_MIN;
  const isPreOpenNow = isNepseRegularDay && nptTotalMinutes < MARKET_OPEN_MIN;

  const snapStatus = String(input.snapMarketStatus ?? 'UNKNOWN').toUpperCase();
  const snapIsToday = input.snapTradingDate === nptDateStr;
  const isExplicitlyClosedToday = snapIsToday && snapStatus === 'CLOSE';

  const isMarketOpenNow =
    (input.hasLiveSnapshot && snapStatus === 'OPEN') ||
    (isWithinRegularHours && snapIsToday && snapStatus !== 'CLOSE');

  // Exclude today's date from EOD while today is pre-open, actively trading,
  // or still within regular hours without an explicit CLOSE confirmation.
  const excludeTodayFromEod =
    isMarketOpenNow ||
    (isNepseRegularDay && !isExplicitlyClosedToday && nptTotalMinutes < MARKET_CLOSE_MIN);

  const sortedDates = [...new Set(input.dbDates.filter(Boolean))].sort();
  const eligibleClosedDates = excludeTodayFromEod
    ? sortedDates.filter((d) => d < nptDateStr)
    : sortedDates.filter((d) => d <= nptDateStr);
  const latestClosedEodDate =
    eligibleClosedDates.length > 0
      ? eligibleClosedDates[eligibleClosedDates.length - 1]
      : null;

  let activeSessionMode: 'LIVE' | 'EOD';
  let sessionModeReason: string;
  if (requestedSessionMode === 'LIVE') {
    activeSessionMode = input.hasLiveSnapshot ? 'LIVE' : 'EOD';
    sessionModeReason = input.hasLiveSnapshot
      ? `Manual Live override (${input.snapTradingDate ?? nptDateStr})`
      : `Live snapshot unavailable — showing last closed EOD${latestClosedEodDate ? ` (${latestClosedEodDate})` : ''}`;
  } else if (requestedSessionMode === 'EOD') {
    activeSessionMode = 'EOD';
    sessionModeReason = latestClosedEodDate
      ? `Manual EOD Close override (${latestClosedEodDate})`
      : `Manual EOD Close — no prior closed session before ${nptDateStr} in DB`;
  } else if (isMarketOpenNow && input.hasLiveSnapshot) {
    activeSessionMode = 'LIVE';
    sessionModeReason = `Auto Live — NEPSE session OPEN (${input.snapTradingDate ?? nptDateStr})`;
  } else {
    activeSessionMode = 'EOD';
    sessionModeReason = latestClosedEodDate
      ? `Auto EOD — Market closed, showing last closed session (${latestClosedEodDate})`
      : `Auto EOD — Market closed; no prior closed session before ${nptDateStr} in DB`;
  }

  const rawElapsed = isWithinRegularHours
    ? (nptTotalMinutes - MARKET_OPEN_MIN) / SESSION_DURATION_MIN
    : isMarketOpenNow && snapStatus === 'OPEN'
      ? 0.5
      : 1;
  const isProjected =
    activeSessionMode === 'LIVE' &&
    isMarketOpenNow &&
    rawElapsed > 0 &&
    rawElapsed < 0.99;
  const sessionElapsedRatio = isProjected
    ? Math.max(0.15, Math.min(1, rawElapsed))
    : 1;

  const tradingDate =
    activeSessionMode === 'LIVE'
      ? input.snapTradingDate ?? nptDateStr
      : latestClosedEodDate;

  return {
    requestedSessionMode,
    activeSessionMode,
    isMarketOpenNow,
    isPreOpenNow,
    isNepseRegularDay,
    isWithinRegularHours,
    nptDateStr,
    nptTotalMinutes,
    sessionElapsedRatio,
    sessionElapsedPct: isProjected ? Math.round(sessionElapsedRatio * 100) : null,
    volumeProjectionFactor: isProjected ? Number((1 / sessionElapsedRatio).toFixed(2)) : null,
    latestClosedEodDate,
    tradingDate,
    sessionModeReason,
  };
}
