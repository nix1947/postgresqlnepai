import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migration011StrategyAutoLab } from '../server/db/migrations/011_strategy_auto_lab.ts';
import { StrategyAutoLabService } from '../server/tradeDesk/strategyAutoLabService.ts';
import type { DbAdapter } from '../server/db/types.ts';
import type { MarketStore } from '../server/marketStore.ts';
import type { TradeDeskRecommendation, TradeDeskResponse } from '../src/types/tradeDesk.ts';

function createMemoryAdapter(): DbAdapter {
  const sqlite = new DatabaseSync(':memory:');
  return {
    engine: 'sqlite',
    location: ':memory:',
    exec(sql: string) {
      sqlite.exec(sql);
    },
    prepare(sql: string) {
      return sqlite.prepare(sql) as unknown as ReturnType<DbAdapter['prepare']>;
    },
    close() {
      sqlite.close();
    },
    run(sql: string, params: unknown[] = []) {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...(params as (string | number | null)[]));
      return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
    },
    query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
      const stmt = sqlite.prepare(sql);
      return stmt.all(...(params as (string | number | null)[])) as T[];
    },
    get<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T | undefined {
      const stmt = sqlite.prepare(sql);
      return stmt.get(...(params as (string | number | null)[])) as T | undefined;
    },
    transaction<T>(fn: () => T): T {
      sqlite.exec('BEGIN');
      try {
        const res = fn();
        sqlite.exec('COMMIT');
        return res;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

function makeFakeMarketStore(dates: string[], barsByDate: Record<string, Array<{ symbol: string; open: number; high: number; low: number; close: number; volume?: number; turnover?: number }>>): MarketStore {
  return {
    getDates: () => dates,
    getDayPrices: (d: string) =>
      (barsByDate[d] ?? []).map((b) => ({
        date: d,
        symbol: b.symbol,
        name: b.symbol,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        ltp: b.close,
        volume: b.volume ?? 50000,
        turnover: b.turnover ?? b.close * 50000,
        prev_close: b.open,
        diff_pct: 0,
      })),
  } as unknown as MarketStore;
}

function makeRec(symbol: string, entry: number, sl: number, t1: number, t2: number): TradeDeskRecommendation {
  return {
    symbol,
    companyName: symbol,
    sector: 'Banking',
    confidencePct: 84,
    confluenceScore: 80,
    setupLabel: 'Test Setup',
    live: { ltp: entry, changePct: 1.5, rvolN: 1.4, rtoN: 1.4, closePosPct: 75, turnoverCr: 2.5 },
    plan: {
      entryZoneLow: entry * 0.99,
      entryZoneHigh: entry * 1.01,
      idealEntry: entry,
      stopLoss: sl,
      target1: t1,
      target2: t2,
      netRr: 2.0,
      suggestedShares: 100,
      allocatedCapitalNpr: entry * 100,
      buyFeeNpr: 100,
      weightPct: 20,
      expectedProfitAtT1Npr: 5000,
      maxRiskAtSlNpr: 2500,
    },
  } as unknown as TradeDeskRecommendation;
}

test('StrategyAutoLabService opens idempotently, executes Triple-Lock ratchet, auto-closes weekly, and ranks winners', () => {
  const db = createMemoryAdapter();
  migration011StrategyAutoLab.up(db);
  const service = new StrategyAutoLabService(db);

  const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  const day1Store = makeFakeMarketStore(['2026-12-01'], {
    '2026-12-01': [
      { symbol: 'NABIL', open: 500, high: 505, low: 498, close: 500 },
      { symbol: 'SHIVM', open: 600, high: 605, low: 595, close: 600 },
      { symbol: 'API', open: 300, high: 305, low: 298, close: 300 },
    ],
  });

  const fakeResp = {
    tripleLockTop5Breakouts: [makeRec('NABIL', 500, 472.5, 522.5, 560)],
    profit10PlusTop5Breakouts: [makeRec('SHIVM', 600, 564, 675, 720)],
    avwapPullbackTop5: [makeRec('API', 300, 283.5, 336, 360)],
  } as unknown as TradeDeskResponse;

  const firstRun = service.runDailyAutoCycle({ marketStore: day1Store, tradeDesk: fakeResp, closeHorizon: 'weekly' });
  assert.equal(firstRun.openedCount, 3);

  // Re-running on same day must be idempotent (0 duplicates)
  const secondRun = service.runDailyAutoCycle({ marketStore: day1Store, tradeDesk: fakeResp, closeHorizon: 'weekly' });
  assert.equal(secondRun.openedCount, 0);

  // Advance 5 trading sessions:
  // - NABIL (triple_lock): hits +4.5% T1 (522.5) on day 2, then pulls back to 505 -> exits RATCHET_BE at 510 (+2% BE)!
  //   Blended gross = 0.5*4.5% + 0.5*2.0% = +3.25%, net = +2.40% (WIN!)
  // - SHIVM (profit_10plus): hits SL 564 on day 3 -> STOP_LOSS (-6.0% gross, -6.85% net, LOSS)
  // - API (avwap_pullback): drifts flat to 306 on day 6 (5th hold session) -> WEEKLY_CLOSE (+2.0% gross, +1.15% net, WIN)
  const fullStore = makeFakeMarketStore(dates, {
    '2026-12-01': [
      { symbol: 'NABIL', open: 500, high: 505, low: 498, close: 500 },
      { symbol: 'SHIVM', open: 600, high: 605, low: 595, close: 600 },
      { symbol: 'API', open: 300, high: 305, low: 298, close: 300 },
    ],
    '2026-12-02': [
      { symbol: 'NABIL', open: 502, high: 526, low: 501, close: 522 },
      { symbol: 'SHIVM', open: 598, high: 604, low: 590, close: 592 },
      { symbol: 'API', open: 301, high: 306, low: 299, close: 302 },
    ],
    '2026-12-03': [
      { symbol: 'NABIL', open: 520, high: 522, low: 506, close: 511 },
      { symbol: 'SHIVM', open: 590, high: 592, low: 560, close: 565 },
      { symbol: 'API', open: 302, high: 307, low: 300, close: 304 },
    ],
    '2026-12-04': [{ symbol: 'API', open: 304, high: 309, low: 301, close: 305 }],
    '2026-12-05': [{ symbol: 'API', open: 305, high: 309, low: 302, close: 304 }],
    '2026-12-06': [{ symbol: 'API', open: 304, high: 308, low: 303, close: 306 }],
  });

  const evalRes = service.evaluateOpenTrades(fullStore, '2026-12-06');
  assert.equal(evalRes.closedCount, 3);

  const report = service.getLabReport({ marketStore: fullStore, closeHorizon: 'weekly' });
  assert.equal(report.totalOpenTrades, 0);
  assert.equal(report.totalClosedTrades, 3);

  const nabil = report.recentClosedTrades.find((t) => t.symbol === 'NABIL');
  assert.ok(nabil);
  assert.equal(nabil.exitReason, 'RATCHET_BE');
  assert.equal(nabil.netReturnPct, 2.4);

  const shivm = report.recentClosedTrades.find((t) => t.symbol === 'SHIVM');
  assert.ok(shivm);
  assert.equal(shivm.exitReason, 'STOP_LOSS');
  assert.equal(shivm.netReturnPct, -6.85);

  const api = report.recentClosedTrades.find((t) => t.symbol === 'API');
  assert.ok(api);
  assert.equal(api.exitReason, 'WEEKLY_CLOSE');
  assert.equal(api.netReturnPct, 1.15);

  assert.equal(report.overallWinRatePct, 66.7);
  assert.ok(report.weeklyBuckets.length >= 1);
  assert.ok(report.monthlyBuckets.length >= 1);
  assert.ok(report.winRateHelpGuide.length >= 4);
});
