import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteDatabase } from '../server/db/sqliteAdapter';
import { runMigrations } from '../server/db/migrations/index';
import { ProPlatformService, escapeCsvCell } from '../server/pro/proPlatformService';
import type { MasterScreenerResponse } from '../src/types/fundamental';
import type { EarlyFinderReport } from '../server/ai/earlyFinderEngine';
import type { MarketStore } from '../server/marketStore';

function buildFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-pro-test-'));
  const db = new SqliteDatabase(dir);
  runMigrations(db);

  const screener = {
    marketDate: '2026-12-18',
    benchmarkFdRatePct: 6,
    annualWeightPct: 70,
    equityOnly: true,
    rows: [
      {
        symbol: 'TPC',
        companyName: 'Terhathum Power Company',
        sector: 'Hydropower',
        ltp: 440,
        hasFundamentalData: true,
        valuation: { pe: 12.0, pb: 1.8, marginOfSafetyPct: 22, inBuyZone: true },
        fundamentals: { roePct: 15, lockInOverhangFlag: false },
        earnings: { eps: 36.6 },
        mutualFund: { confluenceLabel: 'MF + Broker Align', totalValueCr: 18 },
      },
      {
        symbol: 'RISK1',
        companyName: 'Risky Co',
        sector: 'Hydropower',
        ltp: 200,
        hasFundamentalData: true,
        valuation: { pe: 45, pb: 4.1, marginOfSafetyPct: -30, inBuyZone: false },
        fundamentals: { roePct: 3, lockInOverhangFlag: true },
        earnings: { eps: 4.4 },
        mutualFund: { confluenceLabel: 'Divergence (Broker Selling)', totalValueCr: 12 },
      },
    ],
  } as unknown as MasterScreenerResponse;

  const earlyReport: EarlyFinderReport = {
    generatedAt: '2026-12-18T10:00:00Z',
    marketDate: '2026-12-18',
    benchmarkFdRatePct: 6,
    totalEvaluated: 2,
    sectorMedians: [
      {
        sector: 'Hydropower',
        sampleSize: 2,
        medianPe: 28.5,
        medianPb: 2.95,
        medianRoePct: 9,
        medianEps: 20.5,
        medianDividendYieldPct: 1.5,
      },
    ],
    candidates: [
      {
        symbol: 'TPC',
        companyName: 'Terhathum Power Company',
        sector: 'Hydropower',
        ltp: 440,
        changePct: 1.1,
        return20dPct: 4.0,
        pos52wPct: 45,
        earlyFindingScore: 71,
        archetype: 'Stealth Accumulation',
        pillars: {
          stealthAccumulation: 80,
          sectorRelativeValue: 75,
          earningsReserveCatalyst: 65,
          institutionalAndHygiene: 60,
        },
        sectorRelative: {
          pe: 12,
          sectorMedianPe: 28.5,
          peDiscountVsSectorPct: 57.9,
          pb: 1.8,
          sectorMedianPb: 2.95,
          pbDiscountVsSectorPct: 39.0,
          roePct: 15,
          sectorMedianRoePct: 9,
          roeSpreadVsSectorPp: 6,
        },
        dataAudit: {
          confidenceScore: 85,
          hasAnnualReport: true,
          warnings: [],
          cashYieldPct: 1.2,
          bonusPct: 5,
          reserveToCapitalRatio: 0.6,
          accumulatedLossFlag: false,
        },
        brokerFlow: {
          avgNas: 34.5,
          avgDrs: 18,
          totalTop5NetFlowCr: 2.4,
          brokerVwap: 432,
          selfMatchPct: 1.5,
        },
        mutualFund: null,
        reasons: ['Strong broker accumulation (NAS 34.5)'],
      },
    ],
  };

  const barsBySym: Record<string, Array<{ date: string; close: number }>> = {
    TPC: [
      { date: '2026-12-01', close: 400 },
      { date: '2026-12-05', close: 410 },
      { date: '2026-12-10', close: 420 },
      { date: '2026-12-15', close: 430 },
      { date: '2026-12-18', close: 440 },
    ],
  };

  const store = {
    getSymbolHistory: (sym: string) => barsBySym[sym.toUpperCase()] ?? [],
  } as unknown as MarketStore;

  const service = new ProPlatformService({
    db,
    store,
    getMasterScreener: () => screener,
    getEarlyFinderReport: () => earlyReport,
    getLiveNepseIndex: () => 2750,
  });

  return { db, service };
}

test('ProPlatformService logs signal calls, computes return and NEPSE alpha, and scores AVOID inversely', () => {
  const { service } = buildFixture();

  service.recordSignalCall({
    symbol: 'TPC',
    source: 'ai_trader',
    verdict: 'BUY',
    conviction: 78,
    entryPrice: 400,
    entryDate: '2026-12-01',
    nepseEntry: 2619.05, // ~+5% index gain to 2750
  });
  service.recordSignalCall({
    symbol: 'TPC',
    source: 'value_investor',
    verdict: 'AVOID',
    conviction: 60,
    entryPrice: 400,
    entryDate: '2026-12-01',
    nepseEntry: 2619.05,
  });

  const report = service.getTrackRecordReport();
  assert.equal(report.summary.totalCalls, 2);
  assert.equal(report.summary.scoredCalls, 2);
  assert.equal(report.summary.winRatePct, 50);

  const buyCall = report.calls.find((c) => c.verdict === 'BUY');
  const avoidCall = report.calls.find((c) => c.verdict === 'AVOID');
  assert.ok(buyCall && avoidCall);
  assert.equal(buyCall.returnPct, 10);
  assert.equal(buyCall.outcome, 'Win');
  assert.ok(buyCall.alphaPct !== null && buyCall.alphaPct > 4 && buyCall.alphaPct < 6);
  assert.equal(avoidCall.outcome, 'Loss');

  const topLog = service.logEarlyFinderTopPicks(5);
  assert.equal(topLog.logged, 1);
  // second call on same day deduplicates cleanly
  assert.equal(service.logEarlyFinderTopPicks(5).logged, 0);
});

test('ProPlatformService evaluates alert rules, deduplicates daily events, and marks read', () => {
  const { service } = buildFixture();

  const r1 = service.createAlert({ symbol: 'TPC', ruleType: 'nas_above', threshold: 25 });
  const r2 = service.createAlert({ symbol: 'TPC', ruleType: 'buy_zone' });
  const r3 = service.createAlert({ symbol: 'RISK1', ruleType: 'mf_divergence' });
  const r4 = service.createAlert({ symbol: 'RISK1', ruleType: 'lockin_overhang' });

  const first = service.evaluateAlerts();
  assert.equal(first.evaluatedRules, 4);
  assert.equal(first.newEvents, 4);

  const second = service.evaluateAlerts();
  assert.equal(second.newEvents, 0);

  const inbox = service.listAlertEvents();
  assert.equal(inbox.unreadCount, 4);
  assert.ok(service.markAlertEventRead(inbox.events[0].id));
  assert.equal(service.listAlertEvents().unreadCount, 3);
  assert.equal(service.markAllAlertEventsRead(), 3);
  assert.equal(service.listAlertEvents().unreadCount, 0);

  assert.ok(service.toggleAlert(r1.id, false));
  assert.equal(service.listAlerts().find((a) => a.id === r1.id)?.enabled, false);
  assert.ok(service.deleteAlert(r2.id));
  assert.ok(service.deleteAlert(r3.id));
  assert.ok(service.deleteAlert(r4.id));
});

test('ProPlatformService captures daily valuation snapshots, manages presets, and escapes CSV safely', () => {
  const { service } = buildFixture();

  const snap = service.captureDailyValuationSnapshot();
  assert.equal(snap.snapshotDate, '2026-12-18');
  assert.equal(snap.savedCount, 2);

  const hist = service.getSymbolValuationHistory('TPC');
  assert.equal(hist.length, 1);
  assert.equal(hist[0].pe, 12);
  assert.equal(hist[0].sectorMedianPe, 28.5);
  assert.equal(hist[0].nas, 34.5);

  const preset = service.createPreset({
    name: 'Stealth Hydro',
    scope: 'early_finder',
    filters: { archetype: 'Stealth Accumulation', minConfidence: 70 },
  });
  assert.equal(service.listPresets('early_finder').length, 1);
  assert.ok(service.deletePreset(preset.id));
  assert.equal(service.listPresets('early_finder').length, 0);

  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  const csv = service.buildEarlyFinderCsv();
  assert.ok(csv.includes('Symbol,Company,Sector,Archetype'));
  assert.ok(csv.includes('TPC,Terhathum Power Company,Hydropower,Stealth Accumulation'));
});
