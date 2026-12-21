import test from 'node:test';
import assert from 'node:assert/strict';
import type { MasterScreenerRow } from '../src/types/fundamental';
import {
  deriveEarningsYieldPct,
  evaluateTrapFlags,
  rankByInstitutionalLens,
} from '../src/utils/fundamentalSorters';

function makeRow(overrides: {
  symbol: string;
  ltp?: number;
  hasFundamentalData?: boolean;
  eps?: number | null;
  pe?: number | null;
  pb?: number | null;
  roePct?: number | null;
  nplPct?: number | null;
  carPct?: number | null;
  reserveToCapitalRatio?: number | null;
  debtToEquity?: number | null;
  qualityScore?: number;
  safetyScore?: number;
  growthScore?: number;
  marginOfSafetyPct?: number | null;
  earningsMomentumScore?: number;
  epsYoyPct?: number | null;
  masterScore?: number;
}): MasterScreenerRow {
  const ltp = overrides.ltp ?? 300;
  const eps = overrides.eps !== undefined ? overrides.eps : 20;
  const pe = overrides.pe !== undefined ? overrides.pe : eps && eps > 0 ? ltp / eps : 0;
  const ey = eps && eps > 0 && pe && pe > 0 ? Number((100 / pe).toFixed(2)) : null;

  return {
    symbol: overrides.symbol,
    companyName: `${overrides.symbol} Ltd`,
    sector: 'Commercial Banks',
    sectorGroup: 'Banking',
    ltp,
    changePct: 0.5,
    hasFundamentalData: overrides.hasFundamentalData ?? true,
    hasAnnualReport: false,
    annualPeriodLabel: null,
    masterScore: overrides.masterScore ?? 55,
    technical: {
      technicalScore: 55,
      trendState: 'Base / Accumulation',
      rsi14: 50,
      ema20: ltp,
      aboveEma20: true,
      vsD120Pct: 2,
      vsD180Pct: 3,
      goldenCross: false,
      vwapPct: 0.2,
      gap52hPct: -10,
      pos52wPct: 50,
      breakout20d: false,
      return5dPct: 1,
      return20dPct: 2,
      signals: [],
    },
    liquidity: {
      playerInterestScore: 60,
      latestTurnoverCr: 3,
      avgTurnover20Cr: 3,
      turnoverSpikeMult: 1.1,
      latestVolume: 100000,
      avgVolume20: 95000,
      volumeSpikeMult: 1.05,
      avgTicketNpr: 150000,
      playerTier: 'Active High Liquidity',
      upDownVolRatio: 1.1,
      accumulationFlag: false,
      turnoverRank: 10,
    },
    tenX: {
      tenXScore: 50,
      tier: 'Steady Compounder',
      marketCapCr: 1500,
      bull5yPrice: 500,
      bull5yMultiple: 1.6,
      bull5yCagrPct: 10,
      catalysts: [],
    },
    valuation: {
      compositeFairValue: 260,
      marginOfSafetyPct: overrides.marginOfSafetyPct ?? -10,
      pricingVerdict: 'Fairly Valued',
      inBuyZone: false,
      buyZonePrice: 220,
      pe,
      pb: overrides.pb !== undefined ? overrides.pb : 1.5,
      peg: null,
      earningsYieldPct: ey,
      fdSpreadPct: ey !== null ? Number((ey - 5.5).toFixed(2)) : null,
      valuationHealthScore: 58,
      healthBand: 'Balanced / Watch',
      safetyScore: overrides.safetyScore ?? 55,
      growthScore: overrides.growthScore ?? 45,
    },
    fundamentals: {
      overallScore: 55,
      qualityScore: overrides.qualityScore ?? 60,
      passedInvestorCount: 2,
      verdict: 'WATCHLIST',
      roePct: overrides.roePct !== undefined ? overrides.roePct : 12,
      netMarginPct: 15,
      reserveToCapitalRatio:
        overrides.reserveToCapitalRatio !== undefined ? overrides.reserveToCapitalRatio : 0.6,
      nplPct: overrides.nplPct !== undefined ? overrides.nplPct : 4.5,
      debtToEquity: overrides.debtToEquity !== undefined ? overrides.debtToEquity : 0.8,
      carPct: overrides.carPct !== undefined ? overrides.carPct : 12.5,
      creditRatingLabel: null,
      regulatoryStanding: 'Clean',
      lockInOverhangFlag: false,
    },
    earnings: {
      eps,
      bvps: 180,
      epsYoyPct: overrides.epsYoyPct ?? 8,
      epsCagr3yPct: null,
      revenueGrowthPct: null,
      netProfitYoyPct: null,
      epsVsQ4Avg3yPct: null,
      operatingProfitVsQ4Avg3yPct: null,
      netProfitVsQ4Avg3yPct: null,
      revenueVsQ4Avg3yPct: null,
      q4AvgEps3y: null,
      q4AvgOperatingProfitCr3y: null,
      q4AvgNetProfitCr3y: null,
      q4AvgRevenueCr3y: null,
      q4AvgYearsCount: 0,
      earningsMomentumScore: overrides.earningsMomentumScore ?? 55,
    },
    gems: {
      hiddenGemScore: null,
      convictionTier: null,
      archetypes: [],
      whyGem: [],
    },
    comingQuarterOutlook: {
      direction: 'Insufficient Data',
      score: 0,
      signalStrength: 30,
      confidence: 'Moderate',
      isCurrentFyQuarter: true,
      currentFy: '2083/84',
      currentQuarter: 'Q1',
      currentPeriodLabel: 'Q1 FY 2083/84',
      comingQuarter: 'Q2',
      comingFiscalYear: '2083/84',
      comingQuarterLabel: 'Q2 FY 2083/84',
      headline: 'Balanced',
      reasons: [],
      catalysts: [],
      risks: [],
      references: [],
    },
    regulatoryProfile: null,
    actionTags: [],
  };
}

test('Magic Formula disqualifies negative-EPS P/E=0 traps and ranks strong EY+ROE compounders first', () => {
  const pcbl = makeRow({
    symbol: 'PCBL',
    ltp: 273,
    eps: 22.67,
    pe: 12.04,
    pb: 1.51,
    roePct: 12.52,
    nplPct: 7.15,
    qualityScore: 62,
  });
  const ruru = makeRow({
    symbol: 'RURU',
    ltp: 615,
    eps: 19.49,
    pe: 31.55,
    pb: 4.6,
    roePct: 14.58,
    nplPct: null,
    qualityScore: 66,
  });
  const nimb = makeRow({
    symbol: 'NIMB',
    ltp: 217.7,
    eps: 13.85,
    pe: 15.72,
    pb: 1.08,
    roePct: 6.89,
    nplPct: 8.87,
    qualityScore: 48,
  });
  const bnhcLoss = makeRow({
    symbol: 'BNHC',
    ltp: 261.7,
    eps: -2.53,
    pe: 0,
    pb: 2.69,
    roePct: 0,
    qualityScore: 22,
  });
  const unsynced = makeRow({
    symbol: 'UNSYNC',
    hasFundamentalData: false,
    eps: null,
    pe: null,
    pb: null,
    roePct: null,
  });

  const { sortedRows, diagnosticsBySymbol } = rankByInstitutionalLens(
    [unsynced, bnhcLoss, nimb, ruru, pcbl],
    'magic_formula',
    5.5
  );

  assert.deepEqual(
    sortedRows.slice(0, 2).map((r) => r.symbol).sort(),
    ['PCBL', 'RURU']
  );
  assert.equal(sortedRows[2].symbol, 'NIMB');
  assert.equal(sortedRows[3].symbol, 'BNHC');
  assert.equal(sortedRows[4].symbol, 'UNSYNC');
  assert.equal(diagnosticsBySymbol['BNHC'].eligible, false);
  assert.equal(diagnosticsBySymbol['BNHC'].rank, null);
  assert.equal(diagnosticsBySymbol['UNSYNC'].eligible, false);
});

test('Justified P/B Arbitrage places higher ROE/PB capital efficiency (PCBL) ahead of lower headline P/B trap (NIMB)', () => {
  const pcbl = makeRow({
    symbol: 'PCBL',
    ltp: 273,
    eps: 22.67,
    pe: 12.04,
    pb: 1.51,
    roePct: 12.52,
    nplPct: 7.15,
  });
  const nimb = makeRow({
    symbol: 'NIMB',
    ltp: 217.7,
    eps: 13.85,
    pe: 15.72,
    pb: 1.08,
    roePct: 6.89,
    nplPct: 8.87,
  });

  const { sortedRows, diagnosticsBySymbol } = rankByInstitutionalLens(
    [nimb, pcbl],
    'justified_book',
    5.5
  );

  assert.equal(sortedRows[0].symbol, 'PCBL');
  assert.ok(
    (diagnosticsBySymbol['PCBL'].roePerPb ?? 0) >
      (diagnosticsBySymbol['NIMB'].roePerPb ?? 0)
  );
});

test('Trap & Hype Inverse Radar surfaces extreme P/E and negative EPS stocks cleanly at the top', () => {
  const pcbl = makeRow({
    symbol: 'PCBL',
    ltp: 273,
    eps: 22.67,
    pe: 12.04,
    pb: 1.51,
    roePct: 12.52,
    nplPct: 7.15,
    marginOfSafetyPct: -17.3,
  });
  const ghl = makeRow({
    symbol: 'GHL',
    ltp: 306,
    eps: 0.07,
    pe: 4371.43,
    pb: 3.22,
    roePct: 0.07,
    reserveToCapitalRatio: -0.05,
    marginOfSafetyPct: -3377.3,
  });
  const bnhc = makeRow({
    symbol: 'BNHC',
    ltp: 261.7,
    eps: -2.53,
    pe: 0,
    pb: 2.69,
    roePct: 0,
    reserveToCapitalRatio: -0.03,
    marginOfSafetyPct: -200,
  });

  assert.equal(deriveEarningsYieldPct(pcbl), 8.31);
  assert.equal(evaluateTrapFlags(ghl, 5.5).trapSeverity, 'Severe Trap');

  const { sortedRows } = rankByInstitutionalLens(
    [pcbl, ghl, bnhc],
    'fundamental_traps',
    5.5
  );

  assert.ok(sortedRows[0].symbol === 'GHL' || sortedRows[0].symbol === 'BNHC');
  assert.equal(sortedRows[sortedRows.length - 1].symbol, 'PCBL');
});

test('computeMasterScreener exposes dividends (DPS, bonus%, cash%, yield) and balance-sheet reserves & capital metrics', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { MarketStore } = await import('../server/marketStore');
  const { FundamentalVault, normalizeShareSansarSnapshot } = await import(
    '../server/fundamental/fundamentalVault'
  );
  const { RegulatoryKnowledgeBase } = await import(
    '../server/fundamental/regulatoryKnowledgeBase'
  );
  const { computeMasterScreener } = await import('../server/fundamental/masterScreenerEngine');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-master-div-res-'));
  try {
    fs.writeFileSync(
      path.join(tmpDir, '2026-11-27.csv'),
      'symbol,name,open,high,low,close,prev_close,diff,diff_pct,volume,turnover,ltp,w52_high,w52_low\nSHIVM,Shivam Cements Ltd.,500,515,495,500,500,0,0,40000,20000000,500,650,450\n',
      'utf8'
    );

    const store = new MarketStore(tmpDir);
    const vault = new FundamentalVault(tmpDir);
    vault.initIfNeeded();
    const kb = new RegulatoryKnowledgeBase(tmpDir);
    kb.initIfNeeded();

    for (const rec of normalizeShareSansarSnapshot({
      symbol: 'SHIVM',
      companyName: 'Shivam Cements Ltd.',
      sector: 'Manufacturing and Processing',
      companyId: '99',
      scrapedAt: '2026-11-27T06:00:00.000Z',
      sourceUrl: 'https://www.sharesansar.com/company/shivm',
      periods: ['Annual 2082/2083'],
      tabs: [
        {
          key: 'profit_loss',
          title: 'Profit and Loss',
          headers: ["Particulars (Rs. in '000)", 'Annual 2082/2083'],
          rows: [
            { section: 'Income', isSectionHeader: false, particulars: 'Revenue', values: ['9000000'], numericValues: [9_000_000] },
            { section: 'Profit', isSectionHeader: false, particulars: 'Net Profit', values: ['1200000'], numericValues: [1_200_000] },
          ],
        },
        {
          key: 'balance_sheet',
          title: 'Balance Sheet',
          headers: ["Particulars (Rs. in '000)", 'Annual 2082/2083'],
          rows: [
            { section: 'Equity', isSectionHeader: false, particulars: 'Paid Up Capital', values: ['5000000'], numericValues: [5_000_000] },
            { section: 'Equity', isSectionHeader: false, particulars: 'Reserves', values: ['2500000'], numericValues: [2_500_000] },
            { section: 'Equity', isSectionHeader: false, particulars: 'Retained Earnings', values: ['1500000'], numericValues: [1_500_000] },
          ],
        },
        {
          key: 'key_metrics',
          title: 'Key Metrics',
          headers: ['Particulars', 'Annual 2082/2083'],
          rows: [
            { section: 'Ratios', isSectionHeader: false, particulars: 'Basic Earnings Per Share', values: ['24'], numericValues: [24] },
            { section: 'Ratios', isSectionHeader: false, particulars: 'Net Worth Per Share', values: ['180'], numericValues: [180] },
            { section: 'Ratios', isSectionHeader: false, particulars: 'Return on Equity', values: ['13.3'], numericValues: [13.3] },
          ],
        },
      ],
    })) {
      vault.upsertStatementRecord(rec);
    }

    kb.upsertCorporateAction({
      id: 'ca_shivm_2082',
      symbol: 'SHIVM',
      companyName: 'Shivam Cements Ltd.',
      fiscalYear: '2082/83',
      actionType: 'Dividend',
      bonusPct: 12.5,
      cashPct: 2.5,
      rightRatioPct: null,
      bookClosureDate: '2026-11-10',
      exDate: '2026-11-10',
      agmDate: '2026-11-25',
      status: 'Approved',
      headline: '12.5% Bonus + 2.5% Cash Dividend',
      sourceLabel: 'NEPSE Corporate Portal',
      sourceUrl: null,
      retrievedAt: '2026-11-15T00:00:00Z',
      method: 'Portal Feed',
    });

    const master = computeMasterScreener(store, vault, kb, { equityOnly: true });
    const row = master.rows.find((r) => r.symbol === 'SHIVM')!;
    assert.ok(row);
    assert.equal(row.fundamentals.shareCapitalCr, 500);
    assert.equal(row.fundamentals.reservesCr, 250);
    assert.equal(row.fundamentals.retainedEarningsCr, 150);
    assert.equal(row.fundamentals.totalReservesCr, 400);
    assert.equal(row.fundamentals.reservesPerShare, 80);
    assert.equal(row.dividends?.latestBonusPct, 12.5);
    assert.equal(row.dividends?.latestCashPct, 2.5);
    assert.equal(row.dividends?.latestDpsRs, 15);
    assert.equal(row.dividends?.dividendYieldPct, 3);
    assert.equal(row.dividends?.payoutRatioPct, 62.5);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

