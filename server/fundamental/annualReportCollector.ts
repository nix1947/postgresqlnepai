import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAppDb } from '../db/bootstrap.ts';
import { ConsolidatedDataRepository } from '../db/repositories/consolidatedDataRepository.ts';
import { MarketStore } from '../marketStore.ts';
import { validatePublicHttpUrl } from '../valuation/reportPipeline.ts';
import { FundamentalVault } from './fundamentalVault.ts';
import {
  discoverAndArchiveOfficialAnnualReport,
  extractPdfTextSafe,
  safeArchiveResolve,
} from './knowledgeArchiveService.ts';
import { getNepalFiscalYearCalendarContext, normalizeFiscalYear } from './nepalCalendar.ts';
import { RegulatoryKnowledgeBase } from './regulatoryKnowledgeBase.ts';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export interface AnnualReportSectionsExtracted {
  mdaSummary: string | null;
  auditorReportSummary: string | null;
  corporateGovernanceSummary: string | null;
  businessPerformanceSummary: string | null;
  riskDisclosures: string[];
  futureOutlookSummary: string | null;
}

export function extractAnnualReportSectionsFromText(text: string): AnnualReportSectionsExtracted {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return {
      mdaSummary: null,
      auditorReportSummary: null,
      corporateGovernanceSummary: null,
      businessPerformanceSummary: null,
      riskDisclosures: [],
      futureOutlookSummary: null,
    };
  }

  const grabWindow = (pattern: RegExp, maxLen = 900): string | null => {
    const match = pattern.exec(cleaned);
    if (!match || match.index === undefined) return null;
    return cleaned.slice(match.index, match.index + maxLen).trim();
  };

  const riskMatches = Array.from(
    cleaned.matchAll(/[^.!?]{20,220}\b(?:risk|credit\s*risk|liquidity\s*risk|regulatory\s*risk|market\s*risk|operational\s*risk|npl|uncertainty)\b[^.!?]{0,160}[.!?]/gi)
  )
    .map((m) => m[0].trim())
    .slice(0, 6);

  return {
    mdaSummary: grabWindow(/management\s+discussion\s+(?:and|&)\s+analysis|md\s*&\s*a|directors['’]?\s+report/i),
    auditorReportSummary: grabWindow(/independent\s+auditor['’]?s?\s+report|auditor['’]?s?\s+opinion/i),
    corporateGovernanceSummary: grabWindow(/corporate\s+governance|board\s+of\s+directors|audit\s+committee/i),
    businessPerformanceSummary: grabWindow(/financial\s+highlights|business\s+performance|operational\s+performance|key\s+financial\s+indicators/i),
    riskDisclosures: riskMatches,
    futureOutlookSummary: grabWindow(/future\s+outlook|strategic\s+outlook|way\s+forward|upcoming\s+plans/i),
  };
}

export async function crawlCompanyWebsiteForAnnualReports(params: {
  websiteUrl: string;
  symbol: string;
  fetchImpl?: typeof fetch;
}): Promise<Array<{ url: string; title: string; fiscalYear: string | null; sourceType: 'company_official' }>> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const discovered: Array<{ url: string; title: string; fiscalYear: string | null; sourceType: 'company_official' }> = [];
  const seen = new Set<string>();

  let base: URL;
  try {
    base = await validatePublicHttpUrl(params.websiteUrl);
  } catch {
    return [];
  }

  const candidatePaths = [
    '/',
    '/investors',
    '/investor-relations',
    '/financial-reports',
    '/annual-reports',
    '/reports',
    '/downloads',
  ];

  for (const rel of candidatePaths) {
    try {
      const pageUrl = new URL(rel, base.origin).toString();
      const validatedPage = await validatePublicHttpUrl(pageUrl);
      const res = await fetchImpl(validatedPage.toString(), {
        signal: AbortSignal.timeout(10_000),
        headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml' },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const $ = cheerio.load(html);
      $('a[href]').each((_i, el) => {
        const href = ($(el).attr('href') || '').trim();
        const label = $(el).text().replace(/\s+/g, ' ').trim();
        if (!href) return;
        if (!/\.pdf(?:$|[?#])/i.test(href) && !/annual[\s_-]?report/i.test(`${href} ${label}`)) {
          return;
        }
        try {
          const abs = new URL(href, validatedPage).toString();
          const absParsed = new URL(abs);
          if (absParsed.hostname !== base.hostname && !absParsed.hostname.endsWith(`.${base.hostname}`)) {
            return;
          }
          if (seen.has(abs)) return;
          seen.add(abs);
          const fyMatch = `${label} ${abs}`.match(/(20\d{2}\s*[-/]\s*\d{2,4})/);
          discovered.push({
            url: abs,
            title: label || `${params.symbol} Annual Report`,
            fiscalYear: fyMatch ? normalizeFiscalYear(fyMatch[1]) : null,
            sourceType: 'company_official',
          });
        } catch {
          // ignore malformed link
        }
      });
      if (discovered.length >= 8) break;
    } catch {
      // ignore unreachable subpaths
    }
  }

  return discovered.slice(0, 10);
}

export async function collectAndIndexAnnualReportsForSymbol(params: {
  dataDir: string;
  symbol: string;
  fiscalYear?: string;
  companyWebsite?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{
  symbol: string;
  indexedCount: number;
  discoveredUrls: string[];
  errors: string[];
}> {
  const dataDir = path.resolve(params.dataDir);
  const symbol = params.symbol.trim().toUpperCase();
  const cal = getNepalFiscalYearCalendarContext();
  const targetFy = params.fiscalYear ? normalizeFiscalYear(params.fiscalYear) : cal.latestCompletedFy;
  const db = getAppDb(dataDir);
  const consolidated = new ConsolidatedDataRepository(db);
  const store = new MarketStore(dataDir);
  const vault = new FundamentalVault(dataDir);
  const kb = new RegulatoryKnowledgeBase(dataDir);
  const discoveredUrls: string[] = [];
  const errors: string[] = [];
  let indexedCount = 0;

  // 1. Direct official company website crawl if official website is known
  const profileRow = db.get<{ website: string | null }>(
    'SELECT website FROM company_profiles WHERE symbol = ?',
    [symbol]
  );
  const officialSite = params.companyWebsite || profileRow?.website || null;
  if (officialSite && /^https?:\/\//i.test(officialSite)) {
    try {
      const links = await crawlCompanyWebsiteForAnnualReports({
        websiteUrl: officialSite,
        symbol,
        fetchImpl: params.fetchImpl,
      });
      for (const link of links) {
        discoveredUrls.push(link.url);
        const fy = link.fiscalYear || targetFy;
        let localArchivePath: string | null = null;
        let sha256: string | null = null;
        let extracted: AnnualReportSectionsExtracted = {
          mdaSummary: null,
          auditorReportSummary: null,
          corporateGovernanceSummary: null,
          businessPerformanceSummary: null,
          riskDisclosures: [],
          futureOutlookSummary: null,
        };
        let extractionStatus = 'indexed';

        if (/\.pdf(?:$|[?#])/i.test(link.url) && indexedCount < 2) {
          try {
            const safeDoc = await validatePublicHttpUrl(link.url);
            const fetchImpl = params.fetchImpl ?? fetch;
            const res = await fetchImpl(safeDoc.toString(), {
              signal: AbortSignal.timeout(20_000),
              headers: { 'User-Agent': BROWSER_UA },
            });
            if (res.ok) {
              const buf = Buffer.from(await res.arrayBuffer());
              if (buf.length > 100 && buf.length <= 25 * 1024 * 1024) {
                sha256 = crypto.createHash('sha256').update(buf).digest('hex');
                const archiveRoot = path.resolve(dataDir, 'knowledge-archive');
                const arDir = safeArchiveResolve(archiveRoot, 'annual-reports', symbol);
                fs.mkdirSync(arDir, { recursive: true });
                const fileName = `${symbol}_${fy.replace('/', '-')}_${sha256.slice(0, 8)}.pdf`;
                const absPdf = safeArchiveResolve(arDir, fileName);
                fs.writeFileSync(absPdf, buf);
                localArchivePath = path.relative(process.cwd(), absPdf);
                const text = await extractPdfTextSafe(buf);
                if (text.length > 100) {
                  extracted = extractAnnualReportSectionsFromText(text);
                  extractionStatus = 'extracted';
                }
              }
            }
          } catch (err) {
            errors.push(`PDF fetch ${link.url}: ${err instanceof Error ? err.message : 'failed'}`);
          }
        }

        const startBs = Number.parseInt(fy.slice(0, 4), 10);
        const ok = consolidated.upsertAnnualReport({
          symbol,
          fiscalYear: fy,
          publicationYear: Number.isFinite(startBs) ? startBs - 56 : null,
          title: link.title,
          documentUrl: link.url,
          localArchivePath,
          sha256,
          sourceType: 'company_official',
          sourcePriority: 100,
          mdaSummary: extracted.mdaSummary,
          auditorReportSummary: extracted.auditorReportSummary,
          corporateGovernanceSummary: extracted.corporateGovernanceSummary,
          businessPerformanceSummary: extracted.businessPerformanceSummary,
          riskDisclosuresJson:
            extracted.riskDisclosures.length > 0 ? JSON.stringify(extracted.riskDisclosures) : null,
          futureOutlookSummary: extracted.futureOutlookSummary,
          extractionStatus,
        });
        if (ok) indexedCount++;
      }
    } catch (err) {
      errors.push(`Website crawl ${officialSite}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 2. Fallback/enrichment via existing KnowledgeArchive official discovery pipeline
  try {
    const discovered = await discoverAndArchiveOfficialAnnualReport(store, vault, kb, {
      symbol,
      fiscalYear: targetFy,
      dataDir,
      fetchImpl: params.fetchImpl,
    });
    const docUrl =
      discovered.discoveredWebsiteUrl ||
      discovered.archiveDoc?.sourceUrl ||
      discovered.distillation?.discoveredWebsiteUrl ||
      null;
    if (docUrl) {
      discoveredUrls.push(docUrl);
      const startBs = Number.parseInt(targetFy.slice(0, 4), 10);
      const dist = discovered.distillation;
      const isOfficialHost = officialSite
        ? docUrl.toLowerCase().includes(new URL(officialSite).hostname.toLowerCase())
        : !/sharesansar|nepsealpha|merolagani/i.test(docUrl);
      const ok = consolidated.upsertAnnualReport({
        symbol,
        fiscalYear: targetFy,
        publicationYear: Number.isFinite(startBs) ? startBs - 56 : null,
        title: discovered.archiveDoc?.title || `${symbol} Annual Report ${targetFy}`,
        documentUrl: docUrl,
        localArchivePath: discovered.archiveDoc?.savedFilePath ?? null,
        sha256: discovered.archiveDoc?.sha256 ?? null,
        sourceType: isOfficialHost ? 'company_official' : 'third_party_archive',
        sourcePriority: isOfficialHost ? 100 : 30,
        annualFinancialsJson:
          dist?.dividendAndBonusDeclared?.length || dist?.strategicComparisonVsPriorFy?.length
            ? JSON.stringify({
                dividendAndBonusDeclared: dist.dividendAndBonusDeclared,
                strategicComparisonVsPriorFy: dist.strategicComparisonVsPriorFy,
              })
            : null,
        mdaSummary: dist?.executiveSummary ?? null,
        auditorReportSummary: dist?.auditorAndGovernanceNotes?.join(' | ') || null,
        corporateGovernanceSummary: dist?.managementQualityNotes?.join(' | ') || null,
        businessPerformanceSummary: dist?.growthHighlights?.join(' | ') || null,
        riskDisclosuresJson: dist?.keyRisks ? JSON.stringify(dist.keyRisks) : null,
        futureOutlookSummary: dist?.upcomingBusinessPlans?.join(' | ') || null,
        extractionStatus: dist ? 'extracted' : 'indexed',
      });
      if (ok) indexedCount++;
    }
  } catch (err) {
    errors.push(`Archive discovery: ${err instanceof Error ? err.message : 'failed'}`);
  }

  return {
    symbol,
    indexedCount,
    discoveredUrls: Array.from(new Set(discoveredUrls)),
    errors,
  };
}
