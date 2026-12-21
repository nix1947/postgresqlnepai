import fs from 'fs';
import path from 'path';
import type { DbAdapter } from '../db/types.ts';
import type { MarketStore } from '../marketStore.ts';
import type {
  NepseLiveClient,
  NepseMarginEligibleRecord,
  NepseMarginTradeRecord,
} from '../live/nepseLiveClient.ts';
import type { MasterScreenerResponse } from '../../src/types/fundamental.ts';
import type { LongTrendReport } from '../tradeDesk/longTrendEngine.ts';
import { getNepseSector } from '../sectors.ts';

export type MarginRegimeLabel =
  | 'Accumulation Opportunity'
  | 'Healthy Leverage'
  | 'Crowded / Caution'
  | 'Margin-Call Risk'
  | 'Eligible / Quiet'
  | 'Watch';

export interface MarginStockMetric {
  symbol: string;
  companyName: string;
  sector: string;
  shareType: string | null;
  isEligible: boolean;
  isActiveLatest: boolean;
  businessDate: string | null;
  ltp: number | null;
  dayChangePct: number | null;
  // Daily margin flow
  quantity: number;
  amountInvested: number;
  avgMarginPrice: number | null; // NEPSE financed loan per share (amountInvested / quantity)
  impliedLtvPct: number | null; // loan-per-share vs that session's market VWAP/close
  estMarginCallPrice: number | null; // approx price where LTV breaches 80% (20% maintenance margin)
  prevQuantity: number | null;
  prevAmountInvested: number | null;
  amountDelta1dPct: number | null;
  // Multi-session rolling flow
  sumAmount5d: number;
  sumAmount20d: number;
  avgAmount20d: number | null;
  avgMarginPrice5d: number | null; // qty-weighted market entry VWAP across last 5 margin sessions
  avgMarginPrice20d: number | null; // qty-weighted market entry VWAP across last 20 margin sessions
  sessionsActive20d: number;
  streakDays: number;
  leverageSurgeRatio: number | null;
  // Turnover/volume share & leveraged buyer P&L
  stockTurnover: number | null;
  marginTurnoverSharePct: number | null; // true share of daily volume bought on margin (qty / volume * 100)
  estMarginPnl5dPct: number | null;
  estMarginPnl20dPct: number | null;
  drawdownFrom20dHighPct: number | null;
  drawdownFrom60dHighPct: number | null;
  return5dPct: number | null;
  return20dPct: number | null;
  // Cross-engine enrichment
  trendStage: string | null;
  trendScore: number | null;
  rsRank: number | null;
  chandelierStop: number | null;
  pe: number | null;
  pb: number | null;
  roePct: number | null;
  verdict: string | null;
  inBuyZone: boolean;
  lockInOverhang: boolean;
  accumulatedLoss: boolean;
  // Derived scores
  marginOpportunityScore: number;
  marginRiskScore: number;
  regime: MarginRegimeLabel;
  decisionHint: string;
  reasons: string[];
  warnings: string[];
}

export interface MarginMarketHistoryPoint {
  businessDate: string;
  totalAmountInvested: number;
  totalQuantity: number;
  activeStocks: number;
  topSymbol: string | null;
  topAmount: number;
}

export interface MarginSectorBreakdown {
  sector: string;
  activeStocks: number;
  eligibleStocks: number;
  totalAmountInvested: number;
  sharePct: number;
  avgRiskScore: number;
  avgOpportunityScore: number;
  marginCallRiskCount: number;
}

export interface MarginCollectionLogRow {
  id: number;
  businessDate: string | null;
  triggerSource: string;
  source: string;
  rowCount: number;
  eligibleCount: number;
  totalAmountInvested: number;
  status: string;
  errorMessage: string | null;
  durationMs: number;
  collectedAt: string;
}

export interface MarginSummaryReport {
  generatedAt: string;
  latestDate: string | null;
  previousDate: string | null;
  fromDate: string | null;
  toDate: string | null;
  rangeSessionsCount: number;
  rangeMode: boolean;
  latestMarketDate: string | null;
  dataLagSessions: number;
  totalSessionsStored: number;
  kpis: {
    totalAmountInvested: number;
    prevAmountInvested: number | null;
    amountDelta1dPct: number | null;
    avgAmount5d: number | null;
    totalQuantity: number;
    activeStocksCount: number;
    eligibleStocksCount: number;
    opportunityCount: number;
    marginCallRiskCount: number;
    crowdedCount: number;
    newEntrantsCount: number;
    exitsCount: number;
    marketLeverageRegime: 'Risk-On Healthy' | 'Elevated Crowding' | 'Forced-Selling Caution' | 'Neutral / Light';
  };
  newEntrants: string[];
  exits: string[];
  sectors: MarginSectorBreakdown[];
  marketHistory: MarginMarketHistoryPoint[];
  stocks: MarginStockMetric[];
  badgeMap: Record<string, {
    regime: MarginRegimeLabel;
    opportunityScore: number;
    riskScore: number;
    isEligible: boolean;
    isActiveLatest: boolean;
    amountInvested: number;
    marginTurnoverSharePct: number | null;
  }>;
  availableDates: string[];
  recentLogs: MarginCollectionLogRow[];
  sourceNote: string;
}

export interface MarginSymbolHistoryPoint {
  businessDate: string;
  quantity: number;
  amountInvested: number;
  avgMarginPrice: number | null;
  closePrice: number | null;
  stockTurnover: number | null;
  marginTurnoverSharePct: number | null;
}

export interface MarginCollectOutcome {
  status: 'saved' | 'skipped' | 'no_data' | 'error';
  businessDate: string | null;
  rowCount: number;
  eligibleCount: number;
  totalAmountInvested: number;
  csvPath: string | null;
  message: string;
}

export interface MarginTradeServiceDeps {
  db: DbAdapter;
  store: MarketStore;
  dataDir: string;
  nepseClient?: NepseLiveClient;
  getMasterScreener?: (equityOnly: boolean, annualWeightPct: number) => MasterScreenerResponse;
  getLongTrendReport?: () => LongTrendReport;
}

function round(v: number | null | undefined, digits = 2): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function escapeSafeCsvCell(val: unknown): string {
  let s = val === null || val === undefined ? '' : String(val);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function getNepalTodayStr(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function previousWeekdayDates(count: number, anchorDate?: string): string[] {
  const out: string[] = [];
  const base = anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(anchorDate)
    ? new Date(`${anchorDate}T00:00:00Z`)
    : new Date(`${getNepalTodayStr()}T00:00:00Z`);
  for (let step = 0; step < 60 && out.length < count; step++) {
    const d = new Date(base.getTime() - step * 86_400_000);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue; // Mon-Fri NEPSE trading week
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export class MarginTradeService {
  private readonly db: DbAdapter;
  private readonly store: MarketStore;
  private readonly dataDir: string;
  private readonly csvDir: string;
  private readonly nepseClient?: NepseLiveClient;
  private readonly getMasterScreener?: MarginTradeServiceDeps['getMasterScreener'];
  private readonly getLongTrendReport?: MarginTradeServiceDeps['getLongTrendReport'];

  constructor(deps: MarginTradeServiceDeps) {
    this.db = deps.db;
    this.store = deps.store;
    this.dataDir = deps.dataDir;
    this.csvDir = path.join(this.dataDir, 'margin-trades');
    this.nepseClient = deps.nepseClient;
    this.getMasterScreener = deps.getMasterScreener;
    this.getLongTrendReport = deps.getLongTrendReport;
  }

  public getAvailableDates(): string[] {
    const rows = this.db.query<{ business_date: string }>(
      `SELECT DISTINCT business_date FROM margin_trade_snapshots ORDER BY business_date DESC`
    );
    return rows.map((r) => r.business_date);
  }

  public hasDate(businessDate: string): boolean {
    const rows = this.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM margin_trade_snapshots WHERE business_date = ?`,
      [businessDate]
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }

  public upsertMarginTrades(
    businessDate: string,
    rows: NepseMarginTradeRecord[],
    meta?: { source?: string; sourceUrl?: string; skipRaw?: boolean }
  ): number {
    const collectedAt = new Date().toISOString();
    const source = meta?.source ?? 'nepse_official';
    const sourceUrl = meta?.sourceUrl ?? 'https://nepalstock.com.np/margin-trades';
    let saved = 0;

    this.db.transaction(() => {
      for (const r of rows) {
        const sym = r.symbol.trim().toUpperCase();
        if (!sym) continue;
        const avgPrice =
          r.avgMarginPrice ??
          (r.quantity > 0 && r.amountInvested > 0 ? round(r.amountInvested / r.quantity, 2) : null);
        this.db.run(
          `INSERT INTO margin_trade_snapshots (
            business_date, symbol, security_id, security_name, share_type,
            quantity, amount_invested, avg_margin_price, source, source_url, raw_json, collected_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(business_date, symbol) DO UPDATE SET
            security_id = COALESCE(excluded.security_id, margin_trade_snapshots.security_id),
            security_name = excluded.security_name,
            share_type = COALESCE(excluded.share_type, margin_trade_snapshots.share_type),
            quantity = excluded.quantity,
            amount_invested = excluded.amount_invested,
            avg_margin_price = excluded.avg_margin_price,
            source = excluded.source,
            source_url = excluded.source_url,
            raw_json = COALESCE(excluded.raw_json, margin_trade_snapshots.raw_json),
            collected_at = excluded.collected_at`,
          [
            businessDate,
            sym,
            r.id ?? null,
            r.securityName || sym,
            r.shareType ?? null,
            Math.max(0, Math.round(r.quantity)),
            Math.max(0, Number(r.amountInvested.toFixed(2))),
            avgPrice,
            source,
            sourceUrl,
            meta?.skipRaw ? null : JSON.stringify(r.raw ?? {}),
            collectedAt,
          ]
        );
        saved++;
      }
    });

    return saved;
  }

  public upsertEligibleSecurities(records: NepseMarginEligibleRecord[], seenDate?: string): number {
    const today = seenDate ?? getNepalTodayStr();
    const nowIso = new Date().toISOString();
    let count = 0;

    this.db.transaction(() => {
      for (const rec of records) {
        const sym = rec.symbol.trim().toUpperCase();
        if (!sym) continue;
        this.db.run(
          `INSERT INTO margin_eligible_securities (
            symbol, security_id, company_name, security_name, sector_name,
            regulatory_body, instrument_type, status, first_seen_date, last_seen_date, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(symbol) DO UPDATE SET
            security_id = COALESCE(excluded.security_id, margin_eligible_securities.security_id),
            company_name = excluded.company_name,
            security_name = COALESCE(excluded.security_name, margin_eligible_securities.security_name),
            sector_name = COALESCE(excluded.sector_name, margin_eligible_securities.sector_name),
            regulatory_body = COALESCE(excluded.regulatory_body, margin_eligible_securities.regulatory_body),
            instrument_type = COALESCE(excluded.instrument_type, margin_eligible_securities.instrument_type),
            status = COALESCE(excluded.status, margin_eligible_securities.status),
            last_seen_date = excluded.last_seen_date,
            updated_at = excluded.updated_at`,
          [
            sym,
            rec.securityId ?? null,
            rec.companyName || sym,
            rec.securityName ?? null,
            rec.sectorName ?? null,
            rec.regulatoryBody ?? null,
            rec.instrumentType ?? null,
            rec.status ?? null,
            today,
            today,
            nowIso,
          ]
        );
        count++;
      }
    });

    return count;
  }

  public recordCollectionLog(entry: {
    businessDate: string | null;
    triggerSource: string;
    source: string;
    rowCount: number;
    eligibleCount: number;
    totalAmountInvested: number;
    status: string;
    errorMessage?: string | null;
    durationMs: number;
  }): void {
    this.db.run(
      `INSERT INTO margin_collection_logs (
        business_date, trigger_source, source, row_count, eligible_count,
        total_amount_invested, status, error_message, duration_ms, collected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.businessDate,
        entry.triggerSource,
        entry.source,
        entry.rowCount,
        entry.eligibleCount,
        round(entry.totalAmountInvested, 2) ?? 0,
        entry.status,
        entry.errorMessage ?? null,
        Math.max(0, Math.round(entry.durationMs)),
        new Date().toISOString(),
      ]
    );
  }

  public listCollectionLogs(limit = 30): MarginCollectionLogRow[] {
    const capped = Math.max(1, Math.min(200, Math.round(limit)));
    return this.db
      .query<{
        id: number;
        business_date: string | null;
        trigger_source: string;
        source: string;
        row_count: number;
        eligible_count: number;
        total_amount_invested: number;
        status: string;
        error_message: string | null;
        duration_ms: number;
        collected_at: string;
      }>(
        `SELECT * FROM margin_collection_logs ORDER BY id DESC LIMIT ?`,
        [capped]
      )
      .map((r) => ({
        id: r.id,
        businessDate: r.business_date,
        triggerSource: r.trigger_source,
        source: r.source,
        rowCount: r.row_count,
        eligibleCount: r.eligible_count,
        totalAmountInvested: r.total_amount_invested,
        status: r.status,
        errorMessage: r.error_message,
        durationMs: r.duration_ms,
        collectedAt: r.collected_at,
      }));
  }

  public writeDailyCsvArchive(businessDate: string, rows: NepseMarginTradeRecord[]): string {
    fs.mkdirSync(this.csvDir, { recursive: true });
    const filePath = path.join(this.csvDir, `${businessDate}.csv`);
    const header = [
      'business_date',
      'symbol',
      'security_name',
      'share_type',
      'quantity',
      'amount_invested',
      'avg_margin_price',
    ].join(',');
    const lines = rows.map((r) => {
      const avg = r.avgMarginPrice ?? (r.quantity > 0 ? round(r.amountInvested / r.quantity, 2) : '');
      return [
        businessDate,
        r.symbol,
        r.securityName,
        r.shareType ?? '',
        r.quantity,
        r.amountInvested.toFixed(2),
        avg ?? '',
      ]
        .map(escapeSafeCsvCell)
        .join(',');
    });
    fs.writeFileSync(filePath, [header, ...lines].join('\n') + '\n', 'utf-8');
    return filePath;
  }

  public writeEligibleCsvArchive(records: NepseMarginEligibleRecord[]): string {
    fs.mkdirSync(this.csvDir, { recursive: true });
    const filePath = path.join(this.csvDir, 'eligible-latest.csv');
    const header = [
      'symbol',
      'security_id',
      'company_name',
      'sector_name',
      'regulatory_body',
      'instrument_type',
      'status',
    ].join(',');
    const lines = records.map((r) =>
      [
        r.symbol,
        r.securityId ?? '',
        r.companyName,
        r.sectorName ?? '',
        r.regulatoryBody ?? '',
        r.instrumentType ?? '',
        r.status ?? '',
      ]
        .map(escapeSafeCsvCell)
        .join(',')
    );
    fs.writeFileSync(filePath, [header, ...lines].join('\n') + '\n', 'utf-8');
    return filePath;
  }

  /**
   * Collects latest (or targeted) official NEPSE margin trades + margin-eligible list,
   * stores permanently in SQLite, optionally writes CSV archives under data/margin-trades/.
   */
  public async collectFromOfficialNepse(opts?: {
    businessDate?: string;
    trigger?: string;
    force?: boolean;
    writeCsv?: boolean;
    skipRaw?: boolean;
  }): Promise<MarginCollectOutcome> {
    if (!this.nepseClient) {
      throw new Error('NepseLiveClient is not configured for MarginTradeService');
    }
    const started = Date.now();
    const trigger = opts?.trigger ?? 'manual';
    const writeCsv = opts?.writeCsv ?? true;

    try {
      const [tradesRes, eligibleList] = await Promise.all([
        this.nepseClient.fetchOfficialMarginTrades(opts?.businessDate),
        this.nepseClient.fetchOfficialMarginEligibleList().catch(() => [] as NepseMarginEligibleRecord[]),
      ]);

      let eligibleCount = 0;
      if (eligibleList.length > 0) {
        eligibleCount = this.upsertEligibleSecurities(
          eligibleList,
          tradesRes.businessDate ?? getNepalTodayStr()
        );
        if (writeCsv) {
          this.writeEligibleCsvArchive(eligibleList);
        }
      }

      if (tradesRes.status === 'no_data') {
        const msg = tradesRes.reason;
        this.recordCollectionLog({
          businessDate: opts?.businessDate ?? null,
          triggerSource: trigger,
          source: 'nepse_official',
          rowCount: 0,
          eligibleCount,
          totalAmountInvested: 0,
          status: 'no_data',
          errorMessage: msg,
          durationMs: Date.now() - started,
        });
        return {
          status: 'no_data',
          businessDate: opts?.businessDate ?? null,
          rowCount: 0,
          eligibleCount,
          totalAmountInvested: 0,
          csvPath: null,
          message: msg,
        };
      }

      const alreadyExists = this.hasDate(tradesRes.businessDate);
      if (alreadyExists && opts?.force === false) {
        let csvPath: string | null = null;
        if (writeCsv) {
          csvPath = this.writeDailyCsvArchive(tradesRes.businessDate, tradesRes.rows);
        }
        const msg = `Margin trades for ${tradesRes.businessDate} already archived (${tradesRes.rows.length} scrips, Rs ${(tradesRes.totalAmountInvested / 1e7).toFixed(2)} Cr).`;
        this.recordCollectionLog({
          businessDate: tradesRes.businessDate,
          triggerSource: trigger,
          source: 'nepse_official',
          rowCount: tradesRes.rows.length,
          eligibleCount,
          totalAmountInvested: tradesRes.totalAmountInvested,
          status: 'skipped',
          errorMessage: null,
          durationMs: Date.now() - started,
        });
        return {
          status: 'skipped',
          businessDate: tradesRes.businessDate,
          rowCount: tradesRes.rows.length,
          eligibleCount,
          totalAmountInvested: tradesRes.totalAmountInvested,
          csvPath,
          message: msg,
        };
      }

      const saved = this.upsertMarginTrades(tradesRes.businessDate, tradesRes.rows, {
        source: 'nepse_official',
        sourceUrl: tradesRes.sourceUrl,
        skipRaw: opts?.skipRaw,
      });
      const csvPath = writeCsv
        ? this.writeDailyCsvArchive(tradesRes.businessDate, tradesRes.rows)
        : null;

      this.recordCollectionLog({
        businessDate: tradesRes.businessDate,
        triggerSource: trigger,
        source: 'nepse_official',
        rowCount: saved,
        eligibleCount,
        totalAmountInvested: tradesRes.totalAmountInvested,
        status: 'success',
        errorMessage: null,
        durationMs: Date.now() - started,
      });

      return {
        status: 'saved',
        businessDate: tradesRes.businessDate,
        rowCount: saved,
        eligibleCount,
        totalAmountInvested: tradesRes.totalAmountInvested,
        csvPath,
        message: `Saved ${saved} margin trade rows for ${tradesRes.businessDate} (Rs ${(tradesRes.totalAmountInvested / 1e7).toFixed(2)} Cr) + ${eligibleCount} eligible companies.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.recordCollectionLog({
        businessDate: opts?.businessDate ?? null,
        triggerSource: trigger,
        source: 'nepse_official',
        rowCount: 0,
        eligibleCount: 0,
        totalAmountInvested: 0,
        status: 'error',
        errorMessage: msg,
        durationMs: Date.now() - started,
      });
      return {
        status: 'error',
        businessDate: opts?.businessDate ?? null,
        rowCount: 0,
        eligibleCount: 0,
        totalAmountInvested: 0,
        csvPath: null,
        message: `Margin collection failed: ${msg}`,
      };
    }
  }

  /**
   * Backfills recent trading weekdays from NEPSE's official /api/margin/trades-report?businessDate=...
   * Skips already-archived dates unless force=true.
   */
  public async backfillRecentSessions(opts?: {
    days?: number;
    trigger?: string;
    force?: boolean;
    writeCsv?: boolean;
    skipRaw?: boolean;
  }): Promise<{
    checked: number;
    savedSessions: number;
    skippedSessions: number;
    emptySessions: number;
    errors: number;
    latestDate: string | null;
    eligibleCount: number;
  }> {
    if (!this.nepseClient) {
      throw new Error('NepseLiveClient is not configured for MarginTradeService');
    }
    const maxDays = Math.max(1, Math.min(45, Math.round(opts?.days ?? 15)));
    const writeCsv = opts?.writeCsv ?? true;
    const trigger = opts?.trigger ?? 'backfill';

    // Pull eligible list once
    let eligibleCount = 0;
    try {
      const eligible = await this.nepseClient.fetchOfficialMarginEligibleList();
      if (eligible.length > 0) {
        eligibleCount = this.upsertEligibleSecurities(eligible);
        if (writeCsv) this.writeEligibleCsvArchive(eligible);
      }
    } catch {
      // non-fatal during backfill
    }

    const candidates = previousWeekdayDates(maxDays);
    let savedSessions = 0;
    let skippedSessions = 0;
    let emptySessions = 0;
    let errors = 0;
    let latestDate: string | null = null;

    for (const d of candidates) {
      if (!opts?.force && this.hasDate(d)) {
        skippedSessions++;
        if (!latestDate || d > latestDate) latestDate = d;
        continue;
      }
      const started = Date.now();
      try {
        const res = await this.nepseClient.fetchOfficialMarginTrades(d);
        if (res.status === 'ok' && res.rows.length > 0) {
          this.upsertMarginTrades(res.businessDate, res.rows, {
            source: 'nepse_official',
            sourceUrl: res.sourceUrl,
            skipRaw: opts?.skipRaw,
          });
          if (writeCsv) this.writeDailyCsvArchive(res.businessDate, res.rows);
          savedSessions++;
          if (!latestDate || res.businessDate > latestDate) latestDate = res.businessDate;
          this.recordCollectionLog({
            businessDate: res.businessDate,
            triggerSource: trigger,
            source: 'nepse_official',
            rowCount: res.rows.length,
            eligibleCount,
            totalAmountInvested: res.totalAmountInvested,
            status: 'success',
            durationMs: Date.now() - started,
          });
        } else {
          emptySessions++;
        }
      } catch {
        errors++;
      }
      // Polite rate limit between NEPSE historical queries
      await new Promise((r) => setTimeout(r, 250));
    }

    return {
      checked: candidates.length,
      savedSessions,
      skippedSessions,
      emptySessions,
      errors,
      latestDate,
      eligibleCount,
    };
  }

  public getSymbolHistory(symbol: string, limit = 90): MarginSymbolHistoryPoint[] {
    const cleanSym = symbol.trim().toUpperCase();
    const capped = Math.max(5, Math.min(400, Math.round(limit)));
    const rows = this.db.query<{
      business_date: string;
      quantity: number;
      amount_invested: number;
      avg_margin_price: number | null;
    }>(
      `SELECT business_date, quantity, amount_invested, avg_margin_price
       FROM margin_trade_snapshots
       WHERE symbol = ?
       ORDER BY business_date DESC
       LIMIT ?`,
      [cleanSym, capped]
    );

    const priceHist = this.store.getSymbolHistory(cleanSym);
    const priceByDate = new Map(priceHist.map((p) => [p.date, p]));

    return rows
      .reverse()
      .map((r) => {
        const px = priceByDate.get(r.business_date);
        const turn = px?.turnover && px.turnover > 0 ? px.turnover : null;
        return {
          businessDate: r.business_date,
          quantity: r.quantity,
          amountInvested: r.amount_invested,
          avgMarginPrice: r.avg_margin_price,
          closePrice: px?.close ?? null,
          stockTurnover: turn,
          marginTurnoverSharePct:
            turn && turn > 0 ? round((r.amount_invested / turn) * 100, 2) : null,
        };
      });
  }

  public getMarketHistory(limit = 60): MarginMarketHistoryPoint[] {
    const capped = Math.max(5, Math.min(365, Math.round(limit)));
    const aggRows = this.db.query<{
      business_date: string;
      total_amount: number;
      total_qty: number;
      active_stocks: number;
    }>(
      `SELECT business_date,
              SUM(amount_invested) AS total_amount,
              SUM(quantity) AS total_qty,
              COUNT(*) AS active_stocks
       FROM margin_trade_snapshots
       GROUP BY business_date
       ORDER BY business_date DESC
       LIMIT ?`,
      [capped]
    );

    const topRows = this.db.query<{
      business_date: string;
      symbol: string;
      amount_invested: number;
    }>(
      `SELECT s.business_date, s.symbol, s.amount_invested
       FROM margin_trade_snapshots s
       INNER JOIN (
         SELECT business_date, MAX(amount_invested) AS max_amt
         FROM margin_trade_snapshots
         GROUP BY business_date
       ) m ON m.business_date = s.business_date AND m.max_amt = s.amount_invested`
    );
    const topByDate = new Map<string, { symbol: string; amount: number }>();
    for (const t of topRows) {
      if (!topByDate.has(t.business_date)) {
        topByDate.set(t.business_date, { symbol: t.symbol, amount: t.amount_invested });
      }
    }

    return aggRows.reverse().map((r) => {
      const top = topByDate.get(r.business_date);
      return {
        businessDate: r.business_date,
        totalAmountInvested: round(r.total_amount, 2) ?? 0,
        totalQuantity: Math.round(r.total_qty ?? 0),
        activeStocks: Number(r.active_stocks ?? 0),
        topSymbol: top?.symbol ?? null,
        topAmount: round(top?.amount ?? 0, 2) ?? 0,
      };
    });
  }

  /**
   * Computes full Margin Opportunity & Risk Intelligence report combining permanent
   * margin trade history, official eligible list, price/drawdown history, fundamentals,
   * and Weinstein Long-Trend stages.
   */
  public getSummaryReport(opts?: { date?: string; fromDate?: string; toDate?: string; skipCrossEngine?: boolean }): MarginSummaryReport {
    const availableDates = this.getAvailableDates(); // DESC
    const marketDates = this.store.getDates();
    const latestMarketDate = marketDates.length > 0 ? marketDates[marketDates.length - 1] : null;

    const cleanIso = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : null);
    let reqFrom = cleanIso(opts?.fromDate);
    let reqTo = cleanIso(opts?.toDate);
    const hasRangeInput = Boolean(reqFrom || reqTo);
    if (reqFrom && reqTo && reqFrom > reqTo) {
      const tmp = reqFrom;
      reqFrom = reqTo;
      reqTo = tmp;
    }

    const rangeDatesDesc = hasRangeInput
      ? availableDates.filter((d) => (!reqFrom || d >= reqFrom) && (!reqTo || d <= reqTo))
      : [];
    const rangeMode = hasRangeInput && rangeDatesDesc.length > 1;
    const requestedDate = rangeMode
      ? rangeDatesDesc[0]
      : hasRangeInput && rangeDatesDesc.length === 1
        ? rangeDatesDesc[0]
        : opts?.date && availableDates.includes(opts.date)
          ? opts.date
          : availableDates[0] ?? null;

    const effectiveFromDate = hasRangeInput
      ? rangeDatesDesc[rangeDatesDesc.length - 1] ?? reqFrom
      : requestedDate;
    const effectiveToDate = hasRangeInput
      ? rangeDatesDesc[0] ?? reqTo
      : requestedDate;
    const activeRangeDatesSet = new Set(rangeMode ? rangeDatesDesc : requestedDate ? [requestedDate] : []);

    const prevDate = !rangeMode && requestedDate
      ? availableDates.find((d) => d < requestedDate) ?? null
      : rangeMode && effectiveFromDate
        ? availableDates.find((d) => d < effectiveFromDate) ?? null
        : null;
    const recent20Dates = requestedDate
      ? availableDates.filter((d) => d <= requestedDate).slice(0, 20)
      : [];
    const recent5DatesSet = new Set(recent20Dates.slice(0, 5));

    const eligibleRows = this.db.query<{
      symbol: string;
      company_name: string;
      security_name: string | null;
      sector_name: string | null;
    }>(`SELECT symbol, company_name, security_name, sector_name FROM margin_eligible_securities`);
    const eligibleMap = new Map(eligibleRows.map((r) => [r.symbol.toUpperCase(), r]));

    // Window spans either the full selected date range or latest 20 sessions ending at requestedDate
    const windowStart =
      rangeMode && effectiveFromDate && recent20Dates.length > 0
        ? effectiveFromDate < recent20Dates[recent20Dates.length - 1]
          ? effectiveFromDate
          : recent20Dates[recent20Dates.length - 1]
        : rangeMode && effectiveFromDate
          ? effectiveFromDate
          : recent20Dates[recent20Dates.length - 1] ?? null;
    const windowEnd = rangeMode && effectiveToDate ? effectiveToDate : recent20Dates[0] ?? null;

    const windowRows =
      windowStart && windowEnd
        ? this.db.query<{
            business_date: string;
            symbol: string;
            security_name: string;
            share_type: string | null;
            quantity: number;
            amount_invested: number;
            avg_margin_price: number | null;
          }>(
            `SELECT business_date, symbol, security_name, share_type, quantity, amount_invested, avg_margin_price
             FROM margin_trade_snapshots
             WHERE business_date >= ? AND business_date <= ?
             ORDER BY business_date DESC`,
            [windowStart, windowEnd]
          )
        : [];

    const bySymbolWindow = new Map<string, typeof windowRows>();
    const activeLatestMap = new Map<string, (typeof windowRows)[number]>();
    const activePrevMap = new Map<string, (typeof windowRows)[number]>();

    for (const row of windowRows) {
      const sym = row.symbol.toUpperCase();
      if (!bySymbolWindow.has(sym)) bySymbolWindow.set(sym, []);
      bySymbolWindow.get(sym)!.push(row);
      if (rangeMode && activeRangeDatesSet.has(row.business_date)) {
        const cur = activeLatestMap.get(sym);
        if (!cur) {
          activeLatestMap.set(sym, { ...row });
        } else {
          cur.quantity += row.quantity;
          cur.amount_invested = round(cur.amount_invested + row.amount_invested, 2) ?? cur.amount_invested + row.amount_invested;
          cur.avg_margin_price = cur.quantity > 0 && cur.amount_invested > 0 ? round(cur.amount_invested / cur.quantity, 2) : null;
        }
      } else if (!rangeMode && row.business_date === requestedDate) {
        activeLatestMap.set(sym, row);
      }
      if (prevDate && row.business_date === prevDate) activePrevMap.set(sym, row);
    }

    // Optional cross-engine enrichments
    const screenerMap = new Map<
      string,
      {
        pe: number | null;
        pb: number | null;
        roePct: number | null;
        verdict: string | null;
        inBuyZone: boolean;
        lockInOverhang: boolean;
        accumulatedLoss: boolean;
      }
    >();
    if (!opts?.skipCrossEngine && this.getMasterScreener) {
      try {
        const scr = this.getMasterScreener(true, 70);
        for (const r of scr.rows ?? []) {
          screenerMap.set(r.symbol.toUpperCase(), {
            pe: r.valuation?.pe ?? null,
            pb: r.valuation?.pb ?? null,
            roePct: r.fundamentals?.roePct ?? null,
            verdict: r.fundamentals?.verdict ?? null,
            inBuyZone: Boolean(r.valuation?.inBuyZone),
            lockInOverhang: Boolean(r.fundamentals?.lockInOverhangFlag),
            accumulatedLoss: Boolean(r.fundamentals?.accumulatedLossFlag),
          });
        }
      } catch {
        // non-fatal
      }
    }

    const trendMap = new Map<
      string,
      { stage: string; trendScore: number; rsRank: number; chandelierStop: number | null }
    >();
    if (!opts?.skipCrossEngine && this.getLongTrendReport) {
      try {
        const lt = this.getLongTrendReport();
        for (const c of lt.candidates ?? []) {
          trendMap.set(c.symbol.toUpperCase(), {
            stage: c.stage,
            trendScore: c.trendScore,
            rsRank: c.rsRank,
            chandelierStop: c.tradePlan?.chandelierStop ?? null,
          });
        }
      } catch {
        // non-fatal
      }
    }

    // Latest market day price map for turnover lookup on margin business date
    const marginDayPrices =
      requestedDate && this.store.hasDate(requestedDate)
        ? this.store.getDayPrices(requestedDate, false)
        : [];
    const marginDayPriceMap = new Map(marginDayPrices.map((p) => [p.symbol.toUpperCase(), p]));

    // Universe = all margin-eligible companies + any stock active in the latest 20 sessions
    const universe = new Set<string>([...eligibleMap.keys(), ...bySymbolWindow.keys()]);
    const stocks: MarginStockMetric[] = [];

    for (const sym of universe) {
      const elig = eligibleMap.get(sym);
      const histRows = bySymbolWindow.get(sym) ?? [];
      const latestRow = activeLatestMap.get(sym) ?? null;
      const prevRow = activePrevMap.get(sym) ?? null;
      const isEligible = Boolean(elig);
      const isActiveLatest = Boolean(latestRow);

      const priceSeries = this.store.getSymbolHistory(sym);
      const priceByDate = new Map(priceSeries.map((p) => [p.date, p]));
      const lastBar = priceSeries.length > 0 ? priceSeries[priceSeries.length - 1] : null;
      const marginDayBar = marginDayPriceMap.get(sym) ?? (requestedDate ? priceByDate.get(requestedDate) ?? null : null);
      const ltp = lastBar?.close ?? null;
      const dayChangePct = lastBar?.diff_pct ?? null;

      // Rolling 5D / 20D margin stats
      // NOTE: On NEPSE's official /api/margin/trades-report, `amountInvested` reflects the
      // broker-financed margin loan (~70% LTV of gross value), so true margin entry price is
      // weighted by each session's actual market VWAP/close × margin quantity.
      const rows5d = histRows.filter((r) => recent5DatesSet.has(r.business_date));
      const sumAmount5d = round(rows5d.reduce((s, r) => s + r.amount_invested, 0), 2) ?? 0;
      const sumAmount20d = round(histRows.reduce((s, r) => s + r.amount_invested, 0), 2) ?? 0;
      const avgAmount20d =
        histRows.length > 0 ? round(sumAmount20d / histRows.length, 2) : null;

      const weightedEntryPrice = (arr: typeof histRows): number | null => {
        let weightedSum = 0;
        let qtySum = 0;
        for (const r of arr) {
          const bar = priceByDate.get(r.business_date);
          const sessionPx = bar?.vwap && bar.vwap > 0 ? bar.vwap : bar?.close && bar.close > 0 ? bar.close : null;
          if (sessionPx && r.quantity > 0) {
            weightedSum += sessionPx * r.quantity;
            qtySum += r.quantity;
          }
        }
        return qtySum > 0 ? round(weightedSum / qtySum, 2) : null;
      };

      const avgMarginPrice5d = weightedEntryPrice(rows5d);
      const avgMarginPrice20d = weightedEntryPrice(histRows);

      // Active streak ending at requestedDate
      const activeDateSet = new Set(histRows.map((r) => r.business_date));
      let streakDays = 0;
      for (const d of recent20Dates) {
        if (activeDateSet.has(d)) streakDays++;
        else break;
      }

      const quantity = latestRow?.quantity ?? 0;
      const amountInvested = round(latestRow?.amount_invested ?? 0, 2) ?? 0;
      const avgMarginPrice =
        latestRow?.avg_margin_price ??
        (quantity > 0 && amountInvested > 0 ? round(amountInvested / quantity, 2) : null);
      const marginDayRefPx =
        marginDayBar?.vwap && marginDayBar.vwap > 0
          ? marginDayBar.vwap
          : marginDayBar?.close && marginDayBar.close > 0
            ? marginDayBar.close
            : null;
      // Only compute LTV when loan-per-share is strictly plausible (10%..100% of market price)
      const rawLtv =
        isActiveLatest && avgMarginPrice && marginDayRefPx && marginDayRefPx > 0
          ? (avgMarginPrice / marginDayRefPx) * 100
          : null;
      const impliedLtvPct = rawLtv !== null && rawLtv >= 10 && rawLtv <= 105 ? round(Math.min(100, rawLtv), 1) : null;
      // NEPSE maintenance margin ~20% => approximate margin-call zone when market value drops so Loan / Price >= 0.80
      const estMarginCallPrice =
        isActiveLatest && avgMarginPrice && impliedLtvPct !== null
          ? round(avgMarginPrice / 0.80, 2)
          : null;

      const prevAmount = prevRow ? prevRow.amount_invested : null;
      const amountDelta1dPct =
        !rangeMode && prevAmount && prevAmount > 0 && isActiveLatest
          ? round(((amountInvested - prevAmount) / prevAmount) * 100, 1)
          : null;

      let stockTurnover: number | null = null;
      let stockVolume: number | null = null;
      if (rangeMode) {
        let sumTurn = 0;
        let sumVol = 0;
        for (const d of activeRangeDatesSet) {
          const bar = priceByDate.get(d);
          if (bar?.turnover && bar.turnover > 0) sumTurn += bar.turnover;
          if (bar?.volume && bar.volume > 0) sumVol += bar.volume;
        }
        stockTurnover = sumTurn > 0 ? round(sumTurn, 2) : null;
        stockVolume = sumVol > 0 ? Math.round(sumVol) : null;
      } else {
        stockTurnover =
          marginDayBar?.turnover && marginDayBar.turnover > 0
            ? marginDayBar.turnover
            : lastBar?.turnover && lastBar.turnover > 0
              ? lastBar.turnover
              : null;
        stockVolume =
          marginDayBar?.volume && marginDayBar.volume > 0
            ? marginDayBar.volume
            : lastBar?.volume && lastBar.volume > 0
              ? lastBar.volume
              : null;
      }
      // True margin participation share = margin shares / total traded volume (unaffected by loan-vs-gross)
      const marginTurnoverSharePct =
        isActiveLatest && quantity > 0 && stockVolume && stockVolume > 0
          ? round(Math.min(100, (quantity / stockVolume) * 100), 2)
          : isActiveLatest && stockTurnover && stockTurnover > 0
            ? round(Math.min(100, (amountInvested / stockTurnover) * 100), 2)
            : null;

      // Compare current LTP against qty-weighted market entry VWAP of recent margin trades -> TRUE leveraged holder P&L
      const estMarginPnl5dPct =
        ltp && avgMarginPrice5d && avgMarginPrice5d > 0
          ? round(((ltp - avgMarginPrice5d) / avgMarginPrice5d) * 100, 2)
          : null;
      const estMarginPnl20dPct =
        ltp && avgMarginPrice20d && avgMarginPrice20d > 0
          ? round(((ltp - avgMarginPrice20d) / avgMarginPrice20d) * 100, 2)
          : null;

      // Prior 20D average excluding today if we have multiple sessions (more sensitive surge gauge)
      const priorRows = histRows.filter((r) => r.business_date !== requestedDate);
      const priorAvg =
        priorRows.length >= 2
          ? priorRows.reduce((s, r) => s + r.amount_invested, 0) / priorRows.length
          : avgAmount20d;
      const leverageSurgeRatio =
        isActiveLatest && priorAvg && priorAvg > 0
          ? round(amountInvested / priorAvg, 2)
          : null;

      // Price returns & drawdowns
      const closes = priceSeries.map((p) => p.close).filter((v) => v > 0);
      const high20 = priceSeries.slice(-20).reduce((m, b) => Math.max(m, b.high || b.close), 0);
      const high60 = priceSeries.slice(-60).reduce((m, b) => Math.max(m, b.high || b.close), 0);
      const drawdownFrom20dHighPct =
        ltp && high20 > 0 ? round(((ltp - high20) / high20) * 100, 2) : null;
      const drawdownFrom60dHighPct =
        ltp && high60 > 0 ? round(((ltp - high60) / high60) * 100, 2) : null;
      const return5dPct =
        closes.length >= 6 ? round(((closes[closes.length - 1] - closes[closes.length - 6]) / closes[closes.length - 6]) * 100, 2) : null;
      const return20dPct =
        closes.length >= 21 ? round(((closes[closes.length - 1] - closes[closes.length - 21]) / closes[closes.length - 21]) * 100, 2) : null;

      const scr = screenerMap.get(sym);
      const lt = trendMap.get(sym);
      const companyName = latestRow?.security_name || elig?.company_name || lastBar?.name || sym;
      const sector = elig?.sector_name || getNepseSector(sym, companyName);

      // ---- Opportunity & Risk Scoring ----
      const reasons: string[] = [];
      const warnings: string[] = [];
      let oppScore = isEligible ? 28 : 18;
      let riskScore = 15;

      // Liquidity & active institutional-grade margin participation
      if (isActiveLatest) {
        if (amountInvested >= 5_000_000) {
          oppScore += 10;
          reasons.push(`Strong margin liquidity (Rs ${(amountInvested / 1e5).toFixed(1)}L today)`);
        } else if (amountInvested >= 1_000_000) {
          oppScore += 6;
        }
      }

      // Healthy vs crowded turnover share
      if (marginTurnoverSharePct !== null) {
        if (marginTurnoverSharePct >= 3 && marginTurnoverSharePct <= 18) {
          oppScore += 12;
          reasons.push(`Healthy leveraged share (${marginTurnoverSharePct}% of daily turnover)`);
        } else if (marginTurnoverSharePct > 35) {
          riskScore += 24;
          warnings.push(`Extreme leverage share: ${marginTurnoverSharePct}% of daily turnover`);
        } else if (marginTurnoverSharePct > 22) {
          riskScore += 14;
          warnings.push(`Elevated leverage share: ${marginTurnoverSharePct}% of turnover`);
        }
      }

      // Surge / crowding vs prior average
      if (leverageSurgeRatio !== null) {
        if (leverageSurgeRatio >= 1.2 && leverageSurgeRatio <= 2.4 && (return5dPct ?? 0) >= 0) {
          oppScore += 10;
          reasons.push(`Steady margin accumulation (${leverageSurgeRatio}x prior avg)`);
        } else if (leverageSurgeRatio >= 3.0) {
          riskScore += 18;
          warnings.push(`Crowding spike: ${leverageSurgeRatio}x recent avg margin flow`);
        }
      }

      // Leveraged buyer P&L -> Margin-call / forced liquidation pressure!
      if (estMarginPnl5dPct !== null) {
        if (estMarginPnl5dPct <= -8) {
          riskScore += 28;
          warnings.push(`Recent 5D margin buyers underwater ${estMarginPnl5dPct}% (forced-sell risk)`);
        } else if (estMarginPnl5dPct <= -4) {
          riskScore += 16;
          warnings.push(`5D margin buyers down ${estMarginPnl5dPct}%`);
        } else if (estMarginPnl5dPct >= 1 && estMarginPnl5dPct <= 12) {
          oppScore += 12;
          reasons.push(`Margin buyers profitable (+${estMarginPnl5dPct}% vs 5D avg entry)`);
        } else if (estMarginPnl5dPct > 18) {
          riskScore += 10;
          warnings.push(`Extended above 5D margin entry (+${estMarginPnl5dPct}%)`);
        }
      }

      // Drawdown stress on leveraged holders
      if (drawdownFrom60dHighPct !== null) {
        if (drawdownFrom60dHighPct <= -20) {
          riskScore += 18;
          warnings.push(`Deep ${drawdownFrom60dHighPct}% drawdown from 60D high`);
        } else if (drawdownFrom60dHighPct <= -12 && isActiveLatest) {
          riskScore += 10;
          warnings.push(`${drawdownFrom60dHighPct}% below 60D high`);
        } else if (drawdownFrom20dHighPct !== null && drawdownFrom20dHighPct >= -6 && (return20dPct ?? 0) > 0) {
          oppScore += 8;
        }
      }

      // Technical trend stage alignment
      if (lt) {
        if (
          lt.stage === 'Stage 2A: Early Breakout' ||
          lt.stage === 'Stage 2C: Support Pullback' ||
          lt.stage === 'Stage 2B: Trend Leader'
        ) {
          oppScore += 18;
          reasons.push(`${lt.stage} · RS ${lt.rsRank}`);
        } else if (lt.stage === 'Stage 1: Coiling Base') {
          oppScore += 8;
          reasons.push('Coiling Stage 1 base');
        } else if (lt.stage === 'Stage 2D: Extended (Wait)') {
          riskScore += 10;
          warnings.push('Technically extended — wait for pullback');
        } else if (lt.stage.startsWith('Stage 4')) {
          riskScore += 22;
          warnings.push(`${lt.stage} — falling knife with leverage`);
        } else if (lt.stage.startsWith('Stage 3')) {
          riskScore += 12;
          warnings.push(`${lt.stage} — distribution risk`);
        }
      }

      // Fundamental quality & risk flags
      if (scr) {
        if (scr.inBuyZone) {
          oppScore += 10;
          reasons.push('Valuation in Buy Zone');
        }
        if (scr.verdict === 'STRONG BUY' || scr.verdict === 'BUY') {
          oppScore += 8;
        }
        if (scr.lockInOverhang) {
          riskScore += 14;
          warnings.push('Promoter/lock-in supply overhang flag');
        }
        if (scr.accumulatedLoss) {
          riskScore += 18;
          warnings.push('Accumulated loss / weak fundamentals');
        }
      }

      if (streakDays >= 3 && (estMarginPnl5dPct ?? 0) >= 0) {
        oppScore += 6;
        reasons.push(`${streakDays}-session active margin streak`);
      }

      const marginOpportunityScore = clamp(oppScore);
      const marginRiskScore = clamp(riskScore);

      let regime: MarginRegimeLabel;
      let decisionHint: string;
      if (marginRiskScore >= 60) {
        regime = 'Margin-Call Risk';
        decisionHint = 'Avoid new leverage; watch for forced-liquidation washout or honor Chandelier stop.';
      } else if (marginRiskScore >= 44 && isActiveLatest) {
        regime = 'Crowded / Caution';
        decisionHint = 'Elevated leverage or extension — tighten stops and wait for clean pullback.';
      } else if (isActiveLatest && marginOpportunityScore >= 66 && marginRiskScore <= 38) {
        regime = 'Accumulation Opportunity';
        decisionHint = 'Clean Stage 2 / fundamental support with healthy margin inflow — prioritize pullback entries.';
      } else if (isActiveLatest && marginOpportunityScore >= 50) {
        regime = 'Healthy Leverage';
        decisionHint = 'Constructive leverage participation; confirm with floor-sheet accumulation.';
      } else if (isEligible && !isActiveLatest) {
        regime = 'Eligible / Quiet';
        decisionHint = 'Officially margin-eligible with low leverage crowding today.';
      } else {
        regime = 'Watch';
        decisionHint = 'Monitor daily margin flow and price stability before acting.';
      }

      stocks.push({
        symbol: sym,
        companyName,
        sector,
        shareType: latestRow?.share_type ?? null,
        isEligible,
        isActiveLatest,
        businessDate: requestedDate,
        ltp,
        dayChangePct,
        quantity,
        amountInvested,
        avgMarginPrice,
        impliedLtvPct,
        estMarginCallPrice,
        prevQuantity: prevRow?.quantity ?? null,
        prevAmountInvested: prevAmount,
        amountDelta1dPct,
        sumAmount5d,
        sumAmount20d,
        avgAmount20d,
        avgMarginPrice5d,
        avgMarginPrice20d,
        sessionsActive20d: histRows.length,
        streakDays,
        leverageSurgeRatio,
        stockTurnover,
        marginTurnoverSharePct,
        estMarginPnl5dPct,
        estMarginPnl20dPct,
        drawdownFrom20dHighPct,
        drawdownFrom60dHighPct,
        return5dPct,
        return20dPct,
        trendStage: lt?.stage ?? null,
        trendScore: lt?.trendScore ?? null,
        rsRank: lt?.rsRank ?? null,
        chandelierStop: lt?.chandelierStop ?? null,
        pe: scr?.pe ?? null,
        pb: scr?.pb ?? null,
        roePct: scr?.roePct ?? null,
        verdict: scr?.verdict ?? null,
        inBuyZone: Boolean(scr?.inBuyZone),
        lockInOverhang: Boolean(scr?.lockInOverhang),
        accumulatedLoss: Boolean(scr?.accumulatedLoss),
        marginOpportunityScore,
        marginRiskScore,
        regime,
        decisionHint,
        reasons: reasons.slice(0, 4),
        warnings: warnings.slice(0, 4),
      });
    }

    // Default sort: active latest first by amountInvested desc, then oppScore desc
    stocks.sort(
      (a, b) =>
        Number(b.isActiveLatest) - Number(a.isActiveLatest) ||
        b.amountInvested - a.amountInvested ||
        b.marginOpportunityScore - a.marginOpportunityScore
    );

    const activeStocks = stocks.filter((s) => s.isActiveLatest);
    const totalAmountInvested =
      round(activeStocks.reduce((s, x) => s + x.amountInvested, 0), 2) ?? 0;
    const totalQuantity = activeStocks.reduce((s, x) => s + x.quantity, 0);
    const marketHistory = this.getMarketHistory(60);

    const prevHistPoint = prevDate
      ? marketHistory.find((m) => m.businessDate === prevDate) ?? null
      : null;
    const prevAmountInvested = prevHistPoint?.totalAmountInvested ?? null;
    const amountDelta1dPct =
      prevAmountInvested && prevAmountInvested > 0
        ? round(((totalAmountInvested - prevAmountInvested) / prevAmountInvested) * 100, 1)
        : null;
    const last5History = requestedDate
      ? marketHistory.filter((m) => m.businessDate <= requestedDate).slice(-5)
      : marketHistory.slice(-5);
    const avgAmount5d =
      last5History.length > 0
        ? round(last5History.reduce((s, m) => s + m.totalAmountInvested, 0) / last5History.length, 2)
        : null;

    const newEntrants = prevDate
      ? activeStocks.filter((s) => !activePrevMap.has(s.symbol)).map((s) => s.symbol)
      : [];
    const exits = prevDate
      ? Array.from(activePrevMap.keys()).filter((sym) => !activeLatestMap.has(sym))
      : [];

    const opportunityCount = stocks.filter((s) => s.regime === 'Accumulation Opportunity').length;
    const marginCallRiskCount = stocks.filter((s) => s.regime === 'Margin-Call Risk').length;
    const crowdedCount = stocks.filter((s) => s.regime === 'Crowded / Caution').length;

    const marketLeverageRegime: MarginSummaryReport['kpis']['marketLeverageRegime'] =
      marginCallRiskCount >= Math.max(5, Math.round(activeStocks.length * 0.18))
        ? 'Forced-Selling Caution'
        : crowdedCount >= Math.max(8, Math.round(activeStocks.length * 0.25))
          ? 'Elevated Crowding'
          : opportunityCount >= 5 && marginCallRiskCount <= 3
            ? 'Risk-On Healthy'
            : 'Neutral / Light';

    // Sector breakdown
    const sectorAcc = new Map<
      string,
      {
        activeStocks: number;
        eligibleStocks: number;
        totalAmountInvested: number;
        riskSum: number;
        oppSum: number;
        riskCount: number;
        count: number;
      }
    >();
    for (const s of stocks) {
      if (!sectorAcc.has(s.sector)) {
        sectorAcc.set(s.sector, {
          activeStocks: 0,
          eligibleStocks: 0,
          totalAmountInvested: 0,
          riskSum: 0,
          oppSum: 0,
          riskCount: 0,
          count: 0,
        });
      }
      const b = sectorAcc.get(s.sector)!;
      if (s.isActiveLatest) {
        b.activeStocks++;
        b.totalAmountInvested += s.amountInvested;
        b.riskSum += s.marginRiskScore;
        b.oppSum += s.marginOpportunityScore;
        b.count++;
      }
      if (s.isEligible) b.eligibleStocks++;
      if (s.regime === 'Margin-Call Risk') b.riskCount++;
    }
    const sectors: MarginSectorBreakdown[] = Array.from(sectorAcc.entries())
      .map(([sector, b]) => ({
        sector,
        activeStocks: b.activeStocks,
        eligibleStocks: b.eligibleStocks,
        totalAmountInvested: round(b.totalAmountInvested, 2) ?? 0,
        sharePct:
          totalAmountInvested > 0 ? round((b.totalAmountInvested / totalAmountInvested) * 100, 1) ?? 0 : 0,
        avgRiskScore: b.count > 0 ? Math.round(b.riskSum / b.count) : 0,
        avgOpportunityScore: b.count > 0 ? Math.round(b.oppSum / b.count) : 0,
        marginCallRiskCount: b.riskCount,
      }))
      .sort((a, b) => b.totalAmountInvested - a.totalAmountInvested);

    const badgeMap: MarginSummaryReport['badgeMap'] = {};
    for (const s of stocks) {
      badgeMap[s.symbol] = {
        regime: s.regime,
        opportunityScore: s.marginOpportunityScore,
        riskScore: s.marginRiskScore,
        isEligible: s.isEligible,
        isActiveLatest: s.isActiveLatest,
        amountInvested: s.amountInvested,
        marginTurnoverSharePct: s.marginTurnoverSharePct,
      };
    }

    const dataLagSessions =
      requestedDate && latestMarketDate && requestedDate < latestMarketDate
        ? marketDates.filter((d) => d > requestedDate && d <= latestMarketDate).length
        : 0;

    const filteredMarketHistory = rangeMode
      ? marketHistory.filter(
          (m) =>
            (!effectiveFromDate || m.businessDate >= effectiveFromDate) &&
            (!effectiveToDate || m.businessDate <= effectiveToDate)
        )
      : marketHistory;

    return {
      generatedAt: new Date().toISOString(),
      latestDate: requestedDate,
      previousDate: prevDate,
      fromDate: effectiveFromDate,
      toDate: effectiveToDate,
      rangeSessionsCount: rangeMode ? rangeDatesDesc.length : requestedDate ? 1 : 0,
      rangeMode,
      latestMarketDate,
      dataLagSessions,
      totalSessionsStored: availableDates.length,
      kpis: {
        totalAmountInvested,
        prevAmountInvested,
        amountDelta1dPct,
        avgAmount5d,
        totalQuantity,
        activeStocksCount: activeStocks.length,
        eligibleStocksCount: eligibleMap.size,
        opportunityCount,
        marginCallRiskCount,
        crowdedCount,
        newEntrantsCount: newEntrants.length,
        exitsCount: exits.length,
        marketLeverageRegime,
      },
      newEntrants: newEntrants.slice(0, 20),
      exits: exits.slice(0, 20),
      sectors,
      marketHistory: filteredMarketHistory,
      stocks,
      badgeMap,
      availableDates,
      recentLogs: this.listCollectionLogs(20),
      sourceNote:
        'Official NEPSE Margin Trades report (nepalstock.com.np/margin-trades · /api/margin/trades-report) & eligible registry (/api/nots/company/margin-list). NEPSE often publishes margin reports after close or with T+1 lag.',
    };
  }

  public buildCsvExport(report: MarginSummaryReport): string {
    const header = [
      'business_date',
      'symbol',
      'company_name',
      'sector',
      'eligible',
      'active_latest',
      'ltp',
      'quantity',
      'amount_invested',
      'avg_margin_price',
      'implied_ltv_pct',
      'est_margin_call_price',
      'margin_volume_share_pct',
      'leverage_surge_ratio',
      'est_margin_pnl_5d_pct',
      'drawdown_60d_pct',
      'streak_days',
      'trend_stage',
      'rs_rank',
      'opportunity_score',
      'risk_score',
      'regime',
      'decision_hint',
    ].join(',');
    const lines = report.stocks.map((s) =>
      [
        s.businessDate ?? '',
        s.symbol,
        s.companyName,
        s.sector,
        s.isEligible ? 'YES' : 'NO',
        s.isActiveLatest ? 'YES' : 'NO',
        s.ltp ?? '',
        s.quantity,
        s.amountInvested.toFixed(2),
        s.avgMarginPrice ?? '',
        s.impliedLtvPct ?? '',
        s.estMarginCallPrice ?? '',
        s.marginTurnoverSharePct ?? '',
        s.leverageSurgeRatio ?? '',
        s.estMarginPnl5dPct ?? '',
        s.drawdownFrom60dHighPct ?? '',
        s.streakDays,
        s.trendStage ?? '',
        s.rsRank ?? '',
        s.marginOpportunityScore,
        s.marginRiskScore,
        s.regime,
        s.decisionHint,
      ]
        .map(escapeSafeCsvCell)
        .join(',')
    );
    return [header, ...lines].join('\n') + '\n';
  }
}
