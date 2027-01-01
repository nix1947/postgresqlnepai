import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SqliteDatabase } from '../db/sqliteAdapter.ts';
import { classifySectorGroup, getNepalFiscalYearCalendarContext, normalizeFiscalYear } from '../fundamental/nepalCalendar.ts';
import type { MarketStore } from '../marketStore.ts';
import { getNepseSector } from '../sectors.ts';
import type {
  AnnualAvailabilityRow,
  AnnualBalanceSheetRecord,
  AnnualCashFlowRecord,
  AnnualChangesInEquityRecord,
  AnnualCompanyRecord,
  AnnualCompanyValuationRecord,
  AnnualDashboardSummary,
  AnnualFinancialNotesRecord,
  AnnualFinancialRatiosRecord,
  AnnualIncomeStatementRecord,
  AnnualMonitorStatusResponse,
  AnnualReportDocumentRecord,
  AnnualScreenerQuery,
  AnnualScreenerResponse,
  AnnualScreenerRow,
  AnnualValidationCheckRecord,
  AnnualValuationAssumptions,
} from '../../src/types/annualReportSuite.ts';
import {
  computeAnnualRatiosSeries,
  computeAnnualValuation,
  type AnnualAnalysisSeriesInput,
} from './analysisEngine.ts';
import {
  evaluateCompanyForScreener,
  filterAndSortScreenerRows,
} from './screenerEngine.ts';
import {
  discoverAnnualReportsForCompany,
  discoverMerolaganiAnnualReports,
  discoverNepseCompanies,
  fetchWithRetry,
  MEROLAGANI_ANNUAL_URL,
} from './nepseDiscovery.ts';
import { validatePublicHttpUrl } from '../valuation/reportPipeline.ts';
import {
  ensureAnnualReportDirectories,
  getAnnualExtractedPath,
  getAnnualMetadataPath,
  getAnnualPdfPath,
  safeAnnualResolve,
} from './paths.ts';
import {
  extractPdfPagesText,
  parseAnnualFinancialPackage,
} from './pdfExtractor.ts';

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function parseTrackerCsvRows(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let curRow: string[] = [];
  let curCell = '';
  let inQuotes = false;
  const text = (csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          curCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        curCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      curRow.push(curCell.trim());
      curCell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      curRow.push(curCell.trim());
      if (curRow.some((c) => c.length > 0)) rows.push(curRow);
      curRow = [];
      curCell = '';
    } else {
      curCell += ch;
    }
  }
  if (curCell.length > 0 || curRow.length > 0) {
    curRow.push(curCell.trim());
    if (curRow.some((c) => c.length > 0)) rows.push(curRow);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

export class AnnualReportSuiteService {
  private readonly db: SqliteDatabase;
  private readonly store: MarketStore;
  private readonly projectRoot: string;

  constructor(db: SqliteDatabase, store: MarketStore, projectRoot = process.cwd()) {
    this.db = db;
    this.store = store;
    this.projectRoot = projectRoot;
    ensureAnnualReportDirectories(projectRoot);
  }

  private queryOne<T>(sql: string, params: Array<string | number | null | Uint8Array> = []): T | null {
    const rows = this.db.query<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  public logEvent(params: {
    symbol?: string | null;
    fiscalYear?: string | null;
    documentId?: string | null;
    action: string;
    status: string;
    sourceUrl?: string | null;
    message?: string | null;
    durationMs?: number | null;
  }): void {
    try {
      this.db.run(
        `INSERT INTO annual_report_download_logs (
          id, symbol, fiscal_year, document_id, action, status, source_url, message, duration_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `arl_${crypto.randomUUID()}`,
          params.symbol ?? null,
          params.fiscalYear ?? null,
          params.documentId ?? null,
          params.action,
          params.status,
          params.sourceUrl ?? null,
          params.message ?? null,
          params.durationMs ?? null,
          new Date().toISOString(),
        ]
      );
    } catch {
      // Never break main flow on log write
    }
  }

  public getState<T>(key: string, fallback: T): T {
    try {
      const row = this.queryOne<{ value_json: string }>(
        'SELECT value_json FROM annual_monitor_state WHERE state_key = ?',
        [key]
      );
      return row ? parseJsonSafe<T>(row.value_json, fallback) : fallback;
    } catch {
      return fallback;
    }
  }

  public setState(key: string, value: unknown): void {
    try {
      this.db.run(
        `INSERT INTO annual_monitor_state (state_key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(state_key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
        [key, JSON.stringify(value), new Date().toISOString()]
      );
    } catch {
      // ignore if read-only
    }
  }

  /**
   * Read-only sync of any existing company master rows + already-indexed annual_reports metadata
   * into the independent Annual Report Suite tables (never modifies existing quarterly or annual_reports tables).
   */
  public syncExistingMetadataReadOnly(): { companiesSynced: number; docsImported: number } {
    const nowIso = new Date().toISOString();
    let companiesSynced = 0;
    let docsImported = 0;

    try {
      const syms = this.db.query<{ symbol: string; name: string | null; is_equity: number }>(
        'SELECT symbol, name, is_equity FROM symbols WHERE symbol IS NOT NULL'
      );
      this.db.transaction(() => {
        for (const r of syms) {
          const sym = String(r.symbol || '').trim().toUpperCase();
          if (!sym || r.is_equity === 0) continue;
          this.db.run(
            `INSERT INTO annual_company_registry (
              symbol, company_name, sector, status, source, last_discovered_at
            ) VALUES (?, ?, ?, 'Active', 'existing_company_master', ?)
            ON CONFLICT(symbol) DO NOTHING`,
            [sym, (r.name || sym).trim(), getNepseSector(sym), nowIso]
          );
          companiesSynced++;
        }
      });
    } catch {
      // symbols table optional
    }

    // Mirror existing annual_reports metadata read-only (does NOT touch quarterly tables or source table)
    try {
      const existingDocs = this.db.query<{
        id: string;
        symbol: string;
        fiscal_year: string;
        report_title: string | null;
        document_url: string | null;
        local_pdf_path: string | null;
        content_hash: string | null;
        published_date: string | null;
        extraction_status: string | null;
        source_agency: string | null;
        collected_at: string | null;
      }>(
        `SELECT id, symbol, fiscal_year, report_title, document_url, local_pdf_path,
                content_hash, published_date, extraction_status, source_agency, collected_at
         FROM annual_reports`
      );
      this.db.transaction(() => {
        for (const d of existingDocs) {
          const sym = String(d.symbol || '').trim().toUpperCase();
          const fy = normalizeFiscalYear(String(d.fiscal_year || ''));
          if (!sym || !fy) continue;
          const hasLocal = Boolean(d.local_pdf_path && fs.existsSync(d.local_pdf_path));
          this.db.run(
            `INSERT INTO annual_report_documents (
              id, symbol, fiscal_year, report_type, title, source_priority, source_type,
              source_url, local_path, sha256_hash, publication_date, download_status,
              extraction_status, validation_status, version, last_checked_at, downloaded_at, updated_at
            ) VALUES (?, ?, ?, 'Annual Report', ?, 2, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, ?)
            ON CONFLICT(symbol, fiscal_year, version) DO NOTHING`,
            [
              `ard_${d.id}`,
              sym,
              fy,
              d.report_title || `${sym} Annual Report ${fy}`,
              d.source_agency || 'legacy_annual_reports',
              d.document_url,
              hasLocal ? d.local_pdf_path : null,
              d.content_hash,
              d.published_date,
              hasLocal ? 'downloaded' : d.document_url ? 'pending' : 'pending',
              d.extraction_status === 'extracted' ? 'extracted' : 'pending',
              nowIso,
              d.collected_at,
              nowIso,
            ]
          );
          docsImported++;
        }
      });
    } catch {
      // legacy table optional
    }

    // Mirror existing dividend_history read-only into annual_dividend_history
    try {
      const divs = this.db.query<{
        symbol: string;
        fiscal_year: string;
        bonus_pct: number | null;
        cash_pct: number | null;
        total_pct: number | null;
        announcement_date: string | null;
        book_closure_date: string | null;
      }>(
        `SELECT symbol, fiscal_year, bonus_pct, cash_pct, total_pct, announcement_date, book_closure_date
         FROM dividend_history`
      );
      this.db.transaction(() => {
        for (const d of divs) {
          const sym = String(d.symbol || '').trim().toUpperCase();
          const fy = normalizeFiscalYear(String(d.fiscal_year || ''));
          if (!sym || !fy) continue;
          this.db.run(
            `INSERT INTO annual_dividend_history (
              id, symbol, fiscal_year, bonus_pct, cash_pct, total_pct,
              announcement_date, book_closure_date, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(symbol, fiscal_year) DO UPDATE SET
              bonus_pct = COALESCE(excluded.bonus_pct, annual_dividend_history.bonus_pct),
              cash_pct = COALESCE(excluded.cash_pct, annual_dividend_history.cash_pct),
              total_pct = COALESCE(excluded.total_pct, annual_dividend_history.total_pct),
              updated_at = excluded.updated_at`,
            [
              `adiv_${sym}_${fy}`,
              sym,
              fy,
              d.bonus_pct,
              d.cash_pct,
              d.total_pct,
              d.announcement_date,
              d.book_closure_date,
              nowIso,
            ]
          );
        }
      });
    } catch {
      // dividend_history optional
    }

    return { companiesSynced, docsImported };
  }

  public async syncCompanyDirectory(): Promise<{
    discovered: number;
    fromNepseApi: number;
    fromExistingMaster: number;
    errors: string[];
  }> {
    const start = Date.now();
    const res = await discoverNepseCompanies({ db: this.db });
    this.logEvent({
      action: 'company_directory_refresh',
      status: res.errors.length > 0 && res.fromNepseApi === 0 ? 'warning' : 'success',
      message: `Discovered ${res.discovered} companies (NEPSE API: ${res.fromNepseApi}, Master: ${res.fromExistingMaster})`,
      durationMs: Date.now() - start,
    });
    return res;
  }

  /**
   * Downloads a single annual report PDF into annual_report/raw/{SYMBOL}/{FY}.pdf,
   * detects SHA-256 duplicates/updates (archiving prior versions), writes metadata sidecar,
   * and triggers extraction + normalization + validation.
   */
  /**
   * Returns true if the given (symbol, fiscalYear) is already downloaded, parsed/extracted,
   * and present on disk — so sync operations can safely skip/ignore it.
   */
  public isFiscalYearSynced(symbolRaw: string, fiscalYearRaw: string): boolean {
    const sym = symbolRaw.trim().toUpperCase();
    const fy = normalizeFiscalYear(fiscalYearRaw);
    const row = this.queryOne<{ id: string; local_path: string | null }>(
      `SELECT id, local_path FROM annual_report_documents
       WHERE symbol = ? AND fiscal_year = ?
         AND download_status = 'downloaded'
         AND extraction_status = 'extracted'
       ORDER BY version DESC LIMIT 1`,
      [sym, fy]
    );
    if (!row) return false;
    return Boolean(row.local_path && fs.existsSync(row.local_path));
  }

  public async downloadAndProcessCandidate(params: {
    symbol: string;
    fiscalYear: string;
    title: string;
    sourceUrl: string;
    sourceType: string;
    sourcePriority: number;
    reportType: string;
    publicationDate: string | null;
    isAudited: boolean;
    isConsolidated: boolean;
    skipIfSynced?: boolean;
    fetchImpl?: typeof fetch;
  }): Promise<{
    status: 'downloaded' | 'skipped_duplicate' | 'already_synced' | 'failed';
    documentId: string;
    message: string;
  }> {
    const start = Date.now();
    const sym = params.symbol.trim().toUpperCase();
    const fy = normalizeFiscalYear(params.fiscalYear);
    const nowIso = new Date().toISOString();
    const paths = ensureAnnualReportDirectories(this.projectRoot);

    // Skip already-synced (symbol, FY) unless explicitly forced
    if (params.skipIfSynced !== false && this.isFiscalYearSynced(sym, fy)) {
      const existing = this.queryOne<{ id: string }>(
        'SELECT id FROM annual_report_documents WHERE symbol = ? AND fiscal_year = ? ORDER BY version DESC LIMIT 1',
        [sym, fy]
      );
      return {
        status: 'already_synced',
        documentId: existing?.id ?? '',
        message: `${sym} ${fy} already synced (downloaded & extracted) — skipped.`,
      };
    }

    try {
      // Validate URL against SSRF before downloading
      await validatePublicHttpUrl(params.sourceUrl);
      const res = await fetchWithRetry(params.sourceUrl, {
        timeoutMs: 25_000,
        retries: 2,
        accept: 'application/pdf,application/octet-stream,*/*',
        fetchImpl: params.fetchImpl,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length < 512 || buf.subarray(0, 4).toString('ascii') !== '%PDF') {
        throw new Error('Downloaded file is not a valid PDF document');
      }

      const hash = sha256Hex(buf);
      const existingSameHash = this.queryOne<{ id: string }>(
        'SELECT id FROM annual_report_documents WHERE symbol = ? AND fiscal_year = ? AND sha256_hash = ?',
        [sym, fy, hash]
      );
      if (existingSameHash) {
        this.db.run(
          'UPDATE annual_report_documents SET last_checked_at = ?, updated_at = ? WHERE id = ?',
          [nowIso, nowIso, existingSameHash.id]
        );
        return {
          status: 'skipped_duplicate',
          documentId: existingSameHash.id,
          message: `Skipped duplicate PDF (SHA-256 unchanged) for ${sym} ${fy}.`,
        };
      }

      const maxVerRow = this.queryOne<{ max_v: number | null; local_path: string | null }>(
        'SELECT MAX(version) AS max_v, local_path FROM annual_report_documents WHERE symbol = ? AND fiscal_year = ?',
        [sym, fy]
      );
      const nextVersion = (maxVerRow?.max_v ?? 0) + 1;

      const pdfPath = getAnnualPdfPath(sym, fy, this.projectRoot);
      if (fs.existsSync(pdfPath) && nextVersion > 1) {
        const archivePath = safeAnnualResolve(
          paths.archive,
          `${sym}_${fy.replace(/\//g, '-')}_v${nextVersion - 1}.pdf`
        );
        fs.copyFileSync(pdfPath, archivePath);
      }
      fs.writeFileSync(pdfPath, buf);

      const docId = `ard_${sym}_${fy.replace(/\//g, '-')}_v${nextVersion}`;
      const metaPath = getAnnualMetadataPath(sym, fy, this.projectRoot);
      fs.writeFileSync(
        metaPath,
        JSON.stringify(
          {
            documentId: docId,
            symbol: sym,
            fiscalYear: fy,
            title: params.title,
            sourceUrl: params.sourceUrl,
            sourceType: params.sourceType,
            publicationDate: params.publicationDate,
            sha256Hash: hash,
            sizeBytes: buf.length,
            version: nextVersion,
            downloadedAt: nowIso,
          },
          null,
          2
        )
      );

      this.db.run(
        `INSERT INTO annual_company_registry (
          symbol, company_name, sector, status, source, last_discovered_at
        ) VALUES (?, ?, ?, 'Active', ?, ?)
        ON CONFLICT(symbol) DO NOTHING`,
        [sym, sym, getNepseSector(sym), params.sourceType, nowIso]
      );

      this.db.run(
        `INSERT INTO annual_report_documents (
          id, symbol, fiscal_year, report_type, title, source_priority, source_type,
          source_url, local_path, sha256_hash, publication_date, download_status,
          extraction_status, validation_status, is_consolidated, is_audited,
          version, last_checked_at, downloaded_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'downloaded', 'pending', 'pending', ?, ?, ?, ?, ?, ?)
        ON CONFLICT(symbol, fiscal_year, version) DO UPDATE SET
          local_path = excluded.local_path,
          sha256_hash = excluded.sha256_hash,
          download_status = 'downloaded',
          downloaded_at = excluded.downloaded_at,
          updated_at = excluded.updated_at`,
        [
          docId,
          sym,
          fy,
          params.reportType,
          params.title,
          params.sourcePriority,
          params.sourceType,
          params.sourceUrl,
          pdfPath,
          hash,
          params.publicationDate,
          params.isConsolidated ? 1 : 0,
          params.isAudited ? 1 : 0,
          nextVersion,
          nowIso,
          nowIso,
          nowIso,
        ]
      );

      await this.extractDocumentById(docId);
      this.logEvent({
        symbol: sym,
        fiscalYear: fy,
        documentId: docId,
        action: 'download_and_extract',
        status: 'success',
        sourceUrl: params.sourceUrl,
        message: `Downloaded v${nextVersion} (${Math.round(buf.length / 1024)} KB)`,
        durationMs: Date.now() - start,
      });
      return { status: 'downloaded', documentId: docId, message: `Downloaded ${sym} ${fy} v${nextVersion}` };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Download failed';
      const failId = `ard_${sym}_${fy.replace(/\//g, '-')}_v1`;
      this.db.run(
        `INSERT INTO annual_report_documents (
          id, symbol, fiscal_year, report_type, title, source_priority, source_type,
          source_url, download_status, extraction_status, validation_status, error_message,
          version, last_checked_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'failed', 'pending', 'pending', ?, 1, ?, ?)
        ON CONFLICT(symbol, fiscal_year, version) DO UPDATE SET
          download_status = CASE WHEN annual_report_documents.download_status = 'downloaded' THEN 'downloaded' ELSE 'failed' END,
          error_message = excluded.error_message,
          last_checked_at = excluded.last_checked_at,
          updated_at = excluded.updated_at`,
        [
          failId,
          sym,
          fy,
          params.reportType,
          params.title,
          params.sourcePriority,
          params.sourceType,
          params.sourceUrl,
          msg,
          nowIso,
          nowIso,
        ]
      );
      this.logEvent({
        symbol: sym,
        fiscalYear: fy,
        documentId: failId,
        action: 'download',
        status: 'failed',
        sourceUrl: params.sourceUrl,
        message: msg,
        durationMs: Date.now() - start,
      });
      return { status: 'failed', documentId: failId, message: msg };
    }
  }

  public async extractDocumentById(documentId: string): Promise<void> {
    const doc = this.queryOne<{
      id: string;
      symbol: string;
      fiscal_year: string;
      local_path: string | null;
      source_url: string | null;
    }>('SELECT id, symbol, fiscal_year, local_path, source_url FROM annual_report_documents WHERE id = ?', [documentId]);
    if (!doc || !doc.local_path || !fs.existsSync(doc.local_path)) return;

    const nowIso = new Date().toISOString();
    try {
      const { pages, pageCount } = await extractPdfPagesText(doc.local_path);
      if (pages.length === 0) {
        this.db.run(
          `UPDATE annual_report_documents
           SET extraction_status = 'manual_review', error_message = ?, page_count = ?, updated_at = ?
           WHERE id = ?`,
          ['No selectable text found (likely scanned PDF — OCR/manual review needed).', pageCount, nowIso, doc.id]
        );
        return;
      }

      const pkg = parseAnnualFinancialPackage(pages, pageCount);
      const outPath = getAnnualExtractedPath(doc.symbol, doc.fiscal_year, this.projectRoot);
      fs.writeFileSync(outPath, JSON.stringify({ documentId: doc.id, symbol: doc.symbol, fiscalYear: doc.fiscal_year, ...pkg }, null, 2));

      const hasErrors = pkg.validations.some((v) => v.status === 'error');
      const overallVal = hasErrors
        ? 'error'
        : pkg.validations.some((v) => v.status === 'warning')
          ? 'warning'
          : 'valid';
      const bs = pkg.balanceSheet;
      const is = pkg.incomeStatement;
      const cf = pkg.cashFlow;
      const eq = pkg.changesInEquity;
      const nt = pkg.notes;
      const scope = pkg.isConsolidated ? 'consolidated' : 'standalone';

      this.db.transaction(() => {
        this.db.run(
          `INSERT INTO annual_financial_statements (
            id, document_id, symbol, fiscal_year, statement_scope, is_consolidated, is_audited,
            reporting_currency, reporting_unit, source_url, extracted_at, validation_status, manual_review
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'NPR', ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year, statement_scope) DO UPDATE SET
            document_id = excluded.document_id,
            reporting_unit = excluded.reporting_unit,
            extracted_at = excluded.extracted_at,
            validation_status = excluded.validation_status`,
          [
            `afs_${doc.symbol}_${doc.fiscal_year}_${scope}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            scope,
            pkg.isConsolidated ? 1 : 0,
            pkg.isAudited ? 1 : 0,
            pkg.reportingUnit,
            doc.source_url,
            nowIso,
            overallVal,
            hasErrors ? 1 : 0,
          ]
        );

        this.db.run(
          `INSERT INTO annual_balance_sheet (
            id, document_id, symbol, fiscal_year, is_consolidated, is_audited, reporting_unit,
            total_assets, current_assets, non_current_assets, cash_and_equivalents, investments,
            loans_and_receivables, property_plant_equipment, intangible_assets, total_liabilities,
            borrowings, deposits, current_liabilities, non_current_liabilities, share_capital,
            reserves, retained_earnings, total_equity, raw_labels_json, page_refs_json,
            validation_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'rupees', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year, is_consolidated) DO UPDATE SET
            document_id = excluded.document_id,
            is_audited = excluded.is_audited,
            total_assets = excluded.total_assets,
            current_assets = excluded.current_assets,
            non_current_assets = excluded.non_current_assets,
            cash_and_equivalents = excluded.cash_and_equivalents,
            investments = excluded.investments,
            loans_and_receivables = excluded.loans_and_receivables,
            property_plant_equipment = excluded.property_plant_equipment,
            intangible_assets = excluded.intangible_assets,
            total_liabilities = excluded.total_liabilities,
            borrowings = excluded.borrowings,
            deposits = excluded.deposits,
            current_liabilities = excluded.current_liabilities,
            non_current_liabilities = excluded.non_current_liabilities,
            share_capital = excluded.share_capital,
            reserves = excluded.reserves,
            retained_earnings = excluded.retained_earnings,
            total_equity = excluded.total_equity,
            raw_labels_json = excluded.raw_labels_json,
            page_refs_json = excluded.page_refs_json,
            validation_status = excluded.validation_status,
            updated_at = excluded.updated_at`,
          [
            `abs_${doc.symbol}_${doc.fiscal_year}_${pkg.isConsolidated ? 1 : 0}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            pkg.isConsolidated ? 1 : 0,
            pkg.isAudited ? 1 : 0,
            bs.totalAssets ?? null,
            bs.currentAssets ?? null,
            bs.nonCurrentAssets ?? null,
            bs.cashAndEquivalents ?? null,
            bs.investments ?? null,
            bs.loansAndReceivables ?? null,
            bs.propertyPlantEquipment ?? null,
            bs.intangibleAssets ?? null,
            bs.totalLiabilities ?? null,
            bs.borrowings ?? null,
            bs.deposits ?? null,
            bs.currentLiabilities ?? null,
            bs.nonCurrentLiabilities ?? null,
            bs.shareCapital ?? null,
            bs.reserves ?? null,
            bs.retainedEarnings ?? null,
            bs.totalEquity ?? null,
            JSON.stringify(bs.rawLabelsJson ?? {}),
            JSON.stringify(bs.pageRefsJson ?? {}),
            overallVal,
            nowIso,
          ]
        );

        this.db.run(
          `INSERT INTO annual_income_statement (
            id, document_id, symbol, fiscal_year, is_consolidated, is_audited, reporting_unit,
            revenue, operating_revenue, other_income, investment_income, interest_income,
            net_interest_income, premium_income, operating_expenses, employee_expenses,
            finance_costs, depreciation, impairment, tax_expenses, ebitda, profit_before_tax,
            profit_after_tax, eps, raw_labels_json, page_refs_json, validation_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'rupees', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year, is_consolidated) DO UPDATE SET
            document_id = excluded.document_id,
            is_audited = excluded.is_audited,
            revenue = excluded.revenue,
            operating_revenue = excluded.operating_revenue,
            other_income = excluded.other_income,
            investment_income = excluded.investment_income,
            interest_income = excluded.interest_income,
            net_interest_income = excluded.net_interest_income,
            premium_income = excluded.premium_income,
            operating_expenses = excluded.operating_expenses,
            employee_expenses = excluded.employee_expenses,
            finance_costs = excluded.finance_costs,
            depreciation = excluded.depreciation,
            impairment = excluded.impairment,
            tax_expenses = excluded.tax_expenses,
            ebitda = excluded.ebitda,
            profit_before_tax = excluded.profit_before_tax,
            profit_after_tax = excluded.profit_after_tax,
            eps = excluded.eps,
            raw_labels_json = excluded.raw_labels_json,
            page_refs_json = excluded.page_refs_json,
            validation_status = excluded.validation_status,
            updated_at = excluded.updated_at`,
          [
            `ais_${doc.symbol}_${doc.fiscal_year}_${pkg.isConsolidated ? 1 : 0}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            pkg.isConsolidated ? 1 : 0,
            pkg.isAudited ? 1 : 0,
            is.revenue ?? null,
            is.operatingRevenue ?? null,
            is.otherIncome ?? null,
            is.investmentIncome ?? null,
            is.interestIncome ?? null,
            is.netInterestIncome ?? null,
            is.premiumIncome ?? null,
            is.operatingExpenses ?? null,
            is.employeeExpenses ?? null,
            is.financeCosts ?? null,
            is.depreciation ?? null,
            is.impairment ?? null,
            is.taxExpenses ?? null,
            is.ebitda ?? null,
            is.profitBeforeTax ?? null,
            is.profitAfterTax ?? null,
            is.eps ?? null,
            JSON.stringify(is.rawLabelsJson ?? {}),
            JSON.stringify(is.pageRefsJson ?? {}),
            overallVal,
            nowIso,
          ]
        );

        this.db.run(
          `INSERT INTO annual_cash_flow (
            id, document_id, symbol, fiscal_year, is_consolidated, reporting_unit,
            operating_cash_flow, investing_cash_flow, financing_cash_flow, net_cash_change,
            opening_cash, closing_cash, raw_labels_json, page_refs_json, validation_status, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'rupees', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year, is_consolidated) DO UPDATE SET
            document_id = excluded.document_id,
            operating_cash_flow = excluded.operating_cash_flow,
            investing_cash_flow = excluded.investing_cash_flow,
            financing_cash_flow = excluded.financing_cash_flow,
            net_cash_change = excluded.net_cash_change,
            opening_cash = excluded.opening_cash,
            closing_cash = excluded.closing_cash,
            raw_labels_json = excluded.raw_labels_json,
            page_refs_json = excluded.page_refs_json,
            validation_status = excluded.validation_status,
            updated_at = excluded.updated_at`,
          [
            `acf_${doc.symbol}_${doc.fiscal_year}_${pkg.isConsolidated ? 1 : 0}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            pkg.isConsolidated ? 1 : 0,
            cf.operatingCashFlow ?? null,
            cf.investingCashFlow ?? null,
            cf.financingCashFlow ?? null,
            cf.netCashChange ?? null,
            cf.openingCash ?? null,
            cf.closingCash ?? null,
            JSON.stringify(cf.rawLabelsJson ?? {}),
            JSON.stringify(cf.pageRefsJson ?? {}),
            overallVal,
            nowIso,
          ]
        );

        this.db.run(
          `INSERT INTO annual_changes_in_equity (
            id, document_id, symbol, fiscal_year, reporting_unit, opening_share_capital,
            share_issuance, bonus_shares, rights_shares, dividend_distribution,
            reserve_movements, retained_earnings, profit_for_year, closing_equity,
            raw_labels_json, page_refs_json, validation_status, updated_at
          ) VALUES (?, ?, ?, ?, 'rupees', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year) DO UPDATE SET
            document_id = excluded.document_id,
            closing_equity = COALESCE(excluded.closing_equity, annual_changes_in_equity.closing_equity),
            updated_at = excluded.updated_at`,
          [
            `ace_${doc.symbol}_${doc.fiscal_year}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            eq.openingShareCapital ?? null,
            eq.shareIssuance ?? null,
            eq.bonusShares ?? null,
            eq.rightsShares ?? null,
            eq.dividendDistribution ?? null,
            eq.reserveMovements ?? null,
            eq.retainedEarnings ?? null,
            eq.profitForYear ?? null,
            eq.closingEquity ?? null,
            JSON.stringify(eq.rawLabelsJson ?? {}),
            JSON.stringify(eq.pageRefsJson ?? {}),
            overallVal,
            nowIso,
          ]
        );

        this.db.run(
          `INSERT INTO annual_financial_notes (
            id, document_id, symbol, fiscal_year, investments_note, borrowings_note, related_party_note,
            contingent_liabilities_note, provisions_note, npl_pct, car_pct, cost_of_funds_pct,
            net_interest_margin_pct, claims_ratio_pct, solvency_ratio, insurance_contract_liabilities,
            generation_capacity_mw, segment_reporting_note, accounting_policies_note, risk_exposures_note,
            auditor_name, audit_opinion, emphasis_of_matter, key_audit_matters, going_concern_obs,
            page_refs_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year) DO UPDATE SET
            document_id = excluded.document_id,
            auditor_name = COALESCE(excluded.auditor_name, annual_financial_notes.auditor_name),
            audit_opinion = COALESCE(excluded.audit_opinion, annual_financial_notes.audit_opinion),
            updated_at = excluded.updated_at`,
          [
            `afn_${doc.symbol}_${doc.fiscal_year}`,
            doc.id,
            doc.symbol,
            doc.fiscal_year,
            nt.investmentsNote ?? null,
            nt.borrowingsNote ?? null,
            nt.relatedPartyNote ?? null,
            nt.contingentLiabilitiesNote ?? null,
            nt.provisionsNote ?? null,
            nt.nplPct ?? null,
            nt.carPct ?? null,
            nt.costOfFundsPct ?? null,
            nt.netInterestMarginPct ?? null,
            nt.claimsRatioPct ?? null,
            nt.solvencyRatio ?? null,
            nt.insuranceContractLiabilities ?? null,
            nt.generationCapacityMw ?? null,
            nt.segmentReportingNote ?? null,
            nt.accountingPoliciesNote ?? null,
            nt.riskExposuresNote ?? null,
            nt.auditorName ?? null,
            nt.auditOpinion ?? null,
            nt.emphasisOfMatter ?? null,
            nt.keyAuditMatters ?? null,
            nt.goingConcernObs ?? null,
            JSON.stringify(nt.pageRefsJson ?? {}),
            nowIso,
          ]
        );

        this.db.run('DELETE FROM annual_data_validation WHERE document_id = ?', [doc.id]);
        for (const v of pkg.validations) {
          this.db.run(
            `INSERT INTO annual_data_validation (
              id, document_id, symbol, fiscal_year, check_name, status,
              expected_value, actual_value, diff_value, message, checked_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `adv_${crypto.randomUUID()}`,
              doc.id,
              doc.symbol,
              doc.fiscal_year,
              v.checkName,
              v.status,
              v.expectedValue,
              v.actualValue,
              v.diffValue,
              v.message,
              nowIso,
            ]
          );
        }

        this.db.run(
          `UPDATE annual_report_documents
           SET extraction_status = 'extracted',
               validation_status = ?,
               reporting_unit = ?,
               is_consolidated = ?,
               is_audited = ?,
               page_count = ?,
               error_message = NULL,
               updated_at = ?
           WHERE id = ?`,
          [overallVal, pkg.reportingUnit, pkg.isConsolidated ? 1 : 0, pkg.isAudited ? 1 : 0, pageCount, nowIso, doc.id]
        );
      });

      this.recomputeAnalyticsForSymbol(doc.symbol);
    } catch (err) {
      this.db.run(
        `UPDATE annual_report_documents
         SET extraction_status = 'failed', error_message = ?, updated_at = ?
         WHERE id = ?`,
        [err instanceof Error ? err.message : 'Extraction failed', nowIso, doc.id]
      );
    }
  }

  private getLatestMarketPrice(symbol: string): { price: number | null; date: string | null } {
    try {
      const dates = this.store.getDates();
      if (dates.length === 0) return { price: null, date: null };
      const latest = dates[dates.length - 1];
      const rows = this.store.getDayPrices(latest, false);
      const match = rows.find((r) => r.symbol.toUpperCase() === symbol.toUpperCase());
      if (match && match.close > 0) return { price: match.close, date: latest };
    } catch {
      // ignore if store empty
    }
    return { price: null, date: null };
  }

  public recomputeAnalyticsForSymbol(
    symbolRaw: string,
    valuationOverrides: Partial<AnnualValuationAssumptions> = {}
  ): { ratios: AnnualFinancialRatiosRecord[]; valuations: AnnualCompanyValuationRecord[] } {
    const symbol = symbolRaw.trim().toUpperCase();
    const sector = getNepseSector(symbol);
    const { sectorGroup } = classifySectorGroup(symbol, undefined, sector);
    const bsRows = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_balance_sheet WHERE symbol = ? ORDER BY fiscal_year ASC',
      [symbol]
    );
    const isRows = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_income_statement WHERE symbol = ? ORDER BY fiscal_year ASC',
      [symbol]
    );
    const cfRows = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_cash_flow WHERE symbol = ? ORDER BY fiscal_year ASC',
      [symbol]
    );
    const divRows = this.db.query<{ fiscal_year: string; cash_pct: number | null; total_pct: number | null }>(
      'SELECT fiscal_year, cash_pct, total_pct FROM annual_dividend_history WHERE symbol = ?',
      [symbol]
    );

    const fies = Array.from(
      new Set([
        ...bsRows.map((r) => String(r.fiscal_year)),
        ...isRows.map((r) => String(r.fiscal_year)),
        ...cfRows.map((r) => String(r.fiscal_year)),
      ])
    ).sort();

    const priceSnap = this.getLatestMarketPrice(symbol);
    const inputs: AnnualAnalysisSeriesInput[] = fies.map((fy) => {
      const b = bsRows.find((r) => r.fiscal_year === fy) ?? null;
      const i = isRows.find((r) => r.fiscal_year === fy) ?? null;
      const c = cfRows.find((r) => r.fiscal_year === fy) ?? null;
      const d = divRows.find((r) => r.fiscal_year === fy) ?? null;
      return {
        symbol,
        sectorGroup,
        fiscalYear: fy,
        bs: b
          ? {
              totalAssets: b.total_assets as number | null,
              currentAssets: b.current_assets as number | null,
              nonCurrentAssets: b.non_current_assets as number | null,
              cashAndEquivalents: b.cash_and_equivalents as number | null,
              investments: b.investments as number | null,
              loansAndReceivables: b.loans_and_receivables as number | null,
              totalLiabilities: b.total_liabilities as number | null,
              borrowings: b.borrowings as number | null,
              currentLiabilities: b.current_liabilities as number | null,
              shareCapital: b.share_capital as number | null,
              totalEquity: b.total_equity as number | null,
            }
          : null,
        is: i
          ? {
              revenue: i.revenue as number | null,
              operatingRevenue: i.operating_revenue as number | null,
              interestIncome: i.interest_income as number | null,
              investmentIncome: i.investment_income as number | null,
              premiumIncome: i.premium_income as number | null,
              operatingExpenses: i.operating_expenses as number | null,
              financeCosts: i.finance_costs as number | null,
              ebitda: i.ebitda as number | null,
              profitBeforeTax: i.profit_before_tax as number | null,
              profitAfterTax: i.profit_after_tax as number | null,
              eps: i.eps as number | null,
            }
          : null,
        cf: c ? { operatingCashFlow: c.operating_cash_flow as number | null } : null,
        dividendTotalPct: d?.total_pct ?? null,
        cashDividendPct: d?.cash_pct ?? null,
        marketPrice: priceSnap.price,
        marketPriceDate: priceSnap.date,
      };
    });

    const ratios = computeAnnualRatiosSeries(inputs);
    const valuations = inputs.map((inp) => computeAnnualValuation(inp, valuationOverrides));
    const nowIso = new Date().toISOString();

    this.db.transaction(() => {
      for (const r of ratios) {
        this.db.run(
          `INSERT INTO annual_financial_ratios (
            id, symbol, fiscal_year, sector_group, roe_pct, roa_pct, roic_pct,
            gross_margin_pct, operating_margin_pct, net_margin_pct, roi_pct,
            revenue_growth_pct, eps_growth_pct, net_profit_growth_pct, book_value_growth_pct,
            dividend_growth_pct, cagr_3y_profit_pct, cagr_5y_profit_pct, cagr_10y_profit_pct,
            debt_to_equity, current_ratio, quick_ratio, interest_coverage, ocf_to_net_profit,
            cash_flow_growth_pct, asset_turnover, inventory_turnover, receivables_turnover,
            working_capital_efficiency, not_applicable_fields_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year) DO UPDATE SET
            sector_group = excluded.sector_group,
            roe_pct = excluded.roe_pct,
            roa_pct = excluded.roa_pct,
            roic_pct = excluded.roic_pct,
            gross_margin_pct = excluded.gross_margin_pct,
            operating_margin_pct = excluded.operating_margin_pct,
            net_margin_pct = excluded.net_margin_pct,
            roi_pct = excluded.roi_pct,
            revenue_growth_pct = excluded.revenue_growth_pct,
            eps_growth_pct = excluded.eps_growth_pct,
            net_profit_growth_pct = excluded.net_profit_growth_pct,
            book_value_growth_pct = excluded.book_value_growth_pct,
            dividend_growth_pct = excluded.dividend_growth_pct,
            cagr_3y_profit_pct = excluded.cagr_3y_profit_pct,
            cagr_5y_profit_pct = excluded.cagr_5y_profit_pct,
            cagr_10y_profit_pct = excluded.cagr_10y_profit_pct,
            debt_to_equity = excluded.debt_to_equity,
            current_ratio = excluded.current_ratio,
            quick_ratio = excluded.quick_ratio,
            interest_coverage = excluded.interest_coverage,
            ocf_to_net_profit = excluded.ocf_to_net_profit,
            cash_flow_growth_pct = excluded.cash_flow_growth_pct,
            asset_turnover = excluded.asset_turnover,
            inventory_turnover = excluded.inventory_turnover,
            receivables_turnover = excluded.receivables_turnover,
            working_capital_efficiency = excluded.working_capital_efficiency,
            not_applicable_fields_json = excluded.not_applicable_fields_json,
            updated_at = excluded.updated_at`,
          [
            `afr_${r.symbol}_${r.fiscalYear}`,
            r.symbol,
            r.fiscalYear,
            r.sectorGroup,
            r.roePct,
            r.roaPct,
            r.roicPct,
            r.grossMarginPct,
            r.operatingMarginPct,
            r.netMarginPct,
            r.roiPct,
            r.revenueGrowthPct,
            r.epsGrowthPct,
            r.netProfitGrowthPct,
            r.bookValueGrowthPct,
            r.dividendGrowthPct,
            r.cagr3yProfitPct,
            r.cagr5yProfitPct,
            r.cagr10yProfitPct,
            r.debtToEquity,
            r.currentRatio,
            r.quickRatio,
            r.interestCoverage,
            r.ocfToNetProfit,
            r.cashFlowGrowthPct,
            r.assetTurnover,
            r.inventoryTurnover,
            r.receivablesTurnover,
            r.workingCapitalEfficiency,
            JSON.stringify(r.notApplicableFields),
            nowIso,
          ]
        );
      }

      for (const v of valuations) {
        this.db.run(
          `INSERT INTO annual_company_valuation (
            id, symbol, fiscal_year, sector_group, sector_method, market_price, market_price_date,
            outstanding_shares, eps, bvps, pe_ratio, pb_ratio, ev_to_ebitda, dividend_yield_pct,
            market_cap_npr, enterprise_value_npr, dcf_value, ddm_value, residual_income_value,
            intrinsic_value, margin_of_safety_pct, assumptions_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol, fiscal_year) DO UPDATE SET
            sector_group = excluded.sector_group,
            sector_method = excluded.sector_method,
            market_price = excluded.market_price,
            market_price_date = excluded.market_price_date,
            outstanding_shares = excluded.outstanding_shares,
            eps = excluded.eps,
            bvps = excluded.bvps,
            pe_ratio = excluded.pe_ratio,
            pb_ratio = excluded.pb_ratio,
            ev_to_ebitda = excluded.ev_to_ebitda,
            dividend_yield_pct = excluded.dividend_yield_pct,
            market_cap_npr = excluded.market_cap_npr,
            enterprise_value_npr = excluded.enterprise_value_npr,
            dcf_value = excluded.dcf_value,
            ddm_value = excluded.ddm_value,
            residual_income_value = excluded.residual_income_value,
            intrinsic_value = excluded.intrinsic_value,
            margin_of_safety_pct = excluded.margin_of_safety_pct,
            assumptions_json = excluded.assumptions_json,
            updated_at = excluded.updated_at`,
          [
            `acv_${v.symbol}_${v.fiscalYear}`,
            v.symbol,
            v.fiscalYear,
            v.sectorGroup,
            v.sectorMethod,
            v.marketPrice,
            v.marketPriceDate,
            v.outstandingShares,
            v.eps,
            v.bvps,
            v.peRatio,
            v.pbRatio,
            v.evToEbitda,
            v.dividendYieldPct,
            v.marketCapNpr,
            v.enterpriseValueNpr,
            v.dcfValue,
            v.ddmValue,
            v.residualIncomeValue,
            v.intrinsicValue,
            v.marginOfSafetyPct,
            JSON.stringify(v.assumptions),
            nowIso,
          ]
        );
      }
    });

    return { ratios, valuations };
  }

  /**
   * Executes a full incremental discovery/download/extraction scan across listed companies.
   * Marks unpublished companies as "Pending / Not Yet Available" and retries failed/pending reports on subsequent scans.
   */
  public async syncMissingForSymbolFy(params: {
    symbol: string;
    fiscalYear?: string;
    pdfUrl?: string;
    title?: string;
    source?: string;
    publicationDate?: string | null;
    fetchImpl?: typeof fetch;
  }): Promise<{
    status: 'already_synced' | 'downloaded' | 'skipped_duplicate' | 'pending' | 'failed';
    symbol: string;
    fiscalYear: string | null;
    newlyDownloaded: number;
    skippedAlreadySynced: number;
    message: string;
  }> {
    const sym = params.symbol.trim().toUpperCase();
    const targetFy = params.fiscalYear ? normalizeFiscalYear(params.fiscalYear) : undefined;

    if (targetFy && this.isFiscalYearSynced(sym, targetFy)) {
      return {
        status: 'already_synced',
        symbol: sym,
        fiscalYear: targetFy,
        newlyDownloaded: 0,
        skippedAlreadySynced: 1,
        message: `${sym} ${targetFy} is already synced — button ignored.`,
      };
    }

    if (params.pdfUrl && targetFy) {
      const dl = await this.downloadAndProcessCandidate({
        symbol: sym,
        fiscalYear: targetFy,
        title: params.title || `${sym} Annual Report ${targetFy}`,
        sourceUrl: params.pdfUrl,
        sourceType: params.source || 'tracker_import',
        sourcePriority: 3,
        reportType: 'Annual Report',
        publicationDate: params.publicationDate ?? null,
        isAudited: true,
        isConsolidated: false,
        skipIfSynced: true,
        fetchImpl: params.fetchImpl,
      });
      return {
        status: dl.status === 'failed' ? 'failed' : dl.status,
        symbol: sym,
        fiscalYear: targetFy,
        newlyDownloaded: dl.status === 'downloaded' ? 1 : 0,
        skippedAlreadySynced: dl.status === 'already_synced' ? 1 : 0,
        message: dl.message,
      };
    }

    // Discover from BOTH company official website AND Merolagani centralized feed
    const regRow = this.queryOne<{
      symbol: string;
      company_name: string;
      company_id: string | null;
      security_id: string | null;
      sector: string;
      sub_sector: string | null;
      official_website: string | null;
      ir_url: string | null;
      status: string;
      last_discovered_at: string;
    }>('SELECT * FROM annual_company_registry WHERE symbol = ?', [sym]);

    const company: AnnualCompanyRecord = regRow
      ? {
          symbol: regRow.symbol,
          companyName: regRow.company_name,
          companyId: regRow.company_id,
          securityId: regRow.security_id,
          sector: regRow.sector,
          subSector: regRow.sub_sector,
          officialWebsite: regRow.official_website,
          irUrl: regRow.ir_url,
          status: regRow.status,
          lastDiscoveredAt: regRow.last_discovered_at,
        }
      : {
          symbol: sym,
          companyName: sym,
          companyId: null,
          securityId: null,
          sector: getNepseSector(sym),
          subSector: null,
          officialWebsite: null,
          irUrl: null,
          status: 'Active',
          lastDiscoveredAt: new Date().toISOString(),
        };

    const { candidates, errors } = await discoverAnnualReportsForCompany({
      company,
      includeMerolaganiFetch: true,
      fetchImpl: params.fetchImpl,
    });

    const filtered = targetFy
      ? candidates.filter((c) => !c.fiscalYear || normalizeFiscalYear(c.fiscalYear) === targetFy)
      : candidates;

    if (filtered.length === 0) {
      return {
        status: 'pending',
        symbol: sym,
        fiscalYear: targetFy ?? null,
        newlyDownloaded: 0,
        skippedAlreadySynced: 0,
        message:
          errors.length > 0
            ? `No annual PDF found yet for ${sym}${targetFy ? ` ${targetFy}` : ''} (${errors[0]}).`
            : `Pending / Not Yet Available for ${sym}${targetFy ? ` ${targetFy}` : ''}.`,
      };
    }

    let newlyDownloaded = 0;
    let skippedAlreadySynced = 0;
    let lastStatus: 'already_synced' | 'downloaded' | 'skipped_duplicate' | 'pending' | 'failed' = 'pending';
    let lastMsg = '';

    for (const cand of filtered) {
      const fy = cand.fiscalYear ? normalizeFiscalYear(cand.fiscalYear) : targetFy;
      if (!fy) continue;
      if (this.isFiscalYearSynced(sym, fy)) {
        skippedAlreadySynced++;
        lastStatus = 'already_synced';
        lastMsg = `${sym} ${fy} already synced — skipped.`;
        continue;
      }
      const dl = await this.downloadAndProcessCandidate({
        symbol: sym,
        fiscalYear: fy,
        title: cand.title,
        sourceUrl: cand.sourceUrl,
        sourceType: cand.sourceType,
        sourcePriority: cand.sourcePriority,
        reportType: cand.reportType,
        publicationDate: cand.publicationDate,
        isAudited: cand.isAudited,
        isConsolidated: cand.isConsolidated,
        skipIfSynced: true,
        fetchImpl: params.fetchImpl,
      });
      if (dl.status === 'downloaded') newlyDownloaded++;
      else if (dl.status === 'already_synced') skippedAlreadySynced++;
      lastStatus = dl.status;
      lastMsg = dl.message;
    }

    return {
      status: newlyDownloaded > 0 ? 'downloaded' : skippedAlreadySynced > 0 ? 'already_synced' : lastStatus,
      symbol: sym,
      fiscalYear: targetFy ?? null,
      newlyDownloaded,
      skippedAlreadySynced,
      message:
        newlyDownloaded > 0
          ? `Downloaded, parsed & analyzed ${newlyDownloaded} missing FY report(s) for ${sym}${skippedAlreadySynced ? ` (${skippedAlreadySynced} already synced, skipped)` : ''}.`
          : lastMsg || `No new PDFs downloaded for ${sym}.`,
    };
  }

  /**
   * Exports Annual Report Tracker CSV using the exact columns from the user's Excel tracker script.
   */
  public exportTrackerCsv(): string {
    this.syncExistingMetadataReadOnly();
    const headers = [
      'SN',
      'Company Name',
      'Symbol',
      'Sector',
      'Fiscal Year',
      'Publication Date',
      'Document Title',
      'Annual Report PDF URL',
      'Source',
      'Verification Status',
      'Remarks',
    ];
    const rows = this.db.query<{
      symbol: string;
      company_name: string;
      sector: string;
      fiscal_year: string;
      publication_date: string | null;
      title: string | null;
      source_url: string | null;
      source_type: string | null;
      download_status: string;
      extraction_status: string;
      validation_status: string;
      error_message: string | null;
    }>(`
      SELECT
        d.symbol,
        COALESCE(c.company_name, d.symbol) AS company_name,
        COALESCE(c.sector, 'Others') AS sector,
        d.fiscal_year,
        d.publication_date,
        d.title,
        d.source_url,
        d.source_type,
        d.download_status,
        d.extraction_status,
        d.validation_status,
        d.error_message
      FROM annual_report_documents d
      LEFT JOIN annual_company_registry c ON c.symbol = d.symbol
      ORDER BY d.symbol ASC, d.fiscal_year DESC, d.version DESC
    `);

    const lines: string[] = [headers.map(csvCell).join(',')];
    rows.forEach((r, idx) => {
      const synced = r.download_status === 'downloaded' && r.extraction_status === 'extracted';
      const status = synced
        ? 'Verified'
        : r.source_url
          ? 'Link found – verify PDF contents'
          : r.download_status === 'pending'
            ? 'Not published'
            : 'Not checked';
      const sourceLabel =
        r.source_type === 'merolagani_annual'
          ? 'Merolagani'
          : r.source_type?.startsWith('company_')
            ? 'Company website'
            : r.source_type?.startsWith('nepse_')
              ? 'NEPSE official'
              : r.source_type || MEROLAGANI_ANNUAL_URL;
      lines.push(
        [
          idx + 1,
          r.company_name,
          r.symbol,
          r.sector,
          r.fiscal_year,
          r.publication_date || '',
          r.title || `${r.symbol} Annual Report ${r.fiscal_year}`,
          r.source_url || '',
          sourceLabel,
          status,
          synced ? `Synced & analyzed (${r.validation_status})` : r.error_message || '',
        ]
          .map(csvCell)
          .join(',')
      );
    });
    return lines.join('\n');
  }

  /**
   * Bulk-imports verified or candidate annual report PDF URLs from CSV,
   * skips any (symbol, FY) that is already synced, and downloads/parses/extracts/analyzes missing FYs.
   */
  public async importTrackerCsv(
    csvText: string,
    opts: { fetchImpl?: typeof fetch } = {}
  ): Promise<{
    totalRows: number;
    downloaded: number;
    skippedAlreadySynced: number;
    skippedInvalid: number;
    failed: number;
    results: Array<{ symbol: string; fiscalYear: string; status: string; message: string }>;
  }> {
    const parsed = parseTrackerCsvRows(csvText);
    let downloaded = 0;
    let skippedAlreadySynced = 0;
    let skippedInvalid = 0;
    let failed = 0;
    const results: Array<{ symbol: string; fiscalYear: string; status: string; message: string }> = [];

    for (const row of parsed.slice(0, 200)) {
      const symbol = (row['symbol'] || '').trim().toUpperCase();
      const rawFy = (row['fiscal year'] || row['fiscal_year'] || row['fy'] || '').trim();
      const pdfUrl = (
        row['annual report pdf url'] ||
        row['pdf url'] ||
        row['pdf_url'] ||
        row['url'] ||
        ''
      ).trim();
      const title = (row['document title'] || row['title'] || '').trim();
      const pubDate = (row['publication date'] || row['publication_date'] || '').trim() || null;
      const sourceLabel = (row['source'] || 'tracker_csv_import').trim();

      if (!symbol || !/^[A-Z0-9._-]{1,20}$/.test(symbol) || !rawFy || !pdfUrl) {
        skippedInvalid++;
        results.push({
          symbol: symbol || '?',
          fiscalYear: rawFy || '?',
          status: 'skipped_invalid',
          message: 'Missing required Symbol, Fiscal Year, or PDF URL.',
        });
        continue;
      }

      const fy = normalizeFiscalYear(rawFy);
      if (this.isFiscalYearSynced(symbol, fy)) {
        skippedAlreadySynced++;
        results.push({
          symbol,
          fiscalYear: fy,
          status: 'already_synced',
          message: 'Already downloaded, extracted & analyzed — skipped.',
        });
        continue;
      }

      const dl = await this.downloadAndProcessCandidate({
        symbol,
        fiscalYear: fy,
        title: title || `${symbol} Annual Report ${fy}`,
        sourceUrl: pdfUrl,
        sourceType: /merolagani/i.test(sourceLabel)
          ? 'merolagani_annual'
          : /company/i.test(sourceLabel)
            ? 'company_official'
            : 'tracker_csv_import',
        sourcePriority: /merolagani/i.test(sourceLabel) ? 6 : 3,
        reportType: 'Annual Report',
        publicationDate: pubDate,
        isAudited: true,
        isConsolidated: false,
        skipIfSynced: true,
        fetchImpl: opts.fetchImpl,
      });

      if (dl.status === 'downloaded') downloaded++;
      else if (dl.status === 'already_synced' || dl.status === 'skipped_duplicate') skippedAlreadySynced++;
      else failed++;

      results.push({ symbol, fiscalYear: fy, status: dl.status, message: dl.message });
    }

    return {
      totalRows: parsed.length,
      downloaded,
      skippedAlreadySynced,
      skippedInvalid,
      failed,
      results,
    };
  }

  public async runDiscoveryScan(opts: {
    limit?: number;
    symbols?: string[];
    fiscalYear?: string;
    fiscalYears?: string[];
    rateLimitMs?: number;
    forceReprocess?: boolean;
  } = {}): Promise<{
    scannedCompanies: number;
    newlyDownloaded: number;
    skippedDuplicates: number;
    skippedAlreadySynced: number;
    pendingCount: number;
    failedCount: number;
    merolaganiCandidatesFound: number;
    companyWebCandidatesFound: number;
    targetFiscalYears: string[];
  }> {
    const start = Date.now();
    this.setState('is_running', true);
    this.syncExistingMetadataReadOnly();

    const cal = getNepalFiscalYearCalendarContext();
    const limit = Math.max(1, Math.min(opts.limit ?? 30, 500));
    const rateLimitMs = opts.rateLimitMs ?? 300;
    const skipIfSynced = !opts.forceReprocess;

    // Normalize optional target FY filter (supports single back-date FY or multi-FY backfill)
    const rawTargetFys = [
      ...(Array.isArray(opts.fiscalYears) ? opts.fiscalYears : []),
      ...(typeof opts.fiscalYear === 'string' && opts.fiscalYear.trim() && opts.fiscalYear.trim().toUpperCase() !== 'ALL'
        ? [opts.fiscalYear.trim()]
        : []),
    ];
    const targetFiscalYears = [...new Set(rawTargetFys.map((f) => normalizeFiscalYear(f)).filter(Boolean))];
    const targetFySet = targetFiscalYears.length > 0 ? new Set(targetFiscalYears) : null;

    const loadCompanies = (): AnnualCompanyRecord[] => {
      const nowFallback = new Date().toISOString();
      if (opts.symbols && opts.symbols.length > 0) {
        const want = [...new Set(opts.symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
        const placeholders = want.map(() => '?').join(',');
        const found = this.db
          .query<{
            symbol: string;
            company_name: string;
            company_id: string | null;
            security_id: string | null;
            sector: string;
            sub_sector: string | null;
            official_website: string | null;
            ir_url: string | null;
            status: string;
            last_discovered_at: string;
          }>(`SELECT * FROM annual_company_registry WHERE symbol IN (${placeholders})`, want)
          .map((r) => ({
            symbol: r.symbol,
            companyName: r.company_name,
            companyId: r.company_id,
            securityId: r.security_id,
            sector: r.sector,
            subSector: r.sub_sector,
            officialWebsite: r.official_website,
            irUrl: r.ir_url,
            status: r.status,
            lastDiscoveredAt: r.last_discovered_at,
          }));
        const foundSet = new Set(found.map((c) => c.symbol.toUpperCase()));
        for (const sym of want) {
          if (!foundSet.has(sym)) {
            found.push({
              symbol: sym,
              companyName: sym,
              companyId: null,
              securityId: null,
              sector: getNepseSector(sym),
              subSector: null,
              officialWebsite: null,
              irUrl: null,
              status: 'Active',
              lastDiscoveredAt: nowFallback,
            });
          }
        }
        return found;
      }

      const registered = this.db
        .query<{
          symbol: string;
          company_name: string;
          company_id: string | null;
          security_id: string | null;
          sector: string;
          sub_sector: string | null;
          official_website: string | null;
          ir_url: string | null;
          status: string;
          last_discovered_at: string;
        }>('SELECT * FROM annual_company_registry ORDER BY symbol ASC LIMIT ?', [limit])
        .map((r) => ({
          symbol: r.symbol,
          companyName: r.company_name,
          companyId: r.company_id,
          securityId: r.security_id,
          sector: r.sector,
          subSector: r.sub_sector,
          officialWebsite: r.official_website,
          irUrl: r.ir_url,
          status: r.status,
          lastDiscoveredAt: r.last_discovered_at,
        }));
      const seen = new Set(registered.map((c) => c.symbol.toUpperCase()));
      if (registered.length < limit) {
        const docSyms = this.db.query<{ symbol: string }>(
          'SELECT DISTINCT symbol FROM annual_report_documents ORDER BY symbol ASC'
        );
        for (const row of docSyms) {
          const sym = String(row.symbol || '').trim().toUpperCase();
          if (!sym || seen.has(sym)) continue;
          seen.add(sym);
          registered.push({
            symbol: sym,
            companyName: sym,
            companyId: null,
            securityId: null,
            sector: getNepseSector(sym),
            subSector: null,
            officialWebsite: null,
            irUrl: null,
            status: 'Active',
            lastDiscoveredAt: nowFallback,
          });
          if (registered.length >= limit) break;
        }
      }
      return registered;
    };

    let companies = loadCompanies();
    // Refresh NEPSE directory when running a broad scan or if any requested symbol is not yet in registry
    const needsDirectoryRefresh =
      !opts.symbols?.length ||
      companies.some((c) => {
        const exists = this.queryOne<{ symbol: string }>(
          'SELECT symbol FROM annual_company_registry WHERE symbol = ?',
          [c.symbol]
        );
        const alreadyAllSynced =
          skipIfSynced &&
          targetFySet !== null &&
          targetFiscalYears.every((fy) => this.isFiscalYearSynced(c.symbol, fy));
        return !exists && !alreadyAllSynced;
      });
    if (needsDirectoryRefresh) {
      await this.syncCompanyDirectory().catch(() => null);
      companies = loadCompanies();
    }

    let newlyDownloaded = 0;
    let skippedDuplicates = 0;
    let skippedAlreadySynced = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let companyWebCandidatesFound = 0;
    const nowIso = new Date().toISOString();

    const companiesToScan: AnnualCompanyRecord[] = [];
    for (const company of companies) {
      // Fast skip: when specific target FY(s) are requested and ALL are already synced for this company, skip crawling completely
      if (skipIfSynced && targetFySet) {
        const missingFys = targetFiscalYears.filter((fy) => !this.isFiscalYearSynced(company.symbol, fy));
        if (missingFys.length === 0) {
          skippedAlreadySynced += targetFiscalYears.length;
          continue;
        }
      }
      companiesToScan.push(company);
    }

    // Fetch centralized Merolagani ?type=ANNUAL feed ONCE per scan (only if at least one company needs scanning)
    const merolaganiFeed =
      companiesToScan.length > 0
        ? await discoverMerolaganiAnnualReports().catch(() => ({
            candidates: [],
            errors: [],
          }))
        : { candidates: [], errors: [] };
    const merolaganiIndex = merolaganiFeed.candidates;
    let merolaganiCandidatesFound = merolaganiIndex.length;

    for (const company of companiesToScan) {
      try {
        const { candidates } = await discoverAnnualReportsForCompany({
          company,
          merolaganiIndex,
          includeMerolaganiFetch: true,
        });
        companyWebCandidatesFound += candidates.filter((c) => c.sourceType.startsWith('company_')).length;
        merolaganiCandidatesFound += candidates.filter((c) => c.sourceType === 'merolagani_annual').length;

        // Filter candidates to requested target FY(s) when user selected specific back-date FY(s)
        const scopedCandidates = targetFySet
          ? candidates.filter((c) => c.fiscalYear && targetFySet.has(normalizeFiscalYear(c.fiscalYear)))
          : candidates;

        const pendingFysToMark = targetFySet
          ? targetFiscalYears.filter(
              (fy) =>
                !this.isFiscalYearSynced(company.symbol, fy) &&
                !scopedCandidates.some((c) => c.fiscalYear && normalizeFiscalYear(c.fiscalYear) === fy)
            )
          : scopedCandidates.length === 0
            ? [cal.latestCompletedFy]
            : [];

        for (const pFy of pendingFysToMark) {
          pendingCount++;
          const pendId = `ard_${company.symbol}_${pFy.replace(/\//g, '-')}_v1`;
          this.db.run(
            `INSERT INTO annual_report_documents (
              id, symbol, fiscal_year, report_type, title, source_priority, source_type,
              download_status, extraction_status, validation_status, version,
              error_message, last_checked_at, updated_at
            ) VALUES (?, ?, ?, 'Annual Report', ?, 1, 'nepse_official', 'pending', 'pending', 'pending', 1, 'Pending / Not Yet Available', ?, ?)
            ON CONFLICT(symbol, fiscal_year, version) DO UPDATE SET
              last_checked_at = excluded.last_checked_at,
              error_message = CASE WHEN annual_report_documents.download_status = 'downloaded' THEN annual_report_documents.error_message ELSE 'Pending / Not Yet Available' END,
              updated_at = excluded.updated_at`,
            [pendId, company.symbol, pFy, `${company.symbol} Annual Report ${pFy}`, nowIso, nowIso]
          );
        }

        if (scopedCandidates.length === 0) {
          continue;
        }

        for (const cand of scopedCandidates) {
          if (!cand.fiscalYear) {
            this.logEvent({
              symbol: company.symbol,
              action: 'discover_skipped_unknown_fy',
              status: 'warning',
              sourceUrl: cand.sourceUrl,
              message: `Skipped candidate with unverified fiscal year: ${cand.title}`,
            });
            continue;
          }
          const candFy = normalizeFiscalYear(cand.fiscalYear);
          if (skipIfSynced && this.isFiscalYearSynced(company.symbol, candFy)) {
            skippedAlreadySynced++;
            continue;
          }
          const dl = await this.downloadAndProcessCandidate({
            symbol: company.symbol,
            fiscalYear: candFy,
            title: cand.title,
            sourceUrl: cand.sourceUrl,
            sourceType: cand.sourceType,
            sourcePriority: cand.sourcePriority,
            reportType: cand.reportType,
            publicationDate: cand.publicationDate,
            isAudited: cand.isAudited,
            isConsolidated: cand.isConsolidated,
            skipIfSynced,
          });
          if (dl.status === 'downloaded') newlyDownloaded++;
          else if (dl.status === 'skipped_duplicate') skippedDuplicates++;
          else if (dl.status === 'already_synced') skippedAlreadySynced++;
          else failedCount++;
          if (rateLimitMs > 0) await new Promise((r) => setTimeout(r, rateLimitMs));
        }
      } catch (err) {
        failedCount++;
        this.logEvent({
          symbol: company.symbol,
          action: 'company_scan',
          status: 'failed',
          message: err instanceof Error ? err.message : 'Scan error',
        });
      }
    }

    const doneIso = new Date().toISOString();
    this.setState('is_running', false);
    this.setState('last_scan_at', doneIso);
    this.setState('last_successful_scan_at', doneIso);
    this.setState('last_scan_stats', {
      scannedCompanies: companies.length,
      newlyDownloaded,
      skippedDuplicates,
      skippedAlreadySynced,
      pendingCount,
      failedCount,
      merolaganiCandidatesFound,
      companyWebCandidatesFound,
      targetFiscalYears,
      durationMs: Date.now() - start,
    });

    const fyLabel = targetFiscalYears.length > 0 ? targetFiscalYears.join(', ') : 'ALL FYs';
    this.logEvent({
      action: 'daily_scan_completed',
      status: 'success',
      message: `Scanned ${companies.length} [${fyLabel}] (Merolagani + Company Web): ${newlyDownloaded} new, ${skippedAlreadySynced} already synced (skipped), ${skippedDuplicates} duplicates, ${pendingCount} pending, ${failedCount} failed.`,
      durationMs: Date.now() - start,
    });

    return {
      scannedCompanies: companies.length,
      newlyDownloaded,
      skippedDuplicates,
      skippedAlreadySynced,
      pendingCount,
      failedCount,
      merolaganiCandidatesFound,
      companyWebCandidatesFound,
      targetFiscalYears,
    };
  }

  public getDashboardSummary(): AnnualDashboardSummary {
    this.syncExistingMetadataReadOnly();
    const cal = getNepalFiscalYearCalendarContext();
    const companies = this.db.query<{ symbol: string; sector: string }>(
      'SELECT symbol, sector FROM annual_company_registry'
    );
    const docs = this.db.query<{
      symbol: string;
      fiscal_year: string;
      download_status: string;
      extraction_status: string;
      validation_status: string;
    }>('SELECT symbol, fiscal_year, download_status, extraction_status, validation_status FROM annual_report_documents');

    const withReportSet = new Set(docs.filter((d) => d.download_status === 'downloaded').map((d) => d.symbol));
    const totalDownloaded = docs.filter((d) => d.download_status === 'downloaded').length;
    const awaitingExtraction = docs.filter((d) => d.download_status === 'downloaded' && d.extraction_status === 'pending').length;
    const extractionFailures = docs.filter((d) => d.extraction_status === 'failed' || d.extraction_status === 'manual_review').length;
    const validationWarnings = docs.filter((d) => d.validation_status === 'warning' || d.validation_status === 'error').length;

    const fyMap = new Map<string, { syms: Set<string>; downloaded: number; extracted: number; pending: number }>();
    for (const d of docs) {
      const cur = fyMap.get(d.fiscal_year) ?? { syms: new Set<string>(), downloaded: 0, extracted: 0, pending: 0 };
      if (d.download_status === 'downloaded') {
        cur.syms.add(d.symbol);
        cur.downloaded++;
      } else {
        cur.pending++;
      }
      if (d.extraction_status === 'extracted') cur.extracted++;
      fyMap.set(d.fiscal_year, cur);
    }

    const secMap = new Map<string, { total: number; withRep: number }>();
    for (const c of companies) {
      const cur = secMap.get(c.sector) ?? { total: 0, withRep: 0 };
      cur.total++;
      if (withReportSet.has(c.symbol)) cur.withRep++;
      secMap.set(c.sector, cur);
    }

    return {
      totalListedCompanies: companies.length,
      companiesWithReports: withReportSet.size,
      companiesPendingReports: Math.max(0, companies.length - withReportSet.size),
      totalDownloadedReports: totalDownloaded,
      reportsAwaitingExtraction: awaitingExtraction,
      extractionFailures,
      validationWarnings,
      latestFiscalYear: cal.latestCompletedFy,
      fiscalYearCoverage: [...fyMap.entries()]
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([fiscalYear, v]) => ({
          fiscalYear,
          companiesCovered: v.syms.size,
          downloadedCount: v.downloaded,
          extractedCount: v.extracted,
          pendingCount: v.pending,
        })),
      sectorBreakdown: [...secMap.entries()]
        .map(([sector, v]) => ({
          sector,
          totalCompanies: v.total,
          withReports: v.withRep,
          coveragePct: v.total > 0 ? Math.round((v.withRep / v.total) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.totalCompanies - a.totalCompanies),
      lastScanAt: this.getState<string | null>('last_scan_at', null),
      lastScanStatus: this.getState<boolean>('is_running', false) ? 'Running' : 'Idle',
      nextScheduledScan: '06:30 AM Daily (Asia/Kathmandu)',
      timezone: 'Asia/Kathmandu',
    };
  }

  public getAvailabilityMatrix(filters: {
    search?: string;
    sector?: string;
    fiscalYear?: string;
  }): AnnualAvailabilityRow[] {
    this.syncExistingMetadataReadOnly();
    const cal = getNepalFiscalYearCalendarContext();
    const targetFy = filters.fiscalYear && filters.fiscalYear !== 'ALL' ? filters.fiscalYear : cal.latestCompletedFy;
    const companies = this.db.query<{
      symbol: string;
      company_name: string;
      sector: string;
      official_website: string | null;
    }>('SELECT symbol, company_name, sector, official_website FROM annual_company_registry ORDER BY symbol ASC');
    const docs = this.db.query<{
      id: string;
      symbol: string;
      fiscal_year: string;
      publication_date: string | null;
      download_status: string;
      extraction_status: string;
      validation_status: string;
      source_url: string | null;
      source_type: string | null;
      local_path: string | null;
      is_audited: number;
      is_consolidated: number;
      error_message: string | null;
    }>('SELECT * FROM annual_report_documents ORDER BY fiscal_year DESC, version DESC');

    const knownSymbols = new Set(companies.map((c) => c.symbol));
    const allCompanies = [...companies];
    for (const d of docs) {
      if (!knownSymbols.has(d.symbol)) {
        knownSymbols.add(d.symbol);
        allCompanies.push({
          symbol: d.symbol,
          company_name: d.symbol,
          sector: getNepseSector(d.symbol),
          official_website: null,
        });
      }
    }
    allCompanies.sort((a, b) => a.symbol.localeCompare(b.symbol));

    const q = (filters.search || '').trim().toUpperCase();
    const secFilter = (filters.sector || 'ALL').trim();

    const rows: AnnualAvailabilityRow[] = [];
    for (const c of allCompanies) {
      if (q && !c.symbol.includes(q) && !c.company_name.toUpperCase().includes(q)) continue;
      if (secFilter !== 'ALL' && c.sector !== secFilter) continue;
      const matchingDocs = docs.filter(
        (d) => d.symbol === c.symbol && (filters.fiscalYear === 'ALL' || d.fiscal_year === targetFy)
      );
      if (matchingDocs.length === 0) {
        rows.push({
          symbol: c.symbol,
          companyName: c.company_name,
          sector: c.sector,
          officialWebsite: c.official_website,
          fiscalYear: targetFy,
          publicationDate: null,
          downloadStatus: 'pending',
          extractionStatus: 'pending',
          validationStatus: 'pending',
          documentId: null,
          sourceUrl: null,
          sourceType: null,
          hasLocalPdf: false,
          isSynced: false,
          isAudited: true,
          isConsolidated: false,
          errorMessage: 'Pending / Not Yet Available',
        });
      } else {
        for (const d of matchingDocs) {
          const hasLocalPdf = Boolean(d.local_path && fs.existsSync(d.local_path));
          const isSynced =
            d.download_status === 'downloaded' &&
            d.extraction_status === 'extracted' &&
            hasLocalPdf;
          rows.push({
            symbol: c.symbol,
            companyName: c.company_name,
            sector: c.sector,
            officialWebsite: c.official_website,
            fiscalYear: d.fiscal_year,
            publicationDate: d.publication_date,
            downloadStatus: d.download_status as AnnualAvailabilityRow['downloadStatus'],
            extractionStatus: d.extraction_status as AnnualAvailabilityRow['extractionStatus'],
            validationStatus: d.validation_status as AnnualAvailabilityRow['validationStatus'],
            documentId: d.id,
            sourceUrl: d.source_url,
            sourceType: d.source_type,
            hasLocalPdf,
            isSynced,
            isAudited: Boolean(d.is_audited),
            isConsolidated: Boolean(d.is_consolidated),
            errorMessage: d.error_message,
          });
        }
      }
    }
    return rows;
  }

  public getCompanyStatements(symbolRaw: string): {
    symbol: string;
    sector: string;
    balanceSheets: AnnualBalanceSheetRecord[];
    incomeStatements: AnnualIncomeStatementRecord[];
    cashFlows: AnnualCashFlowRecord[];
    changesInEquity: AnnualChangesInEquityRecord[];
    notes: AnnualFinancialNotesRecord[];
    documents: AnnualReportDocumentRecord[];
    validations: AnnualValidationCheckRecord[];
  } {
    const symbol = symbolRaw.trim().toUpperCase();
    const mapBs = (r: Record<string, unknown>): AnnualBalanceSheetRecord => ({
      id: String(r.id),
      documentId: (r.document_id as string | null) ?? null,
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      isConsolidated: Boolean(r.is_consolidated),
      isAudited: Boolean(r.is_audited),
      reportingUnit: (r.reporting_unit as AnnualBalanceSheetRecord['reportingUnit']) ?? 'rupees',
      totalAssets: r.total_assets as number | null,
      currentAssets: r.current_assets as number | null,
      nonCurrentAssets: r.non_current_assets as number | null,
      cashAndEquivalents: r.cash_and_equivalents as number | null,
      investments: r.investments as number | null,
      loansAndReceivables: r.loans_and_receivables as number | null,
      propertyPlantEquipment: r.property_plant_equipment as number | null,
      intangibleAssets: r.intangible_assets as number | null,
      totalLiabilities: r.total_liabilities as number | null,
      borrowings: r.borrowings as number | null,
      deposits: r.deposits as number | null,
      currentLiabilities: r.current_liabilities as number | null,
      nonCurrentLiabilities: r.non_current_liabilities as number | null,
      shareCapital: r.share_capital as number | null,
      reserves: r.reserves as number | null,
      retainedEarnings: r.retained_earnings as number | null,
      totalEquity: r.total_equity as number | null,
      rawLabelsJson: parseJsonSafe(r.raw_labels_json as string, {}),
      pageRefsJson: parseJsonSafe(r.page_refs_json as string, {}),
      validationStatus: (r.validation_status as AnnualBalanceSheetRecord['validationStatus']) ?? 'pending',
    });

    const mapIs = (r: Record<string, unknown>): AnnualIncomeStatementRecord => ({
      id: String(r.id),
      documentId: (r.document_id as string | null) ?? null,
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      isConsolidated: Boolean(r.is_consolidated),
      isAudited: Boolean(r.is_audited),
      reportingUnit: (r.reporting_unit as AnnualIncomeStatementRecord['reportingUnit']) ?? 'rupees',
      revenue: r.revenue as number | null,
      operatingRevenue: r.operating_revenue as number | null,
      otherIncome: r.other_income as number | null,
      investmentIncome: r.investment_income as number | null,
      interestIncome: r.interest_income as number | null,
      netInterestIncome: r.net_interest_income as number | null,
      premiumIncome: r.premium_income as number | null,
      operatingExpenses: r.operating_expenses as number | null,
      employeeExpenses: r.employee_expenses as number | null,
      financeCosts: r.finance_costs as number | null,
      depreciation: r.depreciation as number | null,
      impairment: r.impairment as number | null,
      taxExpenses: r.tax_expenses as number | null,
      ebitda: r.ebitda as number | null,
      profitBeforeTax: r.profit_before_tax as number | null,
      profitAfterTax: r.profit_after_tax as number | null,
      eps: r.eps as number | null,
      rawLabelsJson: parseJsonSafe(r.raw_labels_json as string, {}),
      pageRefsJson: parseJsonSafe(r.page_refs_json as string, {}),
      validationStatus: (r.validation_status as AnnualIncomeStatementRecord['validationStatus']) ?? 'pending',
    });

    const mapCf = (r: Record<string, unknown>): AnnualCashFlowRecord => ({
      id: String(r.id),
      documentId: (r.document_id as string | null) ?? null,
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      isConsolidated: Boolean(r.is_consolidated),
      reportingUnit: (r.reporting_unit as AnnualCashFlowRecord['reportingUnit']) ?? 'rupees',
      operatingCashFlow: r.operating_cash_flow as number | null,
      investingCashFlow: r.investing_cash_flow as number | null,
      financingCashFlow: r.financing_cash_flow as number | null,
      netCashChange: r.net_cash_change as number | null,
      openingCash: r.opening_cash as number | null,
      closingCash: r.closing_cash as number | null,
      rawLabelsJson: parseJsonSafe(r.raw_labels_json as string, {}),
      pageRefsJson: parseJsonSafe(r.page_refs_json as string, {}),
      validationStatus: (r.validation_status as AnnualCashFlowRecord['validationStatus']) ?? 'pending',
    });

    const mapEq = (r: Record<string, unknown>): AnnualChangesInEquityRecord => ({
      id: String(r.id),
      documentId: (r.document_id as string | null) ?? null,
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      reportingUnit: (r.reporting_unit as AnnualChangesInEquityRecord['reportingUnit']) ?? 'rupees',
      openingShareCapital: r.opening_share_capital as number | null,
      shareIssuance: r.share_issuance as number | null,
      bonusShares: r.bonus_shares as number | null,
      rightsShares: r.rights_shares as number | null,
      dividendDistribution: r.dividend_distribution as number | null,
      reserveMovements: r.reserve_movements as number | null,
      retainedEarnings: r.retained_earnings as number | null,
      profitForYear: r.profit_for_year as number | null,
      closingEquity: r.closing_equity as number | null,
      rawLabelsJson: parseJsonSafe(r.raw_labels_json as string, {}),
      pageRefsJson: parseJsonSafe(r.page_refs_json as string, {}),
      validationStatus: (r.validation_status as AnnualChangesInEquityRecord['validationStatus']) ?? 'pending',
    });

    const mapNote = (r: Record<string, unknown>): AnnualFinancialNotesRecord => ({
      id: String(r.id),
      documentId: (r.document_id as string | null) ?? null,
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      investmentsNote: (r.investments_note as string | null) ?? null,
      borrowingsNote: (r.borrowings_note as string | null) ?? null,
      relatedPartyNote: (r.related_party_note as string | null) ?? null,
      contingentLiabilitiesNote: (r.contingent_liabilities_note as string | null) ?? null,
      provisionsNote: (r.provisions_note as string | null) ?? null,
      nplPct: r.npl_pct as number | null,
      carPct: r.car_pct as number | null,
      costOfFundsPct: r.cost_of_funds_pct as number | null,
      netInterestMarginPct: r.net_interest_margin_pct as number | null,
      claimsRatioPct: r.claims_ratio_pct as number | null,
      solvencyRatio: r.solvency_ratio as number | null,
      insuranceContractLiabilities: r.insurance_contract_liabilities as number | null,
      generationCapacityMw: r.generation_capacity_mw as number | null,
      segmentReportingNote: (r.segment_reporting_note as string | null) ?? null,
      accountingPoliciesNote: (r.accounting_policies_note as string | null) ?? null,
      riskExposuresNote: (r.risk_exposures_note as string | null) ?? null,
      auditorName: (r.auditor_name as string | null) ?? null,
      auditOpinion: (r.audit_opinion as string | null) ?? null,
      emphasisOfMatter: (r.emphasis_of_matter as string | null) ?? null,
      keyAuditMatters: (r.key_audit_matters as string | null) ?? null,
      goingConcernObs: (r.going_concern_obs as string | null) ?? null,
      pageRefsJson: parseJsonSafe(r.page_refs_json as string, {}),
    });

    const mapDoc = (r: Record<string, unknown>): AnnualReportDocumentRecord => ({
      id: String(r.id),
      symbol: String(r.symbol),
      fiscalYear: String(r.fiscal_year),
      reportType: String(r.report_type),
      title: String(r.title),
      sourcePriority: Number(r.source_priority ?? 1),
      sourceType: String(r.source_type),
      sourceUrl: (r.source_url as string | null) ?? null,
      localPath: (r.local_path as string | null) ?? null,
      sha256Hash: (r.sha256_hash as string | null) ?? null,
      publicationDate: (r.publication_date as string | null) ?? null,
      downloadStatus: (r.download_status as AnnualReportDocumentRecord['downloadStatus']) ?? 'pending',
      extractionStatus: (r.extraction_status as AnnualReportDocumentRecord['extractionStatus']) ?? 'pending',
      validationStatus: (r.validation_status as AnnualReportDocumentRecord['validationStatus']) ?? 'pending',
      isConsolidated: Boolean(r.is_consolidated),
      isAudited: Boolean(r.is_audited),
      reportingCurrency: String(r.reporting_currency ?? 'NPR'),
      reportingUnit: (r.reporting_unit as AnnualReportDocumentRecord['reportingUnit']) ?? 'rupees',
      pageCount: (r.page_count as number | null) ?? null,
      version: Number(r.version ?? 1),
      errorMessage: (r.error_message as string | null) ?? null,
      lastCheckedAt: String(r.last_checked_at),
      downloadedAt: (r.downloaded_at as string | null) ?? null,
    });

    const validations = this.db
      .query<Record<string, unknown>>(
        'SELECT * FROM annual_data_validation WHERE symbol = ? ORDER BY fiscal_year DESC, check_name ASC',
        [symbol]
      )
      .map((r): AnnualValidationCheckRecord => ({
        id: String(r.id),
        documentId: (r.document_id as string | null) ?? null,
        symbol: String(r.symbol),
        fiscalYear: String(r.fiscal_year),
        checkName: String(r.check_name),
        status: (r.status as AnnualValidationCheckRecord['status']) ?? 'pending',
        expectedValue: r.expected_value as number | null,
        actualValue: r.actual_value as number | null,
        diffValue: r.diff_value as number | null,
        message: String(r.message),
        checkedAt: String(r.checked_at),
      }));

    return {
      symbol,
      sector: getNepseSector(symbol),
      balanceSheets: this.db.query<Record<string, unknown>>('SELECT * FROM annual_balance_sheet WHERE symbol = ? ORDER BY fiscal_year DESC', [symbol]).map(mapBs),
      incomeStatements: this.db.query<Record<string, unknown>>('SELECT * FROM annual_income_statement WHERE symbol = ? ORDER BY fiscal_year DESC', [symbol]).map(mapIs),
      cashFlows: this.db.query<Record<string, unknown>>('SELECT * FROM annual_cash_flow WHERE symbol = ? ORDER BY fiscal_year DESC', [symbol]).map(mapCf),
      changesInEquity: this.db.query<Record<string, unknown>>('SELECT * FROM annual_changes_in_equity WHERE symbol = ? ORDER BY fiscal_year DESC', [symbol]).map(mapEq),
      notes: this.db.query<Record<string, unknown>>('SELECT * FROM annual_financial_notes WHERE symbol = ? ORDER BY fiscal_year DESC', [symbol]).map(mapNote),
      documents: this.db.query<Record<string, unknown>>('SELECT * FROM annual_report_documents WHERE symbol = ? ORDER BY fiscal_year DESC, version DESC', [symbol]).map(mapDoc),
      validations,
    };
  }

  public getSectorComparison(sectorFilter?: string): Array<{
    symbol: string;
    sector: string;
    fiscalYear: string;
    roePct: number | null;
    roaPct: number | null;
    netMarginPct: number | null;
    peRatio: number | null;
    pbRatio: number | null;
    dividendYieldPct: number | null;
    marginOfSafetyPct: number | null;
  }> {
    const ratios = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_financial_ratios ORDER BY fiscal_year DESC'
    );
    const vals = this.db.query<Record<string, unknown>>(
      'SELECT * FROM annual_company_valuation ORDER BY fiscal_year DESC'
    );
    const seen = new Set<string>();
    const out = [];
    for (const r of ratios) {
      const sym = String(r.symbol);
      if (seen.has(sym)) continue;
      const sector = getNepseSector(sym);
      if (sectorFilter && sectorFilter !== 'ALL' && sector !== sectorFilter) continue;
      seen.add(sym);
      const v = vals.find((x) => x.symbol === sym && x.fiscal_year === r.fiscal_year);
      out.push({
        symbol: sym,
        sector,
        fiscalYear: String(r.fiscal_year),
        roePct: r.roe_pct as number | null,
        roaPct: r.roa_pct as number | null,
        netMarginPct: r.net_margin_pct as number | null,
        peRatio: (v?.pe_ratio as number | null) ?? null,
        pbRatio: (v?.pb_ratio as number | null) ?? null,
        dividendYieldPct: (v?.dividend_yield_pct as number | null) ?? null,
        marginOfSafetyPct: (v?.margin_of_safety_pct as number | null) ?? null,
      });
    }
    return out;
  }

  public getMonitorStatus(): AnnualMonitorStatusResponse {
    const docs = this.db.query<{
      symbol: string;
      fiscal_year: string;
      download_status: string;
      extraction_status: string;
      validation_status: string;
      downloaded_at: string | null;
    }>('SELECT symbol, fiscal_year, download_status, extraction_status, validation_status, downloaded_at FROM annual_report_documents');

    const lastDl = docs
      .filter((d) => d.downloaded_at)
      .sort((a, b) => String(b.downloaded_at).localeCompare(String(a.downloaded_at)))[0];

    const recentLogs = this.db
      .query<Record<string, unknown>>('SELECT * FROM annual_report_download_logs ORDER BY created_at DESC LIMIT 60')
      .map((r) => ({
        id: String(r.id),
        symbol: (r.symbol as string | null) ?? null,
        fiscalYear: (r.fiscal_year as string | null) ?? null,
        action: String(r.action),
        status: String(r.status),
        sourceUrl: (r.source_url as string | null) ?? null,
        message: (r.message as string | null) ?? null,
        createdAt: String(r.created_at),
      }));

    const validationIssues = this.db
      .query<Record<string, unknown>>(
        "SELECT * FROM annual_data_validation WHERE status IN ('warning', 'error') ORDER BY checked_at DESC LIMIT 40"
      )
      .map((r): AnnualValidationCheckRecord => ({
        id: String(r.id),
        documentId: (r.document_id as string | null) ?? null,
        symbol: String(r.symbol),
        fiscalYear: String(r.fiscal_year),
        checkName: String(r.check_name),
        status: (r.status as AnnualValidationCheckRecord['status']) ?? 'warning',
        expectedValue: r.expected_value as number | null,
        actualValue: r.actual_value as number | null,
        diffValue: r.diff_value as number | null,
        message: String(r.message),
        checkedAt: String(r.checked_at),
      }));

    return {
      lastScanAt: this.getState<string | null>('last_scan_at', null),
      lastSuccessfulScanAt: this.getState<string | null>('last_successful_scan_at', null),
      lastDownloadedAt: lastDl?.downloaded_at ?? null,
      lastDownloadedLabel: lastDl ? `${lastDl.symbol} (${lastDl.fiscal_year})` : null,
      nextScheduledScan: '06:30 AM Daily (Asia/Kathmandu)',
      cronExpression: '30 6 * * *',
      timezone: 'Asia/Kathmandu',
      isRunning: this.getState<boolean>('is_running', false),
      summary: {
        pendingCount: docs.filter((d) => d.download_status === 'pending').length,
        failedDownloadCount: docs.filter((d) => d.download_status === 'failed').length,
        extractionErrorCount: docs.filter((d) => d.extraction_status === 'failed').length,
        validationErrorCount: validationIssues.filter((v) => v.status === 'error').length,
        manualReviewCount: docs.filter((d) => d.extraction_status === 'manual_review').length,
      },
      recentLogs,
      validationIssues,
    };
  }

  public getScreenerData(
    query: AnnualScreenerQuery = {},
    valuationOverrides: Partial<AnnualValuationAssumptions> = {}
  ): AnnualScreenerResponse {
    this.syncExistingMetadataReadOnly();

    const registryRows = this.db.query<{ symbol: string; company_name: string; sector: string }>(
      'SELECT symbol, company_name, sector FROM annual_company_registry'
    );
    const registryMap = new Map<string, { companyName: string; sector: string }>();
    for (const r of registryRows) {
      registryMap.set(String(r.symbol).toUpperCase(), {
        companyName: String(r.company_name || r.symbol),
        sector: String(r.sector || getNepseSector(r.symbol)),
      });
    }

    const symSet = new Set<string>();
    for (const t of ['annual_balance_sheet', 'annual_income_statement', 'annual_cash_flow']) {
      try {
        for (const r of this.db.query<{ symbol: string }>(`SELECT DISTINCT symbol FROM ${t}`)) {
          if (r.symbol) symSet.add(String(r.symbol).toUpperCase());
        }
      } catch {
        // table optional
      }
    }

    const allRows: AnnualScreenerRow[] = [];
    for (const symbol of [...symSet].sort()) {
      const meta = registryMap.get(symbol);
      const sector = meta?.sector || getNepseSector(symbol);
      const { sectorGroup } = classifySectorGroup(symbol, undefined, sector);
      const stmts = this.getCompanyStatements(symbol);
      const divRows = this.db.query<{
        fiscal_year: string;
        bonus_pct: number | null;
        cash_pct: number | null;
        total_pct: number | null;
      }>(
        'SELECT fiscal_year, bonus_pct, cash_pct, total_pct FROM annual_dividend_history WHERE symbol = ? ORDER BY fiscal_year ASC',
        [symbol]
      );
      const priceSnap = this.getLatestMarketPrice(symbol);
      const evaluated = evaluateCompanyForScreener(
        {
          symbol,
          companyName: meta?.companyName || symbol,
          sector,
          sectorGroup,
          balanceSheets: stmts.balanceSheets,
          incomeStatements: stmts.incomeStatements,
          cashFlows: stmts.cashFlows,
          notes: stmts.notes,
          documents: stmts.documents,
          dividends: divRows.map((d) => ({
            fiscalYear: String(d.fiscal_year),
            bonusPct: d.bonus_pct,
            cashPct: d.cash_pct,
            totalPct: d.total_pct,
          })),
          marketPrice: priceSnap.price,
          marketPriceDate: priceSnap.date,
        },
        valuationOverrides
      );
      if (evaluated) allRows.push(evaluated);
    }

    return filterAndSortScreenerRows(allRows, query);
  }

  public getSafePdfPath(documentId: string): string | null {
    const row = this.queryOne<{ local_path: string | null }>(
      'SELECT local_path FROM annual_report_documents WHERE id = ?',
      [documentId]
    );
    if (!row?.local_path) return null;
    const paths = ensureAnnualReportDirectories(this.projectRoot);
    const resolved = path.resolve(row.local_path);
    const inRaw = resolved.startsWith(paths.raw + path.sep);
    const inArchive = resolved.startsWith(paths.archive + path.sep);
    if ((!inRaw && !inArchive) || !fs.existsSync(resolved)) return null;
    return resolved;
  }
}
