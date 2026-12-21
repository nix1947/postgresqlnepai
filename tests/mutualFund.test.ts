import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getAppDb } from '../server/db/bootstrap.ts';
import {
  MutualFundService,
  parseNepaliFundMonth,
  parseNepseAlphaMutualFundIndexHtml,
  parseNepseAlphaSchemeHoldingsHtml,
} from '../server/fundamental/mutualFundService.ts';
import { MarketStore } from '../server/marketStore.ts';

test('parseNepaliFundMonth handles BS month names, FY pairs, and canonical YYYY-MM keys', () => {
  const kartik = parseNepaliFundMonth('Kartik 82-83');
  assert.equal(kartik.monthKey, '2082-07');
  assert.equal(kartik.bsYear, 2082);
  assert.equal(kartik.bsMonth, 7);
  assert.equal(kartik.fiscalYear, '2082/83');
  assert.equal(kartik.monthLabel, 'Kartik 2082/83');

  const mangsir = parseNepaliFundMonth('Mangsir 2082/83');
  assert.equal(mangsir.monthKey, '2082-08');
  assert.equal(mangsir.bsOrdinal - kartik.bsOrdinal, 1);

  const falgun = parseNepaliFundMonth('Falgun 82-83');
  assert.equal(falgun.monthKey, '2082-11');
  assert.equal(falgun.bsYear, 2082);
  assert.equal(falgun.fiscalYear, '2082/83');

  const baisakh = parseNepaliFundMonth('Baishakh 2082/83');
  assert.equal(baisakh.monthKey, '2083-01');
  assert.equal(baisakh.bsYear, 2083);

  const canon = parseNepaliFundMonth('2081-04');
  assert.equal(canon.monthKey, '2081-04');
  assert.equal(canon.monthLabel, 'Shrawan 2081/82');
});

test('parseNepseAlphaMutualFundIndexHtml extracts Inertia navs_trends and pe_ratios', () => {
  const payload = {
    props: {
      navs_trends: [
        {
          symbol: 'NIBLSF',
          name: "NIBL Sahabhagita's Fund",
          type: 'Open Ended',
          total_paid_up: 350000000,
          expense_ratio: 1.45,
          monthly_nav: 11.24,
          weekly_nav: 11.31,
          latest_todayprice: { today_price: 10.9 },
          asset_stock_market: 68.5,
          asset_cash: 14.2,
          asset_fixed_income: 17.3,
          asset_stock_market_amt: 240000000,
          monthly_nav_date: '2025-11-15',
        },
        {
          symbol: 'SEF',
          name: 'Siddhartha Equity Fund',
          type: 'Closed Ended',
          total_paid_up: 1500000000,
          monthly_nav: 12.1,
          weekly_nav: 12.05,
          latest_todayprice: { today_price: 10.5 },
        },
      ],
      pe_ratios: {
        NIBLSF: 18.4,
        SEF: 14.2,
      },
    },
  };
  const encoded = JSON.stringify(payload).replace(/"/g, '&quot;');
  const html = `<div id="app" data-page="${encoded}"></div>`;

  const parsed = parseNepseAlphaMutualFundIndexHtml(html);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].schemeSymbol, 'NIBLSF');
  assert.equal(parsed[0].peRatio, 18.4);
  assert.equal(parsed[0].monthlyNav, 11.24);
  assert.equal(parsed[0].marketPrice, 10.9);
  assert.equal(parsed[1].schemeSymbol, 'SEF');
  assert.equal(parsed[1].peRatio, 14.2);
});

test('parseNepseAlphaSchemeHoldingsHtml extracts stock tickers, titles, shares, and months', () => {
  const html = `
    <table id="stockHoldings">
      <thead><tr><th>Stock</th><th>Quantity</th><th>Month</th></tr></thead>
      <tbody>
        <tr>
          <td title="Nabil Bank Limited">NABIL</td>
          <td>125,400</td>
          <td>Kartik 82-83</td>
        </tr>
        <tr>
          <td title="Nepal Reinsurance Company Limited">NRIC</td>
          <td>80,000</td>
          <td>Kartik 82-83</td>
        </tr>
      </tbody>
    </table>
  `;

  const rows = parseNepseAlphaSchemeHoldingsHtml(html);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].stockSymbol, 'NABIL');
  assert.equal(rows[0].stockName, 'Nabil Bank Limited');
  assert.equal(rows[0].shares, 125400);
  assert.equal(rows[0].parsedMonth.monthKey, '2082-07');
  assert.equal(rows[1].stockSymbol, 'NRIC');
  assert.equal(rows[1].shares, 80000);
});

test('MutualFundService persists monthly holdings permanently and computes 1M, 2M, Year-wise & Top Holding indicators', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nepse-mf-test-'));
  try {
    const db = getAppDb(tmpDir);
    const store = new MarketStore(path.join(tmpDir, 'csv'));
    const svc = new MutualFundService(db, store, tmpDir);

    const res = svc.importMonthlyHoldings({
      rows: [
        // Prior FY baseline (Shrawan 81-82 = 2081-04)
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Shrawan 81-82', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 10000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Shrawan 81-82', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 12000 },

        // 2M ago (Ashwin 82-83 = 2082-06)
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Ashwin 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 15000 },
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Ashwin 82-83', stockSymbol: 'NICA', stockName: 'NIC Asia Bank', shares: 9000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Ashwin 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 15000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Ashwin 82-83', stockSymbol: 'NICA', stockName: 'NIC Asia Bank', shares: 11000 },

        // 1M ago (Kartik 82-83 = 2082-07)
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Kartik 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 22000 },
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Kartik 82-83', stockSymbol: 'NICA', stockName: 'NIC Asia Bank', shares: 4000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Kartik 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 20000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Kartik 82-83', stockSymbol: 'NICA', stockName: 'NIC Asia Bank', shares: 7000 },
        { schemeSymbol: 'NBF2', schemeName: 'Nabil Balanced Fund-2', monthLabel: 'Kartik 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 10000 },

        // Latest month (Mangsir 82-83 = 2082-08)
        // NABIL: held by all 3 funds & net bought across both compared funds (+13,000 shares in 1M)
        // SHIVM: New Entry in NIBLSF & SEF (+6,000 total)
        // NICA: reduced & full exit in NIBLSF -> Top #1 Sold
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Mangsir 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 30000 },
        { schemeSymbol: 'NIBLSF', schemeName: 'NIBL Sahabhagita Fund', monthLabel: 'Mangsir 82-83', stockSymbol: 'SHIVM', stockName: 'Shivam Cements', shares: 4000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Mangsir 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 25000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Mangsir 82-83', stockSymbol: 'SHIVM', stockName: 'Shivam Cements', shares: 2000 },
        { schemeSymbol: 'SEF', schemeName: 'Siddhartha Equity Fund', monthLabel: 'Mangsir 82-83', stockSymbol: 'NICA', stockName: 'NIC Asia Bank', shares: 3000 },
        { schemeSymbol: 'NBF2', schemeName: 'Nabil Balanced Fund-2', monthLabel: 'Mangsir 82-83', stockSymbol: 'NABIL', stockName: 'Nabil Bank', shares: 10000 },
      ],
    });

    assert.equal(res.inserted, 17);
    assert.equal(res.schemesTouched, 3);

    // 1-Month analytics (Mangsir vs Kartik) for specific scheme NIBLSF
    const a1m = svc.buildMutualFundAnalytics({ horizonMonths: 1, schemeSymbol: 'NIBLSF' });
    assert.equal(a1m.targetMonthKey, '2082-08');
    assert.equal(a1m.compareBaseMonthKey, '2082-07');
    assert.equal(a1m.hasHistoricalComparison, true);
    assert.equal(a1m.summary.top1Holding?.stockSymbol, 'NABIL');
    assert.equal(a1m.summary.top1Bought?.stockSymbol, 'NABIL'); // +13,000 shares (30k-22k + 25k-20k)
    assert.equal(a1m.summary.top1Sold?.stockSymbol, 'NICA'); // -8,000 shares (0-4k + 3k-7k)

    assert.ok(a1m.selectedScheme);
    assert.equal(a1m.selectedScheme.scheme.schemeSymbol, 'NIBLSF');
    const niblsfBuys = a1m.selectedScheme.bought;
    assert.equal(niblsfBuys.some((r) => r.stockSymbol === 'NABIL' && r.deltaShares === 8000 && r.action === 'Increased'), true);
    assert.equal(niblsfBuys.some((r) => r.stockSymbol === 'SHIVM' && r.deltaShares === 4000 && r.action === 'New Entry'), true);
    const niblsfSells = a1m.selectedScheme.sold;
    assert.equal(niblsfSells.some((r) => r.stockSymbol === 'NICA' && r.deltaShares === -4000 && r.action === 'Full Exit'), true);

    // 2-Month analytics (Mangsir vs Ashwin)
    const a2m = svc.buildMutualFundAnalytics({ horizonMonths: 2, schemeSymbol: 'NIBLSF' });
    assert.equal(a2m.compareBaseMonthKey, '2082-06');
    const nabil2m = a2m.selectedScheme?.bought.find((r) => r.stockSymbol === 'NABIL');
    assert.equal(nabil2m?.deltaShares, 15000); // 30000 - 15000

    // Fiscal year archive contains both 2082/83 and 2081/82
    assert.equal(a1m.fiscalYearSummaries.length, 2);
    assert.equal(a1m.monthlyTimeline.length, 4);

    // Cross-page indicator map labels NABIL as MF #1 Value, MF #1 Breadth & Month Fav
    const signals = svc.getStockMutualFundSignals();
    assert.equal(signals.get('NABIL')?.isTopHolding, true);
    assert.equal(signals.get('NABIL')?.isTopHoldingByValue, true);
    assert.equal(signals.get('NABIL')?.topHoldingLabel, 'MF #1 Value');
    assert.equal(signals.get('NABIL')?.countTopLabel, 'MF #1 Breadth');
    assert.equal(signals.get('NABIL')?.isMonthFav, true);
    assert.equal(signals.get('NABIL')?.isTop1Bought, true);
    assert.equal(signals.get('NICA')?.isTop1Sold, true);
    assert.ok(a1m.sectorBreakdown.length > 0);
    assert.equal(a1m.summary.top1HoldingByValue?.stockSymbol, 'NABIL');

    // Verify flat JSON archive written permanently + new instance reads persisted SQLite data
    assert.equal(fs.existsSync(path.join(tmpDir, 'mutual-fund-archive', '2082-08.json')), true);
    const svcReloaded = new MutualFundService(getAppDb(tmpDir), store, tmpDir);
    const reloadedAnalytics = svcReloaded.buildMutualFundAnalytics({ horizonMonths: 1 });
    assert.equal(reloadedAnalytics.summary.monthsArchived, 4);
    assert.equal(reloadedAnalytics.summary.top1Holding?.stockSymbol, 'NABIL');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
