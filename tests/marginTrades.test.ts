import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteDatabase } from '../server/db/sqliteAdapter.ts';
import { runMigrations } from '../server/db/migrations/index.ts';
import { MarketStore } from '../server/marketStore.ts';
import { MarginTradeService, escapeSafeCsvCell } from '../server/margin/marginTradeService.ts';
import type { PriceRow } from '../src/types/market.ts';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-margin-test-'));
}

function makeBar(date: string, symbol: string, close: number, turnover = 50_000_000, prev = close): PriceRow {
  return {
    date,
    symbol,
    name: `${symbol} Ltd`,
    conf: null,
    open: prev,
    high: Math.max(prev, close) * 1.01,
    low: Math.min(prev, close) * 0.99,
    close,
    ltp: close,
    close_ltp: 0,
    close_ltp_pct: 0,
    vwap: close,
    volume: Math.round(turnover / close),
    prev_close: prev,
    turnover,
    trans: 200,
    diff: close - prev,
    price_range: close * 0.02,
    diff_pct: prev > 0 ? ((close - prev) / prev) * 100 : 0,
    range_pct: 2,
    vwap_pct: 0,
    d120: close,
    d180: close,
    w52_high: close * 1.2,
    w52_low: close * 0.8,
  };
}

test('MarginTradeService migration 010, idempotent upsert, opportunity vs margin-call risk scoring, and CSV escaping', () => {
  const tmpDir = makeTempDir();
  try {
    const db = new SqliteDatabase(tmpDir, 'test.sqlite');
    const mig = runMigrations(db);
    assert.ok(mig.currentVersion >= 10, `expected migration >= 10, got ${mig.currentVersion}`);

    const store = new MarketStore(tmpDir);
    const dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-15', '2026-12-16', '2026-12-17'];

    // Seed price history:
    // GOOD: steady uptrend above prior margin entries
    // BAD: sharp drawdown leaving recent margin buyers deeply underwater
    dates.forEach((d, idx) => {
      const goodClose = 500 + idx * 10; // 500 -> 550
      const badClose = 400 - idx * 20;  // 400 -> 300
      store.saveDayRows(d, [
        makeBar(d, 'GOOD', goodClose, 60_000_000, idx > 0 ? 500 + (idx - 1) * 10 : goodClose),
        makeBar(d, 'BAD', badClose, 12_000_000, idx > 0 ? 400 - (idx - 1) * 20 : badClose),
      ]);
    });

    const svc = new MarginTradeService({
      db,
      store,
      dataDir: tmpDir,
      getLongTrendReport: () =>
        ({
          generatedAt: new Date().toISOString(),
          marketDate: '2026-12-17',
          totalSessionsAvailable: 6,
          longMaWindowUsed: 50,
          longMaLabel: 'SMA50',
          horizonNote: 'test',
          regime: {
            label: 'Confirmed Uptrend',
            guidance: 'Up',
            universeCount: 2,
            pctAboveEma20: 50,
            pctAboveSma50: 50,
            pctNear20dHigh: 50,
            medianReturn20dPct: 0,
            medianReturn60dPct: 0,
          },
          sectorLeaderboard: [],
          counts: { stage2A: 1, stage2B: 0, stage2C: 0, stage1: 0, stage2D: 0, stage3: 0, stage4: 1 },
          candidates: [
            {
              symbol: 'GOOD',
              stage: 'Stage 2A: Early Breakout',
              trendScore: 86,
              rsRank: 91,
              tradePlan: { chandelierStop: 530 },
            },
            {
              symbol: 'BAD',
              stage: 'Stage 4: Downtrend',
              trendScore: 18,
              rsRank: 12,
              tradePlan: { chandelierStop: 290 },
            },
          ],
        }) as unknown as import('../server/tradeDesk/longTrendEngine.ts').LongTrendReport,
    });

    // Eligible list
    const eligCount = svc.upsertEligibleSecurities([
      { symbol: 'GOOD', securityId: 1, companyName: 'GOOD Ltd', securityName: 'GOOD Ltd', sectorName: 'Commercial Banks', regulatoryBody: 'NRB', instrumentType: 'Equity', status: 'A' },
      { symbol: 'BAD', securityId: 2, companyName: 'BAD Ltd', securityName: 'BAD Ltd', sectorName: 'Hydropower', regulatoryBody: 'ERC', instrumentType: 'Equity', status: 'A' },
    ], '2026-12-17');
    assert.equal(eligCount, 2);

    // Multi-day snapshots + duplicate upsert test
    svc.upsertMarginTrades('2026-12-15', [
      { id: 1, businessDate: '2026-12-15', symbol: 'GOOD', securityName: 'GOOD Ltd', shareType: 'Ordinary', quantity: 10000, amountInvested: 5_200_000, avgMarginPrice: 520, raw: {} },
      { id: 2, businessDate: '2026-12-15', symbol: 'BAD', securityName: 'BAD Ltd', shareType: 'Ordinary', quantity: 10000, amountInvested: 3_600_000, avgMarginPrice: 360, raw: {} },
    ]);
    svc.upsertMarginTrades('2026-12-16', [
      { id: 3, businessDate: '2026-12-16', symbol: 'GOOD', securityName: 'GOOD Ltd', shareType: 'Ordinary', quantity: 11000, amountInvested: 5_940_000, avgMarginPrice: 540, raw: {} },
      { id: 4, businessDate: '2026-12-16', symbol: 'BAD', securityName: 'BAD Ltd', shareType: 'Ordinary', quantity: 3000, amountInvested: 1_020_000, avgMarginPrice: 340, raw: {} },
    ]);
    svc.upsertMarginTrades('2026-12-17', [
      { id: 5, businessDate: '2026-12-17', symbol: 'GOOD', securityName: 'GOOD Ltd', shareType: 'Ordinary', quantity: 12000, amountInvested: 6_600_000, avgMarginPrice: 550, raw: {} },
      { id: 6, businessDate: '2026-12-17', symbol: 'BAD', securityName: 'BAD Ltd', shareType: 'Ordinary', quantity: 20000, amountInvested: 6_000_000, avgMarginPrice: 300, raw: {} },
    ]);
    // Re-upsert same date should remain idempotent (not double rows)
    svc.upsertMarginTrades('2026-12-17', [
      { id: 5, businessDate: '2026-12-17', symbol: 'GOOD', securityName: 'GOOD Ltd', shareType: 'Ordinary', quantity: 12000, amountInvested: 6_600_000, avgMarginPrice: 550, raw: {} },
    ]);

    assert.equal(svc.getAvailableDates().length, 3);

    const report = svc.getSummaryReport();
    assert.equal(report.latestDate, '2026-12-17');
    assert.equal(report.previousDate, '2026-12-16');
    assert.equal(report.kpis.activeStocksCount, 2);
    assert.equal(report.kpis.eligibleStocksCount, 2);

    const good = report.stocks.find((s) => s.symbol === 'GOOD')!;
    const bad = report.stocks.find((s) => s.symbol === 'BAD')!;
    assert.ok(good && bad);

    assert.equal(good.streakDays, 3);
    assert.equal(good.regime, 'Accumulation Opportunity', `expected GOOD opp, got ${good.regime} (opp=${good.marginOpportunityScore}, risk=${good.marginRiskScore})`);
    assert.ok(good.marginOpportunityScore >= 70);
    assert.ok((good.estMarginPnl5dPct ?? 0) > 0);

    assert.equal(bad.regime, 'Margin-Call Risk', `expected BAD call risk, got ${bad.regime} (opp=${bad.marginOpportunityScore}, risk=${bad.marginRiskScore})`);
    assert.ok(bad.marginRiskScore >= 70);
    assert.ok((bad.estMarginPnl5dPct ?? 0) < 0);
    assert.ok((bad.marginTurnoverSharePct ?? 0) >= 40);

    // CSV formula neutralization
    assert.equal(escapeSafeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(escapeSafeCsvCell('+cmd'), "'+cmd");
    assert.equal(escapeSafeCsvCell('Normal, Co'), '"Normal, Co"');

    const csv = svc.buildCsvExport(report);
    assert.ok(csv.includes('GOOD'));
    assert.ok(csv.includes('Margin-Call Risk'));

    // Per-symbol history
    const goodHist = svc.getSymbolHistory('GOOD', 20);
    assert.equal(goodHist.length, 3);
    assert.equal(goodHist[0].businessDate, '2026-12-15');

    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
