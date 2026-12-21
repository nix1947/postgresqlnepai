import type {
  ConcentrationWalkForwardSummary,
  WalkForwardStrategyMetrics,
} from '../../src/types/proAlpha';
import type { MarketStore } from '../marketStore';
import { getNepseSector } from '../sectors.ts';

interface BacktestBar {
  trading_date: string;
  symbol: string;
  name: string;
  open: number;
  high: number;
  low: number;
  close: number;
  turnover: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  atr14: number | null;
  ret_20d: number | null;
  up_down_vol_ratio_20: number | null;
  close_pos_pct: number | null;
  avg_turn_20: number | null;
}

interface SimOpenTrade {
  symbol: string;
  sector: string;
  entryDateIdx: number;
  shares: number;
  avgEntryPrice: number;
  totalBuyCostNpr: number;
  stopLoss: number;
  targetPrice: number;
  trancheStage: 1 | 2 | 3;
  pilotEntryPrice: number;
  t2Trigger: number;
  t3Trigger: number;
  t2Shares: number;
  t3Shares: number;
  confirmStop: number;
  pressStop: number;
}

interface SimClosedTrade {
  netReturnPct: number;
  netPnlNpr: number;
  holdDays: number;
  wasPyramided: boolean;
}

const BUY_FEE = 0.0043;
const SELL_FEE = 0.0042;
const CGT_RATE = 0.075;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function simulateStrategy(params: {
  label: string;
  dates: string[];
  dayMaps: Array<Map<string, BacktestBar>>;
  capitalNpr: number;
  slots: number;
  usePyramid: boolean;
  sectorCap: number;
  rebalanceStepDays: number;
}): { metrics: WalkForwardStrategyMetrics; dailyEquity: number[] } {
  const {
    label,
    dates,
    dayMaps,
    capitalNpr,
    slots,
    usePyramid,
    sectorCap,
    rebalanceStepDays,
  } = params;

  let cash = capitalNpr;
  const openTrades: SimOpenTrade[] = [];
  const closedTrades: SimClosedTrade[] = [];
  const dailyEquity: number[] = [];

  for (let i = 0; i < dates.length; i++) {
    const todayMap = dayMaps[i];

    // 1. Update existing positions against today's OHLC bar (intraday high/low)
    for (let tIdx = openTrades.length - 1; tIdx >= 0; tIdx--) {
      const tr = openTrades[tIdx];
      const bar = todayMap.get(tr.symbol);
      if (!bar || bar.close <= 0) continue;

      const heldBars = i - tr.entryDateIdx;
      const thrust =
        bar.avg_turn_20 && bar.avg_turn_20 > 0 ? bar.turnover / bar.avg_turn_20 : 1;

      // Gap / intraday stop-loss check first (conservative ordering)
      if (bar.low <= tr.stopLoss) {
        const exitPx = bar.open > 0 && bar.open < tr.stopLoss ? bar.open : tr.stopLoss;
        const grossProceeds = tr.shares * exitPx * (1 - SELL_FEE);
        const grossGain = grossProceeds - tr.totalBuyCostNpr;
        const cgt = grossGain > 0 ? grossGain * CGT_RATE : 0;
        const netProceeds = grossProceeds - cgt;
        const netPnl = netProceeds - tr.totalBuyCostNpr;
        cash += netProceeds;
        closedTrades.push({
          netReturnPct: (netPnl / Math.max(1, tr.totalBuyCostNpr)) * 100,
          netPnlNpr: netPnl,
          holdDays: Math.max(1, heldBars),
          wasPyramided: tr.trancheStage >= 2,
        });
        openTrades.splice(tIdx, 1);
        continue;
      }

      // Conditional Pyramid scale-ins when winners confirm on volume
      if (usePyramid) {
        if (tr.trancheStage === 1 && bar.high >= tr.t2Trigger && thrust >= 1.05 && tr.t2Shares > 0) {
          const fillPx = bar.open > tr.t2Trigger ? bar.open : tr.t2Trigger;
          const addCost = tr.t2Shares * fillPx * (1 + BUY_FEE);
          if (addCost <= cash) {
            cash -= addCost;
            const nextShares = tr.shares + tr.t2Shares;
            tr.avgEntryPrice = (tr.avgEntryPrice * tr.shares + fillPx * tr.t2Shares) / nextShares;
            tr.shares = nextShares;
            tr.totalBuyCostNpr += addCost;
            tr.stopLoss = Math.max(tr.stopLoss, tr.confirmStop);
            tr.trancheStage = 2;
          }
        }
        if (tr.trancheStage === 2 && bar.high >= tr.t3Trigger && thrust >= 1.05 && tr.t3Shares > 0) {
          const fillPx = bar.open > tr.t3Trigger ? bar.open : tr.t3Trigger;
          const addCost = tr.t3Shares * fillPx * (1 + BUY_FEE);
          if (addCost <= cash) {
            cash -= addCost;
            const nextShares = tr.shares + tr.t3Shares;
            tr.avgEntryPrice = (tr.avgEntryPrice * tr.shares + fillPx * tr.t3Shares) / nextShares;
            tr.shares = nextShares;
            tr.totalBuyCostNpr += addCost;
            tr.stopLoss = Math.max(tr.stopLoss, tr.pressStop);
            tr.trancheStage = 3;
          }
        }
      }

      // Target exit or max holding period (20 sessions)
      if (bar.high >= tr.targetPrice || heldBars >= 20) {
        const exitPx =
          bar.high >= tr.targetPrice
            ? bar.open > tr.targetPrice
              ? bar.open
              : tr.targetPrice
            : bar.close;
        const grossProceeds = tr.shares * exitPx * (1 - SELL_FEE);
        const grossGain = grossProceeds - tr.totalBuyCostNpr;
        const cgt = grossGain > 0 ? grossGain * CGT_RATE : 0;
        const netProceeds = grossProceeds - cgt;
        const netPnl = netProceeds - tr.totalBuyCostNpr;
        cash += netProceeds;
        closedTrades.push({
          netReturnPct: (netPnl / Math.max(1, tr.totalBuyCostNpr)) * 100,
          netPnlNpr: netPnl,
          holdDays: Math.max(1, heldBars),
          wasPyramided: tr.trancheStage >= 2,
        });
        openTrades.splice(tIdx, 1);
      }
    }

    // 2. Rebalance / enter new slots on cadence using t-1 signal -> today's open
    if (i > 0 && i % rebalanceStepDays === 0) {
      const prevMap = dayMaps[i - 1];
      // Compute prior-session market breadth for Regime Governor
      let liquidCnt = 0;
      let above20Cnt = 0;
      for (const prev of prevMap.values()) {
        if (prev.turnover >= 4_000_000 && prev.sma20 !== null) {
          liquidCnt += 1;
          if (prev.close > prev.sma20) above20Cnt += 1;
        }
      }
      const breadthRatio = liquidCnt > 0 ? above20Cnt / liquidCnt : 0.5;
      const effectiveSlots = usePyramid
        ? breadthRatio < 0.35
          ? Math.min(slots, 2)
          : breadthRatio < 0.52
            ? Math.min(slots, 3)
            : slots
        : slots;
      const regimeEquityCap = usePyramid
        ? breadthRatio < 0.35
          ? 0.45
          : breadthRatio < 0.52
            ? 0.7
            : 0.92
        : 0.95;

      if (openTrades.length >= effectiveSlots) {
        // skip entries if already at regime slot cap
      } else {
        const heldSet = new Set(openTrades.map((t) => t.symbol));
        const sectorCounts = new Map<string, number>();
        for (const t of openTrades) {
          sectorCounts.set(t.sector, (sectorCounts.get(t.sector) ?? 0) + 1);
        }

        const candidates: Array<{ bar: BacktestBar; sector: string; score: number }> = [];
        for (const prev of prevMap.values()) {
          if (heldSet.has(prev.symbol)) continue;
          if (prev.close < 80 || prev.turnover < (usePyramid ? 8_000_000 : 4_000_000)) continue;
          if (prev.sma20 === null || prev.close <= prev.sma20) continue;

          const thrust =
            prev.avg_turn_20 && prev.avg_turn_20 > 0 ? prev.turnover / prev.avg_turn_20 : 1;
          const udVol = prev.up_down_vol_ratio_20 ?? 1;
          const r20 = prev.ret_20d ?? 0;
          const closePos = prev.close_pos_pct ?? 50;

          if (usePyramid) {
            // Strict volume-catalyst gate for concentrated strategy
            if (thrust < 1.1 && udVol < 1.3) continue;
            if (r20 < -2) continue;
          }

          const sector = getNepseSector(prev.symbol, prev.name);
          const score =
            (prev.sma50 !== null && prev.close > prev.sma50 ? 15 : 0) +
            Math.min(25, Math.max(-5, r20 * 1.4)) +
            Math.min(28, Math.max(0, (thrust - 0.8) * 16)) +
            Math.min(22, Math.max(-4, (udVol - 1.0) * 14)) +
            (closePos >= 60 ? 10 : 0);

          candidates.push({ bar: prev, sector, score });
        }

        candidates.sort((a, b) => b.score - a.score);

        const slotsOpen = effectiveSlots - openTrades.length;
        const equityNow =
          cash +
          openTrades.reduce((sum, t) => {
            const b = todayMap.get(t.symbol);
            return sum + t.shares * (b?.close ?? t.avgEntryPrice);
          }, 0);

        let picked = 0;
        for (const c of candidates) {
          if (picked >= slotsOpen) break;
          const curSecCount = sectorCounts.get(c.sector) ?? 0;
          if (curSecCount >= sectorCap) continue;

          const nextBar = todayMap.get(c.bar.symbol);
          if (!nextBar || nextBar.open <= 0) continue;
          // Avoid entering on >8.5% gap-up near upper circuit
          if (nextBar.open >= c.bar.close * 1.085) continue;

          const entryPx = nextBar.open;
          const atr = c.bar.atr14 && c.bar.atr14 > 0 ? c.bar.atr14 : entryPx * 0.025;
          const slotBudget = Math.min(cash * 0.96, (equityNow * regimeEquityCap) / effectiveSlots);
          const fullShares = Math.floor(slotBudget / (entryPx * (1 + BUY_FEE)) / 10) * 10;
          if (fullShares < 10) continue;

          const pilotShares = usePyramid
            ? Math.max(10, Math.floor((fullShares * 0.4) / 10) * 10)
            : fullShares;
          const t2Shares = usePyramid
            ? Math.max(0, Math.floor((fullShares * 0.35) / 10) * 10)
            : 0;
          const t3Shares = usePyramid ? Math.max(0, fullShares - pilotShares - t2Shares) : 0;

          const cost = pilotShares * entryPx * (1 + BUY_FEE);
          if (cost > cash || cost <= 0) continue;

          const stopDist = Math.max(atr * 1.5, entryPx * 0.032);
          const pilotStop = Math.max(entryPx * 0.85, entryPx - stopDist);
          const t2Trigger = entryPx + Math.max(atr * 0.85, entryPx * 0.025);
          const t3Trigger = t2Trigger + Math.max(atr * 0.9, entryPx * 0.03);
          const targetPrice = usePyramid
            ? Math.max(entryPx + stopDist * 3.5, t3Trigger * 1.1)
            : entryPx + stopDist * 2.2;

          cash -= cost;
          openTrades.push({
            symbol: c.bar.symbol,
            sector: c.sector,
            entryDateIdx: i,
            shares: pilotShares,
            avgEntryPrice: entryPx,
            totalBuyCostNpr: cost,
            stopLoss: pilotStop,
            targetPrice,
            trancheStage: 1,
            pilotEntryPrice: entryPx,
            t2Trigger,
            t3Trigger,
            t2Shares,
            t3Shares,
            confirmStop: entryPx * 0.996,
            pressStop: entryPx * 1.022,
          });
          sectorCounts.set(c.sector, curSecCount + 1);
          picked += 1;
        }
      }
    }

    const mtm = openTrades.reduce((sum, t) => {
      const b = todayMap.get(t.symbol);
      return sum + t.shares * (b?.close ?? t.avgEntryPrice);
    }, 0);
    dailyEquity.push(Math.round(cash + mtm));
  }

  // Mark remaining open trades at final session close for complete summary
  const finalMap = dayMaps[dates.length - 1];
  for (const t of openTrades) {
    const b = finalMap.get(t.symbol);
    const exitPx = b?.close ?? t.avgEntryPrice;
    const grossProceeds = t.shares * exitPx * (1 - SELL_FEE);
    const grossGain = grossProceeds - t.totalBuyCostNpr;
    const cgt = grossGain > 0 ? grossGain * CGT_RATE : 0;
    const netProceeds = grossProceeds - cgt;
    const netPnl = netProceeds - t.totalBuyCostNpr;
    cash += netProceeds;
    closedTrades.push({
      netReturnPct: (netPnl / Math.max(1, t.totalBuyCostNpr)) * 100,
      netPnlNpr: netPnl,
      holdDays: Math.max(1, dates.length - 1 - t.entryDateIdx),
      wasPyramided: t.trancheStage >= 2,
    });
  }

  const endingEquity = dailyEquity[dailyEquity.length - 1] ?? capitalNpr;
  const totalReturnPct = round2(((endingEquity - capitalNpr) / capitalNpr) * 100);
  const wins = closedTrades.filter((t) => t.netPnlNpr > 0);
  const losses = closedTrades.filter((t) => t.netPnlNpr <= 0);
  const grossWins = wins.reduce((s, t) => s + t.netPnlNpr, 0);
  const grossLosses = Math.abs(losses.reduce((s, t) => s + t.netPnlNpr, 0));

  let peak = capitalNpr;
  let maxDd = 0;
  for (const eq of dailyEquity) {
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  const avgHoldDays =
    closedTrades.length > 0
      ? round1(closedTrades.reduce((s, t) => s + t.holdDays, 0) / closedTrades.length)
      : 0;
  const expectancyPct =
    closedTrades.length > 0
      ? round2(closedTrades.reduce((s, t) => s + t.netReturnPct, 0) / closedTrades.length)
      : 0;

  return {
    metrics: {
      label,
      totalReturnPct,
      endingEquityNpr: Math.round(endingEquity),
      tradesCount: closedTrades.length,
      winRatePct: closedTrades.length > 0 ? round1((wins.length / closedTrades.length) * 100) : 0,
      profitFactor: grossLosses > 0 ? round2(grossWins / grossLosses) : grossWins > 0 ? 9.9 : null,
      expectancyPct,
      maxDrawdownPct: round2(maxDd),
      avgHoldDays,
      pyramidedWinnersCount: closedTrades.filter((t) => t.wasPyramided).length,
    },
    dailyEquity,
  };
}

export function runConcentrationWalkForward(params: {
  marketStore: MarketStore;
  equitySet: Set<string>;
  capitalNpr: number;
  concentrationSlots: number;
  maxSessions?: number;
}): ConcentrationWalkForwardSummary | null {
  const { marketStore, equitySet, capitalNpr, concentrationSlots, maxSessions = 110 } = params;
  const allDates = marketStore.getDates();
  if (allDates.length < 15) return null;

  const evalDates = allDates.slice(-maxSessions);
  const startDate = evalDates[0];
  const endDate = evalDates[evalDates.length - 1];
  const rows: BacktestBar[] = marketStore.repo.getBacktestBarWindow(startDate, endDate);

  const dayIndexMap = new Map<string, number>();
  evalDates.forEach((d, idx) => dayIndexMap.set(d, idx));
  const dayMaps: Array<Map<string, BacktestBar>> = evalDates.map(() => new Map());

  for (const r of rows) {
    const sym = r.symbol.toUpperCase();
    if (equitySet.size > 0 && !equitySet.has(sym)) continue;
    const idx = dayIndexMap.get(r.trading_date);
    if (idx === undefined) continue;
    dayMaps[idx].set(sym, { ...r, symbol: sym });
  }

  const rebalanceStepDays = 5;
  const sectorCap = concentrationSlots <= 5 ? 2 : 3;

  const concentrated = simulateStrategy({
    label: `Concentrated Core-${concentrationSlots} + 3-Tranche Pyramid`,
    dates: evalDates,
    dayMaps,
    capitalNpr,
    slots: concentrationSlots,
    usePyramid: true,
    sectorCap,
    rebalanceStepDays,
  });

  const baseline = simulateStrategy({
    label: 'Equal-Weight 15-Stock Baseline',
    dates: evalDates,
    dayMaps,
    capitalNpr,
    slots: 15,
    usePyramid: false,
    sectorCap: 4,
    rebalanceStepDays,
  });

  const step = Math.max(1, Math.floor(evalDates.length / 24));
  const equityCurve: ConcentrationWalkForwardSummary['equityCurve'] = [];
  for (let idx = 0; idx < evalDates.length; idx += step) {
    equityCurve.push({
      date: evalDates[idx],
      concentratedEquity: concentrated.dailyEquity[idx] ?? capitalNpr,
      baselineEquity: baseline.dailyEquity[idx] ?? capitalNpr,
    });
  }
  const lastIdx = evalDates.length - 1;
  if (equityCurve[equityCurve.length - 1]?.date !== evalDates[lastIdx]) {
    equityCurve.push({
      date: evalDates[lastIdx],
      concentratedEquity: concentrated.dailyEquity[lastIdx] ?? capitalNpr,
      baselineEquity: baseline.dailyEquity[lastIdx] ?? capitalNpr,
    });
  }

  return {
    sessionsEvaluated: evalDates.length,
    dateRange: `${startDate} -> ${endDate}`,
    rebalanceStepDays,
    concentratedPyramid: concentrated.metrics,
    equalWeightBaseline: baseline.metrics,
    alphaSpreadPct: round2(
      concentrated.metrics.totalReturnPct - baseline.metrics.totalReturnPct
    ),
    equityCurve,
  };
}
