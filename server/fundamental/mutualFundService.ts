import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  MutualFundAnalyticsResponse,
  MutualFundBrokerWindow,
  MutualFundCommonStockAgg,
  MutualFundConfluenceLabel,
  MutualFundCostSource,
  MutualFundFiscalYearSummary,
  MutualFundFlowDirection,
  MutualFundHoldingAction,
  MutualFundMonthTimelineItem,
  MutualFundSchemeHoldingRow,
  MutualFundSchemeSummary,
  MutualFundScrapeRunInfo,
  MutualFundSectorAgg,
  MutualFundStockDetailResponse,
  StockMutualFundSignal,
} from '../../src/types/mutualFund.ts';
import type { SqliteDatabase } from '../db/sqliteAdapter.ts';
import type { MarketStore } from '../marketStore.ts';
import { getNepseSector } from '../sectors.ts';

const MUTUAL_FUND_INDEX_URL = 'https://nepsealpha.com/mutual-fund-navs';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const JINA_UA = 'Mozilla/5.0 (compatible; NEPSE-Workbench/1.0)';

const BS_MONTHS: Array<{ num: number; name: string; aliases: string[] }> = [
  { num: 1, name: 'Baisakh', aliases: ['baisakh', 'baishakh'] },
  { num: 2, name: 'Jestha', aliases: ['jestha', 'jeth'] },
  { num: 3, name: 'Ashadh', aliases: ['ashadh', 'ashar', 'asar'] },
  { num: 4, name: 'Shrawan', aliases: ['shrawan', 'shravan', 'saun', 'sawan'] },
  { num: 5, name: 'Bhadra', aliases: ['bhadra', 'bhadau'] },
  { num: 6, name: 'Ashwin', aliases: ['ashwin', 'aswin', 'asoj'] },
  { num: 7, name: 'Kartik', aliases: ['kartik', 'kartik'] },
  { num: 8, name: 'Mangsir', aliases: ['mangsir', 'mangshir'] },
  { num: 9, name: 'Poush', aliases: ['poush', 'paush', 'push'] },
  { num: 10, name: 'Magh', aliases: ['magh'] },
  { num: 11, name: 'Falgun', aliases: ['falgun', 'phalgun', 'fagun'] },
  { num: 12, name: 'Chaitra', aliases: ['chaitra', 'chait'] },
];

export interface ParsedBsMonth {
  monthKey: string; // YYYY-MM (BS), e.g. 2082-07
  monthLabel: string; // e.g. "Kartik 2082/83"
  rawLabel: string;
  fiscalYear: string; // e.g. "2082/83"
  bsYear: number; // e.g. 2082
  bsMonth: number; // 1..12
  bsOrdinal: number; // bsYear * 12 + (bsMonth - 1)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,\sRs%]/g, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeFy(rawYear1: number): string {
  const full = rawYear1 < 100 ? 2000 + rawYear1 : rawYear1;
  const nextShort = String((full + 1) % 100).padStart(2, '0');
  return `${full}/${nextShort}`;
}

export function adDateToApproxBsMonth(isoDate: string): ParsedBsMonth {
  const d = new Date(isoDate);
  const safe = Number.isFinite(d.getTime()) ? d : new Date();
  // Approximate AD->BS offset (+56 years, +8.5 months) for fallback if month text missing
  const bsTotalMonths = (safe.getUTCFullYear() + 56) * 12 + safe.getUTCMonth() + 8;
  const bsYear = Math.floor(bsTotalMonths / 12);
  const bsMonth = (bsTotalMonths % 12) + 1;
  const fyStart = bsMonth >= 4 ? bsYear : bsYear - 1;
  const monthMeta = BS_MONTHS[bsMonth - 1] ?? BS_MONTHS[0];
  const fiscalYear = normalizeFy(fyStart);
  return {
    monthKey: `${bsYear}-${String(bsMonth).padStart(2, '0')}`,
    monthLabel: `${monthMeta.name} ${fiscalYear}`,
    rawLabel: `${monthMeta.name} ${fiscalYear}`,
    fiscalYear,
    bsYear,
    bsMonth,
    bsOrdinal: bsYear * 12 + (bsMonth - 1),
  };
}

export function parseNepaliFundMonth(
  rawMonth: string | null | undefined,
  fallbackIsoDate?: string | null
): ParsedBsMonth {
  const text = (rawMonth || '').trim();
  // Pattern 1: canonical "2082-07"
  const keyMatch = text.match(/^(20\d{2})[-/](\d{1,2})$/);
  if (keyMatch) {
    const bsYear = Number(keyMatch[1]);
    const bsMonth = Math.max(1, Math.min(12, Number(keyMatch[2])));
    const fyStart = bsMonth >= 4 ? bsYear : bsYear - 1;
    const fiscalYear = normalizeFy(fyStart);
    const meta = BS_MONTHS[bsMonth - 1] ?? BS_MONTHS[0];
    return {
      monthKey: `${bsYear}-${String(bsMonth).padStart(2, '0')}`,
      monthLabel: `${meta.name} ${fiscalYear}`,
      rawLabel: text,
      fiscalYear,
      bsYear,
      bsMonth,
      bsOrdinal: bsYear * 12 + (bsMonth - 1),
    };
  }

  const lower = text.toLowerCase();
  const matchedMonth = BS_MONTHS.find((m) =>
    m.aliases.some((alias) => new RegExp(`\\b${alias}\\b`, 'i').test(lower))
  );

  // Look for FY e.g. "82-83", "82/83", "2082/83", "2082-2083" or single year "2082"
  const fyMatch = text.match(/((?:20)?\d{2})\s*[-/]\s*(?:20)?(\d{2})/);
  const singleYearMatch = text.match(/\b(20\d{2}|\d{2})\b/);

  if (matchedMonth) {
    let bsYear: number;
    let fiscalYear: string;
    if (fyMatch) {
      const fyStartRaw = Number(fyMatch[1]);
      const fyStart = fyStartRaw < 100 ? 2000 + fyStartRaw : fyStartRaw;
      fiscalYear = normalizeFy(fyStart);
      bsYear = matchedMonth.num >= 4 ? fyStart : fyStart + 1;
    } else if (singleYearMatch) {
      const yrRaw = Number(singleYearMatch[1]);
      bsYear = yrRaw < 100 ? 2000 + yrRaw : yrRaw;
      const fyStart = matchedMonth.num >= 4 ? bsYear : bsYear - 1;
      fiscalYear = normalizeFy(fyStart);
    } else {
      const fallback = adDateToApproxBsMonth(fallbackIsoDate || new Date().toISOString());
      const fyStart = matchedMonth.num >= 4 ? fallback.bsYear : fallback.bsYear - 1;
      bsYear = fallback.bsYear;
      fiscalYear = normalizeFy(fyStart);
    }

    return {
      monthKey: `${bsYear}-${String(matchedMonth.num).padStart(2, '0')}`,
      monthLabel: `${matchedMonth.name} ${fiscalYear}`,
      rawLabel: text,
      fiscalYear,
      bsYear,
      bsMonth: matchedMonth.num,
      bsOrdinal: bsYear * 12 + (matchedMonth.num - 1),
    };
  }

  return adDateToApproxBsMonth(fallbackIsoDate || new Date().toISOString());
}

export interface ParsedMutualFundIndexScheme {
  schemeSymbol: string;
  schemeName: string;
  fundType: string | null;
  totalPaidUp: number | null;
  expenseRatio: number | null;
  peRatio: number | null;
  dateOfMaturity: string | null;
  monthlyNav: number | null;
  weeklyNav: number | null;
  marketPrice: number | null;
  assetStockMarketPct: number | null;
  assetCashPct: number | null;
  assetFixedIncomePct: number | null;
  assetStockMarketAmt: number | null;
  assetCashAmt: number | null;
  assetFixedIncomeAmt: number | null;
  expectedDividend: string | null;
  monthlyNavDate: string | null;
}

export function parseNepseAlphaMutualFundIndexHtml(html: string): ParsedMutualFundIndexScheme[] {
  const m = html.match(/data-page="([^"]+)"/) ?? html.match(/data-page='([^']+)'/);
  if (!m) return [];
  const decoded = decodeHtmlEntities(m[1]);
  let parsed: { props?: { navs_trends?: Array<Record<string, unknown>>; pe_ratios?: Record<string, unknown> } };
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return [];
  }

  const trends = Array.isArray(parsed.props?.navs_trends) ? parsed.props!.navs_trends! : [];
  const peMap = parsed.props?.pe_ratios && typeof parsed.props.pe_ratios === 'object' ? parsed.props.pe_ratios : {};

  const out: ParsedMutualFundIndexScheme[] = [];
  for (const row of trends) {
    const sym = String(row.symbol || '').trim().toUpperCase();
    if (!sym) continue;
    const latestPriceObj =
      row.latest_todayprice && typeof row.latest_todayprice === 'object'
        ? (row.latest_todayprice as Record<string, unknown>)
        : null;
    out.push({
      schemeSymbol: sym,
      schemeName: String(row.name || sym).trim(),
      fundType: row.type ? String(row.type).trim() : null,
      totalPaidUp: toNum(row.total_paid_up),
      expenseRatio: toNum(row.expense_ratio),
      peRatio: toNum((peMap as Record<string, unknown>)[sym]),
      dateOfMaturity: row.date_of_maturity ? String(row.date_of_maturity) : null,
      monthlyNav: toNum(row.monthly_nav),
      weeklyNav: toNum(row.weekly_nav),
      marketPrice: toNum(latestPriceObj?.today_price),
      assetStockMarketPct: toNum(row.asset_stock_market),
      assetCashPct: toNum(row.asset_cash),
      assetFixedIncomePct: toNum(row.asset_fixed_income),
      assetStockMarketAmt: toNum(row.asset_stock_market_amt),
      assetCashAmt: toNum(row.asset_cash_amt),
      assetFixedIncomeAmt: toNum(row.asset_fixed_income_amt),
      expectedDividend: row.excepted_dividend !== undefined && row.excepted_dividend !== null
        ? String(row.excepted_dividend)
        : null,
      monthlyNavDate: row.monthly_nav_date ? String(row.monthly_nav_date) : null,
    });
  }
  return out;
}

export interface ParsedMutualFundHoldingItem {
  stockSymbol: string;
  stockName: string | null;
  shares: number;
  rawMonth: string;
  parsedMonth: ParsedBsMonth;
}

export function parseNepseAlphaSchemeHoldingsHtml(
  html: string,
  fallbackNavDate?: string | null
): ParsedMutualFundHoldingItem[] {
  const tableMatch = html.match(/<table[^>]*id=["']stockHoldings["'][^>]*>([\s\S]*?)<\/table>/i);
  const scopeHtml = tableMatch ? tableMatch[1] : html;
  const trs = [...scopeHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const items: ParsedMutualFundHoldingItem[] = [];
  for (const tr of trs) {
    const tds = [...tr[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)];
    if (tds.length < 2) continue;
    const rawSym = decodeHtmlEntities(tds[0][2].replace(/<[^>]+>/g, '')).trim().toUpperCase();
    if (!rawSym || rawSym === 'STOCK' || !/^[A-Z0-9._-]{1,24}$/.test(rawSym)) continue;
    const titleMatch = tds[0][1].match(/title=["']([^"']*)["']/i);
    const stockName = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : null;
    const sharesNum = toNum(decodeHtmlEntities(tds[1][2].replace(/<[^>]+>/g, '')));
    if (sharesNum === null || sharesNum < 0) continue;
    const rawMonth = tds[2]
      ? decodeHtmlEntities(tds[2][2].replace(/<[^>]+>/g, '')).trim()
      : '';
    const parsedMonth = parseNepaliFundMonth(rawMonth, fallbackNavDate);
    items.push({
      stockSymbol: rawSym,
      stockName: stockName || null,
      shares: sharesNum,
      rawMonth: rawMonth || parsedMonth.monthLabel,
      parsedMonth,
    });
  }
  return items;
}

async function fetchHtmlBypassCloudflare(url: string, timeoutMs = 20_000): Promise<{
  ok: boolean;
  html: string;
  sourceMode: 'direct' | 'jina_reader_html';
  rateLimited?: boolean;
  retryAfterMs?: number;
}> {
  // Tier 1: Direct HTTP fetch
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(Math.min(9_000, timeoutMs)),
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (res.ok) {
      const html = await res.text();
      if (
        !/Just a moment|cf-browser-verification|_cf_chl_opt/i.test(html) &&
        (/stockHoldings|MutualFundNavs|navs_trends|<table/i.test(html))
      ) {
        return { ok: true, html, sourceMode: 'direct' };
      }
    }
  } catch {
    // Fall through to Jina bypass
  }

  // Tier 2: Jina Reader HTML bypass (avoid double-hitting when rate-limited)
  let sawRateLimit = false;
  let retryAfterMs: number | undefined;
  for (const noCache of ['false', 'true'] as const) {
    try {
      const headers: Record<string, string> = {
        'X-Return-Format': 'html',
        'User-Agent': JINA_UA,
        Accept: 'text/html,*/*;q=0.8',
      };
      if (noCache === 'true') headers['X-No-Cache'] = 'true';
      const res = await fetch(`https://r.jina.ai/${url}`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers,
      });
      if (res.status === 429) {
        sawRateLimit = true;
        const ra = Number(res.headers.get('retry-after'));
        if (Number.isFinite(ra) && ra > 0) {
          retryAfterMs = Math.min(20_000, ra * 1000);
        }
        break;
      }
      if (res.ok) {
        const html = await res.text();
        if (
          !/<title>\s*Just a moment/i.test(html) &&
          /stockHoldings|MutualFundNavs|navs_trends|<table/i.test(html)
        ) {
          return { ok: true, html, sourceMode: 'jina_reader_html' };
        }
      }
    } catch {
      // Retry next header combination
    }
  }

  return { ok: false, html: '', sourceMode: 'jina_reader_html', rateLimited: sawRateLimit, retryAfterMs };
}

interface StoredHoldingDbRow {
  scheme_symbol: string;
  scheme_name: string | null;
  month_key: string;
  month_label: string;
  bs_ordinal: number;
  fiscal_year: string;
  stock_symbol: string;
  stock_name: string | null;
  shares: number;
  ltp_at_snapshot: number | null;
  market_value_rs: number | null;
  avg_cost_price?: number | null;
  scraped_at: string;
}

interface BrokerConfluenceItem {
  symbol: string;
  sessionsCount: number;
  brokerVwap: number | null;
  avgNas: number | null;
  avgBsi: number | null;
  avgDrs: number | null;
  netTop5FlowCr: number | null;
}

interface StoredNavDbRow {
  scheme_symbol: string;
  month_key: string;
  month_label: string;
  bs_year: number;
  bs_month: number;
  bs_ordinal: number;
  fiscal_year: string;
  monthly_nav: number | null;
  weekly_nav: number | null;
  market_price: number | null;
  asset_stock_market_pct: number | null;
  asset_cash_pct: number | null;
  asset_fixed_income_pct: number | null;
  asset_stock_market_amt: number | null;
  asset_cash_amt: number | null;
  asset_fixed_income_amt: number | null;
  expected_dividend: string | null;
  monthly_nav_date: string | null;
  scraped_at: string;
}

interface StoredSchemeDbRow {
  scheme_symbol: string;
  scheme_name: string;
  fund_type: string | null;
  total_paid_up: number | null;
  expense_ratio: number | null;
  pe_ratio: number | null;
  date_of_maturity: string | null;
  updated_at: string;
}

export class MutualFundService {
  private readonly db: SqliteDatabase;
  private readonly store: MarketStore;
  private readonly archiveDir: string;
  private syncInFlight: Promise<MutualFundScrapeRunInfo> | null = null;
  private signalCache: { key: string; expiresAt: number; map: Map<string, StockMutualFundSignal> } | null = null;

  constructor(db: SqliteDatabase, store: MarketStore, dataDir: string) {
    this.db = db;
    this.store = store;
    this.archiveDir = path.resolve(dataDir, 'mutual-fund-archive');
  }

  private invalidateCaches(): void {
    this.signalCache = null;
  }

  private buildBrokerConfluenceMap(maxSessions = 10): {
    window: MutualFundBrokerWindow;
    map: Map<string, BrokerConfluenceItem>;
  } {
    const map = new Map<string, BrokerConfluenceItem>();
    try {
      const dateRows = this.db.query<{ trading_date: string }>(
        `SELECT DISTINCT trading_date FROM floorsheet_stock_summaries ORDER BY trading_date DESC LIMIT ?`,
        [Math.max(1, Math.min(30, maxSessions))]
      );
      if (dateRows.length === 0) {
        return { window: { startDate: null, endDate: null, sessionsCount: 0 }, map };
      }
      const dates = dateRows.map((d) => d.trading_date);
      const endDate = dates[0];
      const startDate = dates[dates.length - 1];
      const placeholders = dates.map(() => '?').join(',');
      const aggRows = this.db.query<{
        symbol: string;
        sessions_cnt: number;
        sum_val: number | null;
        sum_qty: number | null;
        avg_nas: number | null;
        avg_bsi: number | null;
        avg_drs: number | null;
        sum_net_top5: number | null;
      }>(
        `SELECT
           UPPER(symbol) AS symbol,
           COUNT(DISTINCT trading_date) AS sessions_cnt,
           SUM(total_value) AS sum_val,
           SUM(total_qty) AS sum_qty,
           AVG(nas) AS avg_nas,
           AVG(bsi) AS avg_bsi,
           AVG(drs) AS avg_drs,
           SUM(net_top5_flow_value) AS sum_net_top5
         FROM floorsheet_stock_summaries
         WHERE trading_date IN (${placeholders})
         GROUP BY UPPER(symbol)`,
        dates
      );
      for (const r of aggRows) {
        const qty = Number(r.sum_qty ?? 0);
        const val = Number(r.sum_val ?? 0);
        map.set(r.symbol, {
          symbol: r.symbol,
          sessionsCount: Number(r.sessions_cnt ?? 0),
          brokerVwap: qty > 0 && val > 0 ? round2(val / qty) : null,
          avgNas: r.avg_nas !== null && Number.isFinite(Number(r.avg_nas)) ? round1(Number(r.avg_nas)) : null,
          avgBsi: r.avg_bsi !== null && Number.isFinite(Number(r.avg_bsi)) ? round1(Number(r.avg_bsi)) : null,
          avgDrs: r.avg_drs !== null && Number.isFinite(Number(r.avg_drs)) ? round1(Number(r.avg_drs)) : null,
          netTop5FlowCr: r.sum_net_top5 !== null && Number.isFinite(Number(r.sum_net_top5)) ? round2(Number(r.sum_net_top5) / 1e7) : null,
        });
      }
      return { window: { startDate, endDate, sessionsCount: dates.length }, map };
    } catch {
      return { window: { startDate: null, endDate: null, sessionsCount: 0 }, map };
    }
  }

  private computeConfluence(params: {
    fundsHoldingCount: number;
    fundsTotalCount: number;
    isTopByValue: boolean;
    netSharesDelta: number | null;
    broker: BrokerConfluenceItem | null;
  }): { label: MutualFundConfluenceLabel; score: number | null } {
    const { fundsHoldingCount, fundsTotalCount, isTopByValue, netSharesDelta, broker } = params;
    if (!broker || broker.sessionsCount === 0) {
      return { label: 'No Floor Sheet', score: null };
    }
    const nas = broker.avgNas ?? 50;
    const drs = broker.avgDrs ?? 50;
    const flowCr = broker.netTop5FlowCr ?? 0;
    const breadth = fundsTotalCount > 0 ? (fundsHoldingCount / fundsTotalCount) * 100 : 0;

    // 0..100 confluence score combining broker accumulation, MF conviction, and MF flow
    const brokerPts = Math.max(0, Math.min(50, nas * 0.45 + (flowCr > 0 ? Math.min(15, flowCr * 1.5) : Math.max(-15, flowCr * 1.2)) - Math.max(0, drs - 55) * 0.35));
    const mfPts = Math.max(0, Math.min(35, breadth * 0.35 + (isTopByValue ? 12 : 0)));
    const flowPts = netSharesDelta === null ? 7 : netSharesDelta > 0 ? 15 : netSharesDelta < 0 ? 0 : 7;
    const score = Math.round(Math.max(0, Math.min(100, brokerPts + mfPts + flowPts)));

    if (fundsHoldingCount > 0 && flowCr > 0 && nas >= 55 && drs < 58 && (isTopByValue || (netSharesDelta ?? 0) > 0 || breadth >= 35)) {
      return { label: 'Strong Bullish', score };
    }
    if (fundsHoldingCount > 0 && (flowCr > 0 || nas >= 55)) {
      return { label: 'MF + Broker Align', score };
    }
    if (fundsHoldingCount > 0 && flowCr < -0.5 && drs >= 55) {
      return { label: 'Divergence (Broker Selling)', score };
    }
    if (fundsHoldingCount === 0 && flowCr > 0 && nas >= 55) {
      return { label: 'Broker Accumulating', score };
    }
    return { label: 'Neutral', score };
  }

  private computeSchemeStockCostMap(
    allHoldings: StoredHoldingDbRow[],
    upToOrdinal: number
  ): Map<string, { price: number; source: MutualFundCostSource }> {
    const costMap = new Map<string, { price: number; source: MutualFundCostSource }>();
    const byPair = new Map<string, StoredHoldingDbRow[]>();
    for (const h of allHoldings) {
      if (h.bs_ordinal > upToOrdinal) continue;
      const key = `${h.scheme_symbol}|${h.stock_symbol}`;
      const list = byPair.get(key) ?? [];
      list.push(h);
      byPair.set(key, list);
    }

    for (const [key, list] of byPair.entries()) {
      list.sort((a, b) => a.bs_ordinal - b.bs_ordinal);
      // Priority 1: Explicitly imported/stored avg_cost_price on the latest snapshot
      const latestWithCost = [...list].reverse().find((r) => typeof r.avg_cost_price === 'number' && r.avg_cost_price > 0);
      if (latestWithCost && typeof latestWithCost.avg_cost_price === 'number') {
        costMap.set(key, { price: round2(latestWithCost.avg_cost_price), source: 'imported' });
        continue;
      }
      // Priority 2: Multi-month positive share-delta weighted average snapshot LTP
      if (list.length >= 2) {
        let addedCostSum = 0;
        let addedSharesSum = 0;
        for (let i = 1; i < list.length; i++) {
          const delta = list[i].shares - list[i - 1].shares;
          const snapPx = list[i].ltp_at_snapshot;
          if (delta > 0 && snapPx !== null && snapPx > 0) {
            addedCostSum += delta * snapPx;
            addedSharesSum += delta;
          }
        }
        if (addedSharesSum > 0) {
          costMap.set(key, { price: round2(addedCostSum / addedSharesSum), source: 'est_delta_avg' });
        }
      }
    }
    return costMap;
  }

  private buildLivePriceMap(): {
    ltpMap: Map<string, number>;
    nameMap: Map<string, string>;
    sectorMap: Map<string, string>;
  } {
    const ltpMap = new Map<string, number>();
    const nameMap = new Map<string, string>();
    const sectorMap = new Map<string, string>();
    const latestDate = this.store.getDates().at(-1);
    if (latestDate) {
      for (const row of this.store.getDayPrices(latestDate, false)) {
        const sym = row.symbol.toUpperCase();
        const px = row.ltp ?? row.close ?? null;
        if (px !== null && px > 0) ltpMap.set(sym, px);
        if (row.name) nameMap.set(sym, row.name);
        sectorMap.set(sym, getNepseSector(sym, row.name));
      }
    }
    return { ltpMap, nameMap, sectorMap };
  }

  private writeMonthlyFlatArchive(monthKey: string): void {
    try {
      fs.mkdirSync(this.archiveDir, { recursive: true });
      const navs = this.db.query<Record<string, unknown>>(
        `SELECT * FROM mutual_fund_monthly_navs WHERE month_key = ? ORDER BY scheme_symbol ASC`,
        [monthKey]
      );
      const holdings = this.db.query<Record<string, unknown>>(
        `SELECT * FROM mutual_fund_monthly_holdings WHERE month_key = ? ORDER BY scheme_symbol ASC, shares DESC`,
        [monthKey]
      );
      const payload = {
        monthKey,
        exportedAt: new Date().toISOString(),
        navsCount: navs.length,
        holdingsCount: holdings.length,
        navs,
        holdings,
      };
      fs.writeFileSync(
        path.join(this.archiveDir, `${monthKey}.json`),
        JSON.stringify(payload, null, 2),
        'utf8'
      );
    } catch {
      // Non-fatal flat backup write
    }
  }

  public getLastScrapeRun(): MutualFundScrapeRunInfo | null {
    const row = this.db.get<{
      run_id: string;
      triggered_by: string;
      status: string;
      schemes_total: number;
      schemes_succeeded: number;
      holdings_upserted: number;
      months_detected_json: string;
      errors_json: string;
      started_at: string;
      finished_at: string | null;
    }>(`SELECT * FROM mutual_fund_scrape_runs ORDER BY started_at DESC LIMIT 1`);
    if (!row) return null;
    return {
      runId: row.run_id,
      triggeredBy: row.triggered_by,
      status: row.status,
      schemesTotal: Number(row.schemes_total ?? 0),
      schemesSucceeded: Number(row.schemes_succeeded ?? 0),
      holdingsUpserted: Number(row.holdings_upserted ?? 0),
      monthsDetected: JSON.parse(row.months_detected_json || '[]') as string[],
      errors: JSON.parse(row.errors_json || '[]') as string[],
      startedAt: row.started_at,
      finishedAt: row.finished_at ?? null,
    };
  }

  public hasAnyData(): boolean {
    const c = this.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM mutual_fund_monthly_holdings`);
    return Number(c?.cnt ?? 0) > 0;
  }

  public hasMonthScrapedRecently(isoDate: string): boolean {
    const row = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM mutual_fund_scrape_runs WHERE status IN ('success', 'partial') AND substr(started_at, 1, 10) = ?`,
      [isoDate]
    );
    return Number(row?.cnt ?? 0) > 0;
  }

  /**
   * Scrapes https://nepsealpha.com/mutual-fund-navs and each fund's holding page,
   * storing monthly holdings permanently in SQLite without overwriting earlier months.
   */
  public async syncAllMutualFunds(
    triggeredBy: 'manual' | 'scheduled' = 'manual',
    options?: { onlyMissing?: boolean }
  ): Promise<MutualFundScrapeRunInfo> {
    if (this.syncInFlight) return this.syncInFlight;
    this.syncInFlight = this.runSyncInternal(triggeredBy, options).finally(() => {
      this.syncInFlight = null;
    });
    return this.syncInFlight;
  }

  private async runSyncInternal(
    triggeredBy: 'manual' | 'scheduled',
    options?: { onlyMissing?: boolean }
  ): Promise<MutualFundScrapeRunInfo> {
    const onlyMissing = options?.onlyMissing === true;
    const runId = `mf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const startedAt = new Date().toISOString();
    const errors: string[] = [];
    const monthsDetectedSet = new Set<string>();
    const monthsKeysTouched = new Set<string>();
    let schemesTotal = 0;
    let schemesSucceeded = 0;
    let holdingsUpserted = 0;

    this.db.run(
      `INSERT INTO mutual_fund_scrape_runs (run_id, triggered_by, status, started_at) VALUES (?, ?, 'running', ?)`,
      [runId, triggeredBy, startedAt]
    );

    try {
      const idxRes = await fetchHtmlBypassCloudflare(MUTUAL_FUND_INDEX_URL, 25_000);
      if (!idxRes.ok) {
        throw new Error('Could not fetch NepseAlpha mutual-fund-navs index page.');
      }
      const schemes = parseNepseAlphaMutualFundIndexHtml(idxRes.html);
      schemesTotal = schemes.length;
      if (schemes.length === 0) {
        throw new Error('No mutual fund schemes parsed from NepseAlpha mutual-fund-navs.');
      }

      const { ltpMap } = this.buildLivePriceMap();
      const nowIso = new Date().toISOString();

      // Upsert scheme master profiles immediately
      this.db.transaction(() => {
        for (const s of schemes) {
          this.db.run(
            `INSERT INTO mutual_fund_schemes (
              scheme_symbol, scheme_name, fund_type, total_paid_up, expense_ratio, pe_ratio, date_of_maturity, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(scheme_symbol) DO UPDATE SET
              scheme_name = excluded.scheme_name,
              fund_type = excluded.fund_type,
              total_paid_up = excluded.total_paid_up,
              expense_ratio = excluded.expense_ratio,
              pe_ratio = excluded.pe_ratio,
              date_of_maturity = excluded.date_of_maturity,
              updated_at = excluded.updated_at`,
            [
              s.schemeSymbol,
              s.schemeName,
              s.fundType,
              s.totalPaidUp,
              s.expenseRatio,
              s.peRatio,
              s.dateOfMaturity,
              nowIso,
            ]
          );
        }
      });

      let targetSchemes = schemes;
      let preExistingCount = 0;
      if (onlyMissing) {
        const latestMonthRow = this.db.get<{ month_key: string }>(
          `SELECT month_key FROM mutual_fund_monthly_holdings ORDER BY bs_ordinal DESC LIMIT 1`
        );
        if (latestMonthRow?.month_key) {
          const existingRows = this.db.query<{ scheme_symbol: string }>(
            `SELECT DISTINCT scheme_symbol FROM mutual_fund_monthly_holdings WHERE month_key = ?`,
            [latestMonthRow.month_key]
          );
          const existingSet = new Set(existingRows.map((r) => r.scheme_symbol));
          targetSchemes = schemes.filter((s) => !existingSet.has(s.schemeSymbol));
          preExistingCount = schemes.length - targetSchemes.length;
        }
      }

      // Fetch individual scheme holdings in polite batches of 2 + cooldown retry for 429s
      const fetchOneScheme = async (scheme: ParsedMutualFundIndexScheme) => {
        const url = `${MUTUAL_FUND_INDEX_URL}/${encodeURIComponent(scheme.schemeSymbol)}`;
        try {
          const res = await fetchHtmlBypassCloudflare(url, 22_000);
          if (!res.ok) {
            return {
              scheme,
              items: null as ParsedMutualFundHoldingItem[] | null,
              url,
              err: `${res.rateLimited ? 'Temporarily unavailable — retrying' : 'Source blocked'} (${scheme.schemeSymbol})`,
              rateLimited: Boolean(res.rateLimited),
              retryAfterMs: res.retryAfterMs,
            };
          }
          const items = parseNepseAlphaSchemeHoldingsHtml(res.html, scheme.monthlyNavDate);
          return { scheme, items, url, err: null as string | null, rateLimited: false, retryAfterMs: undefined };
        } catch (e) {
          return {
            scheme,
            items: null as ParsedMutualFundHoldingItem[] | null,
            url,
            err: `${scheme.schemeSymbol}: ${e instanceof Error ? e.message : 'fetch error'}`,
            rateLimited: false,
            retryAfterMs: undefined,
          };
        }
      };

      const allResults: Array<Awaited<ReturnType<typeof fetchOneScheme>>> = [];
      const retryQueue: ParsedMutualFundIndexScheme[] = [];
      let maxRetryAfterMs = 0;
      const BATCH_SIZE = 2;
      for (let i = 0; i < targetSchemes.length; i += BATCH_SIZE) {
        const batch = targetSchemes.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(batch.map(fetchOneScheme));
        let hitRateLimitInBatch = false;
        for (const r of batchResults) {
          if (r.err) {
            retryQueue.push(r.scheme);
            if (r.rateLimited) {
              hitRateLimitInBatch = true;
              maxRetryAfterMs = Math.max(maxRetryAfterMs, r.retryAfterMs ?? 8_000);
            }
          } else {
            allResults.push(r);
          }
        }
        if (i + BATCH_SIZE < targetSchemes.length) {
          await new Promise((r) => setTimeout(r, hitRateLimitInBatch ? 2_500 : 350));
        }
      }

      if (retryQueue.length > 0) {
        const cooldownMs = Math.min(15_000, Math.max(4_000, maxRetryAfterMs));
        await new Promise((r) => setTimeout(r, cooldownMs));
        for (const retryScheme of retryQueue) {
          const retried = await fetchOneScheme(retryScheme);
          allResults.push(retried);
          await new Promise((r) => setTimeout(r, retried.rateLimited ? 2_500 : 850));
        }
      }

      schemesSucceeded = preExistingCount;
      this.db.transaction(() => {
        for (const br of allResults) {
          const { scheme, items, url, err } = br;
          if (err) {
            errors.push(err);
          }
          if (items && items.length > 0) {
            schemesSucceeded += 1;
            const navMonthsForScheme = new Map<string, ParsedBsMonth>();
            for (const item of items) {
              const { parsedMonth } = item;
              monthsDetectedSet.add(parsedMonth.monthLabel);
              monthsKeysTouched.add(parsedMonth.monthKey);
              navMonthsForScheme.set(parsedMonth.monthKey, parsedMonth);

              const ltp = ltpMap.get(item.stockSymbol) ?? null;
              const mv = ltp !== null ? round2(item.shares * ltp) : null;
              this.db.run(
                `INSERT INTO mutual_fund_monthly_holdings (
                  scheme_symbol, month_key, stock_symbol, stock_name, shares,
                  month_label, bs_ordinal, fiscal_year, ltp_at_snapshot, market_value_rs, source_url, scraped_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scheme_symbol, month_key, stock_symbol) DO UPDATE SET
                  stock_name = COALESCE(excluded.stock_name, mutual_fund_monthly_holdings.stock_name),
                  shares = excluded.shares,
                  month_label = excluded.month_label,
                  bs_ordinal = excluded.bs_ordinal,
                  fiscal_year = excluded.fiscal_year,
                  ltp_at_snapshot = COALESCE(excluded.ltp_at_snapshot, mutual_fund_monthly_holdings.ltp_at_snapshot),
                  market_value_rs = COALESCE(excluded.market_value_rs, mutual_fund_monthly_holdings.market_value_rs),
                  source_url = excluded.source_url,
                  scraped_at = excluded.scraped_at`,
                [
                  scheme.schemeSymbol,
                  parsedMonth.monthKey,
                  item.stockSymbol,
                  item.stockName,
                  item.shares,
                  parsedMonth.monthLabel,
                  parsedMonth.bsOrdinal,
                  parsedMonth.fiscalYear,
                  ltp,
                  mv,
                  url,
                  nowIso,
                ]
              );
              holdingsUpserted += 1;
            }

            for (const pm of navMonthsForScheme.values()) {
              this.db.run(
                `INSERT INTO mutual_fund_monthly_navs (
                  scheme_symbol, month_key, month_label, bs_year, bs_month, bs_ordinal, fiscal_year,
                  monthly_nav, weekly_nav, market_price, asset_stock_market_pct, asset_cash_pct,
                  asset_fixed_income_pct, asset_stock_market_amt, asset_cash_amt, asset_fixed_income_amt,
                  expected_dividend, monthly_nav_date, scraped_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scheme_symbol, month_key) DO UPDATE SET
                  month_label = excluded.month_label,
                  monthly_nav = COALESCE(excluded.monthly_nav, mutual_fund_monthly_navs.monthly_nav),
                  weekly_nav = COALESCE(excluded.weekly_nav, mutual_fund_monthly_navs.weekly_nav),
                  market_price = COALESCE(excluded.market_price, mutual_fund_monthly_navs.market_price),
                  asset_stock_market_pct = COALESCE(excluded.asset_stock_market_pct, mutual_fund_monthly_navs.asset_stock_market_pct),
                  asset_cash_pct = COALESCE(excluded.asset_cash_pct, mutual_fund_monthly_navs.asset_cash_pct),
                  asset_fixed_income_pct = COALESCE(excluded.asset_fixed_income_pct, mutual_fund_monthly_navs.asset_fixed_income_pct),
                  asset_stock_market_amt = COALESCE(excluded.asset_stock_market_amt, mutual_fund_monthly_navs.asset_stock_market_amt),
                  asset_cash_amt = COALESCE(excluded.asset_cash_amt, mutual_fund_monthly_navs.asset_cash_amt),
                  asset_fixed_income_amt = COALESCE(excluded.asset_fixed_income_amt, mutual_fund_monthly_navs.asset_fixed_income_amt),
                  expected_dividend = COALESCE(excluded.expected_dividend, mutual_fund_monthly_navs.expected_dividend),
                  monthly_nav_date = COALESCE(excluded.monthly_nav_date, mutual_fund_monthly_navs.monthly_nav_date),
                  scraped_at = excluded.scraped_at`,
                [
                  scheme.schemeSymbol,
                  pm.monthKey,
                  pm.monthLabel,
                  pm.bsYear,
                  pm.bsMonth,
                  pm.bsOrdinal,
                  pm.fiscalYear,
                  scheme.monthlyNav,
                  scheme.weeklyNav,
                  scheme.marketPrice,
                  scheme.assetStockMarketPct,
                  scheme.assetCashPct,
                  scheme.assetFixedIncomePct,
                  scheme.assetStockMarketAmt,
                  scheme.assetCashAmt,
                  scheme.assetFixedIncomeAmt,
                  scheme.expectedDividend,
                  scheme.monthlyNavDate,
                  nowIso,
                ]
              );
            }
          } else if (scheme.monthlyNavDate) {
            const pm = adDateToApproxBsMonth(scheme.monthlyNavDate);
            this.db.run(
              `INSERT INTO mutual_fund_monthly_navs (
                scheme_symbol, month_key, month_label, bs_year, bs_month, bs_ordinal, fiscal_year,
                monthly_nav, weekly_nav, market_price, asset_stock_market_pct, asset_cash_pct,
                asset_fixed_income_pct, asset_stock_market_amt, asset_cash_amt, asset_fixed_income_amt,
                expected_dividend, monthly_nav_date, scraped_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(scheme_symbol, month_key) DO UPDATE SET
                monthly_nav = COALESCE(excluded.monthly_nav, mutual_fund_monthly_navs.monthly_nav),
                weekly_nav = COALESCE(excluded.weekly_nav, mutual_fund_monthly_navs.weekly_nav),
                market_price = COALESCE(excluded.market_price, mutual_fund_monthly_navs.market_price),
                scraped_at = excluded.scraped_at`,
              [
                scheme.schemeSymbol,
                pm.monthKey,
                pm.monthLabel,
                pm.bsYear,
                pm.bsMonth,
                pm.bsOrdinal,
                pm.fiscalYear,
                scheme.monthlyNav,
                scheme.weeklyNav,
                scheme.marketPrice,
                scheme.assetStockMarketPct,
                scheme.assetCashPct,
                scheme.assetFixedIncomePct,
                scheme.assetStockMarketAmt,
                scheme.assetCashAmt,
                scheme.assetFixedIncomeAmt,
                scheme.expectedDividend,
                scheme.monthlyNavDate,
                nowIso,
              ]
            );
          }
        }
      });

      for (const mk of monthsKeysTouched) {
        this.writeMonthlyFlatArchive(mk);
      }

      this.invalidateCaches();
      const finishedAt = new Date().toISOString();
      const status = schemesSucceeded === 0 ? 'failed' : errors.length > 0 ? 'partial' : 'success';
      const runInfo: MutualFundScrapeRunInfo = {
        runId,
        triggeredBy,
        status,
        schemesTotal,
        schemesSucceeded,
        holdingsUpserted,
        monthsDetected: Array.from(monthsDetectedSet),
        errors: errors.slice(0, 20),
        startedAt,
        finishedAt,
      };
      this.db.run(
        `UPDATE mutual_fund_scrape_runs SET
          status = ?, schemes_total = ?, schemes_succeeded = ?, holdings_upserted = ?,
          months_detected_json = ?, errors_json = ?, finished_at = ?
         WHERE run_id = ?`,
        [
          runInfo.status,
          runInfo.schemesTotal,
          runInfo.schemesSucceeded,
          runInfo.holdingsUpserted,
          JSON.stringify(runInfo.monthsDetected),
          JSON.stringify(runInfo.errors),
          finishedAt,
          runId,
        ]
      );
      return runInfo;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown mutual fund scrape error';
      errors.push(msg);
      const finishedAt = new Date().toISOString();
      const runInfo: MutualFundScrapeRunInfo = {
        runId,
        triggeredBy,
        status: 'failed',
        schemesTotal,
        schemesSucceeded,
        holdingsUpserted,
        monthsDetected: Array.from(monthsDetectedSet),
        errors,
        startedAt,
        finishedAt,
      };
      this.db.run(
        `UPDATE mutual_fund_scrape_runs SET
          status = 'failed', schemes_total = ?, schemes_succeeded = ?, holdings_upserted = ?,
          months_detected_json = ?, errors_json = ?, finished_at = ?
         WHERE run_id = ?`,
        [
          schemesTotal,
          schemesSucceeded,
          holdingsUpserted,
          JSON.stringify(runInfo.monthsDetected),
          JSON.stringify(errors),
          finishedAt,
          runId,
        ]
      );
      return runInfo;
    }
  }

  /**
   * Allows importing historical monthly holdings rows (CSV or JSON records) permanently
   * so users can compute 1M, 2M, N-month, or Year-wise deltas immediately from older reports too.
   */
  public importMonthlyHoldings(input: {
    rows?: Array<{
      schemeSymbol: string;
      schemeName?: string;
      monthLabel: string;
      stockSymbol: string;
      stockName?: string;
      shares: number;
      avgCostPrice?: number | null;
    }>;
    csvText?: string;
  }): { inserted: number; monthsDetected: string[]; schemesTouched: number } {
    const parsedRows: Array<{
      schemeSymbol: string;
      schemeName: string;
      monthLabel: string;
      stockSymbol: string;
      stockName: string | null;
      shares: number;
      avgCostPrice: number | null;
    }> = [];

    if (Array.isArray(input.rows)) {
      for (const r of input.rows) {
        const schemeSymbol = String(r.schemeSymbol || '').trim().toUpperCase();
        const stockSymbol = String(r.stockSymbol || '').trim().toUpperCase();
        const shares = toNum(r.shares);
        const avgCostPrice = r.avgCostPrice !== undefined ? toNum(r.avgCostPrice) : null;
        if (!schemeSymbol || !stockSymbol || shares === null || shares < 0 || !r.monthLabel) continue;
        parsedRows.push({
          schemeSymbol,
          schemeName: (r.schemeName || schemeSymbol).trim(),
          monthLabel: String(r.monthLabel).trim(),
          stockSymbol,
          stockName: r.stockName ? String(r.stockName).trim() : null,
          shares,
          avgCostPrice: avgCostPrice !== null && avgCostPrice > 0 ? avgCostPrice : null,
        });
      }
    } else if (typeof input.csvText === 'string' && input.csvText.trim()) {
      const lines = input.csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        if (i === 0 && /scheme/i.test(cols[0] || '') && /stock|symbol/i.test(cols.join(','))) continue;
        if (cols.length < 4) continue;
        const [schemeSym, monthLbl, stockSym, sharesRaw, stockNameRaw, avgCostRaw] = cols;
        const shares = toNum(sharesRaw);
        const parsedCost = avgCostRaw ? toNum(avgCostRaw) : null;
        const schemeSymbol = schemeSym.toUpperCase();
        const stockSymbol = stockSym.toUpperCase();
        if (!schemeSymbol || !stockSymbol || shares === null || shares < 0 || !monthLbl) continue;
        parsedRows.push({
          schemeSymbol,
          schemeName: schemeSymbol,
          monthLabel: monthLbl,
          stockSymbol,
          stockName: stockNameRaw || null,
          shares,
          avgCostPrice: parsedCost !== null && parsedCost > 0 ? parsedCost : null,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const { ltpMap } = this.buildLivePriceMap();
    const monthsDetectedSet = new Set<string>();
    const monthKeysTouched = new Set<string>();
    const schemeSet = new Set<string>();

    this.db.transaction(() => {
      for (const r of parsedRows) {
        const pm = parseNepaliFundMonth(r.monthLabel);
        monthsDetectedSet.add(pm.monthLabel);
        monthKeysTouched.add(pm.monthKey);
        schemeSet.add(r.schemeSymbol);

        this.db.run(
          `INSERT INTO mutual_fund_schemes (scheme_symbol, scheme_name, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(scheme_symbol) DO NOTHING`,
          [r.schemeSymbol, r.schemeName, nowIso]
        );

        const ltp = ltpMap.get(r.stockSymbol) ?? null;
        const mv = ltp !== null ? round2(r.shares * ltp) : null;
        this.db.run(
          `INSERT INTO mutual_fund_monthly_holdings (
            scheme_symbol, month_key, stock_symbol, stock_name, shares,
            month_label, bs_ordinal, fiscal_year, ltp_at_snapshot, market_value_rs, avg_cost_price, source_url, scraped_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual_import', ?)
          ON CONFLICT(scheme_symbol, month_key, stock_symbol) DO UPDATE SET
            stock_name = COALESCE(excluded.stock_name, mutual_fund_monthly_holdings.stock_name),
            shares = excluded.shares,
            month_label = excluded.month_label,
            bs_ordinal = excluded.bs_ordinal,
            fiscal_year = excluded.fiscal_year,
            ltp_at_snapshot = COALESCE(excluded.ltp_at_snapshot, mutual_fund_monthly_holdings.ltp_at_snapshot),
            market_value_rs = COALESCE(excluded.market_value_rs, mutual_fund_monthly_holdings.market_value_rs),
            avg_cost_price = COALESCE(excluded.avg_cost_price, mutual_fund_monthly_holdings.avg_cost_price),
            scraped_at = excluded.scraped_at`,
          [
            r.schemeSymbol,
            pm.monthKey,
            r.stockSymbol,
            r.stockName,
            r.shares,
            pm.monthLabel,
            pm.bsOrdinal,
            pm.fiscalYear,
            ltp,
            mv,
            r.avgCostPrice,
            nowIso,
          ]
        );

        this.db.run(
          `INSERT INTO mutual_fund_monthly_navs (
            scheme_symbol, month_key, month_label, bs_year, bs_month, bs_ordinal, fiscal_year, scraped_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(scheme_symbol, month_key) DO NOTHING`,
          [r.schemeSymbol, pm.monthKey, pm.monthLabel, pm.bsYear, pm.bsMonth, pm.bsOrdinal, pm.fiscalYear, nowIso]
        );
      }
    });

    for (const mk of monthKeysTouched) {
      this.writeMonthlyFlatArchive(mk);
    }
    this.invalidateCaches();
    return {
      inserted: parsedRows.length,
      monthsDetected: Array.from(monthsDetectedSet),
      schemesTouched: schemeSet.size,
    };
  }

  private resolveMonthPairsAndHoldings(): {
    availableMonths: Array<{ monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number; schemesCount: number }>;
    schemeMetaMap: Map<string, StoredSchemeDbRow>;
    navsBySchemeMonth: Map<string, StoredNavDbRow>;
    allHoldings: StoredHoldingDbRow[];
  } {
    const schemeRows = this.db.query<StoredSchemeDbRow>(`SELECT * FROM mutual_fund_schemes ORDER BY scheme_symbol ASC`);
    const schemeMetaMap = new Map(schemeRows.map((s) => [s.scheme_symbol, s]));

    const navRows = this.db.query<StoredNavDbRow>(`SELECT * FROM mutual_fund_monthly_navs ORDER BY bs_ordinal DESC`);
    const navsBySchemeMonth = new Map<string, StoredNavDbRow>();
    for (const n of navRows) {
      navsBySchemeMonth.set(`${n.scheme_symbol}|${n.month_key}`, n);
    }

    const allHoldings = this.db.query<StoredHoldingDbRow>(
      `SELECT h.*, s.scheme_name
       FROM mutual_fund_monthly_holdings h
       LEFT JOIN mutual_fund_schemes s ON s.scheme_symbol = h.scheme_symbol
       ORDER BY h.bs_ordinal DESC, h.scheme_symbol ASC, h.shares DESC`
    );

    const monthBucketMap = new Map<
      string,
      { monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number; schemes: Set<string> }
    >();
    for (const h of allHoldings) {
      const existing = monthBucketMap.get(h.month_key);
      if (!existing) {
        monthBucketMap.set(h.month_key, {
          monthKey: h.month_key,
          monthLabel: h.month_label,
          fiscalYear: h.fiscal_year,
          bsOrdinal: h.bs_ordinal,
          schemes: new Set([h.scheme_symbol]),
        });
      } else {
        existing.schemes.add(h.scheme_symbol);
      }
    }

    const availableMonths = Array.from(monthBucketMap.values())
      .sort((a, b) => b.bsOrdinal - a.bsOrdinal)
      .map((m) => ({
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        fiscalYear: m.fiscalYear,
        bsOrdinal: m.bsOrdinal,
        schemesCount: m.schemes.size,
      }));

    return { availableMonths, schemeMetaMap, navsBySchemeMonth, allHoldings };
  }

  private computeAggregatesForWindow(params: {
    targetMonthKey: string;
    horizonMonths: number;
    availableMonths: Array<{ monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number; schemesCount: number }>;
    allHoldings: StoredHoldingDbRow[];
    schemeMetaMap: Map<string, StoredSchemeDbRow>;
    ltpMap: Map<string, number>;
    nameMap: Map<string, string>;
    sectorMap: Map<string, string>;
    brokerMap?: Map<string, BrokerConfluenceItem>;
  }): {
    targetMonth: { monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number } | null;
    compareBaseMonth: { monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number } | null;
    hasHistoricalComparison: boolean;
    comparedSchemesCount: number;
    totalEquityValueCr: number | null;
    topHoldings: MutualFundCommonStockAgg[];
    top1HoldingByValue: MutualFundCommonStockAgg | null;
    top1HoldingByQty: MutualFundCommonStockAgg | null;
    topBoughtStocks: MutualFundCommonStockAgg[];
    topSoldStocks: MutualFundCommonStockAgg[];
    sectorBreakdown: MutualFundSectorAgg[];
    confluenceAlignedCount: number;
    costMap: Map<string, { price: number; source: MutualFundCostSource }>;
    schemeHoldingsAtTarget: Map<string, Map<string, StoredHoldingDbRow>>;
    schemeBaseCompareMonth: Map<string, { monthKey: string; monthLabel: string; holdings: Map<string, StoredHoldingDbRow> }>;
  } {
    const { targetMonthKey, horizonMonths, availableMonths, allHoldings, schemeMetaMap, ltpMap, nameMap, sectorMap, brokerMap } = params;
    const targetMonth = availableMonths.find((m) => m.monthKey === targetMonthKey) ?? availableMonths[0] ?? null;
    if (!targetMonth) {
      return {
        targetMonth: null,
        compareBaseMonth: null,
        hasHistoricalComparison: false,
        comparedSchemesCount: 0,
        totalEquityValueCr: null,
        topHoldings: [],
        top1HoldingByValue: null,
        top1HoldingByQty: null,
        topBoughtStocks: [],
        topSoldStocks: [],
        sectorBreakdown: [],
        confluenceAlignedCount: 0,
        costMap: new Map(),
        schemeHoldingsAtTarget: new Map(),
        schemeBaseCompareMonth: new Map(),
      };
    }

    const costMap = this.computeSchemeStockCostMap(allHoldings, targetMonth.bsOrdinal);

    // Determine compare base month: closest available month <= targetOrdinal - horizonMonths, or earliest prior month < targetOrdinal if gap < horizon
    const priorMonths = availableMonths.filter((m) => m.bsOrdinal < targetMonth.bsOrdinal);
    const idealOrd = targetMonth.bsOrdinal - Math.max(1, horizonMonths);
    const atOrBeforeIdeal = priorMonths.find((m) => m.bsOrdinal <= idealOrd);
    const compareBaseMonth = atOrBeforeIdeal ?? (priorMonths.length > 0 ? priorMonths[priorMonths.length - 1] : null);

    // Organize holdings by scheme -> month -> stock
    const bySchemeMonth = new Map<string, Map<string, Map<string, StoredHoldingDbRow>>>();
    const schemeOrdinalByMonth = new Map<string, Array<{ monthKey: string; monthLabel: string; bsOrdinal: number }>>();
    const seenSchemeMonthKey = new Set<string>();

    for (const h of allHoldings) {
      let sMap = bySchemeMonth.get(h.scheme_symbol);
      if (!sMap) {
        sMap = new Map();
        bySchemeMonth.set(h.scheme_symbol, sMap);
      }
      let mMap = sMap.get(h.month_key);
      if (!mMap) {
        mMap = new Map();
        sMap.set(h.month_key, mMap);
      }
      mMap.set(h.stock_symbol, h);

      const smId = `${h.scheme_symbol}|${h.month_key}`;
      if (!seenSchemeMonthKey.has(smId)) {
        seenSchemeMonthKey.add(smId);
        const arr = schemeOrdinalByMonth.get(h.scheme_symbol) ?? [];
        arr.push({ monthKey: h.month_key, monthLabel: h.month_label, bsOrdinal: h.bs_ordinal });
        schemeOrdinalByMonth.set(h.scheme_symbol, arr);
      }
    }

    // Gather scheme snapshots at targetMonth (strictly targetMonthKey)
    const schemeHoldingsAtTarget = new Map<string, Map<string, StoredHoldingDbRow>>();
    const schemeBaseCompareMonth = new Map<string, { monthKey: string; monthLabel: string; holdings: Map<string, StoredHoldingDbRow> }>();

    for (const [schemeSym, mMap] of bySchemeMonth.entries()) {
      const targetRows = mMap.get(targetMonth.monthKey);
      if (!targetRows || targetRows.size === 0) continue;
      schemeHoldingsAtTarget.set(schemeSym, targetRows);

      if (compareBaseMonth) {
        // Exact compareBaseMonth if this scheme has it, otherwise closest prior snapshot <= idealOrd or < targetOrdinal
        const exactBase = mMap.get(compareBaseMonth.monthKey);
        if (exactBase && exactBase.size > 0) {
          schemeBaseCompareMonth.set(schemeSym, {
            monthKey: compareBaseMonth.monthKey,
            monthLabel: compareBaseMonth.monthLabel,
            holdings: exactBase,
          });
        } else {
          const schemeMonths = (schemeOrdinalByMonth.get(schemeSym) ?? [])
            .filter((x) => x.bsOrdinal < targetMonth.bsOrdinal)
            .sort((a, b) => b.bsOrdinal - a.bsOrdinal);
          const bestFallback =
            schemeMonths.find((x) => x.bsOrdinal <= idealOrd) ?? schemeMonths[schemeMonths.length - 1];
          if (bestFallback) {
            const hFallback = mMap.get(bestFallback.monthKey);
            if (hFallback) {
              schemeBaseCompareMonth.set(schemeSym, {
                monthKey: bestFallback.monthKey,
                monthLabel: bestFallback.monthLabel,
                holdings: hFallback,
              });
            }
          }
        }
      }
    }

    const totalSchemesInMonth = schemeHoldingsAtTarget.size;
    const comparedSchemesCount = schemeBaseCompareMonth.size;
    const hasHistoricalComparison = comparedSchemesCount > 0;

    // Precompute total equity value per scheme in targetMonth for portfolio weight %
    const schemeTotalValueRs = new Map<string, number>();
    let grandTotalEquityRs = 0;
    for (const [schemeSym, rows] of schemeHoldingsAtTarget.entries()) {
      let sumRs = 0;
      for (const r of rows.values()) {
        const px = ltpMap.get(r.stock_symbol) ?? r.ltp_at_snapshot ?? null;
        if (px !== null && px > 0) {
          sumRs += r.shares * px;
        }
      }
      schemeTotalValueRs.set(schemeSym, sumRs);
      grandTotalEquityRs += sumRs;
    }

    // Aggregate per stock_symbol
    interface StockAcc {
      stockSymbol: string;
      stockName: string;
      fundsHoldingCount: number;
      totalShares: number;
      prevShares: number;
      netSharesDelta: number;
      grossBoughtShares: number;
      grossSoldShares: number;
      fundsBuyingCount: number;
      fundsSellingCount: number;
      fundsNewEntryCount: number;
      fundsExitedCount: number;
      weightSum: number;
      weightCount: number;
      holders: Array<{
        schemeSymbol: string;
        schemeName: string;
        shares: number;
        weightPct: number | null;
        avgCostPrice: number | null;
        costPriceSource: MutualFundCostSource;
      }>;
      topBuyer: { schemeSymbol: string; deltaShares: number } | null;
      topSeller: { schemeSymbol: string; deltaShares: number } | null;
      hasComparisonSample: boolean;
    }

    const stockMap = new Map<string, StockAcc>();
    const ensureStock = (sym: string, fallbackName: string | null): StockAcc => {
      const existing = stockMap.get(sym);
      if (existing) {
        if ((!existing.stockName || existing.stockName === sym) && fallbackName) {
          existing.stockName = fallbackName;
        }
        return existing;
      }
      const resolvedName = nameMap.get(sym) || fallbackName || sym;
      const created: StockAcc = {
        stockSymbol: sym,
        stockName: resolvedName,
        fundsHoldingCount: 0,
        totalShares: 0,
        prevShares: 0,
        netSharesDelta: 0,
        grossBoughtShares: 0,
        grossSoldShares: 0,
        fundsBuyingCount: 0,
        fundsSellingCount: 0,
        fundsNewEntryCount: 0,
        fundsExitedCount: 0,
        weightSum: 0,
        weightCount: 0,
        holders: [],
        topBuyer: null,
        topSeller: null,
        hasComparisonSample: false,
      };
      stockMap.set(sym, created);
      return created;
    };

    for (const [schemeSym, endRows] of schemeHoldingsAtTarget.entries()) {
      const baseSnap = schemeBaseCompareMonth.get(schemeSym) ?? null;
      const startRows = baseSnap?.holdings ?? null;
      const schemeTotalRs = schemeTotalValueRs.get(schemeSym) ?? 0;
      const schemeName = schemeMetaMap.get(schemeSym)?.scheme_name || schemeSym;

      const unionStocks = new Set<string>([
        ...endRows.keys(),
        ...(startRows ? startRows.keys() : []),
      ]);

      for (const stockSym of unionStocks) {
        const endRow = endRows.get(stockSym);
        const startRow = startRows?.get(stockSym);
        const endShares = endRow?.shares ?? 0;
        const startShares = startRow?.shares ?? 0;
        const acc = ensureStock(stockSym, endRow?.stock_name || startRow?.stock_name || null);

        if (endRow && endShares > 0) {
          acc.fundsHoldingCount += 1;
          acc.totalShares += endShares;
          const px = ltpMap.get(stockSym) ?? endRow.ltp_at_snapshot ?? null;
          const wPct =
            px !== null && px > 0 && schemeTotalRs > 0
              ? round2(((endShares * px) / schemeTotalRs) * 100)
              : null;
          if (wPct !== null) {
            acc.weightSum += wPct;
            acc.weightCount += 1;
          }
          const cInfo = costMap.get(`${schemeSym}|${stockSym}`);
          acc.holders.push({
            schemeSymbol: schemeSym,
            schemeName,
            shares: endShares,
            weightPct: wPct,
            avgCostPrice: cInfo?.price ?? null,
            costPriceSource: cInfo?.source ?? 'unavailable',
          });
        }

        if (startRows) {
          acc.hasComparisonSample = true;
          acc.prevShares += startShares;
          const delta = endShares - startShares;
          acc.netSharesDelta += delta;
          if (delta > 0) {
            acc.grossBoughtShares += delta;
            acc.fundsBuyingCount += 1;
            if (!startRow || startShares === 0) acc.fundsNewEntryCount += 1;
            if (!acc.topBuyer || delta > acc.topBuyer.deltaShares) {
              acc.topBuyer = { schemeSymbol: schemeSym, deltaShares: delta };
            }
          } else if (delta < 0) {
            acc.grossSoldShares += Math.abs(delta);
            acc.fundsSellingCount += 1;
            if (!endRow || endShares === 0) acc.fundsExitedCount += 1;
            if (!acc.topSeller || delta < acc.topSeller.deltaShares) {
              acc.topSeller = { schemeSymbol: schemeSym, deltaShares: delta };
            }
          }
        }
      }
    }

    const baseList: MutualFundCommonStockAgg[] = Array.from(stockMap.values()).map((acc) => {
      const px = ltpMap.get(acc.stockSymbol) ?? null;
      const totalValueCr = px !== null && acc.totalShares > 0 ? round2((acc.totalShares * px) / 1e7) : null;
      const netDelta = acc.hasComparisonSample ? acc.netSharesDelta : null;
      const netValueCr =
        netDelta !== null && px !== null ? round2((netDelta * px) / 1e7) : null;
      const netPct =
        acc.hasComparisonSample && acc.prevShares > 0 && netDelta !== null
          ? round1((netDelta / acc.prevShares) * 100)
          : null;
      const holdersSorted = [...acc.holders].sort((a, b) => b.shares - a.shares);

      // Weighted average cost across schemes that actually have imported or estimated cost
      let wCostSum = 0;
      let wCostShares = 0;
      let importedUsed = false;
      for (const h of acc.holders) {
        if (h.avgCostPrice !== null && h.avgCostPrice > 0 && h.shares > 0) {
          wCostSum += h.avgCostPrice * h.shares;
          wCostShares += h.shares;
          if (h.costPriceSource === 'imported') importedUsed = true;
        }
      }
      const avgCostPrice = wCostShares > 0 ? round2(wCostSum / wCostShares) : null;
      const costPriceSource: MutualFundCostSource =
        avgCostPrice === null ? 'unavailable' : importedUsed ? 'imported' : 'est_delta_avg';
      const unrealizedPnlPct =
        avgCostPrice !== null && avgCostPrice > 0 && px !== null && px > 0
          ? round1(((px - avgCostPrice) / avgCostPrice) * 100)
          : null;

      const broker = brokerMap?.get(acc.stockSymbol) ?? null;

      return {
        stockSymbol: acc.stockSymbol,
        stockName: acc.stockName,
        sector: sectorMap.get(acc.stockSymbol) ?? null,
        ltp: px,
        holdRank: null,
        holdRankByCount: null,
        holdRankByValue: null,
        holdRankByQty: null,
        isTopHolding: false,
        isTopHoldingByValue: false,
        isTopHoldingByQty: false,
        topHoldingLabel: null,
        valueTopLabel: null,
        qtyTopLabel: null,
        countTopLabel: null,
        fundsHoldingCount: acc.fundsHoldingCount,
        fundsTotalCount: totalSchemesInMonth,
        fundBreadthPct:
          totalSchemesInMonth > 0 ? round1((acc.fundsHoldingCount / totalSchemesInMonth) * 100) : 0,
        totalShares: acc.totalShares,
        prevShares: acc.hasComparisonSample ? acc.prevShares : null,
        netSharesDelta: netDelta,
        netSharesDeltaPct: netPct,
        totalValueCr,
        netValueCr,
        grossBoughtShares: acc.grossBoughtShares,
        grossSoldShares: acc.grossSoldShares,
        fundsBuyingCount: acc.fundsBuyingCount,
        fundsSellingCount: acc.fundsSellingCount,
        fundsNewEntryCount: acc.fundsNewEntryCount,
        fundsExitedCount: acc.fundsExitedCount,
        avgWeightPct: acc.weightCount > 0 ? round2(acc.weightSum / acc.weightCount) : null,
        avgCostPrice,
        costPriceSource,
        unrealizedPnlPct,
        brokerVwap: broker?.brokerVwap ?? null,
        brokerAvgNas: broker?.avgNas ?? null,
        brokerAvgBsi: broker?.avgBsi ?? null,
        brokerAvgDrs: broker?.avgDrs ?? null,
        brokerNetTop5FlowCr: broker?.netTop5FlowCr ?? null,
        brokerSessionsCount: broker?.sessionsCount ?? 0,
        confluenceLabel: 'No Floor Sheet',
        confluenceScore: null,
        monthFavScore: null,
        buyWeightScore: null,
        sellWeightScore: null,
        isMonthFav: false,
        topHolderSchemes: holdersSorted.slice(0, 5),
        topBuyerScheme: acc.topBuyer,
        topSellerScheme: acc.topSeller,
        buyRank: null,
        sellRank: null,
        isTop1Bought: false,
        isTop1Sold: false,
      };
    });

    // Rank Held Stocks separately by: (1) Fund Count / Breadth, (2) Deployed Rupee Value (Rs Cr), (3) Total Share Quantity
    const heldStocks = baseList.filter((s) => s.fundsHoldingCount > 0);
    const topCutoff = Math.min(25, Math.max(10, Math.round(heldStocks.length * 0.15)));

    const byCount = [...heldStocks].sort((a, b) => {
      if (b.fundsHoldingCount !== a.fundsHoldingCount) return b.fundsHoldingCount - a.fundsHoldingCount;
      const valDiff = (b.totalValueCr ?? 0) - (a.totalValueCr ?? 0);
      if (valDiff !== 0) return valDiff;
      return b.totalShares - a.totalShares;
    });
    byCount.forEach((s, idx) => {
      s.holdRank = idx + 1;
      s.holdRankByCount = idx + 1;
      const isTop = idx < topCutoff || s.fundBreadthPct >= 30;
      s.isTopHolding = isTop;
      if (idx === 0) {
        s.countTopLabel = 'MF #1 Breadth';
        s.topHoldingLabel = 'MF Top #1 Holding';
      } else if (idx < 10) {
        s.countTopLabel = `MF #${idx + 1} Breadth`;
        s.topHoldingLabel = `MF Top #${idx + 1} Holding`;
      } else if (isTop) {
        s.topHoldingLabel = 'MF Top Holding';
      } else if (s.fundsHoldingCount >= 5) {
        s.topHoldingLabel = `Held by ${s.fundsHoldingCount} MFs`;
      }
    });

    const byValue = [...heldStocks].sort((a, b) => {
      const valDiff = (b.totalValueCr ?? 0) - (a.totalValueCr ?? 0);
      if (valDiff !== 0) return valDiff;
      if (b.totalShares !== a.totalShares) return b.totalShares - a.totalShares;
      return b.fundsHoldingCount - a.fundsHoldingCount;
    });
    byValue.forEach((s, idx) => {
      s.holdRankByValue = idx + 1;
      s.isTopHoldingByValue = idx < topCutoff;
      if (idx === 0) s.valueTopLabel = 'MF #1 Value';
      else if (idx < 10) s.valueTopLabel = `MF #${idx + 1} Value`;
      else if (idx < topCutoff) s.valueTopLabel = 'MF Top Value';
    });

    const byQty = [...heldStocks].sort((a, b) => {
      if (b.totalShares !== a.totalShares) return b.totalShares - a.totalShares;
      return (b.totalValueCr ?? 0) - (a.totalValueCr ?? 0);
    });
    byQty.forEach((s, idx) => {
      s.holdRankByQty = idx + 1;
      s.isTopHoldingByQty = idx < topCutoff;
      if (idx === 0) s.qtyTopLabel = 'MF #1 Qty';
      else if (idx < 10) s.qtyTopLabel = `MF #${idx + 1} Qty`;
    });

    // Compute floor sheet broker confluence for every stock
    let confluenceAlignedCount = 0;
    for (const s of baseList) {
      const c = this.computeConfluence({
        fundsHoldingCount: s.fundsHoldingCount,
        fundsTotalCount: s.fundsTotalCount,
        isTopByValue: s.isTopHoldingByValue,
        netSharesDelta: s.netSharesDelta,
        broker: brokerMap?.get(s.stockSymbol) ?? null,
      });
      s.confluenceLabel = c.label;
      s.confluenceScore = c.score;
      if (s.confluenceLabel === 'Strong Bullish' || s.confluenceLabel === 'MF + Broker Align') {
        confluenceAlignedCount += 1;
      }
    }

    // Weighted Month Fav (Top Buy) & Month Top Sell (50% share quantity + 50% rupee value money)
    const rawBought = baseList.filter((s) => (s.netSharesDelta ?? 0) > 0);
    const maxBuyQty = rawBought.reduce((m, s) => Math.max(m, s.netSharesDelta ?? 0), 0);
    const maxBuyVal = rawBought.reduce((m, s) => Math.max(m, Math.max(0, s.netValueCr ?? 0)), 0);
    for (const s of rawBought) {
      const qtyNorm = maxBuyQty > 0 ? ((s.netSharesDelta ?? 0) / maxBuyQty) : 0;
      const valNorm = maxBuyVal > 0 ? (Math.max(0, s.netValueCr ?? 0) / maxBuyVal) : qtyNorm;
      const wScore = round1((qtyNorm * 0.5 + valNorm * 0.5) * 100);
      s.buyWeightScore = wScore;
      s.monthFavScore = wScore;
    }
    const topBoughtStocks = [...rawBought].sort((a, b) => {
      const scDiff = (b.buyWeightScore ?? 0) - (a.buyWeightScore ?? 0);
      if (scDiff !== 0) return scDiff;
      if (b.fundsBuyingCount !== a.fundsBuyingCount) return b.fundsBuyingCount - a.fundsBuyingCount;
      return (b.netValueCr ?? 0) - (a.netValueCr ?? 0);
    });
    topBoughtStocks.forEach((s, idx) => {
      s.buyRank = idx + 1;
      s.isTop1Bought = idx === 0;
      s.isMonthFav = idx === 0;
    });

    const rawSold = baseList.filter((s) => (s.netSharesDelta ?? 0) < 0);
    const maxSellQty = rawSold.reduce((m, s) => Math.max(m, Math.abs(s.netSharesDelta ?? 0)), 0);
    const maxSellVal = rawSold.reduce((m, s) => Math.max(m, Math.abs(Math.min(0, s.netValueCr ?? 0))), 0);
    for (const s of rawSold) {
      const qtyNorm = maxSellQty > 0 ? (Math.abs(s.netSharesDelta ?? 0) / maxSellQty) : 0;
      const valNorm = maxSellVal > 0 ? (Math.abs(Math.min(0, s.netValueCr ?? 0)) / maxSellVal) : qtyNorm;
      s.sellWeightScore = round1((qtyNorm * 0.5 + valNorm * 0.5) * 100);
    }
    const topSoldStocks = [...rawSold].sort((a, b) => {
      const scDiff = (b.sellWeightScore ?? 0) - (a.sellWeightScore ?? 0);
      if (scDiff !== 0) return scDiff;
      if (b.fundsSellingCount !== a.fundsSellingCount) return b.fundsSellingCount - a.fundsSellingCount;
      return (a.netValueCr ?? 0) - (b.netValueCr ?? 0);
    });
    topSoldStocks.forEach((s, idx) => {
      s.sellRank = idx + 1;
      s.isTop1Sold = idx === 0;
    });

    // Sector Breakdown rollup
    const sectorAccMap = new Map<
      string,
      {
        sector: string;
        valueCr: number;
        totalShares: number;
        scriptsCount: number;
        fundsSum: number;
        netFlowValueCr: number;
        netFlowShares: number;
        hasFlow: boolean;
        topScriptSymbol: string;
        topScriptValueCr: number;
        nasSum: number;
        nasCnt: number;
        brokerFlowCrSum: number;
        hasBrokerFlow: boolean;
      }
    >();
    const grandValCr = grandTotalEquityRs > 0 ? grandTotalEquityRs / 1e7 : 0;
    for (const s of heldStocks) {
      const sec = s.sector || 'Unclassified';
      const val = s.totalValueCr ?? 0;
      const curr = sectorAccMap.get(sec) ?? {
        sector: sec,
        valueCr: 0,
        totalShares: 0,
        scriptsCount: 0,
        fundsSum: 0,
        netFlowValueCr: 0,
        netFlowShares: 0,
        hasFlow: false,
        topScriptSymbol: s.stockSymbol,
        topScriptValueCr: val,
        nasSum: 0,
        nasCnt: 0,
        brokerFlowCrSum: 0,
        hasBrokerFlow: false,
      };
      curr.valueCr += val;
      curr.totalShares += s.totalShares;
      curr.scriptsCount += 1;
      curr.fundsSum += s.fundsHoldingCount;
      if (s.netSharesDelta !== null) {
        curr.hasFlow = true;
        curr.netFlowShares += s.netSharesDelta;
        curr.netFlowValueCr += s.netValueCr ?? 0;
      }
      if (val > curr.topScriptValueCr) {
        curr.topScriptValueCr = val;
        curr.topScriptSymbol = s.stockSymbol;
      }
      if (s.brokerAvgNas !== null) {
        curr.nasSum += s.brokerAvgNas;
        curr.nasCnt += 1;
      }
      if (s.brokerNetTop5FlowCr !== null) {
        curr.hasBrokerFlow = true;
        curr.brokerFlowCrSum += s.brokerNetTop5FlowCr;
      }
      sectorAccMap.set(sec, curr);
    }

    const sectorBreakdown: MutualFundSectorAgg[] = Array.from(sectorAccMap.values())
      .map((sec) => ({
        sector: sec.sector,
        equityValueCr: round2(sec.valueCr),
        portfolioWeightPct: grandValCr > 0 ? round1((sec.valueCr / grandValCr) * 100) : 0,
        totalShares: sec.totalShares,
        scriptsCount: sec.scriptsCount,
        avgFundsPerScript: sec.scriptsCount > 0 ? round1(sec.fundsSum / sec.scriptsCount) : 0,
        netFlowValueCr: sec.hasFlow ? round2(sec.netFlowValueCr) : null,
        netFlowShares: sec.hasFlow ? sec.netFlowShares : null,
        topScriptSymbol: sec.topScriptSymbol,
        topScriptValueCr: round2(sec.topScriptValueCr),
        brokerAvgNas: sec.nasCnt > 0 ? round1(sec.nasSum / sec.nasCnt) : null,
        brokerNetTop5FlowCr: sec.hasBrokerFlow ? round2(sec.brokerFlowCrSum) : null,
      }))
      .sort((a, b) => b.equityValueCr - a.equityValueCr);

    return {
      targetMonth,
      compareBaseMonth,
      hasHistoricalComparison,
      comparedSchemesCount,
      totalEquityValueCr: grandTotalEquityRs > 0 ? round2(grandTotalEquityRs / 1e7) : null,
      topHoldings: byValue,
      top1HoldingByValue: byValue[0] ?? null,
      top1HoldingByQty: byQty[0] ?? null,
      topBoughtStocks,
      topSoldStocks,
      sectorBreakdown,
      confluenceAlignedCount,
      costMap,
      schemeHoldingsAtTarget,
      schemeBaseCompareMonth,
    };
  }

  public getStockMutualFundSignals(): Map<string, StockMutualFundSignal> {
    const latestDate = this.store.getDates().at(-1) ?? 'none';
    const lastRunId = this.getLastScrapeRun()?.runId ?? 'none';
    const countRow = this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM mutual_fund_monthly_holdings`);
    const cacheKey = `${latestDate}|${lastRunId}|${countRow?.c ?? 0}`;
    const now = Date.now();
    if (this.signalCache && this.signalCache.key === cacheKey && this.signalCache.expiresAt > now) {
      return this.signalCache.map;
    }

    const resultMap = new Map<string, StockMutualFundSignal>();
    const { availableMonths, schemeMetaMap, allHoldings } = this.resolveMonthPairsAndHoldings();
    const latestMonth = availableMonths[0];
    if (!latestMonth) return resultMap;

    const { ltpMap, nameMap, sectorMap } = this.buildLivePriceMap();
    const { map: brokerMap } = this.buildBrokerConfluenceMap(10);
    const agg = this.computeAggregatesForWindow({
      targetMonthKey: latestMonth.monthKey,
      horizonMonths: 1,
      availableMonths,
      allHoldings,
      schemeMetaMap,
      ltpMap,
      nameMap,
      sectorMap,
      brokerMap,
    });

    const allInvolved = new Map<string, MutualFundCommonStockAgg>();
    for (const s of agg.topHoldings) allInvolved.set(s.stockSymbol, s);
    for (const s of agg.topBoughtStocks) if (!allInvolved.has(s.stockSymbol)) allInvolved.set(s.stockSymbol, s);
    for (const s of agg.topSoldStocks) if (!allInvolved.has(s.stockSymbol)) allInvolved.set(s.stockSymbol, s);

    for (const [sym, item] of allInvolved.entries()) {
      let flowDirection: MutualFundFlowDirection = 'Steady';
      if (item.isMonthFav) flowDirection = 'Month Fav';
      else if (item.isTop1Bought) flowDirection = 'Top #1 Bought';
      else if (item.isTop1Sold) flowDirection = 'Top #1 Sold';
      else if ((item.netSharesDelta ?? 0) > 0 && item.fundsBuyingCount >= 3) flowDirection = 'Strong Accumulation';
      else if ((item.netSharesDelta ?? 0) > 0) flowDirection = 'Accumulating';
      else if ((item.netSharesDelta ?? 0) < 0) flowDirection = 'Distribution';

      resultMap.set(sym, {
        symbol: sym,
        latestMonthKey: latestMonth.monthKey,
        latestMonthLabel: latestMonth.monthLabel,
        fundsHoldingCount: item.fundsHoldingCount,
        totalSchemesInMonth: item.fundsTotalCount,
        totalShares: item.totalShares,
        totalValueCr: item.totalValueCr,
        holdingRank: item.holdRank,
        holdRankByCount: item.holdRankByCount,
        holdRankByValue: item.holdRankByValue,
        holdRankByQty: item.holdRankByQty,
        isTopHolding: item.isTopHolding,
        isTopHoldingByValue: item.isTopHoldingByValue,
        isTopHoldingByQty: item.isTopHoldingByQty,
        topHoldingLabel: item.valueTopLabel ?? item.topHoldingLabel,
        valueTopLabel: item.valueTopLabel,
        qtyTopLabel: item.qtyTopLabel,
        countTopLabel: item.countTopLabel,
        netFlowShares: item.netSharesDelta,
        netFlowValueCr: item.netValueCr,
        flowDirection,
        monthFavScore: item.monthFavScore,
        isMonthFav: item.isMonthFav,
        isTop1Bought: item.isTop1Bought,
        isTop1Sold: item.isTop1Sold,
        monthFavLabel: item.isMonthFav
          ? 'MF Month Fav (#1 Buy)'
          : item.isTop1Sold
            ? 'MF Top #1 Sell'
            : null,
        avgCostPrice: item.avgCostPrice,
        costPriceSource: item.costPriceSource,
        unrealizedPnlPct: item.unrealizedPnlPct,
        brokerVwap: item.brokerVwap,
        brokerAvgNas: item.brokerAvgNas,
        brokerNetTop5FlowCr: item.brokerNetTop5FlowCr,
        confluenceLabel: item.confluenceLabel,
        confluenceScore: item.confluenceScore,
        topHolderSchemes: item.topHolderSchemes.map((h) => ({
          schemeSymbol: h.schemeSymbol,
          schemeName: h.schemeName,
          shares: h.shares,
          valueCr:
            item.ltp !== null ? round2((h.shares * item.ltp) / 1e7) : null,
          avgCostPrice: h.avgCostPrice,
        })),
      });
    }

    this.signalCache = {
      key: cacheKey,
      expiresAt: now + 180_000,
      map: resultMap,
    };
    return resultMap;
  }

  public buildMutualFundAnalytics(opts: {
    monthKey?: string | null;
    horizonMonths?: number;
    schemeSymbol?: string | null;
  } = {}): MutualFundAnalyticsResponse {
    const { availableMonths, schemeMetaMap, navsBySchemeMonth, allHoldings } =
      this.resolveMonthPairsAndHoldings();
    const { ltpMap, nameMap, sectorMap } = this.buildLivePriceMap();
    const { window: brokerWindow, map: brokerMap } = this.buildBrokerConfluenceMap(10);
    const horizonMonths = Math.max(1, Math.min(36, Math.round(opts.horizonMonths ?? 1)));
    const targetMonthKey =
      opts.monthKey && availableMonths.some((m) => m.monthKey === opts.monthKey)
        ? opts.monthKey
        : availableMonths[0]?.monthKey ?? '';

    const agg = this.computeAggregatesForWindow({
      targetMonthKey,
      horizonMonths,
      availableMonths,
      allHoldings,
      schemeMetaMap,
      ltpMap,
      nameMap,
      sectorMap,
      brokerMap,
    });

    // Build per-scheme summary rows
    const monthsPerScheme = new Map<string, Set<string>>();
    for (const h of allHoldings) {
      const set = monthsPerScheme.get(h.scheme_symbol) ?? new Set<string>();
      set.add(h.month_key);
      monthsPerScheme.set(h.scheme_symbol, set);
    }

    const schemeSummaries: MutualFundSchemeSummary[] = [];
    for (const [schemeSym, meta] of schemeMetaMap.entries()) {
      const navRow =
        (agg.targetMonth ? navsBySchemeMonth.get(`${schemeSym}|${agg.targetMonth.monthKey}`) : null) ??
        null;
      const targetRows = agg.schemeHoldingsAtTarget.get(schemeSym);
      let equityValueRs = 0;
      const rowsList: Array<{ sym: string; shares: number; valRs: number }> = [];
      if (targetRows) {
        for (const r of targetRows.values()) {
          const px = ltpMap.get(r.stock_symbol) ?? r.ltp_at_snapshot ?? 0;
          const valRs = px > 0 ? r.shares * px : 0;
          equityValueRs += valRs;
          rowsList.push({ sym: r.stock_symbol, shares: r.shares, valRs });
        }
      }
      rowsList.sort((a, b) => (b.valRs !== a.valRs ? b.valRs - a.valRs : b.shares - a.shares));

      const mNav = navRow?.monthly_nav ?? null;
      const wNav = navRow?.weekly_nav ?? null;
      const mktPx = ltpMap.get(schemeSym) ?? navRow?.market_price ?? null;
      const refNav = wNav ?? mNav;
      const discountPremiumPct =
        mktPx !== null && refNav !== null && refNav > 0
          ? round2(((mktPx - refNav) / refNav) * 100)
          : null;

      schemeSummaries.push({
        schemeSymbol: schemeSym,
        schemeName: meta.scheme_name,
        fundType: meta.fund_type,
        totalPaidUpCr: meta.total_paid_up ? round2(meta.total_paid_up / 1e7) : null,
        expenseRatio: meta.expense_ratio,
        peRatio: meta.pe_ratio,
        dateOfMaturity: meta.date_of_maturity,
        latestMonthKey: navRow?.month_key ?? agg.targetMonth?.monthKey ?? null,
        latestMonthLabel: navRow?.month_label ?? agg.targetMonth?.monthLabel ?? null,
        monthlyNav: mNav,
        weeklyNav: wNav,
        marketPrice: mktPx,
        discountPremiumPct,
        assetStockMarketPct: navRow?.asset_stock_market_pct ?? null,
        assetCashPct: navRow?.asset_cash_pct ?? null,
        assetFixedIncomePct: navRow?.asset_fixed_income_pct ?? null,
        assetStockMarketAmtCr: navRow?.asset_stock_market_amt
          ? round2(navRow.asset_stock_market_amt / 1e7)
          : null,
        expectedDividend: navRow?.expected_dividend ?? null,
        monthlyNavDate: navRow?.monthly_nav_date ?? null,
        holdingsCount: targetRows?.size ?? 0,
        equityPortfolioValueCr: equityValueRs > 0 ? round2(equityValueRs / 1e7) : null,
        monthsStoredCount: monthsPerScheme.get(schemeSym)?.size ?? 0,
        top3Holdings: rowsList.slice(0, 3).map((x) => ({
          stockSymbol: x.sym,
          shares: x.shares,
          weightPct: equityValueRs > 0 && x.valRs > 0 ? round1((x.valRs / equityValueRs) * 100) : null,
        })),
      });
    }

    schemeSummaries.sort((a, b) => (b.holdingsCount !== a.holdingsCount ? b.holdingsCount - a.holdingsCount : (b.equityPortfolioValueCr ?? 0) - (a.equityPortfolioValueCr ?? 0)));

    // Build selected scheme breakdown
    const reqSchemeSym = opts.schemeSymbol?.trim().toUpperCase() || null;
    const chosenSchemeSym =
      (reqSchemeSym && schemeSummaries.some((s) => s.schemeSymbol === reqSchemeSym)
        ? reqSchemeSym
        : schemeSummaries[0]?.schemeSymbol) ?? null;

    let selectedScheme: MutualFundAnalyticsResponse['selectedScheme'] = null;
    if (chosenSchemeSym && agg.targetMonth) {
      const schemeSummary = schemeSummaries.find((s) => s.schemeSymbol === chosenSchemeSym)!;
      const endMap = agg.schemeHoldingsAtTarget.get(chosenSchemeSym) ?? new Map<string, StoredHoldingDbRow>();
      const baseCompare = agg.schemeBaseCompareMonth.get(chosenSchemeSym) ?? null;
      const startMap = baseCompare?.holdings ?? null;

      let totalSchemeValueRs = 0;
      for (const r of endMap.values()) {
        const px = ltpMap.get(r.stock_symbol) ?? r.ltp_at_snapshot ?? 0;
        if (px > 0) totalSchemeValueRs += r.shares * px;
      }

      const unionStocks = new Set<string>([
        ...endMap.keys(),
        ...(startMap ? startMap.keys() : []),
      ]);
      const allSchemeRows: MutualFundSchemeHoldingRow[] = [];

      for (const stockSym of unionStocks) {
        const endRow = endMap.get(stockSym);
        const startRow = startMap?.get(stockSym);
        const shares = endRow?.shares ?? 0;
        const prevShares = startMap ? startRow?.shares ?? 0 : null;
        const deltaShares = prevShares !== null ? shares - prevShares : null;
        const deltaPct =
          prevShares !== null && prevShares > 0 && deltaShares !== null
            ? round1((deltaShares / prevShares) * 100)
            : null;
        const px = ltpMap.get(stockSym) ?? endRow?.ltp_at_snapshot ?? startRow?.ltp_at_snapshot ?? null;
        const mvCr = px !== null && shares > 0 ? round2((shares * px) / 1e7) : null;
        const deltaValCr =
          deltaShares !== null && px !== null ? round2((deltaShares * px) / 1e7) : null;
        const weightPct =
          px !== null && shares > 0 && totalSchemeValueRs > 0
            ? round2(((shares * px) / totalSchemeValueRs) * 100)
            : null;

        let action: MutualFundHoldingAction = 'Baseline';
        if (prevShares !== null && deltaShares !== null) {
          if (shares > 0 && prevShares === 0) action = 'New Entry';
          else if (shares === 0 && prevShares > 0) action = 'Full Exit';
          else if (deltaShares > 0) action = 'Increased';
          else if (deltaShares < 0) action = 'Reduced';
          else action = 'Unchanged';
        }

        const cInfo = agg.costMap.get(`${chosenSchemeSym}|${stockSym}`);
        const avgCostPrice = cInfo?.price ?? null;
        const costPriceSource: MutualFundCostSource = cInfo?.source ?? 'unavailable';
        const unrealizedPnlPct =
          avgCostPrice !== null && avgCostPrice > 0 && px !== null && px > 0
            ? round1(((px - avgCostPrice) / avgCostPrice) * 100)
            : null;
        const broker = brokerMap.get(stockSym) ?? null;
        const conf = this.computeConfluence({
          fundsHoldingCount: shares > 0 ? 1 : 0,
          fundsTotalCount: 1,
          isTopByValue: (weightPct ?? 0) >= 3,
          netSharesDelta: deltaShares,
          broker,
        });

        allSchemeRows.push({
          schemeSymbol: chosenSchemeSym,
          schemeName: schemeSummary.schemeName,
          stockSymbol: stockSym,
          stockName: nameMap.get(stockSym) || endRow?.stock_name || startRow?.stock_name || stockSym,
          sector: sectorMap.get(stockSym) ?? null,
          ltp: px,
          shares,
          prevShares,
          deltaShares,
          deltaPct,
          marketValueCr: mvCr,
          deltaValueCr: deltaValCr,
          portfolioWeightPct: weightPct,
          avgCostPrice,
          costPriceSource,
          unrealizedPnlPct,
          brokerVwap: broker?.brokerVwap ?? null,
          brokerAvgNas: broker?.avgNas ?? null,
          brokerNetTop5FlowCr: broker?.netTop5FlowCr ?? null,
          confluenceLabel: conf.label,
          action,
          monthKey: agg.targetMonth.monthKey,
          monthLabel: agg.targetMonth.monthLabel,
          compareBaseMonthKey: baseCompare?.monthKey ?? null,
          compareBaseMonthLabel: baseCompare?.monthLabel ?? null,
        });
      }

      const bought = allSchemeRows
        .filter((r) => (r.deltaShares ?? 0) > 0)
        .sort((a, b) => (b.deltaValueCr ?? b.deltaShares ?? 0) - (a.deltaValueCr ?? a.deltaShares ?? 0));
      const sold = allSchemeRows
        .filter((r) => (r.deltaShares ?? 0) < 0)
        .sort((a, b) => (a.deltaValueCr ?? a.deltaShares ?? 0) - (b.deltaValueCr ?? b.deltaShares ?? 0));
      const holdings = allSchemeRows
        .filter((r) => r.shares > 0)
        .sort((a, b) => (b.marketValueCr ?? b.shares) - (a.marketValueCr ?? a.shares));

      selectedScheme = {
        scheme: schemeSummary,
        bought,
        sold,
        holdings,
      };
    }

    // Monthly Timeline (1M snapshot per archived month)
    const monthlyTimeline: MutualFundMonthTimelineItem[] = availableMonths.map((m) => {
      const mAgg = this.computeAggregatesForWindow({
        targetMonthKey: m.monthKey,
        horizonMonths: 1,
        availableMonths,
        allHoldings,
        schemeMetaMap,
        ltpMap,
        nameMap,
        sectorMap,
      });
      const rowsForMonth = allHoldings.filter((h) => h.month_key === m.monthKey);
      const uniqueStocks = new Set(rowsForMonth.map((r) => r.stock_symbol));
      const topHold = mAgg.topHoldings[0];
      const topBuy = mAgg.topBoughtStocks[0];
      const topSell = mAgg.topSoldStocks[0];
      return {
        monthKey: m.monthKey,
        monthLabel: m.monthLabel,
        fiscalYear: m.fiscalYear,
        bsYear: Number(m.monthKey.slice(0, 4)),
        bsMonth: Number(m.monthKey.slice(5, 7)),
        bsOrdinal: m.bsOrdinal,
        schemesCount: m.schemesCount,
        holdingsRowsCount: rowsForMonth.length,
        uniqueStocksCount: uniqueStocks.size,
        totalEquityValueCr: mAgg.totalEquityValueCr,
        top1Holding: topHold
          ? {
              stockSymbol: topHold.stockSymbol,
              fundsCount: topHold.fundsHoldingCount,
              totalShares: topHold.totalShares,
            }
          : null,
        top1HoldingByValue: mAgg.top1HoldingByValue && mAgg.top1HoldingByValue.totalValueCr !== null
          ? {
              stockSymbol: mAgg.top1HoldingByValue.stockSymbol,
              valueCr: mAgg.top1HoldingByValue.totalValueCr,
              fundsCount: mAgg.top1HoldingByValue.fundsHoldingCount,
            }
          : null,
        top1Bought:
          topBuy && topBuy.netSharesDelta !== null
            ? {
                stockSymbol: topBuy.stockSymbol,
                netShares: topBuy.netSharesDelta,
                fundsBuyingCount: topBuy.fundsBuyingCount,
              }
            : null,
        top1Sold:
          topSell && topSell.netSharesDelta !== null
            ? {
                stockSymbol: topSell.stockSymbol,
                netShares: topSell.netSharesDelta,
                fundsSellingCount: topSell.fundsSellingCount,
              }
            : null,
      };
    });

    // Fiscal Year-Wise Rollup (compare latest month in FY vs earliest month in FY or prior FY)
    const fyBuckets = new Map<string, MutualFundMonthTimelineItem[]>();
    for (const item of monthlyTimeline) {
      const arr = fyBuckets.get(item.fiscalYear) ?? [];
      arr.push(item);
      fyBuckets.set(item.fiscalYear, arr);
    }
    const fiscalYearSummaries: MutualFundFiscalYearSummary[] = Array.from(fyBuckets.entries())
      .map(([fy, items]) => {
        const sorted = [...items].sort((a, b) => a.bsOrdinal - b.bsOrdinal);
        const startItem = sorted[0];
        const endItem = sorted[sorted.length - 1];
        const fyHorizon = Math.max(1, endItem.bsOrdinal - startItem.bsOrdinal);
        const fyAgg =
          sorted.length >= 2
            ? this.computeAggregatesForWindow({
                targetMonthKey: endItem.monthKey,
                horizonMonths: fyHorizon,
                availableMonths,
                allHoldings,
                schemeMetaMap,
                ltpMap,
                nameMap,
                sectorMap,
              })
            : this.computeAggregatesForWindow({
                targetMonthKey: endItem.monthKey,
                horizonMonths: 1,
                availableMonths,
                allHoldings,
                schemeMetaMap,
                ltpMap,
                nameMap,
                sectorMap,
              });
        const vals = sorted
          .map((x) => x.totalEquityValueCr)
          .filter((x): x is number => x !== null);
        const avgEq = vals.length > 0 ? round2(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
        return {
          fiscalYear: fy,
          monthsCount: sorted.length,
          startMonthLabel: startItem.monthLabel,
          endMonthLabel: endItem.monthLabel,
          avgEquityValueCr: avgEq,
          top1Holding: fyAgg.topHoldings[0]
            ? { stockSymbol: fyAgg.topHoldings[0].stockSymbol, fundsCount: fyAgg.topHoldings[0].fundsHoldingCount }
            : null,
          top1NetBought:
            fyAgg.topBoughtStocks[0] && fyAgg.topBoughtStocks[0].netSharesDelta !== null
              ? {
                  stockSymbol: fyAgg.topBoughtStocks[0].stockSymbol,
                  netShares: fyAgg.topBoughtStocks[0].netSharesDelta,
                  fundsBuyingCount: fyAgg.topBoughtStocks[0].fundsBuyingCount,
                }
              : null,
          top1NetSold:
            fyAgg.topSoldStocks[0] && fyAgg.topSoldStocks[0].netSharesDelta !== null
              ? {
                  stockSymbol: fyAgg.topSoldStocks[0].stockSymbol,
                  netShares: fyAgg.topSoldStocks[0].netSharesDelta,
                  fundsSellingCount: fyAgg.topSoldStocks[0].fundsSellingCount,
                }
              : null,
        };
      })
      .sort((a, b) => b.fiscalYear.localeCompare(a.fiscalYear));

    const topByCount = [...agg.topHoldings].sort((a, b) => (a.holdRankByCount ?? 9999) - (b.holdRankByCount ?? 9999))[0] ?? null;

    return {
      generatedAt: new Date().toISOString(),
      sourceUrl: MUTUAL_FUND_INDEX_URL,
      targetMonthKey: agg.targetMonth?.monthKey ?? null,
      targetMonthLabel: agg.targetMonth?.monthLabel ?? null,
      compareBaseMonthKey: agg.compareBaseMonth?.monthKey ?? null,
      compareBaseMonthLabel: agg.compareBaseMonth?.monthLabel ?? null,
      horizonMonths,
      hasHistoricalComparison: agg.hasHistoricalComparison,
      brokerWindow,
      availableMonths,
      summary: {
        schemesTracked: schemeSummaries.length,
        monthsArchived: availableMonths.length,
        totalHoldingsRows: allHoldings.length,
        uniqueScriptsHeld: agg.topHoldings.length,
        totalEquityValueCr: agg.totalEquityValueCr,
        top1Holding: topByCount,
        top1HoldingByValue: agg.top1HoldingByValue,
        top1HoldingByQty: agg.top1HoldingByQty,
        top1Bought: agg.topBoughtStocks[0] ?? null,
        top1Sold: agg.topSoldStocks[0] ?? null,
        confluenceAlignedCount: agg.confluenceAlignedCount,
        comparedSchemesCount: agg.comparedSchemesCount,
      },
      schemes: schemeSummaries,
      topHoldings: agg.topHoldings,
      topBoughtStocks: agg.topBoughtStocks,
      topSoldStocks: agg.topSoldStocks,
      sectorBreakdown: agg.sectorBreakdown,
      selectedScheme,
      monthlyTimeline,
      fiscalYearSummaries,
      lastScrapeRun: this.getLastScrapeRun(),
    };
  }

  public getStockMutualFundDetail(symbolInput: string, horizonMonths = 1): MutualFundStockDetailResponse {
    const symbol = symbolInput.trim().toUpperCase();
    const signalMap = this.getStockMutualFundSignals();
    const signal = signalMap.get(symbol) ?? null;

    const { availableMonths, schemeMetaMap, allHoldings } = this.resolveMonthPairsAndHoldings();
    const { ltpMap, nameMap, sectorMap } = this.buildLivePriceMap();
    const targetMonth = availableMonths[0] ?? null;
    const agg = targetMonth
      ? this.computeAggregatesForWindow({
          targetMonthKey: targetMonth.monthKey,
          horizonMonths,
          availableMonths,
          allHoldings,
          schemeMetaMap,
          ltpMap,
          nameMap,
          sectorMap,
        })
      : null;

    const stockRows = allHoldings.filter((h) => h.stock_symbol === symbol);
    const byMonth = new Map<string, { monthKey: string; monthLabel: string; fiscalYear: string; bsOrdinal: number; funds: number; shares: number }>();
    for (const r of stockRows) {
      const curr = byMonth.get(r.month_key);
      if (!curr) {
        byMonth.set(r.month_key, {
          monthKey: r.month_key,
          monthLabel: r.month_label,
          fiscalYear: r.fiscal_year,
          bsOrdinal: r.bs_ordinal,
          funds: r.shares > 0 ? 1 : 0,
          shares: r.shares,
        });
      } else {
        if (r.shares > 0) curr.funds += 1;
        curr.shares += r.shares;
      }
    }
    const sortedHist = Array.from(byMonth.values()).sort((a, b) => a.bsOrdinal - b.bsOrdinal);
    const px = ltpMap.get(symbol) ?? null;
    const monthHistory = sortedHist.map((item, idx) => ({
      monthKey: item.monthKey,
      monthLabel: item.monthLabel,
      fiscalYear: item.fiscalYear,
      fundsCount: item.funds,
      totalShares: item.shares,
      totalValueCr: px !== null ? round2((item.shares * px) / 1e7) : null,
      deltaSharesFromPrev: idx > 0 ? item.shares - sortedHist[idx - 1].shares : null,
    }));

    const schemeHolders: MutualFundStockDetailResponse['schemeHolders'] = [];
    if (agg && targetMonth) {
      for (const [schemeSym, endMap] of agg.schemeHoldingsAtTarget.entries()) {
        const endRow = endMap.get(symbol);
        const startSnap = agg.schemeBaseCompareMonth.get(schemeSym);
        const startRow = startSnap?.holdings.get(symbol);
        if (!endRow && !startRow) continue;

        const shares = endRow?.shares ?? 0;
        const prevShares = startSnap ? startRow?.shares ?? 0 : null;
        const deltaShares = prevShares !== null ? shares - prevShares : null;
        let action: MutualFundHoldingAction = 'Baseline';
        if (prevShares !== null && deltaShares !== null) {
          if (shares > 0 && prevShares === 0) action = 'New Entry';
          else if (shares === 0 && prevShares > 0) action = 'Full Exit';
          else if (deltaShares > 0) action = 'Increased';
          else if (deltaShares < 0) action = 'Reduced';
          else action = 'Unchanged';
        }
        const cInfo = agg.costMap.get(`${schemeSym}|${symbol}`);
        const avgCostPrice = cInfo?.price ?? null;
        const costPriceSource: MutualFundCostSource = cInfo?.source ?? 'unavailable';
        const unrealizedPnlPct =
          avgCostPrice !== null && avgCostPrice > 0 && px !== null && px > 0
            ? round1(((px - avgCostPrice) / avgCostPrice) * 100)
            : null;
        schemeHolders.push({
          schemeSymbol: schemeSym,
          schemeName: schemeMetaMap.get(schemeSym)?.scheme_name || schemeSym,
          shares,
          prevShares,
          deltaShares,
          valueCr: px !== null && shares > 0 ? round2((shares * px) / 1e7) : null,
          avgCostPrice,
          costPriceSource,
          unrealizedPnlPct,
          action,
          monthLabel: targetMonth.monthLabel,
        });
      }
      schemeHolders.sort((a, b) => b.shares - a.shares);
    }

    return {
      symbol,
      signal,
      targetMonthKey: targetMonth?.monthKey ?? null,
      targetMonthLabel: targetMonth?.monthLabel ?? null,
      monthHistory,
      schemeHolders,
    };
  }
}
