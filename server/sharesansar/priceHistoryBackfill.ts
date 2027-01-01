import type { SqliteDatabase } from '../db/sqliteAdapter.ts';
import { getNepseSector } from '../sectors.ts';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const DEFAULT_PAGE_LENGTH = 50; // ShareSansar silently returns HTTP 202 empty for length > 50
const DEFAULT_MAX_PAGES = 100; // up to 5,000 sessions per company (~20+ years)
const DIGIT_RE = /\d/;

export interface ShareSansarPriceRow {
  published_date?: string;
  open?: string | number;
  high?: string | number;
  low?: string | number;
  close?: string | number;
  per_change?: string | number;
  traded_quantity?: string | number;
  traded_amount?: string | number;
}

export interface NormalizedDailyBar {
  tradingDate: string;
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ltp: number;
  prevClose: number;
  volume: number;
  turnover: number;
  vwap: number | null;
  diff: number;
  diffPct: number;
  priceRange: number;
  rangePct: number | null;
}

export interface BackfillCoverageSummary {
  totalSymbolsInDb: number;
  symbolsWithHistory: number;
  symbolsMissingHistory: number;
  totalPriceRows: number;
  minDate: string | null;
  maxDate: string | null;
}

export interface BackfillJobLog {
  timestamp: string;
  symbol: string | null;
  level: 'info' | 'success' | 'skip' | 'error';
  message: string;
}

export interface BackfillJobStatus {
  status: 'idle' | 'running' | 'completed' | 'stopped' | 'error';
  mode: 'missing_only' | 'all' | 'symbols';
  startedAt: string | null;
  finishedAt: string | null;
  totalSymbols: number;
  processedSymbols: number;
  succeededSymbols: number;
  skippedSymbols: number;
  failedSymbols: number;
  totalRowsInserted: number;
  currentSymbol: string | null;
  lastError: string | null;
  stopRequested: boolean;
  recentLogs: BackfillJobLog[];
  coverage: BackfillCoverageSummary;
}

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,\s]/g, '');
    if (!cleaned || cleaned === '-') return fallback;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function extractCookies(res: Response): string {
  const anyHeaders = res.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === 'function') {
    return anyHeaders
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ');
  }
  const single = res.headers.get('set-cookie');
  if (!single) return '';
  return single
    .split(',')
    .map((c) => c.split(';')[0].trim())
    .filter((c) => c.includes('='))
    .join('; ');
}

/**
 * Normalizes ShareSansar DataTables price-history rows (sorted newest-first or arbitrary order)
 * into clean daily_prices records with computed prev_close, diff, diff_pct, vwap, and range.
 */
export function normalizeShareSansarPriceRows(
  symbolRaw: string,
  rawRows: ShareSansarPriceRow[]
): NormalizedDailyBar[] {
  const symbol = symbolRaw.trim().toUpperCase();
  const byDate = new Map<string, ShareSansarPriceRow>();
  for (const r of rawRows) {
    const d = String(r.published_date || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const close = toNum(r.close, NaN);
    if (!Number.isFinite(close) || close <= 0) continue;
    byDate.set(d, r);
  }

  // Sort oldest -> newest so prev_close chains accurately
  const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const bars: NormalizedDailyBar[] = [];

  for (let i = 0; i < sortedDates.length; i++) {
    const tradingDate = sortedDates[i];
    const r = byDate.get(tradingDate)!;
    const close = toNum(r.close);
    const openRaw = toNum(r.open, close);
    const highRaw = toNum(r.high, Math.max(openRaw, close));
    const lowRaw = toNum(r.low, Math.min(openRaw, close));
    const open = openRaw > 0 ? openRaw : close;
    const high = Math.max(highRaw > 0 ? highRaw : close, open, close);
    const low = Math.min(lowRaw > 0 ? lowRaw : close, open, close);
    const rawPct = toNum(r.per_change, NaN);
    const volume = Math.max(0, Math.round(toNum(r.traded_quantity, 0)));
    const turnover = Math.max(0, toNum(r.traded_amount, 0));

    let prevClose: number;
    if (i > 0) {
      prevClose = bars[i - 1].close;
    } else if (Number.isFinite(rawPct) && Math.abs(rawPct) > 0 && 1 + rawPct / 100 > 0) {
      prevClose = Number((close / (1 + rawPct / 100)).toFixed(2));
    } else {
      prevClose = close;
    }

    const diff = Number((close - prevClose).toFixed(2));
    const diffPct = Number.isFinite(rawPct)
      ? Number(rawPct.toFixed(2))
      : prevClose > 0
        ? Number(((diff / prevClose) * 100).toFixed(2))
        : 0;
    const vwap = volume > 0 && turnover > 0 ? Number((turnover / volume).toFixed(2)) : null;
    const priceRange = Number((high - low).toFixed(2));
    const rangePct = low > 0 ? Number(((priceRange / low) * 100).toFixed(2)) : null;

    bars.push({
      tradingDate,
      symbol,
      open,
      high,
      low,
      close,
      ltp: close,
      prevClose,
      volume,
      turnover,
      vwap,
      diff,
      diffPct,
      priceRange,
      rangePct,
    });
  }

  return bars;
}

/**
 * Fetches full price history for one NEPSE company from ShareSansar's real DataTables endpoint:
 * GET  https://www.sharesansar.com/company/<symbol> (extracts CSRF _token + #companyid + cookies)
 * POST https://www.sharesansar.com/company-price-history
 */
export async function fetchShareSansarCompanyHistory(
  symbolRaw: string,
  opts: {
    existingDates?: Set<string>;
    maxPages?: number;
    pageLength?: number;
    pageDelayMs?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{
  symbol: string;
  companyId: string;
  recordsTotal: number;
  rowsFetched: ShareSansarPriceRow[];
  stoppedEarlyOnExisting: boolean;
}> {
  const symbol = symbolRaw.trim().toUpperCase();
  const slug = encodeURIComponent(symbol.toLowerCase());
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  const pageLength = opts.pageLength ?? DEFAULT_PAGE_LENGTH;
  const pageDelayMs = opts.pageDelayMs ?? 150;
  const pageUrl = `https://www.sharesansar.com/company/${slug}`;

  const pageController = new AbortController();
  const pageTimer = setTimeout(() => pageController.abort(), timeoutMs);
  let html: string;
  let cookies = '';
  try {
    const pageRes = await doFetch(pageUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: pageController.signal,
    });
    if (!pageRes.ok) {
      throw new Error(`ShareSansar company page HTTP ${pageRes.status} for ${symbol}`);
    }
    cookies = extractCookies(pageRes);
    html = await pageRes.text();
  } finally {
    clearTimeout(pageTimer);
  }

  const csrfToken =
    html.match(/<meta\s+name=["']_token["']\s+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']_token["']/i)?.[1];
  const companyId = html.match(/id=["']companyid["'][^>]*>\s*(\d+)\s*</i)?.[1];

  if (!companyId) {
    throw new Error(`Company ID not found on ShareSansar page for ${symbol}`);
  }
  if (!csrfToken) {
    throw new Error(`CSRF token not found on ShareSansar page for ${symbol}`);
  }

  const collected: ShareSansarPriceRow[] = [];
  let recordsTotal = 0;
  let start = 0;
  let stoppedEarlyOnExisting = false;

  for (let page = 0; page < maxPages; page++) {
    const body = new URLSearchParams({
      draw: String(page + 1),
      start: String(start),
      length: String(pageLength),
      company: companyId,
    });

    const ajaxController = new AbortController();
    const ajaxTimer = setTimeout(() => ajaxController.abort(), timeoutMs);
    let json: { recordsTotal?: number; recordsFiltered?: number; data?: ShareSansarPriceRow[] };
    try {
      const res = await doFetch('https://www.sharesansar.com/company-price-history', {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-Token': csrfToken,
          Referer: pageUrl,
          Cookie: cookies,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json, text/javascript, */*; q=0.01',
        },
        body: body.toString(),
        signal: ajaxController.signal,
      });
      if (!res.ok) {
        throw new Error(`Price history HTTP ${res.status} for ${symbol} (start=${start})`);
      }
      json = (await res.json()) as {
        recordsTotal?: number;
        recordsFiltered?: number;
        data?: ShareSansarPriceRow[];
      };
    } finally {
      clearTimeout(ajaxTimer);
    }

    const rows = Array.isArray(json.data) ? json.data : [];
    if (page === 0) {
      recordsTotal = Number(json.recordsTotal ?? json.recordsFiltered ?? rows.length);
    }
    if (rows.length === 0) break;

    collected.push(...rows);

    // Incremental fast-stop: ShareSansar returns newest-first, so if an entire page already exists in DB we can stop!
    if (opts.existingDates && opts.existingDates.size > 0) {
      let newInPage = 0;
      for (const r of rows) {
        const d = String(r.published_date || '').trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !opts.existingDates.has(d)) newInPage++;
      }
      if (newInPage === 0) {
        stoppedEarlyOnExisting = true;
        break;
      }
    }

    start += rows.length;
    if (recordsTotal > 0 && start >= recordsTotal) break;
    if (rows.length < pageLength) break;
    if (pageDelayMs > 0) await sleep(pageDelayMs);
  }

  return {
    symbol,
    companyId,
    recordsTotal,
    rowsFetched: collected,
    stoppedEarlyOnExisting,
  };
}

export class ShareSansarPriceHistoryBackfillService {
  private readonly db: SqliteDatabase;
  private readonly getFallbackSymbols: () => string[];
  private state: Omit<BackfillJobStatus, 'coverage'> = {
    status: 'idle',
    mode: 'missing_only',
    startedAt: null,
    finishedAt: null,
    totalSymbols: 0,
    processedSymbols: 0,
    succeededSymbols: 0,
    skippedSymbols: 0,
    failedSymbols: 0,
    totalRowsInserted: 0,
    currentSymbol: null,
    lastError: null,
    stopRequested: false,
    recentLogs: [],
  };

  constructor(db: SqliteDatabase, getFallbackSymbols: () => string[] = () => []) {
    this.db = db;
    this.getFallbackSymbols = getFallbackSymbols;
  }

  private pushLog(symbol: string | null, level: BackfillJobLog['level'], message: string): void {
    this.state.recentLogs.unshift({
      timestamp: new Date().toISOString(),
      symbol,
      level,
      message,
    });
    if (this.state.recentLogs.length > 60) {
      this.state.recentLogs.length = 60;
    }
  }

  public getDbCoverageSummary(): BackfillCoverageSummary {
    const symRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM symbols WHERE is_equity = 1')[0];
    const dpRow = this.db.query<{
      sym_cnt: number;
      row_cnt: number;
      min_d: string | null;
      max_d: string | null;
    }>(
      'SELECT COUNT(DISTINCT symbol) AS sym_cnt, COUNT(*) AS row_cnt, MIN(trading_date) AS min_d, MAX(trading_date) AS max_d FROM daily_prices'
    )[0];
    const totalSymbolsInDb = Number(symRow?.cnt ?? 0);
    const symbolsWithHistory = Number(dpRow?.sym_cnt ?? 0);
    return {
      totalSymbolsInDb,
      symbolsWithHistory,
      symbolsMissingHistory: Math.max(0, totalSymbolsInDb - symbolsWithHistory),
      totalPriceRows: Number(dpRow?.row_cnt ?? 0),
      minDate: dpRow?.min_d ?? null,
      maxDate: dpRow?.max_d ?? null,
    };
  }

  public getStatus(): BackfillJobStatus {
    return {
      ...this.state,
      recentLogs: [...this.state.recentLogs],
      coverage: this.getDbCoverageSummary(),
    };
  }

  public requestStop(): BackfillJobStatus {
    if (this.state.status === 'running') {
      this.state.stopRequested = true;
      this.pushLog(null, 'info', 'Stop requested — finishing current company then halting.');
    }
    return this.getStatus();
  }

  public collectTargetSymbols(mode: 'missing_only' | 'all' | 'symbols', customSymbols?: string[]): string[] {
    if (mode === 'symbols' && customSymbols && customSymbols.length > 0) {
      return [...new Set(customSymbols.map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9._-]{1,20}$/.test(s)))];
    }

    const set = new Set<string>();
    const dbSyms = this.db.query<{ symbol: string }>('SELECT symbol FROM symbols WHERE is_equity = 1 ORDER BY symbol ASC');
    for (const r of dbSyms) set.add(r.symbol.trim().toUpperCase());

    try {
      const regSyms = this.db.query<{ symbol: string }>('SELECT symbol FROM annual_company_registry ORDER BY symbol ASC');
      for (const r of regSyms) {
        const s = r.symbol.trim().toUpperCase();
        if (s && !DIGIT_RE.test(s)) set.add(s);
      }
    } catch {
      // ignore if table absent
    }

    for (const s of this.getFallbackSymbols()) {
      const clean = s.trim().toUpperCase();
      if (clean && !DIGIT_RE.test(clean)) set.add(clean);
    }

    let list = [...set].filter((s) => /^[A-Z][A-Z0-9._-]{1,19}$/.test(s) && !DIGIT_RE.test(s)).sort();

    if (mode === 'missing_only') {
      const haveSet = new Set(
        this.db
          .query<{ symbol: string }>('SELECT DISTINCT symbol FROM daily_prices')
          .map((r) => r.symbol.trim().toUpperCase())
      );
      list = list.filter((s) => !haveSet.has(s));
    }

    return list;
  }

  public getExistingDatesForSymbol(symbol: string): Set<string> {
    const rows = this.db.query<{ trading_date: string }>(
      'SELECT trading_date FROM daily_prices WHERE symbol = ?',
      [symbol.trim().toUpperCase()]
    );
    return new Set(rows.map((r) => r.trading_date));
  }

  /**
   * Migrates normalized daily bars for one symbol directly into SQLite symbols + daily_prices.
   * Uses a single atomic transaction and bumps MarketStore cache version so UI/SMC updates immediately.
   */
  public migrateBarsToDb(
    symbolRaw: string,
    bars: NormalizedDailyBar[],
    opts: { overwriteExisting?: boolean; bumpMeta?: boolean } = {}
  ): number {
    if (bars.length === 0) return 0;
    const sym = symbolRaw.trim().toUpperCase();
    const nowIso = new Date().toISOString();
    const latestDate = bars[bars.length - 1].tradingDate;
    const isEquity = DIGIT_RE.test(sym) ? 0 : 1;
    const sector = getNepseSector(sym, '');
    let inserted = 0;

    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO symbols (symbol, name, sector, is_equity, last_date, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(symbol) DO UPDATE SET
           last_date = CASE WHEN symbols.last_date IS NULL OR excluded.last_date > symbols.last_date THEN excluded.last_date ELSE symbols.last_date END,
           updated_at = excluded.updated_at`,
        [sym, sym, sector, isEquity, latestDate, nowIso]
      );

      const sql = opts.overwriteExisting
        ? `INSERT INTO daily_prices (
             trading_date, symbol, name, conf, open, high, low, close, ltp,
             close_ltp, close_ltp_pct, vwap, volume, prev_close, turnover, trans,
             diff, price_range, diff_pct, range_pct, vwap_pct, d120, d180, w52_high, w52_low
           ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL)
           ON CONFLICT(trading_date, symbol) DO UPDATE SET
             open = excluded.open,
             high = excluded.high,
             low = excluded.low,
             close = excluded.close,
             ltp = excluded.ltp,
             vwap = excluded.vwap,
             volume = excluded.volume,
             prev_close = excluded.prev_close,
             turnover = excluded.turnover,
             diff = excluded.diff,
             price_range = excluded.price_range,
             diff_pct = excluded.diff_pct,
             range_pct = excluded.range_pct`
        : `INSERT INTO daily_prices (
             trading_date, symbol, name, conf, open, high, low, close, ltp,
             close_ltp, close_ltp_pct, vwap, volume, prev_close, turnover, trans,
             diff, price_range, diff_pct, range_pct, vwap_pct, d120, d180, w52_high, w52_low
           ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL)
           ON CONFLICT(trading_date, symbol) DO NOTHING`;

      const stmt = this.db.prepare(sql);
      for (const b of bars) {
        const res = stmt.run(
          b.tradingDate,
          sym,
          sym,
          b.open,
          b.high,
          b.low,
          b.close,
          b.ltp,
          b.vwap,
          b.volume,
          b.prevClose,
          b.turnover,
          b.diff,
          b.priceRange,
          b.diffPct,
          b.rangePct
        );
        inserted += Number(res.changes ?? 0);
      }
    });

    if (opts.bumpMeta !== false && inserted > 0) {
      this.db.bumpMetaVersion('market');
    }
    return inserted;
  }

  /**
   * Synchronously pulls & migrates a single company (used by CLI and tests).
   */
  public async syncOneCompany(
    symbolRaw: string,
    opts: {
      overwriteExisting?: boolean;
      maxPages?: number;
      pageDelayMs?: number;
      fetchImpl?: typeof fetch;
    } = {}
  ): Promise<{ symbol: string; rowsFetched: number; rowsInserted: number; recordsTotal: number; skipped: boolean }> {
    const symbol = symbolRaw.trim().toUpperCase();
    const existingDates = opts.overwriteExisting ? undefined : this.getExistingDatesForSymbol(symbol);
    const fetched = await fetchShareSansarCompanyHistory(symbol, {
      existingDates,
      maxPages: opts.maxPages ?? DEFAULT_MAX_PAGES,
      pageDelayMs: opts.pageDelayMs ?? 150,
      fetchImpl: opts.fetchImpl,
    });
    const normalized = normalizeShareSansarPriceRows(symbol, fetched.rowsFetched);
    const rowsInserted = this.migrateBarsToDb(symbol, normalized, {
      overwriteExisting: opts.overwriteExisting,
      bumpMeta: true,
    });
    return {
      symbol,
      rowsFetched: fetched.rowsFetched.length,
      rowsInserted,
      recordsTotal: fetched.recordsTotal,
      skipped: rowsInserted === 0 && fetched.stoppedEarlyOnExisting,
    };
  }

  /**
   * Starts a non-blocking background backfill across missing companies, all companies, or specific symbols.
   */
  public startBackfill(opts: {
    mode?: 'missing_only' | 'all' | 'symbols';
    symbols?: string[];
    overwriteExisting?: boolean;
    maxPagesPerSymbol?: number;
    delayMs?: number;
  } = {}): BackfillJobStatus {
    if (this.state.status === 'running') {
      return this.getStatus();
    }

    const mode = opts.mode ?? 'missing_only';
    const targets = this.collectTargetSymbols(mode, opts.symbols);
    const delayMs = Math.max(100, Math.min(opts.delayMs ?? 350, 5000));
    const maxPages = Math.max(1, Math.min(opts.maxPagesPerSymbol ?? DEFAULT_MAX_PAGES, 160));

    this.state = {
      status: 'running',
      mode,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      totalSymbols: targets.length,
      processedSymbols: 0,
      succeededSymbols: 0,
      skippedSymbols: 0,
      failedSymbols: 0,
      totalRowsInserted: 0,
      currentSymbol: null,
      lastError: null,
      stopRequested: false,
      recentLogs: [],
    };
    this.pushLog(null, 'info', `Started background backfill (${mode}) for ${targets.length} symbol(s).`);

    void (async () => {
      try {
        for (const sym of targets) {
          if (this.state.stopRequested) {
            this.state.status = 'stopped';
            this.state.currentSymbol = null;
            this.state.finishedAt = new Date().toISOString();
            this.pushLog(null, 'info', `Backfill stopped after ${this.state.processedSymbols}/${this.state.totalSymbols} symbol(s).`);
            return;
          }

          this.state.currentSymbol = sym;
          try {
            const res = await this.syncOneCompany(sym, {
              overwriteExisting: Boolean(opts.overwriteExisting),
              maxPages,
              pageDelayMs: 120,
            });
            this.state.processedSymbols++;
            this.state.totalRowsInserted += res.rowsInserted;
            if (res.skipped || res.rowsInserted === 0) {
              this.state.skippedSymbols++;
              this.pushLog(sym, 'skip', `Already up to date (${res.recordsTotal} on ShareSansar, 0 new bars).`);
            } else {
              this.state.succeededSymbols++;
              this.pushLog(sym, 'success', `Migrated +${res.rowsInserted} daily bar(s) (fetched ${res.rowsFetched}/${res.recordsTotal}).`);
            }
          } catch (err) {
            this.state.processedSymbols++;
            this.state.failedSymbols++;
            const msg = err instanceof Error ? err.message : 'Backfill failed';
            this.state.lastError = `${sym}: ${msg}`;
            this.pushLog(sym, 'error', msg);
          }

          if (delayMs > 0 && !this.state.stopRequested) {
            await sleep(delayMs);
          }
        }

        this.state.status = 'completed';
        this.state.currentSymbol = null;
        this.state.finishedAt = new Date().toISOString();
        this.pushLog(
          null,
          'success',
          `Completed: ${this.state.succeededSymbols} updated, ${this.state.skippedSymbols} skipped, ${this.state.failedSymbols} failed, +${this.state.totalRowsInserted} bars migrated.`
        );
      } catch (err) {
        this.state.status = 'error';
        this.state.currentSymbol = null;
        this.state.finishedAt = new Date().toISOString();
        this.state.lastError = err instanceof Error ? err.message : 'Unexpected backfill error';
        this.pushLog(null, 'error', this.state.lastError);
      }
    })();

    return this.getStatus();
  }
}
