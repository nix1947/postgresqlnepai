import type { DbAdapter } from '../db/types.ts';
import type { MarketStore } from '../marketStore.ts';
import type { TradeDeskRecommendation, TradeDeskResponse } from '../../src/types/tradeDesk.ts';
import type {
  AutoLabCloseHorizon,
  AutoLabPeriodBucket,
  AutoLabPlanId,
  AutoLabPlanStat,
  AutoLabPlanStatus,
  AutoLabRecommendation,
  AutoLabReportResponse,
  AutoLabRunLog,
  AutoLabTradeRow,
} from '../../src/types/strategyAutoLab.ts';
import {
  computeEmaSeries,
  computeSmaAt,
  computeUpDownVolRatioAt,
  evaluateProvenAlgosAt,
  type OhlcBar,
} from './highWinAlgos.ts';

const ROUND_TRIP_FEE_PCT = 0.85;

export interface AutoLabPlanMeta {
  planId: AutoLabPlanId;
  planLabel: string;
  shortLabel: string;
  styleTag: string;
  ratchetMode: boolean;
  defaultTargetPct: number;
  defaultStopPct: number;
  whenToUse: string;
  avoidCondition: string;
  exitStyle: string;
  pickExtractor: (resp: TradeDeskResponse) => TradeDeskRecommendation[];
}

export const AUTO_LAB_PLANS: AutoLabPlanMeta[] = [
  {
    planId: 'triple_lock',
    planLabel: 'Triple-Lock WinMax',
    shortLabel: 'Triple-Lock',
    styleTag: 'High Win-Rate',
    ratchetMode: true,
    defaultTargetPct: 4.5,
    defaultStopPct: 5.5,
    whenToUse: 'Default #1 choice in sideways, selective, or choppy NEPSE markets for highest win rate.',
    avoidCondition: 'Avoid expecting 30%+ moonshots from the first 50% partial leg.',
    exitStyle: '50% exit at +4.5% T1 + ratchet SL to +2.0% BE; rest rides T2 or horizon close.',
    pickExtractor: (r) => r.tripleLockTop5Breakouts ?? [],
  },
  {
    planId: 'profit_10plus',
    planLabel: '10%+ Net Profit Swing',
    shortLabel: '10%+ Profit',
    styleTag: 'Bigger Swing',
    ratchetMode: false,
    defaultTargetPct: 12.5,
    defaultStopPct: 6.0,
    whenToUse: 'Use when NEPSE Gate is OPEN and sector breadth is rising to target >10% net swings.',
    avoidCondition: 'Lower hit rate in weak/falling markets—reduce size or lock 50% early if choppy.',
    exitStyle: 'Hold toward +11.5%–24% T1 or stop / weekly-monthly close.',
    pickExtractor: (r) => r.profit10PlusTop5Breakouts ?? [],
  },
  {
    planId: 'vcp_squeeze',
    planLabel: 'VCP Tight-Coil Squeeze',
    shortLabel: 'VCP Squeeze',
    styleTag: 'Coil Breakout',
    ratchetMode: false,
    defaultTargetPct: 12.0,
    defaultStopPct: 5.5,
    whenToUse: 'Best when leaders coil tightly with drying sell volume before breaking upward.',
    avoidCondition: 'Skip when market turnover dries up sharply or leader sectors are red.',
    exitStyle: 'Stop below coil floor; target +12%+ breakout wave or horizon close.',
    pickExtractor: (r) => r.vcpSqueezeTop5Breakouts ?? [],
  },
  {
    planId: 'smart_money_base',
    planLabel: 'Broker Base Accumulation',
    shortLabel: 'Broker Base',
    styleTag: 'Floor Sheet Flow',
    ratchetMode: false,
    defaultTargetPct: 11.5,
    defaultStopPct: 5.5,
    whenToUse: 'Use when Top-3 broker accumulation (NAS/CAI) is strong while price sits near base cost.',
    avoidCondition: 'Avoid if distribution spikes or broker buying flips net negative.',
    exitStyle: 'Entry near broker avg; stop below base support; target +11.5%+.',
    pickExtractor: (r) => r.smartMoneyBaseTop5Breakouts ?? [],
  },
  {
    planId: 'support_line',
    planLabel: 'Support-Line Volume BO',
    shortLabel: 'Support Line',
    styleTag: 'Early Support',
    ratchetMode: false,
    defaultTargetPct: 11.0,
    defaultStopPct: 5.0,
    whenToUse: 'Best for early entries bouncing off a multi-week N-day support floor on volume.',
    avoidCondition: 'Avoid catching falling stocks below support without green close confirmation.',
    exitStyle: 'Tight stop below support; target +11%+ or horizon close.',
    pickExtractor: (r) => r.supportLineTop5Breakouts ?? [],
  },
  {
    planId: 'sniper_5',
    planLabel: 'Max 5 Sniper',
    shortLabel: 'Max 5 Sniper',
    styleTag: 'Strict Filter',
    ratchetMode: false,
    defaultTargetPct: 10.5,
    defaultStopPct: 5.0,
    whenToUse: 'Use when you want only the strictest 2–3% early-expansion leaders with broker support.',
    avoidCondition: 'May show 0–1 picks in defensive markets—stay patient.',
    exitStyle: 'Defined entry zone, tight support stop, T1/horizon close.',
    pickExtractor: (r) => r.precisionTop5Breakouts ?? r.fresh2To3Breakouts ?? [],
  },
  {
    planId: 'connors_rsi2',
    planLabel: 'Connors RSI-2 Dip',
    shortLabel: 'Connors RSI-2',
    styleTag: 'Mean Reversion',
    ratchetMode: false,
    defaultTargetPct: 8.5,
    defaultStopPct: 6.0,
    whenToUse: 'Use on short panic pullbacks strictly inside rising SMA50 uptrends.',
    avoidCondition: 'Never use on Stage-4 downtrending stocks or circuit-down crashes.',
    exitStyle: 'Quick snap-back to +8.5% gross or weekly/monthly close.',
    pickExtractor: (r) => r.connorsRsi2Top5 ?? [],
  },
  {
    planId: 'avwap_pullback',
    planLabel: 'EMA20 / VWAP Pullback',
    shortLabel: 'EMA20 Pullback',
    styleTag: 'Trend Pullback',
    ratchetMode: false,
    defaultTargetPct: 12.0,
    defaultStopPct: 5.5,
    whenToUse: 'Good alternative to chasing breakouts—buy quiet retests near rising EMA20.',
    avoidCondition: 'Skip if EMA20 drops below SMA50 or Up/Down volume turns weak.',
    exitStyle: 'Tight -5.5% stop; +12% continuation target or horizon close.',
    pickExtractor: (r) => r.avwapPullbackTop5 ?? [],
  },
  {
    planId: 'bb_squeeze_bounce',
    planLabel: 'Bollinger Squeeze Release',
    shortLabel: 'BB Squeeze',
    styleTag: 'Vol Squeeze',
    ratchetMode: false,
    defaultTargetPct: 12.5,
    defaultStopPct: 5.5,
    whenToUse: 'Best when volatility compresses deeply and green release candles expand out.',
    avoidCondition: 'Choppy bands produce fakeouts—pair with Sector & Triple-Lock filter.',
    exitStyle: 'Band-floor stop; +12.5% expansion target or horizon close.',
    pickExtractor: (r) => r.bbSqueezeTop5 ?? [],
  },
  {
    planId: 'wyckoff_spring',
    planLabel: 'Wyckoff Spring / Turtle Soup',
    shortLabel: 'Wyckoff Spring',
    styleTag: 'Liquidity Sweep',
    ratchetMode: false,
    defaultTargetPct: 12.0,
    defaultStopPct: 5.0,
    whenToUse: 'Tactical bounce setup after a brief undercut below 20D low that reclaims strongly.',
    avoidCondition: 'High stop-out rate in prolonged downtrends—keep position size smaller.',
    exitStyle: 'Strict stop under spring wick; +12% rebound or horizon close.',
    pickExtractor: (r) => r.wyckoffSpringTop5 ?? [],
  },
];

const PLAN_META_MAP = new Map<AutoLabPlanId, AutoLabPlanMeta>(
  AUTO_LAB_PLANS.map((p) => [p.planId, p])
);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function maxHoldForHorizon(horizon: AutoLabCloseHorizon): number {
  return horizon === 'weekly' ? 5 : 20;
}

function isoWeekKey(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 7);
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThu.getUTCDay() + 6) % 7;
  firstThu.setUTCDate(firstThu.getUTCDate() - firstDayNum + 3);
  const weekNo = 1 + Math.round((d.getTime() - firstThu.getTime()) / (7 * 86_400_000));
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function monthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

interface RawTradeDbRow {
  id: number;
  plan_id: string;
  plan_label: string;
  symbol: string;
  source: string;
  entry_date: string;
  entry_price: number;
  stop_loss: number;
  active_stop_loss: number;
  target1: number;
  target2: number | null;
  close_horizon: string;
  max_hold_sessions: number;
  ratchet_mode: number;
  partial_t1_hit: number;
  partial_exit_price: number | null;
  partial_exit_date: string | null;
  status: string;
  exit_date: string | null;
  exit_price: number | null;
  exit_reason: string | null;
  hold_sessions: number;
  gross_return_pct: number | null;
  net_return_pct: number | null;
  confidence_pct: number | null;
  setup_note: string | null;
}

interface RawRunDbRow {
  id: number;
  trading_date: string;
  close_horizon: string;
  run_type: string;
  opened_count: number;
  closed_count: number;
  updated_count: number;
  recommended_plan_id: string | null;
  summary_note: string | null;
  run_at: string;
}

export class StrategyAutoLabService {
  private readonly db: DbAdapter;

  constructor(db: DbAdapter) {
    this.db = db;
  }

  private isWritable(): boolean {
    const maybeRo = (this.db as unknown as { isReadOnly?: () => boolean }).isReadOnly;
    return typeof maybeRo === 'function' ? !maybeRo.call(this.db) : true;
  }

  hasRunForDate(tradingDate: string, closeHorizon: AutoLabCloseHorizon, runType = 'daily_auto'): boolean {
    const rows = this.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM strategy_auto_runs WHERE trading_date = ? AND close_horizon = ? AND run_type = ?`,
      [tradingDate, closeHorizon, runType]
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  }

  /**
   * Builds a price lookup map of symbol -> sorted OHLC bars across recent dates.
   */
  private loadBarsBySymbol(marketStore: MarketStore, fromDate: string, toDate: string): Map<string, OhlcBar[]> {
    const dates = marketStore.getDates().filter((d) => d >= fromDate && d <= toDate);
    const map = new Map<string, OhlcBar[]>();
    for (const d of dates) {
      const rows = marketStore.getDayPrices(d, true);
      for (const r of rows) {
        if (!(r.close > 0)) continue;
        const sym = r.symbol.toUpperCase();
        let arr = map.get(sym);
        if (!arr) {
          arr = [];
          map.set(sym, arr);
        }
        arr.push({
          date: d,
          open: r.open > 0 ? r.open : r.close,
          high: r.high > 0 ? r.high : r.close,
          low: r.low > 0 ? r.low : r.close,
          close: r.close,
          volume: r.volume || 0,
          turnover: r.turnover || 0,
        });
      }
    }
    return map;
  }

  private getLatestPriceMap(marketStore: MarketStore): { latestDate: string; prices: Map<string, number> } {
    const dates = marketStore.getDates();
    const latestDate = dates[dates.length - 1] ?? new Date().toISOString().slice(0, 10);
    const prices = new Map<string, number>();
    if (dates.length > 0) {
      for (const r of marketStore.getDayPrices(latestDate, false)) {
        if (r.close > 0) prices.set(r.symbol.toUpperCase(), r.close);
      }
    }
    return { latestDate, prices };
  }

  /**
   * Replays real chronological OHLC bars for every OPEN trade and auto-updates/closes it
   * on stop loss, target, Triple-Lock 50% T1 ratchet, or weekly (5D) / monthly (20D) expiry.
   */
  evaluateOpenTrades(marketStore: MarketStore, upToDate?: string): { closedCount: number; updatedCount: number } {
    if (!this.isWritable()) return { closedCount: 0, updatedCount: 0 };
    const openRows = this.db.query<RawTradeDbRow>(
      `SELECT * FROM strategy_auto_trades WHERE status = 'OPEN' ORDER BY entry_date ASC`
    );
    if (openRows.length === 0) return { closedCount: 0, updatedCount: 0 };

    const allDates = marketStore.getDates();
    const effectiveEndDate = upToDate ?? allDates[allDates.length - 1] ?? '';
    if (!effectiveEndDate) return { closedCount: 0, updatedCount: 0 };

    const minEntry = openRows[0].entry_date;
    const barsMap = this.loadBarsBySymbol(marketStore, minEntry, effectiveEndDate);
    const nowIso = new Date().toISOString();
    let closedCount = 0;
    let updatedCount = 0;

    for (const row of openRows) {
      const symBars = (barsMap.get(row.symbol.toUpperCase()) ?? []).filter(
        (b) => b.date > row.entry_date && b.date <= effectiveEndDate
      );
      if (symBars.length === 0) continue;

      let activeStop = Number(row.active_stop_loss);
      let partialHit = Number(row.partial_t1_hit) === 1;
      let partialExitPrice: number | null = row.partial_exit_price;
      let partialExitDate: string | null = row.partial_exit_date;
      const ratchetMode = Number(row.ratchet_mode) === 1;
      const maxHold = Math.max(1, Number(row.max_hold_sessions) || 5);
      const entry = Number(row.entry_price);
      const target1 = Number(row.target1);
      const target2 = row.target2 !== null && row.target2 > target1 ? Number(row.target2) : target1 * 1.08;

      let holdSessions = 0;
      let exitDate: string | null = null;
      let exitPrice: number | null = null;
      let exitReason: string | null = null;

      for (const bar of symBars) {
        holdSessions += 1;

        if (ratchetMode) {
          if (!partialHit && bar.low <= activeStop) {
            exitDate = bar.date;
            exitPrice = activeStop;
            exitReason = 'STOP_LOSS';
            break;
          }
          if (!partialHit && bar.high >= target1) {
            partialHit = true;
            partialExitPrice = target1;
            partialExitDate = bar.date;
            activeStop = Math.max(activeStop, round2(entry * 1.02));
          } else if (partialHit) {
            if (bar.low <= activeStop) {
              exitDate = bar.date;
              exitPrice = activeStop;
              exitReason = 'RATCHET_BE';
              break;
            }
            if (bar.high >= target2) {
              exitDate = bar.date;
              exitPrice = target2;
              exitReason = 'TARGET_2';
              break;
            }
          }
        } else {
          if (bar.low <= activeStop) {
            exitDate = bar.date;
            exitPrice = activeStop;
            exitReason = 'STOP_LOSS';
            break;
          }
          if (bar.high >= target1) {
            exitDate = bar.date;
            exitPrice = target1;
            exitReason = 'TARGET_1';
            break;
          }
        }

        if (holdSessions >= maxHold) {
          exitDate = bar.date;
          exitPrice = bar.close;
          exitReason = row.close_horizon === 'monthly' ? 'MONTHLY_CLOSE' : 'WEEKLY_CLOSE';
          break;
        }
      }

      if (exitDate && exitPrice !== null && exitReason) {
        const finalLegPct = ((exitPrice - entry) / entry) * 100;
        const grossPct =
          ratchetMode && partialHit && partialExitPrice !== null
            ? 0.5 * (((partialExitPrice - entry) / entry) * 100) + 0.5 * finalLegPct
            : finalLegPct;
        const netPct = grossPct - ROUND_TRIP_FEE_PCT;
        this.db.run(
          `UPDATE strategy_auto_trades
           SET status = 'CLOSED',
               active_stop_loss = ?,
               partial_t1_hit = ?,
               partial_exit_price = ?,
               partial_exit_date = ?,
               exit_date = ?,
               exit_price = ?,
               exit_reason = ?,
               hold_sessions = ?,
               gross_return_pct = ?,
               net_return_pct = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            round2(activeStop),
            partialHit ? 1 : 0,
            partialExitPrice,
            partialExitDate,
            exitDate,
            round2(exitPrice),
            exitReason,
            holdSessions,
            round2(grossPct),
            round2(netPct),
            nowIso,
            row.id,
          ]
        );
        closedCount += 1;
      } else if (
        holdSessions !== Number(row.hold_sessions) ||
        (partialHit ? 1 : 0) !== Number(row.partial_t1_hit) ||
        round2(activeStop) !== round2(Number(row.active_stop_loss))
      ) {
        this.db.run(
          `UPDATE strategy_auto_trades
           SET active_stop_loss = ?,
               partial_t1_hit = ?,
               partial_exit_price = ?,
               partial_exit_date = ?,
               hold_sessions = ?,
               updated_at = ?
           WHERE id = ?`,
          [
            round2(activeStop),
            partialHit ? 1 : 0,
            partialExitPrice,
            partialExitDate,
            holdSessions,
            nowIso,
            row.id,
          ]
        );
        updatedCount += 1;
      }
    }

    return { closedCount, updatedCount };
  }

  /**
   * Opens up to `maxPerPlan` real top Trade Desk picks for EVERY plan on `latestMarketDate`,
   * then evaluates & auto-closes any matured open trades. Idempotent via UNIQUE constraint.
   */
  runDailyAutoCycle(params: {
    marketStore: MarketStore;
    tradeDesk: TradeDeskResponse;
    closeHorizon: AutoLabCloseHorizon;
    maxPerPlan?: number;
  }): { tradingDate: string; openedCount: number; closedCount: number; updatedCount: number } {
    const { latestDate } = this.getLatestPriceMap(params.marketStore);
    const maxPerPlan = clamp(params.maxPerPlan ?? 1, 1, 3);
    if (!this.isWritable()) {
      return { tradingDate: latestDate, openedCount: 0, closedCount: 0, updatedCount: 0 };
    }

    // Step 1: Evaluate & auto-close any existing open trades up to the latest real session
    const { closedCount, updatedCount } = this.evaluateOpenTrades(params.marketStore, latestDate);

    // Step 2: Open today's top pick(s) for every plan (skip duplicates)
    const maxHold = maxHoldForHorizon(params.closeHorizon);
    const nowIso = new Date().toISOString();
    let openedCount = 0;

    for (const meta of AUTO_LAB_PLANS) {
      const picks = meta.pickExtractor(params.tradeDesk);
      if (picks.length === 0) continue;

      const openSyms = new Set(
        this.db
          .query<{ symbol: string }>(
            `SELECT symbol FROM strategy_auto_trades WHERE plan_id = ? AND close_horizon = ? AND status = 'OPEN'`,
            [meta.planId, params.closeHorizon]
          )
          .map((r) => r.symbol.toUpperCase())
      );

      let addedForPlan = 0;
      for (const pick of picks) {
        if (addedForPlan >= maxPerPlan) break;
        const sym = pick.symbol.toUpperCase();
        if (openSyms.has(sym)) continue;
        const entry = pick.plan.idealEntry > 0 ? pick.plan.idealEntry : pick.live.ltp;
        if (!(entry > 0)) continue;

        const stopLoss =
          meta.ratchetMode
            ? round2(entry * (1 - meta.defaultStopPct / 100))
            : pick.plan.stopLoss > 0 && pick.plan.stopLoss < entry
              ? round2(pick.plan.stopLoss)
              : round2(entry * (1 - meta.defaultStopPct / 100));
        const target1 =
          meta.ratchetMode
            ? round2(entry * (1 + meta.defaultTargetPct / 100))
            : pick.plan.target1 > entry
              ? round2(pick.plan.target1)
              : round2(entry * (1 + meta.defaultTargetPct / 100));
        const target2 =
          meta.ratchetMode
            ? round2(entry * 1.12)
            : pick.plan.target2 > target1
              ? round2(pick.plan.target2)
              : round2(target1 * 1.08);

        const res = this.db.run(
          `INSERT OR IGNORE INTO strategy_auto_trades (
            plan_id, plan_label, symbol, source, entry_date, entry_price,
            stop_loss, active_stop_loss, target1, target2,
            close_horizon, max_hold_sessions, ratchet_mode, status,
            confidence_pct, setup_note, created_at, updated_at
          ) VALUES (?, ?, ?, 'live_auto', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
          [
            meta.planId,
            meta.planLabel,
            sym,
            latestDate,
            round2(entry),
            stopLoss,
            stopLoss,
            target1,
            target2,
            params.closeHorizon,
            maxHold,
            meta.ratchetMode ? 1 : 0,
            pick.confidencePct ?? null,
            (pick.setupLabel || meta.styleTag).slice(0, 120),
            nowIso,
            nowIso,
          ]
        );
        if (Number(res.changes ?? 0) > 0) {
          openedCount += 1;
          addedForPlan += 1;
          openSyms.add(sym);
        }
      }
    }

    const report = this.getLabReport({
      marketStore: params.marketStore,
      closeHorizon: params.closeHorizon,
    });
    this.db.run(
      `INSERT INTO strategy_auto_runs (
        trading_date, close_horizon, run_type, opened_count, closed_count, updated_count,
        recommended_plan_id, summary_note, run_at
      ) VALUES (?, ?, 'daily_auto', ?, ?, ?, ?, ?, ?)`,
      [
        latestDate,
        params.closeHorizon,
        openedCount,
        closedCount,
        updatedCount,
        report.recommendation.planId,
        `Opened ${openedCount}, closed ${closedCount}, updated ${updatedCount} (${params.closeHorizon} close). Top plan: ${report.recommendation.planLabel}.`,
        nowIso,
      ]
    );

    return { tradingDate: latestDate, openedCount, closedCount, updatedCount };
  }

  /**
   * Replays real causal NEPSE daily_prices across the last `replaySessions` trading days
   * (tagged source='db_replay') so the user immediately has real weekly/monthly closed
   * statistics to guide strategy selection and improvement.
   */
  runCausalReplaySeed(params: {
    marketStore: MarketStore;
    closeHorizon: AutoLabCloseHorizon;
    replaySessions?: number;
  }): { openedCount: number; closedCount: number } {
    if (!this.isWritable()) return { openedCount: 0, closedCount: 0 };
    const dates = params.marketStore.getDates();
    if (dates.length < 35) return { openedCount: 0, closedCount: 0 };

    const replaySessions = clamp(params.replaySessions ?? 45, 15, 75);
    const loadDates = dates.slice(-Math.min(dates.length, replaySessions + 55));
    const barsBySym = new Map<string, OhlcBar[]>();
    for (const d of loadDates) {
      for (const r of params.marketStore.getDayPrices(d, true)) {
        if (!(r.close > 0)) continue;
        const sym = r.symbol.toUpperCase();
        let arr = barsBySym.get(sym);
        if (!arr) {
          arr = [];
          barsBySym.set(sym, arr);
        }
        arr.push({
          date: d,
          open: r.open > 0 ? r.open : r.close,
          high: r.high > 0 ? r.high : r.close,
          low: r.low > 0 ? r.low : r.close,
          close: r.close,
          volume: r.volume || 0,
          turnover: r.turnover || 0,
        });
      }
    }

    const evalStartDate = dates[Math.max(0, dates.length - replaySessions)];
    const maxHold = maxHoldForHorizon(params.closeHorizon);
    const nowIso = new Date().toISOString();
    const cooldown = new Map<string, number>(); // planId|symbol -> barIdx
    let openedCount = 0;

    // Limit to top 2 entries per day per plan for clean, realistic ledger sizing
    const dailyPlanCount = new Map<string, number>(); // planId|date -> count

    for (const [sym, bars] of barsBySym.entries()) {
      if (bars.length < 40) continue;
      const closes = bars.map((b) => b.close);
      const ema20 = computeEmaSeries(closes, 20);

      for (let i = 30; i < bars.length - 1; i++) {
        const b = bars[i];
        if (b.date < evalStartDate) continue;

        const signalsToOpen: Array<{
          planId: AutoLabPlanId;
          entry: number;
          stop: number;
          t1: number;
          t2: number;
          score: number;
          note: string;
        }> = [];

        // 1) World-proven 4 algos (strictly causal)
        const pSigs = evaluateProvenAlgosAt({
          bars,
          closes,
          ema20Series: ema20,
          idx: i,
          minAvgTurnCr: 0.25,
        });
        for (const sig of pSigs) {
          const entry = bars[i + 1].open > 0 ? bars[i + 1].open : b.close;
          signalsToOpen.push({
            planId: sig.algoId,
            entry,
            stop: round2(entry * (1 - sig.stopPctGross / 100)),
            t1: round2(entry * (1 + sig.targetPctGross / 100)),
            t2: round2(entry * (1 + Math.max(sig.targetPctGross + 8, 18) / 100)),
            score: sig.score,
            note: sig.triggerReason.slice(0, 120),
          });
        }

        // 2) Triple-Lock WinMax causal proxy (Stage-2 + liquid + U/D Vol + 50% T1 @ +4.5% ratchet)
        const sma50 = computeSmaAt(closes, i, 50);
        const e20 = ema20[i];
        const udv20 = computeUpDownVolRatioAt(bars, i, 20);
        const turn20 = bars.slice(Math.max(0, i - 19), i + 1).reduce((s, x) => s + x.turnover, 0) / 20 / 1e7;
        const chgPct = closes[i - 1] > 0 ? ((b.close - closes[i - 1]) / closes[i - 1]) * 100 : 0;
        if (e20 !== null && sma50 !== null && e20 > sma50 && b.close > e20 && turn20 >= 0.8 && (udv20 ?? 0) >= 1.25 && chgPct >= -0.5 && chgPct <= 4.5) {
          const entry = bars[i + 1].open > 0 ? bars[i + 1].open : b.close;
          signalsToOpen.push({
            planId: 'triple_lock',
            entry,
            stop: round2(entry * 0.945),
            t1: round2(entry * 1.045),
            t2: round2(entry * 1.12),
            score: 82,
            note: `Causal replay: Stage-2 EMA20>SMA50, Rs ${turn20.toFixed(1)} Cr turn, U/D ${(udv20 ?? 1).toFixed(2)}x (50% T1 ratchet)`,
          });
        }

        // 3) Support-Line & VCP Squeeze causal proxy
        const win20 = bars.slice(Math.max(0, i - 19), i + 1);
        const hi20 = Math.max(...win20.map((x) => x.high));
        const lo20 = Math.min(...win20.map((x) => x.low));
        const rng20Pct = lo20 > 0 ? ((hi20 - lo20) / lo20) * 100 : 99;
        const avgVol20 = win20.reduce((s, x) => s + x.volume, 0) / win20.length;
        const rvol = avgVol20 > 0 ? b.volume / avgVol20 : 1;
        const distLowPct = lo20 > 0 ? ((b.close - lo20) / lo20) * 100 : 99;
        if (turn20 >= 0.25 && rng20Pct <= 18 && rvol >= 1.15 && chgPct >= 0.3 && b.close >= (e20 ?? b.close * 0.98)) {
          const entry = bars[i + 1].open > 0 ? bars[i + 1].open : b.close;
          if (distLowPct <= 7.0) {
            signalsToOpen.push({
              planId: 'support_line',
              entry,
              stop: round2(entry * 0.95),
              t1: round2(entry * 1.11),
              t2: round2(entry * 1.2),
              score: 76,
              note: `Causal replay: ${rng20Pct.toFixed(1)}% 20D base bounce (+${distLowPct.toFixed(1)}% from floor, ${rvol.toFixed(2)}x RVOL)`,
            });
          }
          if (rng20Pct <= 14.5) {
            signalsToOpen.push({
              planId: 'vcp_squeeze',
              entry,
              stop: round2(entry * 0.945),
              t1: round2(entry * 1.12),
              t2: round2(entry * 1.24),
              score: 78,
              note: `Causal replay: Tight ${rng20Pct.toFixed(1)}% 20D coil ignition (${rvol.toFixed(2)}x RVOL)`,
            });
          }
        }

        for (const sig of signalsToOpen) {
          const cdKey = `${sig.planId}|${sym}`;
          if (i - (cooldown.get(cdKey) ?? -99) < Math.max(6, maxHold)) continue;
          const dcKey = `${sig.planId}|${bars[i + 1].date}`;
          if ((dailyPlanCount.get(dcKey) ?? 0) >= 2) continue;
          const meta = PLAN_META_MAP.get(sig.planId);
          if (!meta) continue;

          cooldown.set(cdKey, i);
          dailyPlanCount.set(dcKey, (dailyPlanCount.get(dcKey) ?? 0) + 1);

          const res = this.db.run(
            `INSERT OR IGNORE INTO strategy_auto_trades (
              plan_id, plan_label, symbol, source, entry_date, entry_price,
              stop_loss, active_stop_loss, target1, target2,
              close_horizon, max_hold_sessions, ratchet_mode, status,
              confidence_pct, setup_note, created_at, updated_at
            ) VALUES (?, ?, ?, 'db_replay', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
            [
              meta.planId,
              meta.planLabel,
              sym,
              bars[i + 1].date,
              round2(sig.entry),
              sig.stop,
              sig.stop,
              sig.t1,
              sig.t2,
              params.closeHorizon,
              maxHold,
              meta.ratchetMode ? 1 : 0,
              sig.score,
              sig.note,
              nowIso,
              nowIso,
            ]
          );
          if (Number(res.changes ?? 0) > 0) openedCount += 1;
        }
      }
    }

    const { closedCount } = this.evaluateOpenTrades(params.marketStore, dates[dates.length - 1]);
    this.db.run(
      `INSERT INTO strategy_auto_runs (
        trading_date, close_horizon, run_type, opened_count, closed_count, updated_count,
        recommended_plan_id, summary_note, run_at
      ) VALUES (?, ?, 'db_replay', ?, ?, 0, NULL, ?, ?)`,
      [
        dates[dates.length - 1],
        params.closeHorizon,
        openedCount,
        closedCount,
        `Causal ${replaySessions}D real DB replay (${params.closeHorizon} close): opened ${openedCount}, auto-closed ${closedCount}.`,
        nowIso,
      ]
    );
    return { openedCount, closedCount };
  }

  manualCloseTrade(id: number, marketStore: MarketStore, overridePrice?: number): AutoLabTradeRow | null {
    if (!this.isWritable()) return null;
    const rows = this.db.query<RawTradeDbRow>(`SELECT * FROM strategy_auto_trades WHERE id = ?`, [id]);
    const row = rows[0];
    if (!row || row.status === 'CLOSED') return null;

    const { latestDate, prices } = this.getLatestPriceMap(marketStore);
    const exitPrice =
      overridePrice && overridePrice > 0
        ? round2(overridePrice)
        : prices.get(row.symbol.toUpperCase()) ?? row.entry_price;
    const entry = Number(row.entry_price);
    const finalLegPct = ((exitPrice - entry) / entry) * 100;
    const grossPct =
      Number(row.ratchet_mode) === 1 && Number(row.partial_t1_hit) === 1 && row.partial_exit_price !== null
        ? 0.5 * (((Number(row.partial_exit_price) - entry) / entry) * 100) + 0.5 * finalLegPct
        : finalLegPct;
    const netPct = grossPct - ROUND_TRIP_FEE_PCT;
    const nowIso = new Date().toISOString();

    this.db.run(
      `UPDATE strategy_auto_trades
       SET status = 'CLOSED', exit_date = ?, exit_price = ?, exit_reason = 'MANUAL_CLOSE',
           gross_return_pct = ?, net_return_pct = ?, updated_at = ?
       WHERE id = ?`,
      [latestDate, exitPrice, round2(grossPct), round2(netPct), nowIso, id]
    );
    const updated = this.db.query<RawTradeDbRow>(`SELECT * FROM strategy_auto_trades WHERE id = ?`, [id])[0];
    return updated ? this.mapTradeRow(updated, prices) : null;
  }

  private mapTradeRow(r: RawTradeDbRow, latestPrices: Map<string, number>): AutoLabTradeRow {
    const latestPrice = latestPrices.get(r.symbol.toUpperCase()) ?? null;
    let unrealizedNetPct: number | null = null;
    if (r.status === 'OPEN' && latestPrice !== null && r.entry_price > 0) {
      const curLegPct = ((latestPrice - r.entry_price) / r.entry_price) * 100;
      const gross =
        Number(r.ratchet_mode) === 1 && Number(r.partial_t1_hit) === 1 && r.partial_exit_price !== null
          ? 0.5 * (((Number(r.partial_exit_price) - r.entry_price) / r.entry_price) * 100) + 0.5 * curLegPct
          : curLegPct;
      unrealizedNetPct = round2(gross - ROUND_TRIP_FEE_PCT);
    }
    return {
      id: r.id,
      planId: r.plan_id as AutoLabPlanId,
      planLabel: r.plan_label,
      symbol: r.symbol,
      source: r.source === 'db_replay' ? 'db_replay' : 'live_auto',
      entryDate: r.entry_date,
      entryPrice: Number(r.entry_price),
      stopLoss: Number(r.stop_loss),
      activeStopLoss: Number(r.active_stop_loss),
      target1: Number(r.target1),
      target2: r.target2 !== null ? Number(r.target2) : null,
      closeHorizon: r.close_horizon === 'monthly' ? 'monthly' : 'weekly',
      maxHoldSessions: Number(r.max_hold_sessions),
      ratchetMode: Number(r.ratchet_mode) === 1,
      partialT1Hit: Number(r.partial_t1_hit) === 1,
      partialExitPrice: r.partial_exit_price !== null ? Number(r.partial_exit_price) : null,
      partialExitDate: r.partial_exit_date,
      status: r.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
      exitDate: r.exit_date,
      exitPrice: r.exit_price !== null ? Number(r.exit_price) : null,
      exitReason: r.exit_reason,
      holdSessions: Number(r.hold_sessions),
      grossReturnPct: r.gross_return_pct !== null ? Number(r.gross_return_pct) : null,
      netReturnPct: r.net_return_pct !== null ? Number(r.net_return_pct) : null,
      latestPrice,
      unrealizedNetPct,
      confidencePct: r.confidence_pct !== null ? Number(r.confidence_pct) : null,
      setupNote: r.setup_note,
    };
  }

  private buildImprovementNote(stat: {
    planId: AutoLabPlanId;
    closedCount: number;
    winRatePct: number | null;
    avgWinPct: number | null;
    avgLossPct: number | null;
    stopOutRatePct: number | null;
    ratchetSaveCount: number;
    profitFactor: number | null;
  }): { status: AutoLabPlanStatus; adaptiveWeight: number; note: string } {
    if (stat.closedCount < 3 || stat.winRatePct === null) {
      return {
        status: 'LEARNING',
        adaptiveWeight: 1.0,
        note: `Collecting live sample (${stat.closedCount}/3 closed). Follow half-size discipline until results build.`,
      };
    }
    const wr = stat.winRatePct;
    const pf = stat.profitFactor ?? 0;
    const stopRate = stat.stopOutRatePct ?? 0;

    if (wr >= 55 && pf >= 1.15) {
      return {
        status: 'PRIMARY',
        adaptiveWeight: round2(clamp(1.15 + (wr - 55) * 0.015, 1.15, 1.6)),
        note:
          stat.planId === 'triple_lock'
            ? `Top performer (${wr.toFixed(1)}% WR, ${stat.ratchetSaveCount} ratchet saves). Prioritize this plan first today.`
            : `Outperforming (${wr.toFixed(1)}% WR, PF ${pf.toFixed(2)}). Keep primary allocation.`,
      };
    }
    if (wr >= 44 && pf >= 0.9) {
      return {
        status: 'SECONDARY',
        adaptiveWeight: round2(clamp(0.9 + (wr - 44) * 0.02, 0.85, 1.14)),
        note:
          stopRate >= 35
            ? `Solid edge but ${stopRate.toFixed(0)}% stopped out—shift toward +4.5% partial scale-out or tighter entry near support.`
            : `Balanced win rate (${wr.toFixed(1)}%). Good secondary setup paired with Triple-Lock.`,
      };
    }
    if (wr >= 32 || pf >= 0.65) {
      return {
        status: 'CAUTION',
        adaptiveWeight: 0.6,
        note: `Below target (${wr.toFixed(1)}% WR, avg win ${stat.avgWinPct?.toFixed(1) ?? '—'}% vs loss ${stat.avgLossPct?.toFixed(1) ?? '—'}%). Reduce size 50% & prefer 50% T1 partial lock.`,
      };
    }
    return {
      status: 'PAUSED',
      adaptiveWeight: 0.3,
      note: `Weak recent win rate (${wr.toFixed(1)}%, PF ${pf.toFixed(2)}). Pause fresh capital here until market trend flips bullish.`,
    };
  }

  private buildPeriodBuckets(closedRows: RawTradeDbRow[], mode: 'weekly' | 'monthly'): AutoLabPeriodBucket[] {
    const groups = new Map<string, RawTradeDbRow[]>();
    for (const r of closedRows) {
      const refDate = r.exit_date || r.entry_date;
      const key = mode === 'weekly' ? isoWeekKey(refDate) : monthKey(refDate);
      const arr = groups.get(key) ?? [];
      arr.push(r);
      groups.set(key, arr);
    }
    const keys = [...groups.keys()].sort((a, b) => b.localeCompare(a)).slice(0, 8);
    return keys.map((key) => {
      const list = groups.get(key) ?? [];
      const wins = list.filter((x) => (x.net_return_pct ?? 0) > 0).length;
      const totalNet = list.reduce((s, x) => s + (x.net_return_pct ?? 0), 0);
      const byPlan = new Map<AutoLabPlanId, { wins: number; total: number; sumNet: number }>();
      for (const x of list) {
        const pid = x.plan_id as AutoLabPlanId;
        const cur = byPlan.get(pid) ?? { wins: 0, total: 0, sumNet: 0 };
        cur.total += 1;
        if ((x.net_return_pct ?? 0) > 0) cur.wins += 1;
        cur.sumNet += x.net_return_pct ?? 0;
        byPlan.set(pid, cur);
      }
      let bestPlanId: AutoLabPlanId | null = null;
      let bestScore = -999;
      let bestWr: number | null = null;
      for (const [pid, st] of byPlan.entries()) {
        if (st.total < 1) continue;
        const wr = (st.wins / st.total) * 100;
        const avg = st.sumNet / st.total;
        const score = wr + avg * 4;
        if (score > bestScore) {
          bestScore = score;
          bestPlanId = pid;
          bestWr = round1(wr);
        }
      }
      return {
        periodKey: key,
        label: mode === 'weekly' ? `Week ${key.split('-W')[1] ?? key}` : key,
        closedTrades: list.length,
        wins,
        winRatePct: list.length > 0 ? round1((wins / list.length) * 100) : 0,
        avgNetReturnPct: list.length > 0 ? round2(totalNet / list.length) : 0,
        totalNetReturnPct: round2(totalNet),
        bestPlanId,
        bestPlanLabel: bestPlanId ? PLAN_META_MAP.get(bestPlanId)?.shortLabel ?? bestPlanId : null,
        bestPlanWinRatePct: bestWr,
      };
    });
  }

  getLabReport(params: {
    marketStore: MarketStore;
    closeHorizon?: AutoLabCloseHorizon;
    filterPlanId?: AutoLabPlanId | null;
  }): AutoLabReportResponse {
    const closeHorizon: AutoLabCloseHorizon = params.closeHorizon ?? 'weekly';
    const { latestDate, prices } = this.getLatestPriceMap(params.marketStore);

    const allRows = this.db.query<RawTradeDbRow>(
      `SELECT * FROM strategy_auto_trades ORDER BY entry_date DESC, id DESC LIMIT 600`
    );
    const openRaw = allRows.filter((r) => r.status === 'OPEN');
    const closedRaw = allRows.filter((r) => r.status === 'CLOSED');
    const closedFilteredHorizon = closedRaw.filter((r) => r.close_horizon === closeHorizon);
    const evalClosedPool = closedFilteredHorizon.length > 0 ? closedFilteredHorizon : closedRaw;

    const planStats: AutoLabPlanStat[] = AUTO_LAB_PLANS.map((meta) => {
      const pOpen = openRaw.filter((r) => r.plan_id === meta.planId);
      const pClosed = evalClosedPool.filter((r) => r.plan_id === meta.planId);
      const pLiveClosed = pClosed.filter((r) => r.source === 'live_auto');
      const pWeekly = closedRaw.filter((r) => r.plan_id === meta.planId && r.close_horizon === 'weekly');
      const pMonthly = closedRaw.filter((r) => r.plan_id === meta.planId && r.close_horizon === 'monthly');

      const winsList = pClosed.filter((r) => (r.net_return_pct ?? 0) > 0);
      const lossList = pClosed.filter((r) => (r.net_return_pct ?? 0) <= 0);
      const sumWin = winsList.reduce((s, r) => s + (r.net_return_pct ?? 0), 0);
      const sumLoss = lossList.reduce((s, r) => s + Math.abs(r.net_return_pct ?? 0), 0);
      const totalNet = pClosed.reduce((s, r) => s + (r.net_return_pct ?? 0), 0);
      const stopOuts = pClosed.filter((r) => r.exit_reason === 'STOP_LOSS').length;
      const ratchetSaves = pClosed.filter((r) => r.exit_reason === 'RATCHET_BE' || Number(r.partial_t1_hit) === 1).length;
      const avgHold =
        pClosed.length > 0
          ? round1(pClosed.reduce((s, r) => s + Number(r.hold_sessions || 0), 0) / pClosed.length)
          : null;

      let bestSym: string | null = null;
      let bestRet = -999;
      let worstSym: string | null = null;
      let worstRet = 999;
      for (const r of pClosed) {
        const ret = r.net_return_pct ?? 0;
        if (ret > bestRet) {
          bestRet = ret;
          bestSym = r.symbol;
        }
        if (ret < worstRet) {
          worstRet = ret;
          worstSym = r.symbol;
        }
      }

      const wr = pClosed.length > 0 ? round1((winsList.length / pClosed.length) * 100) : null;
      const avgWin = winsList.length > 0 ? round2(sumWin / winsList.length) : null;
      const avgLoss = lossList.length > 0 ? round2(sumLoss / lossList.length) : null;
      const pf = sumLoss > 0 ? round2(sumWin / sumLoss) : sumWin > 0 ? 9.99 : null;
      const stopRate = pClosed.length > 0 ? round1((stopOuts / pClosed.length) * 100) : null;

      const { status, adaptiveWeight, note } = this.buildImprovementNote({
        planId: meta.planId,
        closedCount: pClosed.length,
        winRatePct: wr,
        avgWinPct: avgWin,
        avgLossPct: avgLoss,
        stopOutRatePct: stopRate,
        ratchetSaveCount: ratchetSaves,
        profitFactor: pf,
      });

      return {
        planId: meta.planId,
        planLabel: meta.planLabel,
        shortLabel: meta.shortLabel,
        styleTag: meta.styleTag,
        openCount: pOpen.length,
        closedCount: pClosed.length,
        liveClosedCount: pLiveClosed.length,
        wins: winsList.length,
        losses: lossList.length,
        winRatePct: wr,
        avgNetReturnPct: pClosed.length > 0 ? round2(totalNet / pClosed.length) : null,
        avgWinPct: avgWin,
        avgLossPct: avgLoss,
        totalNetReturnPct: round2(totalNet),
        profitFactor: pf,
        avgHoldSessions: avgHold,
        stopOutRatePct: stopRate,
        ratchetSaveCount: ratchetSaves,
        weeklyClosed: pWeekly.length,
        weeklyWinRatePct:
          pWeekly.length > 0
            ? round1((pWeekly.filter((x) => (x.net_return_pct ?? 0) > 0).length / pWeekly.length) * 100)
            : null,
        monthlyClosed: pMonthly.length,
        monthlyWinRatePct:
          pMonthly.length > 0
            ? round1((pMonthly.filter((x) => (x.net_return_pct ?? 0) > 0).length / pMonthly.length) * 100)
            : null,
        adaptiveWeight,
        status,
        whenToUse: meta.whenToUse,
        improvementNote: note,
        bestSymbol: bestSym,
        worstSymbol: worstSym,
      };
    });

    // Sort planStats by adaptive score (real win rate + profit factor + sample bonus)
    const rankedPlans = [...planStats].sort((a, b) => {
      const hasA = a.closedCount >= 3 ? 1 : 0;
      const hasB = b.closedCount >= 3 ? 1 : 0;
      if (hasA !== hasB) return hasB - hasA;
      const scoreA = (a.winRatePct ?? 0) + (a.profitFactor ?? 0) * 18 + (a.avgNetReturnPct ?? 0) * 6;
      const scoreB = (b.winRatePct ?? 0) + (b.profitFactor ?? 0) * 18 + (b.avgNetReturnPct ?? 0) * 6;
      return scoreB - scoreA;
    });

    const topPlan = rankedPlans[0];
    const recommendation: AutoLabRecommendation =
      topPlan && topPlan.closedCount >= 3
        ? {
            planId: topPlan.planId,
            planLabel: topPlan.planLabel,
            headline: `Use "${topPlan.planLabel}" First Today`,
            rationale: `Highest real win rate (${topPlan.winRatePct?.toFixed(1) ?? '—'}%, PF ${topPlan.profitFactor?.toFixed(2) ?? '—'}, avg net ${topPlan.avgNetReturnPct !== null ? `${topPlan.avgNetReturnPct >= 0 ? '+' : ''}${topPlan.avgNetReturnPct.toFixed(2)}%` : '—'}) across ${topPlan.closedCount} closed ${closeHorizon} trades.`,
            winRatePct: topPlan.winRatePct,
            profitFactor: topPlan.profitFactor,
            sampleSize: topPlan.closedCount,
            marketFit: topPlan.status === 'PRIMARY' ? 'HIGH' : topPlan.status === 'SECONDARY' ? 'MEDIUM' : 'DEFENSIVE',
            actionAdvice: topPlan.improvementNote,
          }
        : {
            planId: 'triple_lock',
            planLabel: 'Triple-Lock WinMax',
            headline: 'Default to "Triple-Lock WinMax" While Live Ledger Collects Data',
            rationale: 'Causal NEPSE backtest proved 50% T1 (+4.5%) partial exit + breakeven +2% stop ratchet leads all single-exit setups in choppy markets.',
            winRatePct: null,
            profitFactor: null,
            sampleSize: evalClosedPool.length,
            marketFit: 'MEDIUM',
            actionAdvice: 'Click "Seed 45D Real Replay" or run daily auto-tracking to build live weekly & monthly win-rate rankings.',
          };

    const allWins = evalClosedPool.filter((r) => (r.net_return_pct ?? 0) > 0);
    const allSumWin = allWins.reduce((s, r) => s + (r.net_return_pct ?? 0), 0);
    const allSumLoss = evalClosedPool
      .filter((r) => (r.net_return_pct ?? 0) <= 0)
      .reduce((s, r) => s + Math.abs(r.net_return_pct ?? 0), 0);
    const allTotalNet = evalClosedPool.reduce((s, r) => s + (r.net_return_pct ?? 0), 0);

    const recentRunsRaw = this.db.query<RawRunDbRow>(
      `SELECT * FROM strategy_auto_runs ORDER BY id DESC LIMIT 12`
    );
    const recentRuns: AutoLabRunLog[] = recentRunsRaw.map((r) => ({
      id: r.id,
      tradingDate: r.trading_date,
      closeHorizon: r.close_horizon === 'monthly' ? 'monthly' : 'weekly',
      runType: r.run_type,
      openedCount: Number(r.opened_count),
      closedCount: Number(r.closed_count),
      updatedCount: Number(r.updated_count),
      recommendedPlanId: r.recommended_plan_id,
      summaryNote: r.summary_note,
      runAt: r.run_at,
    }));

    const filteredOpen = params.filterPlanId
      ? openRaw.filter((r) => r.plan_id === params.filterPlanId)
      : openRaw;
    const filteredClosed = params.filterPlanId
      ? evalClosedPool.filter((r) => r.plan_id === params.filterPlanId)
      : evalClosedPool;

    const winRateHelpGuide = AUTO_LAB_PLANS.slice(0, 6).map((m) => {
      const st = planStats.find((x) => x.planId === m.planId);
      return {
        planId: m.planId,
        title: m.planLabel,
        bestCondition: m.whenToUse,
        avoidCondition: m.avoidCondition,
        winRateBand:
          st && st.closedCount >= 3 && st.winRatePct !== null
            ? `${st.winRatePct.toFixed(1)}% real (${st.closedCount} trades)`
            : 'Collecting data',
        exitStyle: m.exitStyle,
      };
    });

    return {
      asOfDate: latestDate,
      closeHorizon,
      totalOpenTrades: openRaw.length,
      totalClosedTrades: evalClosedPool.length,
      liveAutoTrades: allRows.filter((r) => r.source === 'live_auto').length,
      replayTrades: allRows.filter((r) => r.source === 'db_replay').length,
      overallWinRatePct: evalClosedPool.length > 0 ? round1((allWins.length / evalClosedPool.length) * 100) : null,
      overallAvgNetPct: evalClosedPool.length > 0 ? round2(allTotalNet / evalClosedPool.length) : null,
      overallProfitFactor: allSumLoss > 0 ? round2(allSumWin / allSumLoss) : allSumWin > 0 ? 9.99 : null,
      recommendation,
      planStats: rankedPlans,
      winRateHelpGuide,
      weeklyBuckets: this.buildPeriodBuckets(closedRaw, 'weekly'),
      monthlyBuckets: this.buildPeriodBuckets(closedRaw, 'monthly'),
      openTrades: filteredOpen.slice(0, 50).map((r) => this.mapTradeRow(r, prices)),
      recentClosedTrades: filteredClosed.slice(0, 50).map((r) => this.mapTradeRow(r, prices)),
      recentRuns,
      lastRunSummary: recentRuns[0]
        ? {
            openedCount: recentRuns[0].openedCount,
            closedCount: recentRuns[0].closedCount,
            updatedCount: recentRuns[0].updatedCount,
            runAt: recentRuns[0].runAt,
          }
        : null,
    };
  }
}
