import * as cheerio from 'cheerio';
import { getAppDb } from '../db/bootstrap.ts';
import type { MacroIndicatorInput, ResearchAnalyticInput } from '../db/dataQualityValidator.ts';
import { ConsolidatedDataRepository } from '../db/repositories/consolidatedDataRepository.ts';
import { MarketStore } from '../marketStore.ts';
import { loadMacroSnapshot } from '../riskEngine.ts';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const OFFICIAL_MACRO_ALLOWLIST = new Set([
  'mof.gov.np',
  'www.mof.gov.np',
  'nrb.org.np',
  'www.nrb.org.np',
  'sebon.gov.np',
  'www.sebon.gov.np',
  'nepalstock.com.np',
  'www.nepalstock.com.np',
  'cdsc.com.np',
  'www.cdsc.com.np',
]);

function assertAllowedMacroUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported protocol');
  }
  const host = parsed.hostname.toLowerCase();
  if (!OFFICIAL_MACRO_ALLOWLIST.has(host)) {
    throw new Error(`Disallowed host for official macro collector: ${host}`);
  }
  return parsed.toString();
}

export function extractMacroMetricsFromPortalHtml(params: {
  html: string;
  agency: string;
  website: string;
  sourceUrl: string;
  category: string;
}): MacroIndicatorInput[] {
  const $ = cheerio.load(params.html);
  const indicators: MacroIndicatorInput[] = [];
  const today = new Date().toISOString().slice(0, 10);

  // Extract headline notices & fiscal/monetary statistics from tables & lists
  $('table tr').each((_i, tr) => {
    const cells = $(tr)
      .find('th, td')
      .map((_j, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter(Boolean);
    if (cells.length < 2) return;
    const label = cells[0];
    const valStr = cells[1];
    if (!label || label.length > 120) return;
    const numMatch = valStr.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    const numeric = numMatch ? Number(numMatch[0]) : null;
    if (
      /cpi|inflation|policy\s*rate|bank\s*rate|repo|reserve|remittance|gdp|revenue|expenditure|liquidity|cd\s*ratio|interest|nepse\s*index|market\s*cap/i.test(
        `${label} ${valStr}`
      )
    ) {
      indicators.push({
        indicatorKey: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 64),
        category: params.category,
        label,
        valueNumeric: Number.isFinite(numeric) ? numeric : null,
        valueText: valStr.slice(0, 120),
        unit: valStr.includes('%') ? '%' : valStr.toLowerCase().includes('billion') ? 'NPR Billion' : null,
        periodLabel: today,
        publishedDate: today,
        sourceAgency: params.agency,
        sourceWebsite: params.website,
        sourceUrl: params.sourceUrl,
        isOfficial: true,
        sourcePriority: 90,
      });
    }
  });

  // Extract official publications / policy announcements links
  $('a[href]').each((_i, el) => {
    if (indicators.length >= 25) return;
    const title = $(el).text().replace(/\s+/g, ' ').trim();
    const href = ($(el).attr('href') || '').trim();
    if (!title || title.length < 14 || title.length > 260) return;
    if (
      !/monetary|macro|fiscal|budget|economic\s*survey|inflation|cpi|circular|directive|policy|quarterly|current\s*macroeconomic|sebon|nepse/i.test(
        title
      )
    ) {
      return;
    }
    let resolvedUrl = params.sourceUrl;
    try {
      resolvedUrl = assertAllowedMacroUrl(new URL(href, params.sourceUrl).toString());
    } catch {
      resolvedUrl = params.sourceUrl;
    }
    indicators.push({
      indicatorKey: `${params.agency.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_notice_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40)}`,
      category: params.category,
      label: title,
      valueNumeric: null,
      valueText: title,
      periodLabel: today,
      publishedDate: today,
      sourceAgency: params.agency,
      sourceWebsite: params.website,
      sourceUrl: resolvedUrl,
      isOfficial: true,
      sourcePriority: 90,
    });
  });

  return indicators;
}

export async function collectMacroAndRegulatoryIndicators(params: {
  dataDir: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  officialMacroUpserted: number;
  researchAnalyticsUpserted: number;
  errors: string[];
}> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const db = getAppDb(params.dataDir);
  const consolidated = new ConsolidatedDataRepository(db);
  const macroItems: MacroIndicatorInput[] = [];
  const analyticsItems: ResearchAnalyticInput[] = [];
  const errors: string[] = [];

  // 1. Seed / mirror structured macro snapshot already collected by riskEngine
  try {
    const store = new MarketStore(params.dataDir);
    const existingMacro = loadMacroSnapshot(store);
    if (existingMacro) {
      const today = (existingMacro.retrievedAt || existingMacro.generatedAt || new Date().toISOString()).slice(0, 10);
      const parseFirstNum = (raw?: string | null): number | null => {
        if (!raw) return null;
        const m = String(raw).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
        if (!m) return null;
        const n = Number.parseFloat(m[0]);
        return Number.isFinite(n) ? n : null;
      };
      const fi = existingMacro.fixedIncomeBenchmarks;
      const mi = existingMacro.macroIndicators;
      const numericMap: Array<[string, string, string, string | undefined, string]> = [
        ['nrb_policy_rate', 'monetary', 'NRB Policy Rate', fi?.nrbPolicyRate, '%'],
        ['tbill_91d_rate', 'monetary', '91-Day T-Bill Rate', fi?.tbill91d, '%'],
        ['tbill_364d_rate', 'monetary', '364-Day T-Bill Rate', fi?.tbill364d, '%'],
        ['bank_fd_individual', 'monetary', 'Bank FD Individual Rate', fi?.bankFdIndividualRate, '%'],
        ['nrb_inflation_yoy', 'macro', 'Nepal YoY Inflation (CPI)', mi?.cpiInflation, '%'],
        ['bfi_cd_ratio', 'banking', 'BFI Credit-to-Deposit (CD) Ratio', mi?.cdRatio, '%'],
        ['forex_reserve_months', 'external', 'Gross Forex Reserve Import Cover', mi?.fxReserves, 'months'],
        ['remittance_growth_yoy', 'external', 'Remittance Growth YoY', mi?.remittanceTrend, '%'],
      ];
      for (const [key, cat, label, rawStr, unit] of numericMap) {
        const val = parseFirstNum(rawStr);
        if (val !== null) {
          macroItems.push({
            indicatorKey: key,
            category: cat,
            label,
            valueNumeric: val,
            valueText: rawStr ? rawStr.trim() : null,
            unit,
            periodLabel: today,
            publishedDate: today,
            sourceAgency: 'Nepal Rastra Bank (NRB)',
            sourceWebsite: 'nrb.org.np',
            sourceUrl: 'https://www.nrb.org.np/',
            isOfficial: true,
            sourcePriority: 90,
          });
        }
      }
    }
  } catch {
    // non-fatal
  }

  // 2. Fetch official portals directly (MoF, NRB, SEBON, NEPSE)
  const portalTargets = [
    {
      url: 'https://mof.gov.np/',
      agency: 'Ministry of Finance (MoF)',
      website: 'mof.gov.np',
      category: 'fiscal',
    },
    {
      url: 'https://www.nrb.org.np/',
      agency: 'Nepal Rastra Bank (NRB)',
      website: 'nrb.org.np',
      category: 'monetary',
    },
    {
      url: 'https://www.sebon.gov.np/notices',
      agency: 'Securities Board of Nepal (SEBON)',
      website: 'sebon.gov.np',
      category: 'regulatory',
    },
    {
      url: 'https://www.nepalstock.com.np/',
      agency: 'Nepal Stock Exchange (NEPSE)',
      website: 'nepalstock.com.np',
      category: 'market',
    },
  ];

  for (const target of portalTargets) {
    try {
      const safeUrl = assertAllowedMacroUrl(target.url);
      const res = await fetchImpl(safeUrl, {
        signal: AbortSignal.timeout(12_000),
        headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
      });
      if (!res.ok) {
        errors.push(`${target.website}: HTTP ${res.status}`);
        continue;
      }
      const html = await res.text();
      const extracted = extractMacroMetricsFromPortalHtml({
        html,
        agency: target.agency,
        website: target.website,
        sourceUrl: safeUrl,
        category: target.category,
      });
      macroItems.push(...extracted);
    } catch (err) {
      errors.push(`${target.website}: ${err instanceof Error ? err.message : 'fetch failed'}`);
    }
  }

  // 3. Mirror archived regulatory docs (from Python/TS collector) into official macro_indicators if relevant
  try {
    const regRows = db.query<{
      doc_id: string;
      agency_code: string;
      published_date_ad: string | null;
      title: string;
    }>(
      `SELECT doc_id, agency_code, published_date_ad, title
       FROM regulatory_archive_docs
       ORDER BY published_date_ad DESC LIMIT 40`
    );
    for (const r of regRows) {
      macroItems.push({
        indicatorKey: `reg_${r.agency_code}_${r.doc_id}`.slice(0, 80),
        category: r.agency_code === 'mof' ? 'fiscal' : r.agency_code === 'nrb' ? 'monetary' : 'regulatory',
        label: r.title,
        valueText: r.title,
        periodLabel: r.published_date_ad || 'latest',
        publishedDate: r.published_date_ad,
        sourceAgency: r.agency_code.toUpperCase(),
        sourceWebsite:
          r.agency_code === 'mof'
            ? 'mof.gov.np'
            : r.agency_code === 'nrb'
              ? 'nrb.org.np'
              : r.agency_code === 'sebon'
                ? 'sebon.gov.np'
                : r.agency_code === 'nepse'
                  ? 'nepalstock.com.np'
                  : 'cdsc.com.np',
        isOfficial: true,
        sourcePriority: 90,
      });
    }
  } catch {
    // non-fatal
  }

  // 4. Mirror any third-party AI research cache / company intelligence as explicitly marked third-party analytical insights
  try {
    const intelRows = db.query<{ symbol: string; nepse_alpha_json: string | null; updated_at: string }>(
      'SELECT symbol, nepse_alpha_json, updated_at FROM company_intel_snapshots WHERE nepse_alpha_json IS NOT NULL LIMIT 100'
    );
    for (const row of intelRows) {
      if (!row.nepse_alpha_json) continue;
      try {
        const parsed = JSON.parse(row.nepse_alpha_json) as {
          summary?: string;
          infoUrl?: string;
          asOfDate?: string;
          epsReportedPeriod?: string;
        };
        if (parsed.summary) {
          analyticsItems.push({
            symbol: row.symbol,
            analyticsType: 'nepsealpha_summary',
            title: `${row.symbol} NepseAlpha Financial Summary`,
            summary: parsed.summary,
            publishedDate: parsed.asOfDate || row.updated_at.slice(0, 10),
            reportingPeriod: parsed.epsReportedPeriod ?? null,
            sourceWebsite: 'nepsealpha.com',
            sourceUrl: parsed.infoUrl ?? `https://nepsealpha.com/stocks/${encodeURIComponent(row.symbol)}/info`,
            isOfficial: false,
            sourcePriority: 30,
          });
        }
      } catch {
        // skip invalid json
      }
    }
  } catch {
    // non-fatal
  }

  const officialMacroUpserted = consolidated.upsertMacroIndicators(macroItems);
  const researchAnalyticsUpserted = consolidated.upsertResearchAnalytics(analyticsItems);

  return {
    officialMacroUpserted,
    researchAnalyticsUpserted,
    errors,
  };
}
