import { randomUUID } from 'node:crypto';
import type { DbAdapter } from '../db/types.ts';
import type { MarketStore } from '../marketStore.ts';
import type { MasterScreenerResponse } from '../../src/types/fundamental.ts';
import type { EarlyFinderReport } from '../ai/earlyFinderEngine.ts';

export type SignalCallSource = 'ai_trader' | 'value_investor' | 'early_finder' | 'long_trend' | 'manual';

export type AlertRuleType =
  | 'price_below'
  | 'price_above'
  | 'nas_above'
  | 'early_score_above'
  | 'buy_zone'
  | 'mf_divergence'
  | 'lockin_overhang'
  | 'stage2_breakout'
  | 'trend_rs_above'
  | 'margin_risk_high'
  | 'margin_opportunity';

export interface SignalCallRecord {
  id: string;
  symbol: string;
  source: SignalCallSource;
  archetype: string | null;
  verdict: string | null;
  conviction: number | null;
  entryPrice: number | null;
  entryDate: string;
  nepseEntry: number | null;
  earlyScore: number | null;
  confidenceScore: number | null;
  notes: string | null;
  createdAt: string;
  currentPrice: number | null;
  returnPct: number | null;
  return5dPct: number | null;
  return20dPct: number | null;
  return60dPct: number | null;
  nepseReturnPct: number | null;
  alphaPct: number | null;
  sessionsElapsed: number;
  outcome: 'Win' | 'Loss' | 'Flat' | 'Pending';
}

export interface TrackRecordReport {
  generatedAt: string;
  marketDate: string | null;
  currentNepseIndex: number | null;
  summary: {
    totalCalls: number;
    scoredCalls: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
    avgAlphaPct: number | null;
    bestCall: { symbol: string; returnPct: number; source: string } | null;
    worstCall: { symbol: string; returnPct: number; source: string } | null;
  };
  bySource: Array<{
    source: string;
    total: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
    avgAlphaPct: number | null;
  }>;
  byArchetype: Array<{
    archetype: string;
    total: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
  }>;
  calls: SignalCallRecord[];
}

export interface UserAlertRule {
  id: string;
  symbol: string | null;
  ruleType: AlertRuleType;
  threshold: number | null;
  label: string;
  enabled: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface AlertEventItem {
  id: string;
  alertId: string;
  symbol: string;
  ruleType: AlertRuleType;
  title: string;
  detail: string;
  metricValue: number | null;
  severity: 'info' | 'opportunity' | 'warning';
  read: boolean;
  triggeredDate: string;
  triggeredAt: string;
}

export interface ValuationSnapshotPoint {
  snapshotDate: string;
  symbol: string;
  sector: string;
  ltp: number | null;
  pe: number | null;
  pb: number | null;
  roePct: number | null;
  eps: number | null;
  marginOfSafetyPct: number | null;
  earlyScore: number | null;
  nas: number | null;
  confidenceScore: number | null;
  sectorMedianPe: number | null;
  sectorMedianPb: number | null;
  nepseIndex: number | null;
}

export interface ScreenerPreset {
  id: string;
  name: string;
  scope: string;
  filters: Record<string, unknown>;
  createdAt: string;
}

interface ProPlatformDeps {
  db: DbAdapter;
  store: MarketStore;
  getMasterScreener: (equityOnly: boolean, annualWeightPct: number) => MasterScreenerResponse;
  getEarlyFinderReport: (opts?: {
    archetype?: string | null;
    sector?: string | null;
    minConfidence?: number;
    limit?: number;
  }) => EarlyFinderReport;
  getLiveNepseIndex?: () => number | null;
  getLongTrendReport?: () => {
    candidates: Array<{
      symbol: string;
      stage: string;
      trendScore: number;
      rsRank: number;
      ltp: number;
      flags: { illiquid: boolean; lockInOverhang: boolean; accumulatedLoss: boolean };
    }>;
  };
  getMarginSummary?: () => {
    latestDate: string | null;
    stocks: Array<{
      symbol: string;
      regime: string;
      marginOpportunityScore: number;
      marginRiskScore: number;
      marginTurnoverSharePct: number | null;
      estMarginPnl5dPct: number | null;
      amountInvested: number;
      isActiveLatest: boolean;
    }>;
  };
}

function round(val: number | null | undefined, digits = 2): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

export function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export class ProPlatformService {
  private readonly deps: ProPlatformDeps;

  constructor(deps: ProPlatformDeps) {
    this.deps = deps;
    this.ensureTables();
  }

  private ensureTables(): void {
    try {
      this.deps.db.exec?.(`
        CREATE TABLE IF NOT EXISTS signal_calls (
          id TEXT PRIMARY KEY,
          symbol TEXT NOT NULL,
          source TEXT NOT NULL,
          archetype TEXT,
          verdict TEXT,
          conviction INTEGER,
          entry_price REAL,
          entry_date TEXT NOT NULL,
          nepse_entry REAL,
          early_score INTEGER,
          confidence_score INTEGER,
          notes TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS user_alerts (
          id TEXT PRIMARY KEY,
          symbol TEXT,
          rule_type TEXT NOT NULL,
          threshold REAL,
          label TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          last_triggered_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS alert_events (
          id TEXT PRIMARY KEY,
          alert_id TEXT NOT NULL,
          symbol TEXT NOT NULL,
          rule_type TEXT NOT NULL,
          title TEXT NOT NULL,
          detail TEXT NOT NULL,
          metric_value REAL,
          severity TEXT NOT NULL DEFAULT 'info',
          read_flag INTEGER NOT NULL DEFAULT 0,
          triggered_date TEXT NOT NULL,
          triggered_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS daily_valuation_snapshots (
          snapshot_date TEXT NOT NULL,
          symbol TEXT NOT NULL,
          sector TEXT NOT NULL,
          ltp REAL,
          pe REAL,
          pb REAL,
          roe_pct REAL,
          eps REAL,
          margin_of_safety_pct REAL,
          early_score INTEGER,
          nas REAL,
          confidence_score INTEGER,
          sector_median_pe REAL,
          sector_median_pb REAL,
          nepse_index REAL,
          PRIMARY KEY (snapshot_date, symbol)
        );
        CREATE TABLE IF NOT EXISTS screener_presets (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          scope TEXT NOT NULL,
          filters_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    } catch {
      // ignore on read-only/mock adapters
    }
  }

  private getCurrentNepseIndex(): number | null {
    try {
      const val = this.deps.getLiveNepseIndex?.() ?? null;
      return val !== null && Number.isFinite(val) && val > 0 ? val : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- Signal Track Record
  public recordSignalCall(input: {
    symbol: string;
    source: SignalCallSource;
    archetype?: string | null;
    verdict?: string | null;
    conviction?: number | null;
    entryPrice?: number | null;
    entryDate?: string | null;
    nepseEntry?: number | null;
    earlyScore?: number | null;
    confidenceScore?: number | null;
    notes?: string | null;
  }): { id: string; symbol: string; entryDate: string; entryPrice: number | null } {
    this.ensureTables();
    const sym = String(input.symbol ?? '').trim().toUpperCase();
    if (!sym) throw new Error('Symbol is required to log a signal call.');

    const screener = this.deps.getMasterScreener(true, 70);
    const row = screener.rows.find((r) => r.symbol.toUpperCase() === sym);
    const entryPrice =
      input.entryPrice !== undefined && input.entryPrice !== null && Number.isFinite(input.entryPrice)
        ? input.entryPrice
        : row?.ltp ?? null;
    const entryDate =
      input.entryDate?.trim() ||
      screener.marketDate ||
      new Date().toISOString().slice(0, 10);
    const nepseEntry =
      input.nepseEntry !== undefined ? input.nepseEntry : this.getCurrentNepseIndex();

    const id = `sig-${randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.deps.db.run(
      `INSERT INTO signal_calls (
         id, symbol, source, archetype, verdict, conviction, entry_price,
         entry_date, nepse_entry, early_score, confidence_score, notes, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        sym,
        input.source,
        input.archetype ?? null,
        input.verdict ?? null,
        input.conviction ?? null,
        entryPrice,
        entryDate,
        nepseEntry,
        input.earlyScore ?? null,
        input.confidenceScore ?? null,
        input.notes ?? null,
        createdAt,
      ]
    );
    return { id, symbol: sym, entryDate, entryPrice };
  }

  public logEarlyFinderTopPicks(limit = 5): { logged: number; symbols: string[] } {
    const report = this.deps.getEarlyFinderReport({ minConfidence: 50, limit });
    const entryDate = report.marketDate || new Date().toISOString().slice(0, 10);
    const logged: string[] = [];
    for (const c of report.candidates) {
      if (c.archetype === 'Avoid / Trap') continue;
      // Avoid duplicate early_finder entry for same symbol on same market date
      const existing = this.deps.db.get<{ id: string }>(
        `SELECT id FROM signal_calls WHERE symbol = ? AND source = 'early_finder' AND entry_date = ? LIMIT 1`,
        [c.symbol, entryDate]
      );
      if (existing) continue;
      this.recordSignalCall({
        symbol: c.symbol,
        source: 'early_finder',
        archetype: c.archetype,
        verdict: 'WATCH',
        conviction: c.earlyFindingScore,
        entryPrice: c.ltp,
        entryDate,
        earlyScore: c.earlyFindingScore,
        confidenceScore: c.dataAudit.confidenceScore,
        notes: c.reasons.slice(0, 2).join('; '),
      });
      logged.push(c.symbol);
    }
    return { logged: logged.length, symbols: logged };
  }

  public deleteSignalCall(id: string): boolean {
    this.ensureTables();
    const res = this.deps.db.run('DELETE FROM signal_calls WHERE id = ?', [id]);
    return Number(res?.changes ?? 0) > 0;
  }

  public getTrackRecordReport(opts?: { source?: string | null; limit?: number }): TrackRecordReport {
    this.ensureTables();
    const limit = Math.max(1, Math.min(250, Math.round(opts?.limit ?? 100)));
    const params: Array<string | number> = [];
    let where = '';
    if (opts?.source && opts.source.trim()) {
      where = 'WHERE source = ?';
      params.push(opts.source.trim());
    }
    params.push(limit);

    const rows = this.deps.db.query<{
      id: string;
      symbol: string;
      source: SignalCallSource;
      archetype: string | null;
      verdict: string | null;
      conviction: number | null;
      entry_price: number | null;
      entry_date: string;
      nepse_entry: number | null;
      early_score: number | null;
      confidence_score: number | null;
      notes: string | null;
      created_at: string;
    }>(
      `SELECT id, symbol, source, archetype, verdict, conviction, entry_price,
              entry_date, nepse_entry, early_score, confidence_score, notes, created_at
       FROM signal_calls ${where}
       ORDER BY created_at DESC
       LIMIT ?`,
      params
    );

    const screener = this.deps.getMasterScreener(true, 70);
    const ltpMap = new Map<string, number | null>();
    for (const r of screener.rows) ltpMap.set(r.symbol.toUpperCase(), r.ltp);
    const currentNepse = this.getCurrentNepseIndex();

    const calls: SignalCallRecord[] = rows.map((row) => {
      const sym = row.symbol.toUpperCase();
      const bars = this.deps.store.getSymbolHistory(sym, undefined, 120);
      const entryIdx = bars.findIndex((b) => b.date >= row.entry_date);
      const entryPrice =
        row.entry_price && row.entry_price > 0
          ? row.entry_price
          : entryIdx >= 0
            ? bars[entryIdx].close
            : null;
      const currentPrice = ltpMap.get(sym) ?? bars.at(-1)?.close ?? entryPrice;
      const sessionsElapsed = entryIdx >= 0 ? Math.max(0, bars.length - 1 - entryIdx) : 0;

      const horizonRet = (days: number): number | null => {
        if (entryIdx < 0 || !entryPrice || entryPrice <= 0) return null;
        if (entryIdx + days >= bars.length) return null;
        return round(((bars[entryIdx + days].close - entryPrice) / entryPrice) * 100, 2);
      };

      const returnPct =
        entryPrice && entryPrice > 0 && currentPrice && currentPrice > 0
          ? round(((currentPrice - entryPrice) / entryPrice) * 100, 2)
          : null;
      const nepseReturnPct =
        row.nepse_entry && row.nepse_entry > 0 && currentNepse && currentNepse > 0
          ? round(((currentNepse - row.nepse_entry) / row.nepse_entry) * 100, 2)
          : null;
      const alphaPct =
        returnPct !== null && nepseReturnPct !== null ? round(returnPct - nepseReturnPct, 2) : null;

      let outcome: SignalCallRecord['outcome'] = 'Pending';
      if (returnPct !== null && sessionsElapsed > 0) {
        if (row.verdict === 'AVOID' || row.verdict === 'SELL') {
          outcome = returnPct < 0 ? 'Win' : returnPct > 0 ? 'Loss' : 'Flat';
        } else {
          outcome = returnPct > 0.2 ? 'Win' : returnPct < -0.2 ? 'Loss' : 'Flat';
        }
      }

      return {
        id: row.id,
        symbol: sym,
        source: row.source,
        archetype: row.archetype,
        verdict: row.verdict,
        conviction: row.conviction,
        entryPrice: round(entryPrice, 2),
        entryDate: row.entry_date,
        nepseEntry: round(row.nepse_entry, 2),
        earlyScore: row.early_score,
        confidenceScore: row.confidence_score,
        notes: row.notes,
        createdAt: row.created_at,
        currentPrice: round(currentPrice, 2),
        returnPct,
        return5dPct: horizonRet(5),
        return20dPct: horizonRet(20),
        return60dPct: horizonRet(60),
        nepseReturnPct,
        alphaPct,
        sessionsElapsed,
        outcome,
      };
    });

    const scored = calls.filter((c) => c.outcome !== 'Pending' && c.returnPct !== null);
    const wins = scored.filter((c) => c.outcome === 'Win').length;
    const avgReturn =
      scored.length > 0
        ? round(scored.reduce((a, c) => a + (c.returnPct ?? 0), 0) / scored.length, 2)
        : null;
    const alphaList = scored.filter((c) => c.alphaPct !== null);
    const avgAlpha =
      alphaList.length > 0
        ? round(alphaList.reduce((a, c) => a + (c.alphaPct ?? 0), 0) / alphaList.length, 2)
        : null;

    const sortedByRet = [...scored].sort((a, b) => (b.returnPct ?? -999) - (a.returnPct ?? -999));
    const best = sortedByRet[0];
    const worst = sortedByRet[sortedByRet.length - 1];

    const groupStats = (keyFn: (c: SignalCallRecord) => string) => {
      const m = new Map<string, SignalCallRecord[]>();
      for (const c of calls) {
        const k = keyFn(c);
        const list = m.get(k) ?? [];
        list.push(c);
        m.set(k, list);
      }
      return Array.from(m.entries()).map(([key, list]) => {
        const sc = list.filter((x) => x.outcome !== 'Pending' && x.returnPct !== null);
        const w = sc.filter((x) => x.outcome === 'Win').length;
        const al = sc.filter((x) => x.alphaPct !== null);
        return {
          key,
          total: list.length,
          winRatePct: sc.length > 0 ? round((w / sc.length) * 100, 1) : null,
          avgReturnPct:
            sc.length > 0 ? round(sc.reduce((a, x) => a + (x.returnPct ?? 0), 0) / sc.length, 2) : null,
          avgAlphaPct:
            al.length > 0 ? round(al.reduce((a, x) => a + (x.alphaPct ?? 0), 0) / al.length, 2) : null,
        };
      });
    };

    return {
      generatedAt: new Date().toISOString(),
      marketDate: screener.marketDate,
      currentNepseIndex: round(currentNepse, 2),
      summary: {
        totalCalls: calls.length,
        scoredCalls: scored.length,
        winRatePct: scored.length > 0 ? round((wins / scored.length) * 100, 1) : null,
        avgReturnPct: avgReturn,
        avgAlphaPct: avgAlpha,
        bestCall: best ? { symbol: best.symbol, returnPct: best.returnPct ?? 0, source: best.source } : null,
        worstCall: worst ? { symbol: worst.symbol, returnPct: worst.returnPct ?? 0, source: worst.source } : null,
      },
      bySource: groupStats((c) => c.source).map((g) => ({
        source: g.key,
        total: g.total,
        winRatePct: g.winRatePct,
        avgReturnPct: g.avgReturnPct,
        avgAlphaPct: g.avgAlphaPct,
      })),
      byArchetype: groupStats((c) => c.archetype || 'Unclassified').map((g) => ({
        archetype: g.key,
        total: g.total,
        winRatePct: g.winRatePct,
        avgReturnPct: g.avgReturnPct,
      })),
      calls,
    };
  }

  // ---------------------------------------------------------------- Smart Alert Rules & Inbox
  public listAlerts(): UserAlertRule[] {
    this.ensureTables();
    const rows = this.deps.db.query<{
      id: string;
      symbol: string | null;
      rule_type: AlertRuleType;
      threshold: number | null;
      label: string;
      enabled: number;
      last_triggered_at: string | null;
      created_at: string;
    }>(
      `SELECT id, symbol, rule_type, threshold, label, enabled, last_triggered_at, created_at
       FROM user_alerts ORDER BY created_at DESC`
    );
    return rows.map((r) => ({
      id: r.id,
      symbol: r.symbol,
      ruleType: r.rule_type,
      threshold: r.threshold,
      label: r.label,
      enabled: r.enabled === 1,
      lastTriggeredAt: r.last_triggered_at,
      createdAt: r.created_at,
    }));
  }

  public createAlert(input: {
    symbol?: string | null;
    ruleType: AlertRuleType;
    threshold?: number | null;
    label?: string | null;
  }): UserAlertRule {
    this.ensureTables();
    const validTypes = new Set<AlertRuleType>([
      'price_below',
      'price_above',
      'nas_above',
      'early_score_above',
      'buy_zone',
      'mf_divergence',
      'lockin_overhang',
      'stage2_breakout',
      'trend_rs_above',
      'margin_risk_high',
      'margin_opportunity',
    ]);
    if (!validTypes.has(input.ruleType)) {
      throw new Error(`Unsupported alert rule type: ${input.ruleType}`);
    }
    const sym = input.symbol?.trim() ? input.symbol.trim().toUpperCase() : null;
    const threshold =
      input.threshold !== undefined && input.threshold !== null && Number.isFinite(input.threshold)
        ? input.threshold
        : null;
    const defaultLabel = `${sym ?? 'Any Stock'} · ${input.ruleType.replace(/_/g, ' ')}${
      threshold !== null ? ` (${threshold})` : ''
    }`;
    const label = input.label?.trim() || defaultLabel;
    const id = `alt-${randomUUID()}`;
    const createdAt = new Date().toISOString();

    this.deps.db.run(
      `INSERT INTO user_alerts (id, symbol, rule_type, threshold, label, enabled, last_triggered_at, created_at)
       VALUES (?, ?, ?, ?, ?, 1, NULL, ?)`,
      [id, sym, input.ruleType, threshold, label, createdAt]
    );

    return {
      id,
      symbol: sym,
      ruleType: input.ruleType,
      threshold,
      label,
      enabled: true,
      lastTriggeredAt: null,
      createdAt,
    };
  }

  public toggleAlert(id: string, enabled: boolean): boolean {
    this.ensureTables();
    const res = this.deps.db.run('UPDATE user_alerts SET enabled = ? WHERE id = ?', [
      enabled ? 1 : 0,
      id,
    ]);
    return Number(res?.changes ?? 0) > 0;
  }

  public deleteAlert(id: string): boolean {
    this.ensureTables();
    this.deps.db.run('DELETE FROM alert_events WHERE alert_id = ?', [id]);
    const res = this.deps.db.run('DELETE FROM user_alerts WHERE id = ?', [id]);
    return Number(res?.changes ?? 0) > 0;
  }

  public evaluateAlerts(): { evaluatedRules: number; newEvents: number } {
    this.ensureTables();
    const rules = this.listAlerts().filter((r) => r.enabled);
    if (rules.length === 0) return { evaluatedRules: 0, newEvents: 0 };

    const screener = this.deps.getMasterScreener(true, 70);
    const early = this.deps.getEarlyFinderReport({ minConfidence: 0, limit: 50 });
    const earlyMap = new Map(early.candidates.map((c) => [c.symbol.toUpperCase(), c]));
    const trendReport =
      this.deps.getLongTrendReport &&
      rules.some((r) => r.ruleType === 'stage2_breakout' || r.ruleType === 'trend_rs_above')
        ? this.deps.getLongTrendReport()
        : null;
    const trendMap = new Map(
      (trendReport?.candidates ?? []).map((c) => [c.symbol.toUpperCase(), c])
    );
    const marginReport =
      this.deps.getMarginSummary &&
      rules.some((r) => r.ruleType === 'margin_risk_high' || r.ruleType === 'margin_opportunity')
        ? this.deps.getMarginSummary()
        : null;
    const marginMap = new Map(
      (marginReport?.stocks ?? []).map((m) => [m.symbol.toUpperCase(), m])
    );
    const today = screener.marketDate || new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    let newEvents = 0;

    for (const rule of rules) {
      const targetRows = rule.symbol
        ? screener.rows.filter((r) => r.symbol.toUpperCase() === rule.symbol)
        : screener.rows;

      let ruleTriggered = false;
      let eventsForRule = 0;

      for (const row of targetRows) {
        if (eventsForRule >= 3 && !rule.symbol) break; // keep market-wide alerts crisp
        const ef = earlyMap.get(row.symbol.toUpperCase());
        let matched = false;
        let title = '';
        let detail = '';
        let metric: number | null = null;
        let severity: AlertEventItem['severity'] = 'info';

        if (
          rule.ruleType === 'price_below' &&
          rule.threshold !== null &&
          row.ltp !== null &&
          row.ltp <= rule.threshold
        ) {
          matched = true;
          metric = row.ltp;
          severity = 'opportunity';
          title = `${row.symbol} hit price <= Rs ${rule.threshold}`;
          detail = `Latest LTP is Rs ${row.ltp.toFixed(1)} (${row.sector}).`;
        } else if (
          rule.ruleType === 'price_above' &&
          rule.threshold !== null &&
          row.ltp !== null &&
          row.ltp >= rule.threshold
        ) {
          matched = true;
          metric = row.ltp;
          severity = 'info';
          title = `${row.symbol} crossed >= Rs ${rule.threshold}`;
          detail = `Latest LTP is Rs ${row.ltp.toFixed(1)} (${row.sector}).`;
        } else if (
          rule.ruleType === 'nas_above' &&
          rule.threshold !== null &&
          ef?.brokerFlow?.avgNas !== null &&
          ef?.brokerFlow?.avgNas !== undefined &&
          ef.brokerFlow.avgNas >= rule.threshold
        ) {
          matched = true;
          metric = ef.brokerFlow.avgNas;
          severity = 'opportunity';
          title = `${row.symbol} strong broker NAS (${ef.brokerFlow.avgNas.toFixed(1)})`;
          detail = `Exceeds threshold ${rule.threshold}. Archetype: ${ef.archetype}.`;
        } else if (
          rule.ruleType === 'early_score_above' &&
          rule.threshold !== null &&
          ef &&
          ef.archetype !== 'Avoid / Trap' &&
          ef.earlyFindingScore >= rule.threshold
        ) {
          matched = true;
          metric = ef.earlyFindingScore;
          severity = 'opportunity';
          title = `${row.symbol} Early Score ${ef.earlyFindingScore}`;
          detail = `Archetype: ${ef.archetype} · Conf ${ef.dataAudit.confidenceScore}%.`;
        } else if (rule.ruleType === 'buy_zone' && row.valuation.inBuyZone && row.hasFundamentalData) {
          matched = true;
          metric = row.valuation.marginOfSafetyPct;
          severity = 'opportunity';
          title = `${row.symbol} inside fair-value buy zone`;
          detail = `LTP Rs ${row.ltp?.toFixed(1) ?? '—'} · MoS ${row.valuation.marginOfSafetyPct?.toFixed(1) ?? '—'}%.`;
        } else if (
          rule.ruleType === 'mf_divergence' &&
          row.mutualFund?.confluenceLabel === 'Divergence (Broker Selling)'
        ) {
          matched = true;
          metric = row.mutualFund.totalValueCr;
          severity = 'warning';
          title = `${row.symbol} MF vs Broker divergence`;
          detail = `Mutual funds hold ${row.mutualFund.totalValueCr?.toFixed(1) ?? '—'} Cr while brokers sell.`;
        } else if (rule.ruleType === 'lockin_overhang' && row.fundamentals.lockInOverhangFlag) {
          matched = true;
          severity = 'warning';
          title = `${row.symbol} lock-in supply overhang flagged`;
          detail = `Watch promoter/local supply risk before adding.`;
        } else if (rule.ruleType === 'stage2_breakout') {
          const tr = trendMap.get(row.symbol.toUpperCase());
          if (
            tr &&
            (tr.stage === 'Stage 2A: Early Breakout' || tr.stage === 'Stage 2C: Support Pullback') &&
            !tr.flags.illiquid &&
            !tr.flags.lockInOverhang
          ) {
            matched = true;
            metric = tr.trendScore;
            severity = 'opportunity';
            title = `${row.symbol} ${tr.stage.replace(': ', ' · ')} (Score ${tr.trendScore})`;
            detail = `RS Rank ${tr.rsRank}/99 · LTP Rs ${tr.ltp.toFixed(1)} · Clean liquidity & supply.`;
          }
        } else if (rule.ruleType === 'trend_rs_above' && rule.threshold !== null) {
          const tr = trendMap.get(row.symbol.toUpperCase());
          if (tr && tr.rsRank >= rule.threshold && !tr.flags.illiquid && !tr.stage.startsWith('Stage 4')) {
            matched = true;
            metric = tr.rsRank;
            severity = 'opportunity';
            title = `${row.symbol} reached RS Rank ${tr.rsRank}/99`;
            detail = `${tr.stage} · Trend Score ${tr.trendScore} · LTP Rs ${tr.ltp.toFixed(1)}.`;
          }
        } else if (rule.ruleType === 'margin_risk_high') {
          const mg = marginMap.get(row.symbol.toUpperCase());
          const minRisk = rule.threshold ?? 60;
          if (mg && mg.marginRiskScore >= minRisk) {
            matched = true;
            metric = mg.marginRiskScore;
            severity = 'warning';
            title = `${row.symbol} Margin-Call Risk ${mg.marginRiskScore}/100`;
            detail = `${mg.regime}${mg.estMarginPnl5dPct !== null ? ` · 5D margin P&L ${mg.estMarginPnl5dPct}%` : ''}${mg.marginTurnoverSharePct !== null ? ` · ${mg.marginTurnoverSharePct}% turnover` : ''}.`;
          }
        } else if (rule.ruleType === 'margin_opportunity') {
          const mg = marginMap.get(row.symbol.toUpperCase());
          const minOpp = rule.threshold ?? 66;
          if (mg && mg.isActiveLatest && mg.marginOpportunityScore >= minOpp && mg.marginRiskScore <= 42) {
            matched = true;
            metric = mg.marginOpportunityScore;
            severity = 'opportunity';
            title = `${row.symbol} Margin Opportunity ${mg.marginOpportunityScore}/100`;
            detail = `${mg.regime} · Risk ${mg.marginRiskScore}/100 · Rs ${(mg.amountInvested / 1e5).toFixed(1)}L margin flow.`;
          }
        }

        if (!matched) continue;
        ruleTriggered = true;
        const exists = this.deps.db.get<{ id: string }>(
          `SELECT id FROM alert_events WHERE alert_id = ? AND symbol = ? AND triggered_date = ? LIMIT 1`,
          [rule.id, row.symbol.toUpperCase(), today]
        );
        if (exists) continue;

        this.deps.db.run(
          `INSERT INTO alert_events (
             id, alert_id, symbol, rule_type, title, detail, metric_value,
             severity, read_flag, triggered_date, triggered_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          [
            `ev-${randomUUID()}`,
            rule.id,
            row.symbol.toUpperCase(),
            rule.ruleType,
            title,
            detail,
            metric,
            severity,
            today,
            nowIso,
          ]
        );
        newEvents++;
        eventsForRule++;
      }

      if (ruleTriggered) {
        this.deps.db.run('UPDATE user_alerts SET last_triggered_at = ? WHERE id = ?', [
          nowIso,
          rule.id,
        ]);
      }
    }

    return { evaluatedRules: rules.length, newEvents };
  }

  public listAlertEvents(limit = 50): { events: AlertEventItem[]; unreadCount: number } {
    this.ensureTables();
    const cleanLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const rows = this.deps.db.query<{
      id: string;
      alert_id: string;
      symbol: string;
      rule_type: AlertRuleType;
      title: string;
      detail: string;
      metric_value: number | null;
      severity: 'info' | 'opportunity' | 'warning';
      read_flag: number;
      triggered_date: string;
      triggered_at: string;
    }>(
      `SELECT id, alert_id, symbol, rule_type, title, detail, metric_value,
              severity, read_flag, triggered_date, triggered_at
       FROM alert_events ORDER BY triggered_at DESC LIMIT ?`,
      [cleanLimit]
    );
    const unread = this.deps.db.get<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM alert_events WHERE read_flag = 0'
    );
    return {
      unreadCount: unread?.cnt ?? 0,
      events: rows.map((r) => ({
        id: r.id,
        alertId: r.alert_id,
        symbol: r.symbol,
        ruleType: r.rule_type,
        title: r.title,
        detail: r.detail,
        metricValue: r.metric_value,
        severity: r.severity,
        read: r.read_flag === 1,
        triggeredDate: r.triggered_date,
        triggeredAt: r.triggered_at,
      })),
    };
  }

  public markAlertEventRead(id: string): boolean {
    this.ensureTables();
    const res = this.deps.db.run('UPDATE alert_events SET read_flag = 1 WHERE id = ?', [id]);
    return Number(res?.changes ?? 0) > 0;
  }

  public markAllAlertEventsRead(): number {
    this.ensureTables();
    const res = this.deps.db.run('UPDATE alert_events SET read_flag = 1 WHERE read_flag = 0');
    return Number(res?.changes ?? 0);
  }

  // ---------------------------------------------------------------- Daily Valuation Snapshots
  public captureDailyValuationSnapshot(): { snapshotDate: string; savedCount: number } {
    this.ensureTables();
    const screener = this.deps.getMasterScreener(true, 70);
    const report = this.deps.getEarlyFinderReport({ minConfidence: 0, limit: 50 });
    const snapshotDate = screener.marketDate || new Date().toISOString().slice(0, 10);
    const sectorMedians = new Map(report.sectorMedians.map((s) => [s.sector, s]));
    const earlyMap = new Map(report.candidates.map((c) => [c.symbol.toUpperCase(), c]));
    const nepseIndex = this.getCurrentNepseIndex();

    let saved = 0;
    for (const r of screener.rows) {
      const med = sectorMedians.get(r.sector);
      const ef = earlyMap.get(r.symbol.toUpperCase());
      this.deps.db.run(
        `INSERT INTO daily_valuation_snapshots (
           snapshot_date, symbol, sector, ltp, pe, pb, roe_pct, eps,
           margin_of_safety_pct, early_score, nas, confidence_score,
           sector_median_pe, sector_median_pb, nepse_index
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_date, symbol) DO UPDATE SET
           ltp = excluded.ltp,
           pe = excluded.pe,
           pb = excluded.pb,
           roe_pct = excluded.roe_pct,
           eps = excluded.eps,
           margin_of_safety_pct = excluded.margin_of_safety_pct,
           early_score = COALESCE(excluded.early_score, daily_valuation_snapshots.early_score),
           nas = COALESCE(excluded.nas, daily_valuation_snapshots.nas),
           confidence_score = COALESCE(excluded.confidence_score, daily_valuation_snapshots.confidence_score),
           sector_median_pe = excluded.sector_median_pe,
           sector_median_pb = excluded.sector_median_pb,
           nepse_index = excluded.nepse_index`,
        [
          snapshotDate,
          r.symbol.toUpperCase(),
          r.sector,
          round(r.ltp, 2),
          round(r.valuation.pe, 2),
          round(r.valuation.pb, 2),
          round(r.fundamentals.roePct, 2),
          round(r.earnings.eps, 2),
          round(r.valuation.marginOfSafetyPct, 2),
          ef?.earlyFindingScore ?? null,
          ef?.brokerFlow?.avgNas ?? null,
          ef?.dataAudit.confidenceScore ?? null,
          med?.medianPe ?? null,
          med?.medianPb ?? null,
          nepseIndex,
        ]
      );
      saved++;
    }
    return { snapshotDate, savedCount: saved };
  }

  public getSymbolValuationHistory(symbol: string, limit = 60): ValuationSnapshotPoint[] {
    this.ensureTables();
    const sym = String(symbol ?? '').trim().toUpperCase();
    if (!sym) return [];
    const rows = this.deps.db.query<{
      snapshot_date: string;
      symbol: string;
      sector: string;
      ltp: number | null;
      pe: number | null;
      pb: number | null;
      roe_pct: number | null;
      eps: number | null;
      margin_of_safety_pct: number | null;
      early_score: number | null;
      nas: number | null;
      confidence_score: number | null;
      sector_median_pe: number | null;
      sector_median_pb: number | null;
      nepse_index: number | null;
    }>(
      `SELECT snapshot_date, symbol, sector, ltp, pe, pb, roe_pct, eps,
              margin_of_safety_pct, early_score, nas, confidence_score,
              sector_median_pe, sector_median_pb, nepse_index
       FROM daily_valuation_snapshots
       WHERE symbol = ?
       ORDER BY snapshot_date DESC
       LIMIT ?`,
      [sym, Math.max(1, Math.min(365, Math.round(limit)))]
    );
    return rows.reverse().map((r) => ({
      snapshotDate: r.snapshot_date,
      symbol: r.symbol,
      sector: r.sector,
      ltp: r.ltp,
      pe: r.pe,
      pb: r.pb,
      roePct: r.roe_pct,
      eps: r.eps,
      marginOfSafetyPct: r.margin_of_safety_pct,
      earlyScore: r.early_score,
      nas: r.nas,
      confidenceScore: r.confidence_score,
      sectorMedianPe: r.sector_median_pe,
      sectorMedianPb: r.sector_median_pb,
      nepseIndex: r.nepse_index,
    }));
  }

  // ---------------------------------------------------------------- Saved Filter Presets
  public listPresets(scope?: string | null): ScreenerPreset[] {
    this.ensureTables();
    const rows = scope?.trim()
      ? this.deps.db.query<{
          id: string;
          name: string;
          scope: string;
          filters_json: string;
          created_at: string;
        }>(
          'SELECT id, name, scope, filters_json, created_at FROM screener_presets WHERE scope = ? ORDER BY created_at DESC',
          [scope.trim()]
        )
      : this.deps.db.query<{
          id: string;
          name: string;
          scope: string;
          filters_json: string;
          created_at: string;
        }>('SELECT id, name, scope, filters_json, created_at FROM screener_presets ORDER BY created_at DESC');

    return rows.map((r) => {
      let filters: Record<string, unknown> = {};
      try {
        filters = JSON.parse(r.filters_json) as Record<string, unknown>;
      } catch {
        filters = {};
      }
      return {
        id: r.id,
        name: r.name,
        scope: r.scope,
        filters,
        createdAt: r.created_at,
      };
    });
  }

  public createPreset(input: {
    name: string;
    scope: string;
    filters: Record<string, unknown>;
  }): ScreenerPreset {
    this.ensureTables();
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Preset name is required.');
    const scope = String(input.scope ?? 'early_finder').trim();
    const id = `pre-${randomUUID()}`;
    const createdAt = new Date().toISOString();
    this.deps.db.run(
      `INSERT INTO screener_presets (id, name, scope, filters_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [id, name, scope, JSON.stringify(input.filters ?? {}), createdAt]
    );
    return { id, name, scope, filters: input.filters ?? {}, createdAt };
  }

  public deletePreset(id: string): boolean {
    this.ensureTables();
    const res = this.deps.db.run('DELETE FROM screener_presets WHERE id = ?', [id]);
    return Number(res?.changes ?? 0) > 0;
  }

  // ---------------------------------------------------------------- CSV Exports
  public buildEarlyFinderCsv(opts?: {
    archetype?: string | null;
    sector?: string | null;
    minConfidence?: number;
    limit?: number;
  }): string {
    const report = this.deps.getEarlyFinderReport({ ...opts, limit: opts?.limit ?? 50 });
    const header = [
      'Symbol',
      'Company',
      'Sector',
      'Archetype',
      'EarlyScore',
      'LTP',
      'Return20D%',
      'PE',
      'SectorMedianPE',
      'PEDiscount%',
      'PB',
      'SectorMedianPB',
      'ROE%',
      'AvgNAS',
      'AvgDRS',
      'SelfMatch%',
      'CashYield%',
      'Bonus%',
      'ReserveToCapital',
      'AccumulatedLoss',
      'Confidence%',
      'Warnings',
    ];
    const lines = [header.join(',')];
    for (const c of report.candidates) {
      lines.push(
        [
          c.symbol,
          c.companyName,
          c.sector,
          c.archetype,
          c.earlyFindingScore,
          c.ltp,
          c.return20dPct,
          c.sectorRelative.pe,
          c.sectorRelative.sectorMedianPe,
          c.sectorRelative.peDiscountVsSectorPct,
          c.sectorRelative.pb,
          c.sectorRelative.sectorMedianPb,
          c.sectorRelative.roePct,
          c.brokerFlow?.avgNas,
          c.brokerFlow?.avgDrs,
          c.brokerFlow?.selfMatchPct,
          c.dataAudit.cashYieldPct,
          c.dataAudit.bonusPct,
          c.dataAudit.reserveToCapitalRatio,
          c.dataAudit.accumulatedLossFlag ? 'YES' : 'NO',
          c.dataAudit.confidenceScore,
          c.dataAudit.warnings.join(' | '),
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return lines.join('\n');
  }

  public buildTrackRecordCsv(): string {
    const report = this.getTrackRecordReport({ limit: 250 });
    const header = [
      'Symbol',
      'Source',
      'Archetype',
      'Verdict',
      'Conviction',
      'EntryDate',
      'EntryPrice',
      'CurrentPrice',
      'Return%',
      'Return5D%',
      'Return20D%',
      'Return60D%',
      'NepseReturn%',
      'Alpha%',
      'Sessions',
      'Outcome',
      'Notes',
    ];
    const lines = [header.join(',')];
    for (const c of report.calls) {
      lines.push(
        [
          c.symbol,
          c.source,
          c.archetype,
          c.verdict,
          c.conviction,
          c.entryDate,
          c.entryPrice,
          c.currentPrice,
          c.returnPct,
          c.return5dPct,
          c.return20dPct,
          c.return60dPct,
          c.nepseReturnPct,
          c.alphaPct,
          c.sessionsElapsed,
          c.outcome,
          c.notes,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return lines.join('\n');
  }
}
