import * as cheerio from 'cheerio';
import type { SqliteDatabase } from '../db/sqliteAdapter.ts';
import { normalizeFiscalYear } from '../fundamental/nepalCalendar.ts';
import { getNepseSector } from '../sectors.ts';
import { validatePublicHttpUrl } from '../valuation/reportPipeline.ts';
import type { AnnualCompanyRecord } from '../../src/types/annualReportSuite.ts';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export interface DiscoveredAnnualCandidate {
  symbol: string;
  title: string;
  fiscalYear: string | null;
  publicationDate: string | null;
  sourceUrl: string;
  sourceType: 'nepse_disclosure' | 'nepse_file_service' | 'company_official' | 'company_ir' | 'company_archive';
  sourcePriority: number; // lower = higher priority (1 highest)
  reportType: string;
  isAudited: boolean;
  isConsolidated: boolean;
}

const QUARTERLY_EXCLUDE_RE =
  /\b(q[1-4]|1st\s*q|2nd\s*q|3rd\s*q|4th\s*q|first\s+quarter|second\s+quarter|third\s+quarter|fourth\s+quarter|quarterly|interim|unaudited\s+financial|provisional|त्रैमासिक|अन्तरिम)\b/i;

const ANNUAL_INCLUDE_RE =
  /(annual\s+report|annual\s+financial|audited\s+financial|full[\s-]?year|financial\s+statements?\s+for\s+the\s+year|agm\s+report|वार्षिक\s*प्रतिवेदन|वार्षिक\s*वित्तीय\s*विवरण|लेखापरीक्षण\s*भएको|लेखा\s*परीक्षण)/i;

/**
 * Classifies whether a document title/URL represents an Annual Report (never a quarterly report).
 */
export function classifyAnnualDocument(
  title: string,
  url: string
): { isAnnual: boolean; reportType: string; isAudited: boolean; isConsolidated: boolean } {
  const combined = `${title || ''} ${url || ''}`.trim();
  if (!combined) {
    return { isAnnual: false, reportType: 'Unknown', isAudited: false, isConsolidated: false };
  }
  if (QUARTERLY_EXCLUDE_RE.test(combined) && !/annual\s+report|वार्षिक\s*प्रतिवेदन/i.test(combined)) {
    return { isAnnual: false, reportType: 'Quarterly/Interim', isAudited: false, isConsolidated: false };
  }
  const isAnnual = ANNUAL_INCLUDE_RE.test(combined);
  if (!isAnnual) {
    return { isAnnual: false, reportType: 'Other Disclosure', isAudited: false, isConsolidated: false };
  }
  let reportType = 'Annual Report';
  if (/audited\s+financial|लेखापरीक्षण/i.test(combined)) {
    reportType = 'Audited Financial Statements';
  } else if (/annual\s+financial|वार्षिक\s*वित्तीय\s*विवरण/i.test(combined)) {
    reportType = 'Annual Financial Statements';
  } else if (/वार्षिक\s*प्रतिवेदन/i.test(combined)) {
    reportType = 'वार्षिक प्रतिवेदन';
  }
  const isConsolidated = /consolidated|group|समेकित/i.test(combined);
  const isAudited = !/unaudited|provisional/i.test(combined);
  return { isAnnual: true, reportType, isAudited, isConsolidated };
}

/**
 * Reliably extracts fiscal year from English or Devanagari digits; returns null if uncertain.
 * Never fabricates a fiscal year.
 */
export function extractFiscalYearReliable(text: string): string | null {
  if (!text) return null;
  const devMap: Record<string, string> = {
    '०': '0',
    '१': '1',
    '२': '2',
    '३': '3',
    '४': '4',
    '५': '5',
    '६': '6',
    '७': '7',
    '८': '8',
    '९': '9',
  };
  const ascii = text.replace(/[०-९]/g, (ch) => devMap[ch] ?? ch);
  const m = ascii.match(/(20[6-9]\d)\s*[-/]\s*(?:20)?(\d{2})/);
  if (m) {
    return normalizeFiscalYear(`${m[1]}-${m[2]}`);
  }
  const single = ascii.match(/(?:FY|F\.Y\.|आ\.व\.|Fiscal\s*Year)\s*[:.]?\s*(20[6-9]\d)/i);
  if (single) {
    return normalizeFiscalYear(single[1]);
  }
  return null;
}

export async function fetchWithRetry(
  url: string,
  opts: { timeoutMs?: number; retries?: number; accept?: string; fetchImpl?: typeof fetch } = {}
): Promise<Response> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const retries = opts.retries ?? 2;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const validated = await validatePublicHttpUrl(url);
      const res = await fetchImpl(validated.toString(), {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: opts.accept ?? 'application/json, text/html, application/pdf;q=0.9, */*;q=0.8',
          Referer: 'https://nepalstock.com.np/',
        },
      });
      if (res.status >= 500 || res.status === 429) {
        throw new Error(`Transient HTTP ${res.status}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to fetch ${url}`);
}

/**
 * Dynamically discovers listed NEPSE companies from NEPSE official API,
 * enriched with existing local company master tables (symbols & company_profiles) without hardcoding tickers.
 */
export async function discoverNepseCompanies(params: {
  db: SqliteDatabase;
  fetchImpl?: typeof fetch;
}): Promise<{ discovered: number; fromNepseApi: number; fromExistingMaster: number; errors: string[] }> {
  const { db } = params;
  const errors: string[] = [];
  const nowIso = new Date().toISOString();
  const bySymbol = new Map<string, AnnualCompanyRecord>();
  let fromNepseApi = 0;
  let fromExistingMaster = 0;

  // 1) Reuse existing company master tables (read-only!)
  try {
    const symRows = db.query<{ symbol: string; name: string | null; is_equity: number }>(
      'SELECT symbol, name, is_equity FROM symbols WHERE symbol IS NOT NULL'
    );
    for (const r of symRows) {
      const sym = String(r.symbol || '').trim().toUpperCase();
      if (!sym || r.is_equity === 0) continue;
      bySymbol.set(sym, {
        symbol: sym,
        companyName: (r.name || sym).trim(),
        companyId: null,
        securityId: null,
        sector: getNepseSector(sym),
        subSector: null,
        officialWebsite: null,
        irUrl: null,
        status: 'Active',
        lastDiscoveredAt: nowIso,
      });
      fromExistingMaster++;
    }
  } catch {
    // symbols table might be absent in fresh test DBs
  }

  try {
    const profileRows = db.query<{
      symbol: string;
      company_name: string | null;
      sector: string | null;
      website_url: string | null;
    }>('SELECT symbol, company_name, sector, website_url FROM company_profiles WHERE symbol IS NOT NULL');
    for (const p of profileRows) {
      const sym = String(p.symbol || '').trim().toUpperCase();
      if (!sym) continue;
      const cur = bySymbol.get(sym);
      bySymbol.set(sym, {
        symbol: sym,
        companyName: (p.company_name || cur?.companyName || sym).trim(),
        companyId: cur?.companyId ?? null,
        securityId: cur?.securityId ?? null,
        sector: p.sector || cur?.sector || getNepseSector(sym),
        subSector: cur?.subSector ?? null,
        officialWebsite: p.website_url || cur?.officialWebsite || null,
        irUrl: cur?.irUrl ?? null,
        status: cur?.status || 'Active',
        lastDiscoveredAt: nowIso,
      });
    }
  } catch {
    // company_profiles may be absent in minimal test DBs
  }

  // 2) Live dynamic crawl of NEPSE official company list endpoint
  const nepseCompanyEndpoints = [
    'https://nepalstock.com.np/api/nots/company/list',
    'https://www.nepalstock.com.np/api/nots/company/list',
  ];
  for (const endpoint of nepseCompanyEndpoints) {
    try {
      const res = await fetchWithRetry(endpoint, {
        timeoutMs: 10_000,
        retries: 1,
        accept: 'application/json',
        fetchImpl: params.fetchImpl,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const list = Array.isArray(json)
        ? json
        : Array.isArray((json as { content?: unknown[] })?.content)
          ? (json as { content: unknown[] }).content
          : [];
      for (const raw of list) {
        const row = raw as Record<string, unknown>;
        const sym = String(row.symbol || '').trim().toUpperCase();
        if (!sym) continue;
        const cur = bySymbol.get(sym);
        const website = typeof row.website === 'string' && row.website.trim() ? row.website.trim() : null;
        bySymbol.set(sym, {
          symbol: sym,
          companyName: String(row.companyName || cur?.companyName || sym).trim(),
          companyId: row.id !== undefined ? String(row.id) : cur?.companyId ?? null,
          securityId: row.securityId !== undefined ? String(row.securityId) : cur?.securityId ?? null,
          sector: String(row.sectorName || cur?.sector || getNepseSector(sym)).trim(),
          subSector: typeof row.instrumentType === 'string' ? row.instrumentType : cur?.subSector ?? null,
          officialWebsite: website || cur?.officialWebsite || null,
          irUrl: cur?.irUrl ?? null,
          status: String(row.status || cur?.status || 'Active'),
          lastDiscoveredAt: nowIso,
        });
        fromNepseApi++;
      }
      if (fromNepseApi > 0) break;
    } catch (err) {
      errors.push(`${endpoint}: ${err instanceof Error ? err.message : 'unreachable'}`);
    }
  }

  // Persist into independent annual_company_registry table
  db.transaction(() => {
    for (const c of bySymbol.values()) {
      db.run(
        `INSERT INTO annual_company_registry (
          symbol, company_name, company_id, security_id, sector, sub_sector,
          official_website, ir_url, status, source, last_discovered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol) DO UPDATE SET
          company_name = excluded.company_name,
          company_id = COALESCE(excluded.company_id, annual_company_registry.company_id),
          security_id = COALESCE(excluded.security_id, annual_company_registry.security_id),
          sector = excluded.sector,
          sub_sector = COALESCE(excluded.sub_sector, annual_company_registry.sub_sector),
          official_website = COALESCE(excluded.official_website, annual_company_registry.official_website),
          status = excluded.status,
          last_discovered_at = excluded.last_discovered_at`,
        [
          c.symbol,
          c.companyName,
          c.companyId,
          c.securityId,
          c.sector,
          c.subSector,
          c.officialWebsite,
          c.irUrl,
          c.status,
          fromNepseApi > 0 ? 'nepse_official' : 'existing_company_master',
          nowIso,
        ]
      );
    }
  });

  return {
    discovered: bySymbol.size,
    fromNepseApi,
    fromExistingMaster,
    errors,
  };
}

/**
 * Discovers annual report PDFs for a company across priority sources:
 * 1) NEPSE official disclosures / file download endpoints
 * 2) Company official website & investor relations archives
 */
export async function discoverAnnualReportsForCompany(params: {
  company: AnnualCompanyRecord;
  fetchImpl?: typeof fetch;
}): Promise<{ candidates: DiscoveredAnnualCandidate[]; errors: string[] }> {
  const { company } = params;
  const candidates: DiscoveredAnnualCandidate[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (c: DiscoveredAnnualCandidate) => {
    if (!c.sourceUrl || seen.has(c.sourceUrl)) return;
    seen.add(c.sourceUrl);
    candidates.push(c);
  };

  // Priority 1 & 2: NEPSE official corporate disclosure API (if companyId known)
  if (company.companyId && /^\d+$/.test(company.companyId)) {
    const nepseUrls = [
      `https://nepalstock.com.np/api/nots/application/reports/${company.companyId}`,
      `https://nepalstock.com.np/api/nots/news/media/disclosure?companyId=${company.companyId}`,
    ];
    for (const url of nepseUrls) {
      try {
        const res = await fetchWithRetry(url, {
          timeoutMs: 8_000,
          retries: 1,
          accept: 'application/json',
          fetchImpl: params.fetchImpl,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as unknown;
        const list = Array.isArray(json)
          ? json
          : Array.isArray((json as { content?: unknown[] })?.content)
            ? (json as { content: unknown[] }).content
            : [];
        for (const raw of list) {
          const r = raw as Record<string, unknown>;
          const title = String(r.title || r.reportTitle || r.newsHeadline || '').trim();
          const fileUrl = String(r.filePath || r.documentUrl || r.url || r.attachmentUrl || '').trim();
          if (!fileUrl) continue;
          const absUrl = fileUrl.startsWith('http')
            ? fileUrl
            : `https://nepalstock.com.np/${fileUrl.replace(/^\/+/, '')}`;
          const cls = classifyAnnualDocument(title, absUrl);
          if (!cls.isAnnual) continue;
          pushCandidate({
            symbol: company.symbol,
            title: title || `${company.symbol} ${cls.reportType}`,
            fiscalYear: extractFiscalYearReliable(`${title} ${absUrl}`),
            publicationDate: typeof r.publishedDate === 'string'
              ? r.publishedDate.slice(0, 10)
              : typeof r.addedDate === 'string'
                ? r.addedDate.slice(0, 10)
                : null,
            sourceUrl: absUrl,
            sourceType: url.includes('reports') ? 'nepse_file_service' : 'nepse_disclosure',
            sourcePriority: url.includes('reports') ? 2 : 1,
            reportType: cls.reportType,
            isAudited: cls.isAudited,
            isConsolidated: cls.isConsolidated,
          });
        }
      } catch (err) {
        errors.push(`NEPSE ${company.symbol}: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }
  }

  // Priority 3, 4 & 5: Official company website / IR / annual report archives
  if (company.officialWebsite) {
    try {
      const base = await validatePublicHttpUrl(company.officialWebsite);
      const subPaths = [
        '/annual-reports',
        '/investor-relations',
        '/investors',
        '/financial-reports',
        '/reports',
        '/downloads',
        '/',
      ];
      for (const rel of subPaths) {
        try {
          const pageUrl = new URL(rel, base.origin).toString();
          const res = await fetchWithRetry(pageUrl, {
            timeoutMs: 8_000,
            retries: 0,
            accept: 'text/html,application/xhtml+xml',
            fetchImpl: params.fetchImpl,
          });
          if (!res.ok) continue;
          const html = await res.text();
          const $ = cheerio.load(html);
          $('a[href]').each((_i, el) => {
            const href = ($(el).attr('href') || '').trim();
            const label = $(el).text().replace(/\s+/g, ' ').trim();
            if (!href || !/\.pdf(?:$|[?#])/i.test(href)) return;
            const cls = classifyAnnualDocument(label, href);
            if (!cls.isAnnual) return;
            try {
              const absUrl = new URL(href, pageUrl).toString();
              const parsed = new URL(absUrl);
              if (parsed.hostname !== base.hostname && !parsed.hostname.endsWith(`.${base.hostname}`)) return;
              pushCandidate({
                symbol: company.symbol,
                title: label || `${company.symbol} ${cls.reportType}`,
                fiscalYear: extractFiscalYearReliable(`${label} ${absUrl}`),
                publicationDate: null,
                sourceUrl: absUrl,
                sourceType: rel.includes('investor')
                  ? 'company_ir'
                  : rel.includes('annual')
                    ? 'company_archive'
                    : 'company_official',
                sourcePriority: rel.includes('investor') ? 4 : rel.includes('annual') ? 5 : 3,
                reportType: cls.reportType,
                isAudited: cls.isAudited,
                isConsolidated: cls.isConsolidated,
              });
            } catch {
              // skip invalid URL
            }
          });
          if (candidates.length >= 12) break;
        } catch {
          // continue checking next subpath
        }
      }
    } catch (err) {
      errors.push(`Website ${company.symbol}: ${err instanceof Error ? err.message : 'invalid URL'}`);
    }
  }

  candidates.sort((a, b) => a.sourcePriority - b.sourcePriority);
  return { candidates, errors };
}
