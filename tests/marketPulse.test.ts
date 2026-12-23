import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMarketPulseResponse,
  computeMarketPulse,
  evaluateMacroLiquidity,
  type DailyStockRow,
} from '../server/tradeDesk/marketPulseEngine.ts';

function buildSyntheticHistory(opts: {
  days: number;
  dailyMoves: Array<{
    date: string;
    hydroChg: number;
    bankChg: number;
    insChg: number;
    devChg: number;
    turnMult?: number;
  }>;
}): Array<{ date: string; rows: DailyStockRow[] }> {
  const prices: Record<string, number> = {
    HY1: 300,
    HY2: 320,
    HY3: 310,
    BK1: 500,
    BK2: 520,
    BK3: 480,
    IN1: 700,
    IN2: 720,
    IN3: 680,
    DV1: 400,
    DV2: 410,
    DV3: 420,
  };
  const sectorOf: Record<string, string> = {
    HY1: 'Hydropower',
    HY2: 'Hydropower',
    HY3: 'Hydropower',
    BK1: 'Commercial Banks',
    BK2: 'Commercial Banks',
    BK3: 'Commercial Banks',
    IN1: 'Life Insurance',
    IN2: 'Life Insurance',
    IN3: 'Life Insurance',
    DV1: 'Development Banks',
    DV2: 'Development Banks',
    DV3: 'Development Banks',
  };

  return opts.dailyMoves.slice(0, opts.days).map((m) => {
    const mult = m.turnMult ?? 1;
    const rows: DailyStockRow[] = Object.keys(prices).map((sym) => {
      const sec = sectorOf[sym];
      const chg =
        sec === 'Hydropower'
          ? m.hydroChg
          : sec === 'Commercial Banks'
            ? m.bankChg
            : sec === 'Life Insurance'
              ? m.insChg
              : m.devChg;
      const prev = prices[sym];
      const close = Math.round(prev * (1 + chg / 100) * 100) / 100;
      prices[sym] = close;
      return {
        tradingDate: m.date,
        symbol: sym,
        sector: sec,
        close,
        prevClose: prev,
        changePct: chg,
        turnoverRs: 20_000_000 * mult,
      };
    });
    return { date: m.date, rows };
  });
}

test('evaluateMacroLiquidity classifies NRB CD ratio and interbank rate accurately', () => {
  const flush = evaluateMacroLiquidity(72.11, 2.75, '2026-12-23', 'NRB');
  assert.equal(flush.status, 'SUPPORTIVE');
  assert.match(flush.summary, /72\.1%/);
  assert.match(flush.summary, /2\.75%/);

  const tight = evaluateMacroLiquidity(88.5, 7.1, '2026-12-23', 'NRB');
  assert.equal(tight.status, 'TIGHT');

  const empty = evaluateMacroLiquidity(null, null, null, null);
  assert.equal(empty.status, 'NO_DATA');
});

test('computeMarketPulse detects Follow-Through Day (FTD) rally start after pullback', () => {
  const moves = [];
  for (let i = 1; i <= 20; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: -0.7,
      bankChg: -0.5,
      insChg: -0.6,
      devChg: -0.4,
      turnMult: 1.0,
    });
  }
  // FTD session: sharp broad thrust +2.2% on 1.8x turnover & 100% advancers
  moves.push({
    date: '2026-11-25',
    hydroChg: 2.8,
    bankChg: 1.9,
    insChg: 2.1,
    devChg: 2.0,
    turnMult: 1.8,
  });

  const pulse = computeMarketPulse({
    tradingDate: '2026-11-25',
    activeSessionMode: 'EOD',
    requestedSessionMode: 'EOD',
    isMarketOpenNow: false,
    sessionElapsedPct: null,
    volumeProjectionFactor: null,
    dailyHistoryByDate: buildSyntheticHistory({ days: moves.length, dailyMoves: moves }),
    macro: evaluateMacroLiquidity(72.11, 2.75, '2026-11-25', 'NRB'),
  });

  assert.equal(pulse.turnSignals.ftdDetected, true);
  assert.equal(pulse.turnSignals.ftdDate, '2026-11-25');
  assert.match(pulse.turnSignals.ftdNote ?? '', /Follow-Through Day/i);
});

test('computeMarketPulse triggers Distribution HIGH alert and DEFENSIVE light on 5+ heavy sell days', () => {
  const moves = [];
  for (let i = 1; i <= 15; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: 0.2,
      bankChg: 0.1,
      insChg: 0.1,
      devChg: 0.1,
      turnMult: 1.0,
    });
  }
  for (let i = 16; i <= 21; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: -1.4,
      bankChg: -1.0,
      insChg: -1.2,
      devChg: -1.1,
      turnMult: 1.2 + (i - 15) * 0.2,
    });
  }

  const pulse = computeMarketPulse({
    tradingDate: '2026-11-21',
    activeSessionMode: 'EOD',
    requestedSessionMode: 'EOD',
    isMarketOpenNow: false,
    sessionElapsedPct: null,
    volumeProjectionFactor: null,
    dailyHistoryByDate: buildSyntheticHistory({ days: moves.length, dailyMoves: moves }),
    macro: evaluateMacroLiquidity(87, 6.8, '2026-11-21', 'NRB'),
  });

  assert.ok((pulse.turnSignals.distributionDays25d ?? 0) >= 5);
  assert.equal(pulse.turnSignals.distributionAlertLevel, 'HIGH');
  assert.ok(pulse.turnSignals.topWarning);
  assert.equal(pulse.trafficLight, 'DEFENSIVE');
});

test('computeMarketPulse classifies Leading, Improving, Weakening, Lagging sectors accurately', () => {
  const moves = [];
  // First 16 days: Hydro & Life Ins strong, Bank & Dev weak
  for (let i = 1; i <= 16; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: 1.2,
      bankChg: -0.6,
      insChg: 0.9,
      devChg: -0.8,
      turnMult: 1.0,
    });
  }
  // Last 5 days: Hydro keeps leading, Bank reverses UP (Improving!), Life Ins stalls (Weakening!), Dev stays weak (Lagging!)
  for (let i = 17; i <= 21; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: 1.4,
      bankChg: 1.1,
      insChg: -0.8,
      devChg: -0.9,
      turnMult: 1.1,
    });
  }

  const pulse = computeMarketPulse({
    tradingDate: '2026-11-21',
    activeSessionMode: 'EOD',
    requestedSessionMode: 'EOD',
    isMarketOpenNow: false,
    sessionElapsedPct: null,
    volumeProjectionFactor: null,
    dailyHistoryByDate: buildSyntheticHistory({ days: moves.length, dailyMoves: moves }),
    macro: evaluateMacroLiquidity(72.11, 2.75, '2026-11-21', 'NRB'),
  });

  const qByName = new Map(pulse.sectors.map((s) => [s.sector, s.quadrant]));
  assert.equal(qByName.get('Hydropower'), 'Leading');
  assert.equal(qByName.get('Commercial Banks'), 'Improving');
  assert.equal(qByName.get('Life Insurance'), 'Weakening');
  assert.equal(qByName.get('Development Banks'), 'Lagging');
  assert.equal(pulse.hotSectors.length, 2);
});

test('computeMarketPulse projects live turnover fairly against 20D average', () => {
  const moves = [];
  for (let i = 1; i <= 10; i++) {
    moves.push({
      date: `2026-11-${String(i).padStart(2, '0')}`,
      hydroChg: 0.5,
      bankChg: 0.5,
      insChg: 0.5,
      devChg: 0.5,
      turnMult: 1.0,
    });
  }
  // Live session at 50% elapsed (proj 2.0x) with 0.8x turnover so far -> projected 1.6x!
  moves.push({
    date: '2026-11-11',
    hydroChg: 1.2,
    bankChg: 1.0,
    insChg: 0.9,
    devChg: 0.8,
    turnMult: 0.8,
  });

  const pulse = computeMarketPulse({
    tradingDate: '2026-11-11',
    activeSessionMode: 'LIVE',
    requestedSessionMode: 'AUTO',
    isMarketOpenNow: true,
    sessionElapsedPct: 50,
    volumeProjectionFactor: 2,
    dailyHistoryByDate: buildSyntheticHistory({ days: moves.length, dailyMoves: moves }),
    macro: evaluateMacroLiquidity(72.11, 2.75, '2026-11-11', 'NRB'),
  });

  assert.equal(pulse.liquidity.turnoverRatioVs20d, 1.6);
  assert.ok(pulse.liquidity.projectedTurnoverCr > pulse.liquidity.turnoverCr);
});

test('buildMarketPulseResponse loads real SQLite NRB macro & 1-day breadth honestly', () => {
  const pulse = buildMarketPulseResponse({
    dataDir: 'data',
    activeSessionMode: 'LIVE',
    requestedSessionMode: 'AUTO',
    isMarketOpenNow: false,
    sessionElapsedPct: null,
    volumeProjectionFactor: null,
    tradingDate: '2026-12-23',
    eodDateOverride: null,
    liveSnapshot: null,
  });
  assert.equal(pulse.macro.status, 'SUPPORTIVE');
  assert.equal(pulse.macro.cdRatioPct, 72.11);
  assert.equal(pulse.macro.interbankRatePct, 2.75);
  assert.ok(pulse.breadth.totalStocks > 0, 'should load real daily_prices breadth');
  assert.ok(pulse.sectors.length > 0, 'should load real sector rotation rows');
  assert.ok(pulse.caveat, '1-day DB should honestly emit warmup caveat');
});
