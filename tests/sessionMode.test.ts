import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNepseSessionMode } from '../server/tradeDesk/sessionMode.ts';

// Helper: construct UTC Date from NPT wall clock (UTC+05:45)
function npt(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:45`);
}

test('AUTO during active Mon-Fri session turns LIVE ON and excludes today from latestClosedEodDate', () => {
  // Wed 2026-12-23 13:00 NPT (120/240 min = 50% elapsed -> 2.0x vol proj)
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '13:00'),
    dbDates: ['2026-12-21', '2026-12-22', '2026-12-23'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.requestedSessionMode, 'AUTO');
  assert.equal(res.activeSessionMode, 'LIVE');
  assert.equal(res.isMarketOpenNow, true);
  assert.equal(res.tradingDate, '2026-12-23');
  assert.equal(res.latestClosedEodDate, '2026-12-22');
  assert.equal(res.sessionElapsedPct, 50);
  assert.equal(res.volumeProjectionFactor, 2);
});

test('Manual EOD override during open market strictly selects last closed market date (< today)', () => {
  const res = computeNepseSessionMode({
    rawMode: 'EOD',
    now: npt('2026-12-23', '13:30'),
    dbDates: ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-22');
  assert.equal(res.tradingDate, '2026-12-22');
  assert.equal(res.sessionElapsedPct, null);
  assert.equal(res.volumeProjectionFactor, null);
  assert.match(res.sessionModeReason, /2026-12-22/);
});

test('When DB only contains today open session, EOD honestly returns null instead of lying with today', () => {
  const res = computeNepseSessionMode({
    rawMode: 'EOD',
    now: npt('2026-12-23', '13:45'),
    dbDates: ['2026-12-23'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, null);
  assert.equal(res.tradingDate, null);
  assert.match(res.sessionModeReason, /no prior closed session/i);
});

test('Manual EOD during regular hours with no live snapshot still excludes today from EOD', () => {
  const res = computeNepseSessionMode({
    rawMode: 'EOD',
    now: npt('2026-12-23', '12:00'),
    dbDates: ['2026-12-22', '2026-12-23'],
    snapMarketStatus: null,
    snapTradingDate: null,
    hasLiveSnapshot: false,
  });
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-22');
  assert.equal(res.tradingDate, '2026-12-22');
});

test('Pre-open (10:30 NPT on trading day) stays on EOD showing yesterday close', () => {
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '10:30'),
    dbDates: ['2026-12-21', '2026-12-22', '2026-12-23'],
    snapMarketStatus: 'PRE_OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.isPreOpenNow, true);
  assert.equal(res.isMarketOpenNow, false);
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-22');
  assert.equal(res.tradingDate, '2026-12-22');
});

test('Post-close (15:05 NPT) switches AUTO to EOD and INCLUDES today as closed EOD', () => {
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '15:05'),
    dbDates: ['2026-12-21', '2026-12-22', '2026-12-23'],
    snapMarketStatus: 'CLOSE',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.isMarketOpenNow, false);
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-23');
  assert.equal(res.tradingDate, '2026-12-23');
  assert.equal(res.volumeProjectionFactor, null);
});

test('Post-close (16:00 NPT) even without live snapshot includes today in latestClosedEodDate', () => {
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '16:00'),
    dbDates: ['2026-12-22', '2026-12-23'],
    snapMarketStatus: null,
    snapTradingDate: null,
    hasLiveSnapshot: false,
  });
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-23');
  assert.equal(res.tradingDate, '2026-12-23');
});

test('Saturday and Sunday weekends stay on EOD pointing to Friday last close', () => {
  // 2026-12-26 is Saturday, 2026-12-27 is Sunday; 2026-12-25 is Friday
  for (const day of ['2026-12-26', '2026-12-27']) {
    const res = computeNepseSessionMode({
      rawMode: 'AUTO',
      now: npt(day, '12:30'),
      dbDates: ['2026-12-23', '2026-12-24', '2026-12-25'],
      snapMarketStatus: 'CLOSE',
      snapTradingDate: '2026-12-25',
      hasLiveSnapshot: true,
    });
    assert.equal(res.isNepseRegularDay, false, `${day} must not be regular trading day`);
    assert.equal(res.isMarketOpenNow, false);
    assert.equal(res.activeSessionMode, 'EOD');
    assert.equal(res.latestClosedEodDate, '2026-12-25');
    assert.equal(res.tradingDate, '2026-12-25');
  }
});

test('Friday is a regular trading day (opens LIVE and excludes Friday from EOD until close)', () => {
  // 2026-12-25 is Friday
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-25', '12:30'),
    dbDates: ['2026-12-23', '2026-12-24', '2026-12-25'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-25',
    hasLiveSnapshot: true,
  });
  assert.equal(res.isNepseRegularDay, true);
  assert.equal(res.isWithinRegularHours, true);
  assert.equal(res.isMarketOpenNow, true);
  assert.equal(res.activeSessionMode, 'LIVE');
  assert.equal(res.tradingDate, '2026-12-25');
  assert.equal(res.latestClosedEodDate, '2026-12-24');
});

test('Public holiday on a weekday with explicit CLOSE status returns EOD without false live mode', () => {
  const res = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '12:15'),
    dbDates: ['2026-12-22', '2026-12-23'],
    snapMarketStatus: 'CLOSE',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(res.isMarketOpenNow, false);
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-23');
});

test('Monday opening day excludes Monday from EOD and points back to Friday close', () => {
  // 2026-12-28 is Monday
  const res = computeNepseSessionMode({
    rawMode: 'EOD',
    now: npt('2026-12-28', '11:20'),
    dbDates: ['2026-12-24', '2026-12-25', '2026-12-28'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-28',
    hasLiveSnapshot: true,
  });
  assert.equal(res.isNepseRegularDay, true);
  assert.equal(res.latestClosedEodDate, '2026-12-25');
  assert.equal(res.tradingDate, '2026-12-25');
});

test('Elapsed volume projection clamps early open at 15% (6.67x) and disables near close (>=99%)', () => {
  const early = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '11:05'), // 5 min elapsed (~2%) -> clamped to 15%
    dbDates: ['2026-12-22'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(early.sessionElapsedRatio, 0.15);
  assert.equal(early.sessionElapsedPct, 15);
  assert.equal(early.volumeProjectionFactor, 6.67);

  const midMorning = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '12:00'), // 60/240 = 25% -> 4.0x
    dbDates: ['2026-12-22'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(midMorning.sessionElapsedPct, 25);
  assert.equal(midMorning.volumeProjectionFactor, 4);

  const nearClose = computeNepseSessionMode({
    rawMode: 'AUTO',
    now: npt('2026-12-23', '14:58'), // 238/240 = 99.17% -> no projection
    dbDates: ['2026-12-22'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(nearClose.sessionElapsedPct, null);
  assert.equal(nearClose.volumeProjectionFactor, null);
});

test('Manual LIVE override falls back cleanly to EOD when live snapshot is unavailable', () => {
  const res = computeNepseSessionMode({
    rawMode: 'LIVE',
    now: npt('2026-12-23', '12:30'),
    dbDates: ['2026-12-22', '2026-12-23'],
    snapMarketStatus: null,
    snapTradingDate: null,
    hasLiveSnapshot: false,
  });
  assert.equal(res.requestedSessionMode, 'LIVE');
  assert.equal(res.activeSessionMode, 'EOD');
  assert.equal(res.latestClosedEodDate, '2026-12-22');
});

test('Header/query/raw mode precedence and unsorted duplicate DB dates are handled safely', () => {
  const fromHeader = computeNepseSessionMode({
    headerMode: 'eod',
    queryMode: 'LIVE',
    now: npt('2026-12-23', '13:00'),
    dbDates: ['2026-12-22', '2026-12-20', '2026-12-22', '2026-12-21', '2026-12-23'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(fromHeader.requestedSessionMode, 'EOD');
  assert.equal(fromHeader.latestClosedEodDate, '2026-12-22');

  const rawWins = computeNepseSessionMode({
    rawMode: 'LIVE',
    headerMode: 'EOD',
    now: npt('2026-12-23', '13:00'),
    dbDates: ['2026-12-22'],
    snapMarketStatus: 'OPEN',
    snapTradingDate: '2026-12-23',
    hasLiveSnapshot: true,
  });
  assert.equal(rawWins.requestedSessionMode, 'LIVE');
  assert.equal(rawWins.activeSessionMode, 'LIVE');
});
