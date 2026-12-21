import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLongTrendCsv,
  buildLongTrendReportFromBars,
  type SymbolBarLite,
} from '../server/tradeDesk/longTrendEngine';

function makeSeries(
  startDate: string,
  count: number,
  fn: (i: number) => { close: number; high?: number; low?: number; vol: number }
): SymbolBarLite[] {
  const base = new Date(`${startDate}T00:00:00Z`).getTime();
  const out: SymbolBarLite[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(base + i * 86_400_000).toISOString().slice(0, 10);
    const pt = fn(i);
    const high = pt.high ?? pt.close * 1.012;
    const low = pt.low ?? pt.close * 0.99;
    out.push({
      date: d,
      open: pt.close * 0.998,
      high,
      low,
      close: pt.close,
      volume: pt.vol,
      turnover: pt.close * pt.vol,
    });
  }
  return out;
}

test('buildLongTrendReportFromBars identifies Stage 2 leaders, ranks RS accurately, and flags Stage 4 & Stage 2D', () => {
  const barsBySymbol = new Map<string, SymbolBarLite[]>();

  // Steady institutional uptrend leader (110 bars -> adaptive SMA90)
  barsBySymbol.set(
    'LEAD',
    makeSeries('2026-08-01', 110, (i) => ({
      close: 300 + i * 1.6,
      vol: i >= 90 ? 60_000 : 35_000,
    }))
  );

  // Extended parabolic spike in last 10 sessions -> Stage 2D
  barsBySymbol.set(
    'EXTD',
    makeSeries('2026-08-01', 110, (i) => ({
      close: i < 95 ? 300 + i * 0.8 : 376 + (i - 95) * 14,
      vol: 80_000,
    }))
  );

  // Fresh breakout above flat 20D consolidation pivot
  barsBySymbol.set(
    'BRKT',
    makeSeries('2026-08-01', 110, (i) => {
      if (i < 85) return { close: 200 + i * 0.8, vol: 40_000 };
      if (i < 109) return { close: 268 + (i % 3 === 0 ? 1 : -0.5), vol: 25_000 };
      return { close: 277, high: 278, low: 269, vol: 95_000 };
    })
  );

  // Persistent downtrend
  barsBySymbol.set(
    'DOWN',
    makeSeries('2026-08-01', 110, (i) => ({
      close: Math.max(80, 500 - i * 2.1),
      vol: 30_000,
    }))
  );

  // Neutral chop
  barsBySymbol.set(
    'CHOP',
    makeSeries('2026-08-01', 110, (i) => ({
      close: 250 + Math.sin(i / 4) * 5,
      vol: 25_000,
    }))
  );

  const report = buildLongTrendReportFromBars({
    barsBySymbol,
    marketDate: '2026-11-18',
    totalSessionsAvailable: 110,
  });

  assert.equal(report.longMaWindowUsed, 90);
  assert.equal(report.longMaLabel, 'SMA90');
  assert.equal(report.candidates.length, 5);

  const lead = report.candidates.find((c) => c.symbol === 'LEAD')!;
  const down = report.candidates.find((c) => c.symbol === 'DOWN')!;
  const extd = report.candidates.find((c) => c.symbol === 'EXTD')!;
  const brkt = report.candidates.find((c) => c.symbol === 'BRKT')!;

  assert.ok(lead.stage.startsWith('Stage 2'), `expected Stage 2 for LEAD, got ${lead.stage}`);
  assert.ok(lead.rsRank >= 70, `expected high RS rank for LEAD, got ${lead.rsRank}`);
  assert.equal(lead.mas.alignedCount, 4);
  assert.ok(lead.tradePlan.chandelierStop > 0 && lead.tradePlan.chandelierStop < lead.ltp);
  assert.ok(lead.sparkline.length === 60);

  assert.equal(down.stage, 'Stage 4: Downtrend');
  assert.ok(down.trendScore < lead.trendScore);

  assert.equal(extd.stage, 'Stage 2D: Extended (Wait)');
  assert.equal(extd.flags.extended, true);
  assert.equal(extd.tradePlan.actionHint, 'Do Not Chase');

  assert.ok(
    brkt.stage === 'Stage 2A: Early Breakout' || brkt.stage === 'Stage 2B: Trend Leader',
    `expected breakout/leader for BRKT, got ${brkt.stage}`
  );

  const csv = buildLongTrendCsv(report);
  assert.ok(csv.includes('Symbol,Company,Sector,Stage,BullRunArchetype,BullRunScore,TrendScore'));
  assert.ok(
    csv.includes(
      'BigMoveTier,BigMoveScore,ProjUpside_%,ADR14_%,RR_to_20Pct,EstDays20Pct,Target20Pct,Target30Pct,Target40Pct,MeasuredTarget,BlueSky'
    )
  );
  assert.ok(csv.includes('LEAD'));
});

test('bullRun detects Momentum Ignition, Pocket Pivot, Coiling Squeeze, and strictly causal margin overlay', () => {
  const barsBySymbol = new Map<string, SymbolBarLite[]>();

  // Momentum Ignition reversal with high closing location & volume spike
  barsBySymbol.set(
    'IGNI',
    makeSeries('2026-08-01', 60, (i) => {
      if (i < 59) return { close: 1000 - (i % 5) * 3, vol: 20_000 };
      return { close: 1085, high: 1088, low: 1002, vol: 95_000 };
    })
  );

  // Tight coiling squeeze above SMA50
  barsBySymbol.set(
    'COIL',
    makeSeries('2026-08-01', 60, (i) => {
      if (i < 42) return { close: 400 + i * 2.5, vol: 40_000 };
      return { close: 505 + (i % 2 === 0 ? 1 : -1), high: 509, low: 502, vol: 12_000 };
    })
  );

  const marginMetricsBySymbol = new Map([
    [
      'IGNI',
      {
        regime: 'Accumulation Opportunity',
        opportunityScore: 78,
        riskScore: 30,
        isEligible: true,
        isActiveLatest: true,
        avgMarginPrice20d: 1010,
        estMarginCallPrice: 820,
        estMarginPnl5dPct: 4.5,
        leverageSurgeRatio: 1.4,
        marginTurnoverSharePct: 12,
        streakDays: 3,
        businessDate: '2026-09-29',
      },
    ],
    [
      'COIL',
      {
        regime: 'Margin-Call Risk',
        opportunityScore: 22,
        riskScore: 84,
        isEligible: true,
        isActiveLatest: true,
        avgMarginPrice20d: 560,
        estMarginCallPrice: 500,
        estMarginPnl5dPct: -11,
        leverageSurgeRatio: 2.3,
        marginTurnoverSharePct: 22,
        streakDays: 0,
        // Future date relative to marketDate -> must be ignored causally!
        businessDate: '2026-10-05',
      },
    ],
  ]);

  const report = buildLongTrendReportFromBars({
    barsBySymbol,
    marginMetricsBySymbol,
    marketDate: '2026-09-29',
    totalSessionsAvailable: 60,
  });

  const igni = report.candidates.find((c) => c.symbol === 'IGNI')!;
  const coil = report.candidates.find((c) => c.symbol === 'COIL')!;

  assert.equal(igni.bullRun.archetype, 'Momentum Ignition');
  assert.equal(igni.bullRun.pocketPivot, true);
  assert.ok(igni.bullRun.closeLocationPct >= 90);
  assert.equal(igni.bullRun.marginOverlay.available, true);
  assert.equal(igni.bullRun.marginOverlay.scoreDelta, 3);
  assert.ok(igni.bullRun.pyramidPlan.addOn1Breakout > igni.bullRun.pyramidPlan.starterEntry);

  assert.equal(coil.bullRun.archetype, 'Coiling Squeeze');
  // Future margin snapshot must NOT leak into causal evaluation
  assert.equal(coil.bullRun.marginOverlay.available, false);
  assert.equal(coil.bullRun.marginOverlay.scoreDelta, 0);
});

test('swingOpportunity computes 20–40%+ ride ladder, ADR velocity, R:R to +20%, and bigMoveCounts', () => {
  const barsBySymbol = new Map<string, SymbolBarLite[]>();

  // Blue-sky coil breaking out from a deep base -> high projected upside & ADR velocity
  barsBySymbol.set(
    'BLUE',
    makeSeries('2026-07-01', 120, (i) => {
      if (i < 55) return { close: 260 + i * 2.2, high: (260 + i * 2.2) * 1.022, low: (260 + i * 2.2) * 0.98, vol: 45_000 };
      if (i < 118) {
        const base = 365 + Math.sin(i / 4) * 6;
        return { close: base, high: base * 1.021, low: base * 0.982, vol: 22_000 };
      }
      return { close: 392, high: 396, low: 376, vol: 120_000 };
    })
  );

  // Tight flat sideways stock near its prior high with low ADR -> should have low upside or small move
  barsBySymbol.set(
    'FLAT',
    makeSeries('2026-07-01', 120, (i) => {
      const c = 300 + (i % 3 === 0 ? 1.2 : -0.6);
      return { close: c, high: c * 1.005, low: c * 0.995, vol: 18_000 };
    })
  );

  // Extended parabolic mover -> must be flagged Extended / Avoid
  barsBySymbol.set(
    'PARA',
    makeSeries('2026-07-01', 120, (i) => {
      const c = i < 105 ? 250 + i * 0.7 : 324 + (i - 105) * 12;
      return { close: c, high: c * 1.02, low: c * 0.985, vol: 90_000 };
    })
  );

  const report = buildLongTrendReportFromBars({
    barsBySymbol,
    marketDate: '2026-10-28',
    totalSessionsAvailable: 120,
  });

  const blue = report.candidates.find((c) => c.symbol === 'BLUE')!;
  const para = report.candidates.find((c) => c.symbol === 'PARA')!;

  assert.equal(blue.swingOpportunity.isBlueSky, true);
  assert.ok(blue.swingOpportunity.projectedUpsidePct >= 20, `expected >=20% upside, got ${blue.swingOpportunity.projectedUpsidePct}`);
  assert.ok(blue.swingOpportunity.adr14Pct > 2.0, `expected ADR14 > 2%, got ${blue.swingOpportunity.adr14Pct}`);
  assert.ok(blue.swingOpportunity.rrTo20Pct > 1.5, `expected good R:R to +20%, got ${blue.swingOpportunity.rrTo20Pct}`);
  assert.ok(blue.swingOpportunity.estSessionsTo20Pct > 0);
  assert.ok(blue.swingOpportunity.target20PctPrice > blue.ltp);
  assert.ok(blue.swingOpportunity.target30PctPrice > blue.swingOpportunity.target20PctPrice);
  assert.ok(blue.swingOpportunity.target40PctPrice > blue.swingOpportunity.target30PctPrice);
  assert.ok(blue.swingOpportunity.breakevenTriggerPrice > blue.ltp && blue.swingOpportunity.breakevenTriggerPrice < blue.swingOpportunity.target20PctPrice);
  assert.ok(blue.swingOpportunity.holdRule.includes('+10%'));
  assert.ok(blue.swingOpportunity.holdRule.includes('+20%'));

  // Extended mover must never be recommended as a fresh 20%+ setup
  assert.equal(para.swingOpportunity.tier, 'Extended / Avoid');

  // bigMoveCounts sums exactly to total candidates
  const totalCounted = Object.values(report.bigMoveCounts).reduce((sum, v) => sum + v, 0);
  assert.equal(totalCounted, report.candidates.length);
  assert.ok(report.bigMoveCounts['Extended / Avoid'] >= 1);
});

test('Stage 4 falling knife with stale 120D high never enters Prime or outranks Stage 2 leader', () => {
  const barsBySymbol = new Map<string, SymbolBarLite[]>();

  // Strong Stage 2 blue-sky breakout leader
  barsBySymbol.set(
    'LEAD',
    makeSeries('2026-07-01', 120, (i) => {
      if (i < 60) return { close: 300 + i * 1.8, high: (300 + i * 1.8) * 1.022, low: (300 + i * 1.8) * 0.98, vol: 50_000 };
      if (i < 118) {
        const b = 408 + Math.sin(i / 4) * 5;
        return { close: b, high: b * 1.018, low: b * 0.985, vol: 26_000 };
      }
      return { close: 426, high: 430, low: 410, vol: 120_000 };
    })
  );

  // Crashed Stage 4 stock with a stale 120D high (800) and a single pocket-pivot dead-cat bounce
  barsBySymbol.set(
    'KNIF',
    makeSeries('2026-07-01', 120, (i) => {
      if (i < 10) return { close: 800, high: 810, low: 790, vol: 40_000 };
      if (i < 119) {
        const c = Math.max(380, 790 - (i - 10) * 3.7);
        return { close: c, high: c * 1.02, low: c * 0.98, vol: 20_000 };
      }
      return { close: 410, high: 412, low: 382, vol: 95_000 };
    })
  );

  // Filler peers so percentile RS ranks separate cleanly
  for (let p = 0; p < 6; p++) {
    barsBySymbol.set(
      `MID${String.fromCharCode(65 + p)}`,
      makeSeries('2026-07-01', 120, (i) => ({ close: 250 + i * (0.2 + p * 0.12), vol: 30_000 }))
    );
  }

  const report = buildLongTrendReportFromBars({
    barsBySymbol,
    marketDate: '2026-10-28',
    totalSessionsAvailable: 120,
  });

  const ldr = report.candidates.find((c) => c.symbol === 'LEAD')!;
  const knif = report.candidates.find((c) => c.symbol === 'KNIF')!;

  assert.equal(knif.stage, 'Stage 4: Downtrend');
  assert.equal(knif.swingOpportunity.tier, 'Extended / Avoid');
  assert.ok(
    knif.swingOpportunity.projectedUpsidePct <= 42,
    `expected capped realistic target on Stage 4 knife, got +${knif.swingOpportunity.projectedUpsidePct}%`
  );
  assert.ok(
    ldr.swingOpportunity.bigMoveScore > knif.swingOpportunity.bigMoveScore,
    `expected Stage 2 leader (${ldr.swingOpportunity.bigMoveScore}) to outrank Stage 4 knife (${knif.swingOpportunity.bigMoveScore})`
  );
  assert.equal(knif.swingOpportunity.isBlueSky, false);
});


