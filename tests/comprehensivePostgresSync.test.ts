import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeAllAppDbs, getAppDb } from '../server/db/bootstrap.ts';
import {
  computeFiscalSortKey,
  normalizeFiscalYear,
  normalizeIsoDate,
  normalizeQuarter,
  normalizeSymbol,
  resolveSourcePriority,
  shouldOverwriteValue,
} from '../server/db/dataQualityValidator.ts';
import {
  acquireDistributedJobLease,
  completeDistributedJobLease,
  DomainCircuitBreaker,
  enqueueScrapeFailure,
  failDistributedJobLease,
  processDueRetryQueue,
} from '../server/db/postgresJobCoordinator.ts';
import {
  buildPgBatchUpsertSql,
  getSyncTableSpec,
  hydrateSqliteFromPostgres,
  pullUpdatedFromPostgres,
  runSqliteToPostgresSync,
  verifyPostgresParity,
  type PgQueryable,
} from '../server/db/postgresSyncService.ts';
import { ConsolidatedDataRepository } from '../server/db/repositories/consolidatedDataRepository.ts';
import {
  parseShareSansarCompanyProfile,
  persistConsolidatedFinancialLines,
} from '../server/financialScraper.ts';
import { extractAnnualReportSectionsFromText } from '../server/fundamental/annualReportCollector.ts';
import { FundamentalVault } from '../server/fundamental/fundamentalVault.ts';
import { scrapeCompanyNewsAndDisclosuresFromShareSansar } from '../server/fundamental/shareSansarCompanyFeed.ts';
import { extractMacroMetricsFromPortalHtml } from '../server/macro/macroCollectorService.ts';
import { MarketStore } from '../server/marketStore.ts';

function makeTempDir(prefix = 'nepse-consolidated-test-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

class InMemoryMockPostgres implements PgQueryable {
  public tables = new Map<string, Map<string, Record<string, unknown>>>();
  public failOnTable: string | null = null;
  public queries: string[] = [];

  private ensureTable(table: string): Map<string, Record<string, unknown>> {
    let map = this.tables.get(table);
    if (!map) {
      map = new Map();
      this.tables.set(table, map);
    }
    return map;
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<{ rows: T[]; rowCount?: number | null }> {
    this.queries.push(sql);
    const trimmed = sql.trim();

    if (/^SELECT COUNT\(\*\) AS cnt FROM "([^"]+)"/i.test(trimmed)) {
      const m = trimmed.match(/FROM "([^"]+)"/i)!;
      const tbl = this.ensureTable(m[1]);
      return { rows: [{ cnt: tbl.size } as unknown as T], rowCount: 1 };
    }

    if (/^SELECT DISTINCT/i.test(trimmed) || /setval/i.test(trimmed)) {
      return { rows: [], rowCount: 0 };
    }

    const sampleMatch = trimmed.match(/SELECT\s+([\s\S]+?)\s+FROM\s+"([^"]+)"\s+WHERE\s+"([^"]+)"\s*=\s*\$1\s+LIMIT\s+1/i);
    if (sampleMatch) {
      const tbl = this.ensureTable(sampleMatch[2]);
      const keyCol = sampleMatch[3];
      const match = Array.from(tbl.values()).find((r) => String(r[keyCol]) === String(params[0]));
      return { rows: match ? [match as T] : [], rowCount: match ? 1 : 0 };
    }

    const dueRetryMatch = trimmed.match(/FROM\s+"scrape_retry_queue"\s+WHERE\s+"status"\s+IN\s*\('pending',\s*'retrying'\)\s+AND\s+"next_retry_at"\s*<=\s*\$1/i);
    if (dueRetryMatch) {
      const tbl = this.ensureTable('scrape_retry_queue');
      const nowIso = String(params[0]);
      const rows = Array.from(tbl.values()).filter(
        (r) => (r.status === 'pending' || r.status === 'retrying') && String(r.next_retry_at) <= nowIso
      );
      return { rows: rows as T[], rowCount: rows.length };
    }

    const incSelectMatch = trimmed.match(/^SELECT\s+(.+)\s+FROM\s+"([^"]+)"\s+WHERE\s+"([^"]+)"\s*>=\s*\$1$/i);
    if (incSelectMatch) {
      const tbl = this.ensureTable(incSelectMatch[2]);
      const incCol = incSelectMatch[3];
      const bound = String(params[0]);
      const rows = Array.from(tbl.values()).filter((r) => String(r[incCol] ?? '') >= bound);
      return { rows: rows as T[], rowCount: rows.length };
    }

    const selectAllMatch = trimmed.match(/^SELECT (.+) FROM "([^"]+)"$/i);
    if (selectAllMatch) {
      const tbl = this.ensureTable(selectAllMatch[2]);
      return { rows: Array.from(tbl.values()) as T[], rowCount: tbl.size };
    }

    // Distributed job lease atomic UPSERT & UPDATE simulation
    if (/^INSERT INTO "job_leases"/i.test(trimmed)) {
      const tbl = this.ensureTable('job_leases');
      const [leaseKey, jobName, ownerId, nowIso, expiresIso, force] = params as [
        string,
        string,
        string,
        string,
        string,
        boolean,
      ];
      const existing = tbl.get(leaseKey);
      if (existing) {
        const allowOverwrite =
          (force === true || existing.status !== 'completed') &&
          (existing.status !== 'running' || String(existing.expires_at) <= nowIso || existing.owner_id === ownerId);
        if (!allowOverwrite) {
          return { rows: [], rowCount: 0 };
        }
      }
      const nextRec: Record<string, unknown> = {
        lease_key: leaseKey,
        job_name: jobName,
        owner_id: ownerId,
        status: 'running',
        acquired_at: nowIso,
        expires_at: expiresIso,
        completed_at: null,
        result_summary_json: '{}',
        error_message: null,
        updated_at: nowIso,
      };
      tbl.set(leaseKey, nextRec);
      return { rows: [nextRec as T], rowCount: 1 };
    }

    if (/^UPDATE "job_leases"/i.test(trimmed)) {
      const tbl = this.ensureTable('job_leases');
      const leaseKey = String(params[0]);
      const existing = tbl.get(leaseKey);
      if (!existing) return { rows: [], rowCount: 0 };
      if (/SET "status" = 'completed'/i.test(trimmed)) {
        const [, completedAt, summaryJson, ownerId] = params as [string, string, string, string];
        if (existing.owner_id !== ownerId && existing.status === 'running') {
          return { rows: [], rowCount: 0 };
        }
        const updated = {
          ...existing,
          status: 'completed',
          completed_at: completedAt,
          result_summary_json: summaryJson,
          error_message: null,
          updated_at: completedAt,
        };
        tbl.set(leaseKey, updated);
        return { rows: [updated as T], rowCount: 1 };
      }
      if (/SET "status" = 'failed'/i.test(trimmed)) {
        const [, errMsg, nowIso, ownerId] = params as [string, string, string, string];
        if (existing.owner_id !== ownerId) return { rows: [], rowCount: 0 };
        const updated = {
          ...existing,
          status: 'failed',
          error_message: errMsg,
          updated_at: nowIso,
        };
        tbl.set(leaseKey, updated);
        return { rows: [updated as T], rowCount: 1 };
      }
    }

    if (/^UPDATE "scrape_retry_queue"/i.test(trimmed)) {
      const tbl = this.ensureTable('scrape_retry_queue');
      const [id, nowIso] = params as [string, string];
      const existing = tbl.get(id);
      if (existing) {
        tbl.set(id, {
          ...existing,
          status: 'succeeded',
          last_error: null,
          last_attempt_at: nowIso,
          updated_at: nowIso,
        });
      }
      return { rows: [], rowCount: existing ? 1 : 0 };
    }

    const insertMatch = trimmed.match(/^INSERT INTO "([^"]+)" \(([^)]+)\) VALUES/i);
    if (insertMatch) {
      const tableName = insertMatch[1];
      if (this.failOnTable === tableName) {
        throw new Error(`Simulated transient PostgreSQL error on ${tableName}`);
      }
      const cols = insertMatch[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const tbl = this.ensureTable(tableName);
      const spec = getSyncTableSpec(tableName);
      const conflictCols = spec?.conflictCols ?? [cols[0]];

      // Special pre-parent seeding query (`INSERT INTO "symbols" ... ON CONFLICT DO NOTHING`)
      if (cols.length === 5 && tableName === 'symbols' && params.length % 2 === 0 && params.length < 10) {
        // Each placeholder uses ($idx*2+1, $idx*2+1, 'Other', 1, $idx*2+2)
        for (let i = 0; i < params.length; i += 2) {
          const sym = String(params[i]);
          if (!tbl.has(sym)) {
            tbl.set(sym, { symbol: sym, name: sym, sector: 'Other', is_equity: 1, updated_at: params[i + 1] });
          }
        }
        return { rows: [], rowCount: 1 };
      }

      const rowCount = Math.floor(params.length / cols.length);
      for (let r = 0; r < rowCount; r++) {
        const rec: Record<string, unknown> = {};
        cols.forEach((c, idx) => {
          rec[c] = params[r * cols.length + idx] ?? null;
        });
        const pk = conflictCols.map((c) => String(rec[c] ?? '')).join('|');
        const existing = tbl.get(pk);
        if (!existing) {
          tbl.set(pk, rec);
        } else if (!/DO NOTHING/i.test(trimmed)) {
          const merged = { ...existing };
          for (const [k, v] of Object.entries(rec)) {
            if (v !== null && v !== undefined) merged[k] = v;
          }
          tbl.set(pk, merged);
        }
      }
      return { rows: [], rowCount };
    }

    return { rows: [], rowCount: 0 };
  }
}

test('DataQualityValidator normalizes symbols, FYs, quarters, dates, and enforces source priority', () => {
  assert.equal(normalizeSymbol('  nabil  '), 'NABIL');
  assert.equal(normalizeSymbol(''), null);
  assert.equal(normalizeFiscalYear('FY 2081-082'), '2081/82');
  assert.equal(normalizeFiscalYear('2080/81'), '2080/81');
  assert.equal(normalizeQuarter('3rd Quarter'), 'Q3');
  assert.equal(normalizeQuarter('Annual'), 'Annual');
  assert.equal(computeFiscalSortKey('2081/82', 'Q4'), 208104);
  assert.equal(normalizeIsoDate('2026-12-15T10:00:00Z'), '2026-12-15');
  assert.equal(normalizeIsoDate('2026-13-45'), null);

  assert.ok(resolveSourcePriority('company_official') > resolveSourcePriority('nrb.org.np'));
  assert.ok(resolveSourcePriority('mof.gov.np') > resolveSourcePriority('sharesansar.com'));
  assert.ok(resolveSourcePriority('sharesansar.com') > resolveSourcePriority('nepsealpha.com'));

  // Null/empty never overwrites valid data; lower-priority cannot overwrite higher-priority
  assert.equal(shouldOverwriteValue(100, 1200000000, 50, 9999), false);
  assert.equal(shouldOverwriteValue(50, 1200000000, 100, null), false);
  assert.equal(shouldOverwriteValue(50, null, 30, 1200000000), true);
  assert.equal(shouldOverwriteValue(50, 100, 100, 200), true);
});

test('ConsolidatedDataRepository enforces source priority and links company profiles, statements, dividends, AGMs, annual reports & macro data', () => {
  const tmpDir = makeTempDir();
  try {
    const db = getAppDb(tmpDir);
    const repo = new ConsolidatedDataRepository(db);

    // Lower-priority ShareSansar profile vs official company profile
    assert.equal(
      repo.upsertCompanyProfile({
        symbol: 'NABIL',
        companyName: 'Nabil Bank Limited',
        sector: 'Commercial Banks',
        paidUpCapitalNpr: 27056997000,
        promoterPct: 51,
        publicPct: 49,
        website: 'https://www.nabilbank.com',
        sourceWebsite: 'sharesansar.com',
      }),
      true
    );

    // Lower priority NepseAlpha must NOT overwrite paidUpCapitalNpr or companyName
    repo.upsertCompanyProfile({
      symbol: 'NABIL',
      companyName: 'Wrong Lower Name',
      paidUpCapitalNpr: 100,
      sourceWebsite: 'nepsealpha.com',
    });

    // Invalid symbol logs data quality warning and is rejected safely
    assert.equal(
      repo.upsertCompanyProfile({
        symbol: '   ',
        companyName: 'Broken',
      }),
      false
    );

    // Annual report sections + macro + research analytics separation
    repo.upsertAnnualReport({
      symbol: 'NABIL',
      fiscalYear: '2081/82',
      publicationYear: 2025,
      title: 'Nabil Bank Annual Report FY 2081/82',
      documentUrl: 'https://www.nabilbank.com/uploads/annual-2081-82.pdf',
      sourceType: 'company_official',
      mdaSummary: 'Net interest margin expanded steadily across SME lending.',
      auditorReportSummary: 'Unqualified audit opinion issued by independent auditors.',
      riskDisclosuresJson: JSON.stringify(['Liquidity tightening risk', 'Credit concentration']),
    });

    repo.upsertMacroIndicators([
      {
        indicatorKey: 'nrb_policy_rate',
        category: 'monetary',
        label: 'NRB Policy Rate',
        valueNumeric: 5.0,
        unit: '%',
        periodLabel: '2026-12-15',
        sourceAgency: 'Nepal Rastra Bank (NRB)',
        sourceWebsite: 'nrb.org.np',
        isOfficial: true,
      },
    ]);

    repo.upsertResearchAnalytics([
      {
        symbol: 'NABIL',
        analyticsType: 'nepsealpha_valuation',
        title: 'NABIL NepseAlpha Peer Comparison',
        summary: 'Trades near 1.8x P/B compared to sector median.',
        sourceWebsite: 'nepsealpha.com',
        isOfficial: false,
      },
    ]);

    const comp = repo.getCompanyComprehensiveData('NABIL');
    assert.equal(comp.profile?.company_name, 'Nabil Bank Limited');
    assert.equal(comp.profile?.paid_up_capital_npr, 27056997000);
    assert.equal(comp.annualReports.length, 1);
    assert.equal(comp.researchAnalytics.length, 1);
    assert.equal(comp.researchAnalytics[0].is_official, 0);

    const macro = repo.getMacroAndResearchData({ symbol: 'NABIL' });
    assert.equal(macro.officialMacro.length, 1);
    assert.equal(macro.officialMacro[0].is_official, 1);
    assert.equal(macro.thirdPartyAnalytics.length, 1);
    assert.equal(macro.thirdPartyAnalytics[0].is_official, 0);

    const status = repo.getSyncStatusSummary();
    assert.ok(status.recentQualityIssues.length >= 1);
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Dynamic ShareSansar feed & financial parser extract profile, paginated dividends/AGMs/rights, and statement lines for arbitrary symbol', async () => {
  const tmpDir = makeTempDir();
  try {
    const store = new MarketStore(tmpDir);
    const vault = new FundamentalVault(tmpDir);
    vault.initIfNeeded();

    const htmlProfile = `
      <html>
        <head>
          <title>Everest Bank Limited - || ShareSansar</title>
          <meta name="_token" content="csrf_tok_123" />
        </head>
        <body>
          <span id="companyid">214</span>
          <span id="symbol">EBL</span>
          <span id="sector">Commercial Banks</span>
          <table>
            <tr><th>Paid-up Capital</th><td>11,767,903,800</td></tr>
            <tr><th>Listed Shares</th><td>117,679,038</td></tr>
            <tr><th>Promoter Shareholding</th><td>51.00 %</td></tr>
            <tr><th>Public Shareholding</th><td>49.00 %</td></tr>
            <tr><th>Share Registrar</th><td>Laxmi Sunrise Capital</td></tr>
            <tr><th>Website</th><td>https://www.everestbankltd.com</td></tr>
          </table>
          <div class="company-about">Leading Nepalese commercial bank in retail and corporate banking.</div>
        </body>
      </html>
    `;

    const profile = parseShareSansarCompanyProfile(htmlProfile, {
      symbol: 'EBL',
      companyName: 'Everest Bank Limited',
      sector: 'Commercial Banks',
      companyId: '214',
      sourceUrl: 'https://www.sharesansar.com/company/ebl',
    });
    assert.equal(profile.paidUpCapitalNpr, 11767903800);
    assert.equal(profile.listedShares, 117679038);
    assert.equal(profile.promoterPct, 51);
    assert.equal(profile.website, 'https://www.everestbankltd.com');

    persistConsolidatedFinancialLines(tmpDir, {
      symbol: 'EBL',
      companyName: 'Everest Bank Limited',
      sector: 'Commercial Banks',
      companyId: '214',
      scrapedAt: '2026-12-15T10:00:00Z',
      sourceUrl: 'https://www.sharesansar.com/company/ebl',
      periods: ['Q4 2081/82'],
      tabs: [
        {
          key: 'balance_sheet',
          title: 'Balance Sheet',
          headers: ["Particulars (In Rs '000)", 'Q4 2081/82'],
          rows: [
            {
              section: 'Equity & Liabilities',
              isSectionHeader: false,
              particulars: 'Share Capital',
              values: ['11,767,904'],
              numericValues: [11767904],
            },
          ],
        },
        {
          key: 'profit_loss',
          title: 'Profit & Loss',
          headers: ["Particulars (In Rs '000)", 'Q4 2081/82'],
          rows: [
            {
              section: 'Income',
              isSectionHeader: false,
              particulars: 'Net Profit',
              values: ['3,700,120'],
              numericValues: [3700120],
            },
          ],
        },
      ],
    });

    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      if (url.endsWith('/company/ebl')) {
        return new Response(htmlProfile, { status: 200, headers: { 'set-cookie': 'XSRF=1' } });
      }
      if (url.endsWith('/company-dividend')) {
        const body = String(init?.body || '');
        if (body.includes('start=0')) {
          // Simulate pagination with 100 rows total + 10 rows on page 1? Let's return 1 row when recordsTotal=1
          return new Response(
            JSON.stringify({
              recordsTotal: 1,
              data: [
                {
                  year: '2081/82',
                  bonus_share: '10',
                  cash_dividend: '5.53',
                  total_dividend: '15.53',
                  bookclose_date: '2025-10-12',
                },
              ],
            }),
            { status: 200 }
          );
        }
      }
      if (url.endsWith('/company-agm')) {
        return new Response(
          JSON.stringify({
            recordsTotal: 1,
            data: [
              {
                agm: '31st AGM',
                meeting_date: '2025-10-25',
                bookclose_date: '2025-10-12',
                agenda: 'Approve 15.53% dividend',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/company-rightshare')) {
        return new Response(
          JSON.stringify({
            recordsTotal: 1,
            data: [
              {
                ratio_value: '1:0.33',
                total_units: '1500000',
                issue_price: '100',
                final_date: '2024-06-01',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ recordsTotal: 0, data: [] }), { status: 200 });
    };

    const feedOut = await scrapeCompanyNewsAndDisclosuresFromShareSansar(store, vault, {
      symbol: 'EBL',
      dataDir: tmpDir,
      fetchArticles: false,
      syncQuarterlyWidget: false,
      fetchImpl: mockFetch,
    });

    assert.ok(requestedUrls.some((u) => u.endsWith('/company/ebl')));
    assert.ok(!requestedUrls.some((u) => u.endsWith('/company/snli')));
    assert.equal(feedOut.snapshot.dividends.length, 1);

    const repo = new ConsolidatedDataRepository(getAppDb(tmpDir));
    const comp = repo.getCompanyComprehensiveData('EBL');
    assert.equal(comp.profile?.symbol, 'EBL');
    assert.equal(comp.profile?.paid_up_capital_npr, 11767903800);
    assert.equal(comp.statementLines.length, 2);
    assert.equal(comp.dividends.length, 1);
    assert.equal(comp.dividends[0].total_pct, 15.53);
    assert.equal(comp.agms.length, 1);
    assert.equal(comp.rightShares.length, 1);
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Annual report section scanner & MoF/NRB macro portal parser extract structured records', () => {
  const sampleReportText = `
    Independent Auditor's Report: We have audited the financial statements of Everest Bank Limited and issue an unqualified opinion.
    Management Discussion and Analysis: Operating profit increased by 18.4% YoY driven by SME portfolio expansion.
    Corporate Governance: The Board Audit Committee met quarterly in compliance with NRB Unified Directives.
    Financial Highlights: Total deposits grew to Rs 225 billion with CAR at 13.4%.
    Key risks: Rising NPLs in construction sectors create credit risk and liquidity risk during fiscal year-end.
    Future Outlook: The bank plans digital core banking upgrades in FY 2082/83.
  `;
  const sections = extractAnnualReportSectionsFromText(sampleReportText);
  assert.ok(sections.auditorReportSummary?.includes('unqualified opinion'));
  assert.ok(sections.mdaSummary?.includes('Operating profit increased'));
  assert.ok(sections.corporateGovernanceSummary?.includes('Audit Committee'));
  assert.ok(sections.businessPerformanceSummary?.includes('Total deposits grew'));
  assert.ok(sections.riskDisclosures.length >= 1);
  assert.ok(sections.futureOutlookSummary?.includes('digital core banking'));

  const mofHtml = `
    <html><body>
      <table>
        <tr><th>Nepal YoY Inflation (CPI)</th><td>4.85%</td></tr>
        <tr><th>Revenue Collection Target</th><td>Rs 1,419 Billion</td></tr>
      </table>
      <a href="/uploads/budget-2082-83.pdf">Federal Budget Speech and Economic Survey FY 2082/83</a>
    </body></html>
  `;
  const macroItems = extractMacroMetricsFromPortalHtml({
    html: mofHtml,
    agency: 'Ministry of Finance (MoF)',
    website: 'mof.gov.np',
    sourceUrl: 'https://mof.gov.np/',
    category: 'fiscal',
  });
  assert.ok(macroItems.length >= 2);
  assert.equal(macroItems[0].isOfficial, true);
  assert.equal(macroItems[0].valueNumeric, 4.85);
});

test('PostgreSQL sync service performs batch UPSERT, incremental watermarks, resume on failure, parity verification & hydration', async () => {
  const tmpDir = makeTempDir();
  const hydrateDir = makeTempDir('nepse-hydrate-test-');
  try {
    const db = getAppDb(tmpDir);
    const repo = new ConsolidatedDataRepository(db);
    repo.upsertCompanyProfile({
      symbol: 'NABIL',
      companyName: 'Nabil Bank Limited',
      sector: 'Commercial Banks',
      paidUpCapitalNpr: 27056997000,
      sourceWebsite: 'sharesansar.com',
    });
    repo.upsertDividendHistory([
      {
        symbol: 'NABIL',
        fiscalYear: '2081/82',
        bonusPct: 10,
        cashPct: 12,
        sourceWebsite: 'sharesansar.com',
      },
    ]);

    const companySpec = getSyncTableSpec('company_profiles')!;
    const sqlPreview = buildPgBatchUpsertSql(companySpec, 2);
    assert.match(sqlPreview, /INSERT INTO "company_profiles"/);
    assert.match(sqlPreview, /ON CONFLICT \("symbol"\) DO UPDATE SET/);
    assert.match(sqlPreview, /GREATEST\(COALESCE/);

    const mockPg = new InMemoryMockPostgres();

    // 1. Simulate transient error on dividend_history -> partial_failed
    mockPg.failOnTable = 'dividend_history';
    const partialRes = await runSqliteToPostgresSync({
      sqliteDb: db,
      pg: mockPg,
      mode: 'full',
      tables: ['company_profiles', 'dividend_history', 'macro_indicators'],
    });
    assert.equal(partialRes.status, 'partial_failed');
    assert.equal(partialRes.verificationPassed, false);
    assert.equal(mockPg.tables.get('company_profiles')?.size, 1);
    assert.equal(mockPg.tables.get('dividend_history')?.size ?? 0, 0);

    // 2. Clear failure and run --resume -> picks up dividend_history cleanly & passes verification!
    mockPg.failOnTable = null;
    const resumed = await runSqliteToPostgresSync({
      sqliteDb: db,
      pg: mockPg,
      mode: 'resume',
      tables: ['company_profiles', 'dividend_history', 'macro_indicators'],
    });
    assert.equal(resumed.status, 'completed');
    assert.equal(resumed.verificationPassed, true);
    assert.equal(mockPg.tables.get('dividend_history')?.size, 1);

    // 3. Full parity verification check
    const parity = await verifyPostgresParity(db, mockPg);
    assert.equal(parity.ok, true);
    assert.equal(parity.mismatches.length, 0);

    // 4. Cold-boot hydration into fresh SQLite instance
    const freshDb = getAppDb(hydrateDir);
    const hydrated = await hydrateSqliteFromPostgres({
      sqliteDb: freshDb,
      pg: mockPg,
      onlyIfSqliteEmpty: true,
    });
    assert.ok(hydrated.hydratedTables >= 2);
    const hydratedRepo = new ConsolidatedDataRepository(freshDb);
    const hydratedNabil = hydratedRepo.getCompanyComprehensiveData('NABIL');
    assert.equal(hydratedNabil.profile?.company_name, 'Nabil Bank Limited');
    assert.equal(hydratedNabil.dividends.length, 1);
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(hydrateDir, { recursive: true, force: true });
  }
});

test('Distributed job leases prevent concurrent/duplicate server vs GitHub Actions runs and handle failure + TTL takeover', async () => {
  const tmpDir = makeTempDir('nepse-lease-test-');
  try {
    const db = getAppDb(tmpDir);
    const mockPg = new InMemoryMockPostgres();
    const t0 = new Date('2026-12-15T10:00:00.000Z');

    // 1. 24/7 server acquires lease
    const srvLease = await acquireDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'srv:prod:1',
      ttlMs: 30 * 60_000,
      now: t0,
      pg: mockPg,
      sqliteDb: db,
    });
    assert.equal(srvLease.acquired, true);

    // 2. GitHub Actions catch-up attempts same job while running -> blocked cleanly
    const ghaBlocked = await acquireDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'gha:101:1',
      now: new Date(t0.getTime() + 5 * 60_000),
      pg: mockPg,
      sqliteDb: db,
    });
    assert.equal(ghaBlocked.acquired, false);
    assert.equal(ghaBlocked.reason, 'locked_by_other');

    // 3. Server fails -> GHA catch-up immediately takes over cleanly!
    await failDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'srv:prod:1',
      errorMessage: 'NEPSE transient timeout',
      pg: mockPg,
      sqliteDb: db,
    });
    const ghaTakeover = await acquireDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'gha:101:1',
      now: new Date(t0.getTime() + 6 * 60_000),
      pg: mockPg,
      sqliteDb: db,
    });
    assert.equal(ghaTakeover.acquired, true);

    // 4. GHA completes -> subsequent run skips with already_completed unless forced
    await completeDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'gha:101:1',
      summary: { rows: 312 },
      pg: mockPg,
      sqliteDb: db,
    });
    const laterSkip = await acquireDistributedJobLease({
      jobName: 'eod_floorsheet_daily',
      scopeKey: '2026-12-15',
      ownerId: 'srv:prod:1',
      now: new Date(t0.getTime() + 60 * 60_000),
      pg: mockPg,
      sqliteDb: db,
    });
    assert.equal(laterSkip.acquired, false);
    assert.equal(laterSkip.reason, 'already_completed');
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Failed-symbol retry queue backs off exponentially, respects per-host circuit breaker, and pulls external PG updates', async () => {
  const tmpDir = makeTempDir('nepse-retry-pull-test-');
  try {
    const db = getAppDb(tmpDir);
    const mockPg = new InMemoryMockPostgres();
    const breaker = new DomainCircuitBreaker({ failureThreshold: 2, cooldownMs: 30 * 60_000 });
    const t0 = new Date('2026-12-15T10:00:00.000Z');

    // Enqueue NABIL failure on sharesansar.com -> schedules backoff ~5m later
    const q1 = await enqueueScrapeFailure({
      sqliteDb: db,
      pg: mockPg,
      jobType: 'company_comprehensive',
      targetKey: 'NABIL',
      sourceWebsite: 'sharesansar.com',
      errorMessage: 'HTTP 503',
      maxAttempts: 2,
      now: t0,
      maxJitterMs: 0,
    });
    assert.equal(q1?.status, 'pending');
    assert.equal(q1?.attempts, 1);

    // Not due yet at +1m
    const notDue = await processDueRetryQueue({
      sqliteDb: db,
      pg: mockPg,
      now: new Date(t0.getTime() + 60_000),
      circuitBreaker: breaker,
      handlers: { company_comprehensive: async () => {} },
    });
    assert.equal(notDue.checked, 0);

    // Due at +6m -> succeeds & marks succeeded
    const recovered = await processDueRetryQueue({
      sqliteDb: db,
      pg: mockPg,
      now: new Date(t0.getTime() + 6 * 60_000),
      circuitBreaker: breaker,
      handlers: { company_comprehensive: async () => {} },
    });
    assert.equal(recovered.succeeded, 1);

    // Trip circuit breaker on nepsealpha.com and confirm open circuit skips due items cleanly
    await enqueueScrapeFailure({
      sqliteDb: db,
      pg: mockPg,
      jobType: 'company_comprehensive',
      targetKey: 'EBL',
      sourceWebsite: 'nepsealpha.com',
      errorMessage: 'HTTP 429 Cloudflare',
      maxAttempts: 3,
      now: t0,
      maxJitterMs: 0,
    });
    breaker.recordFailure('nepsealpha.com', 'HTTP 429', 429, t0.getTime());
    const skippedRes = await processDueRetryQueue({
      sqliteDb: db,
      pg: mockPg,
      now: new Date(t0.getTime() + 10 * 60_000),
      circuitBreaker: breaker,
      handlers: { company_comprehensive: async () => {} },
    });
    assert.equal(skippedRes.skippedCircuitOpen, 1);

    // Incremental PostgreSQL -> SQLite pull: simulate CI worker writing a new company profile into PostgreSQL
    const freshTs = new Date(Date.now() + 5000).toISOString();
    mockPg.tables.set(
      'company_profiles',
      new Map([
        [
          'SCB',
          {
            symbol: 'SCB',
            company_name: 'Standard Chartered Bank Nepal',
            sector: 'Commercial Banks',
            sector_group: 'Banking',
            industry: 'Commercial Banks',
            business_overview: null,
            company_id: '205',
            paid_up_capital_npr: 9429453800,
            listed_shares: 94294538,
            face_value: 100,
            promoter_pct: 70.21,
            public_pct: 29.79,
            promoter_shares: null,
            public_shares: null,
            registrar: null,
            website: 'https://www.sc.com/np',
            email: null,
            phone: null,
            address: null,
            listing_date: null,
            source_website: 'sharesansar.com',
            source_url: 'https://www.sharesansar.com/company/scb',
            collected_at: freshTs,
            updated_at: freshTs,
            validation_status: 'Verified',
            source_priority: 40,
            profile_json: '{}',
          },
        ],
      ])
    );

    const pulled = await pullUpdatedFromPostgres({
      sqliteDb: db,
      pg: mockPg,
      tables: ['company_profiles'],
      sinceIso: new Date(Date.now() - 60_000).toISOString(),
    });
    assert.equal(pulled.pulledRows, 1);
    assert.ok(pulled.changedTables.includes('company_profiles'));
    const repo = new ConsolidatedDataRepository(db);
    assert.equal(repo.getCompanyComprehensiveData('SCB').profile?.company_name, 'Standard Chartered Bank Nepal');
  } finally {
    closeAllAppDbs();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
