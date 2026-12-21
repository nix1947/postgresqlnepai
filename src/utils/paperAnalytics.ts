import type {
  PaperTradeClosedEntry,
  PaperTradePosition,
  PaperTradingState,
} from '../types/liveMarket.ts';
import { calcNepseBuyCost, calcNepseSellProceeds } from './nepseFees.ts';

export interface RiskSizeResult {
  shares: number;
  grossValueNpr: number;
  buyFeesNpr: number;
  totalDebitNpr: number;
  riskPerShareNpr: number;
  maxLossNpr: number;
  riskPctOfEquity: number;
  cappedByCash: boolean;
}

export function computeRiskPositionSize(params: {
  equityNpr: number;
  riskPct: number;
  entryPrice: number;
  stopLoss: number;
  cashAvailableNpr: number;
  roundLot10?: boolean;
}): RiskSizeResult {
  const { equityNpr, riskPct, entryPrice, stopLoss, cashAvailableNpr, roundLot10 = true } = params;
  if (!(equityNpr > 0) || !(entryPrice > 0) || !(stopLoss > 0) || stopLoss >= entryPrice || !(riskPct > 0)) {
    return {
      shares: 0,
      grossValueNpr: 0,
      buyFeesNpr: 0,
      totalDebitNpr: 0,
      riskPerShareNpr: 0,
      maxLossNpr: 0,
      riskPctOfEquity: 0,
      cappedByCash: false,
    };
  }

  const riskBudgetNpr = equityNpr * (riskPct / 100);
  const riskPerShare = entryPrice - stopLoss;
  let shares = Math.floor(riskBudgetNpr / riskPerShare);
  if (roundLot10) shares = Math.floor(shares / 10) * 10;

  let cappedByCash = false;
  if (shares > 0 && cashAvailableNpr > 0) {
    const costCheck = calcNepseBuyCost(shares, entryPrice);
    if (costCheck.total > cashAvailableNpr) {
      cappedByCash = true;
      // Reserve ~0.5% for brokerage + SEBON + Rs 25 DP
      const safeCash = Math.max(0, cashAvailableNpr - 30);
      let affordable = Math.floor(safeCash / (entryPrice * 1.005));
      if (roundLot10) affordable = Math.floor(affordable / 10) * 10;
      while (affordable > 0 && calcNepseBuyCost(affordable, entryPrice).total > cashAvailableNpr) {
        affordable -= roundLot10 ? 10 : 1;
      }
      shares = Math.max(0, affordable);
    }
  } else if (cashAvailableNpr <= 0) {
    shares = 0;
    cappedByCash = true;
  }

  if (shares <= 0) {
    return {
      shares: 0,
      grossValueNpr: 0,
      buyFeesNpr: 0,
      totalDebitNpr: 0,
      riskPerShareNpr: Number(riskPerShare.toFixed(2)),
      maxLossNpr: 0,
      riskPctOfEquity: 0,
      cappedByCash,
    };
  }

  const buy = calcNepseBuyCost(shares, entryPrice);
  const stopExit = calcNepseSellProceeds(shares, stopLoss, buy.total, 0, 0.075);
  const maxLossNpr = Math.max(0, buy.total - stopExit.netReceivable);

  return {
    shares,
    grossValueNpr: Math.round(buy.gross),
    buyFeesNpr: Math.round(buy.fee),
    totalDebitNpr: Math.round(buy.total),
    riskPerShareNpr: Number(riskPerShare.toFixed(2)),
    maxLossNpr: Math.round(maxLossNpr),
    riskPctOfEquity: equityNpr > 0 ? Number(((maxLossNpr / equityNpr) * 100).toFixed(2)) : 0,
    cappedByCash,
  };
}

export function computeSlTpProgressPct(
  ltp: number,
  stopLoss: number,
  target1: number | null | undefined
): number {
  if (!target1 || !(target1 > stopLoss)) {
    return ltp >= stopLoss ? 50 : 0;
  }
  const pct = ((ltp - stopLoss) / (target1 - stopLoss)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export interface PaperProStats {
  avgWinNpr: number | null;
  avgLossNpr: number | null;
  payoffRatio: number | null;
  expectancyNpr: number | null;
  avgRMultiple: number | null;
  largestWin: { symbol: string; netPnlNpr: number } | null;
  largestLoss: { symbol: string; netPnlNpr: number } | null;
  currentStreak: { type: 'W' | 'L' | 'NONE'; count: number };
  maxWinStreak: number;
  maxLossStreak: number;
  totalFeesAndCgtNpr: number;
  avgHoldingDays: number | null;
  openRiskAtStopNpr: number;
  openRiskPctOfEquity: number;
  capitalUtilizationPct: number;
  equityPoints: Array<{
    timestamp: string;
    equityNpr: number;
    drawdownPct: number;
    returnPct: number;
  }>;
}

export function computePaperProStats(state: PaperTradingState | null): PaperProStats {
  if (!state) {
    return {
      avgWinNpr: null,
      avgLossNpr: null,
      payoffRatio: null,
      expectancyNpr: null,
      avgRMultiple: null,
      largestWin: null,
      largestLoss: null,
      currentStreak: { type: 'NONE', count: 0 },
      maxWinStreak: 0,
      maxLossStreak: 0,
      totalFeesAndCgtNpr: 0,
      avgHoldingDays: null,
      openRiskAtStopNpr: 0,
      openRiskPctOfEquity: 0,
      capitalUtilizationPct: 0,
      equityPoints: [],
    };
  }

  const closedChrono = [...state.closedTrades].sort(
    (a, b) => Date.parse(a.closedAt) - Date.parse(b.closedAt)
  );

  const wins = closedChrono.filter((t) => t.netPnlNpr > 0);
  const losses = closedChrono.filter((t) => t.netPnlNpr < 0);

  const avgWinNpr =
    wins.length > 0 ? Math.round(wins.reduce((a, t) => a + t.netPnlNpr, 0) / wins.length) : null;
  const avgLossNpr =
    losses.length > 0
      ? Math.round(losses.reduce((a, t) => a + t.netPnlNpr, 0) / losses.length)
      : null;

  const payoffRatio =
    avgWinNpr !== null && avgLossNpr !== null && avgLossNpr < 0
      ? Number((avgWinNpr / Math.abs(avgLossNpr)).toFixed(2))
      : null;

  const expectancyNpr =
    closedChrono.length > 0
      ? Math.round(closedChrono.reduce((a, t) => a + t.netPnlNpr, 0) / closedChrono.length)
      : null;

  const rList = closedChrono
    .map((t) => t.rMultiple)
    .filter((r): r is number => typeof r === 'number' && Number.isFinite(r));
  const avgRMultiple =
    rList.length > 0 ? Number((rList.reduce((a, r) => a + r, 0) / rList.length).toFixed(2)) : null;

  let largestWin: PaperProStats['largestWin'] = null;
  let largestLoss: PaperProStats['largestLoss'] = null;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let runType: 'W' | 'L' | 'NONE' = 'NONE';
  let runCount = 0;
  let totalFees = 0;
  let totalHoldMs = 0;
  let holdSamples = 0;

  for (const t of closedChrono) {
    totalFees += (t.buyFeesNpr || 0) + (t.sellFeesNpr || 0) + (t.cgtNpr || 0);
    if (!largestWin || t.netPnlNpr > largestWin.netPnlNpr) {
      if (t.netPnlNpr > 0) largestWin = { symbol: t.symbol, netPnlNpr: Math.round(t.netPnlNpr) };
    }
    if (!largestLoss || t.netPnlNpr < largestLoss.netPnlNpr) {
      if (t.netPnlNpr < 0) largestLoss = { symbol: t.symbol, netPnlNpr: Math.round(t.netPnlNpr) };
    }

    if (t.netPnlNpr > 0) {
      if (runType === 'W') runCount++;
      else {
        runType = 'W';
        runCount = 1;
      }
      if (runCount > maxWinStreak) maxWinStreak = runCount;
    } else if (t.netPnlNpr < 0) {
      if (runType === 'L') runCount++;
      else {
        runType = 'L';
        runCount = 1;
      }
      if (runCount > maxLossStreak) maxLossStreak = runCount;
    }

    const openMs = Date.parse(t.openedAt);
    const closeMs = Date.parse(t.closedAt);
    if (Number.isFinite(openMs) && Number.isFinite(closeMs) && closeMs >= openMs) {
      totalHoldMs += closeMs - openMs;
      holdSamples++;
    }
  }

  for (const p of state.openPositions) {
    totalFees += p.buyFeesNpr || 0;
  }

  const totalEquity = state.metrics.totalEquityNpr || state.startingCapitalNpr || 1;
  let openRiskAtStopNpr = 0;
  let openInvested = 0;
  for (const p of state.openPositions) {
    openInvested += (p.liveLtp ?? p.entryPrice) * p.shares;
    const perShareRisk = Math.max(0, p.entryPrice - p.stopLoss);
    openRiskAtStopNpr += perShareRisk * p.shares;
  }

  const baseCap = state.startingCapitalNpr || 1;
  let peak = baseCap;
  const rawHistory =
    state.equityHistory.length > 0
      ? state.equityHistory
      : [{ timestamp: new Date().toISOString(), equityNpr: totalEquity }];

  const equityPoints = rawHistory.map((pt) => {
    if (pt.equityNpr > peak) peak = pt.equityNpr;
    const dd = peak > 0 ? ((pt.equityNpr - peak) / peak) * 100 : 0;
    const ret = ((pt.equityNpr - baseCap) / baseCap) * 100;
    return {
      timestamp: pt.timestamp,
      equityNpr: Math.round(pt.equityNpr),
      drawdownPct: Number(dd.toFixed(2)),
      returnPct: Number(ret.toFixed(2)),
    };
  });

  return {
    avgWinNpr,
    avgLossNpr,
    payoffRatio,
    expectancyNpr,
    avgRMultiple,
    largestWin,
    largestLoss,
    currentStreak: { type: runType, count: runCount },
    maxWinStreak,
    maxLossStreak,
    totalFeesAndCgtNpr: Math.round(totalFees),
    avgHoldingDays: holdSamples > 0 ? Number((totalHoldMs / holdSamples / 86_400_000).toFixed(1)) : null,
    openRiskAtStopNpr: Math.round(openRiskAtStopNpr),
    openRiskPctOfEquity: Number(((openRiskAtStopNpr / totalEquity) * 100).toFixed(2)),
    capitalUtilizationPct: Number(Math.min(100, (openInvested / totalEquity) * 100).toFixed(1)),
    equityPoints,
  };
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildPaperJournalCsv(
  closedTrades: PaperTradeClosedEntry[],
  openPositions: PaperTradePosition[]
): string {
  const header = [
    'Status',
    'Symbol',
    'Method',
    'Shares',
    'EntryPrice',
    'ExitOrLTP',
    'StopLoss',
    'Target1',
    'FeesAndCGT',
    'NetPnL_NPR',
    'NetPnL_%',
    'R_Multiple',
    'Reason',
    'OpenedAt',
    'ClosedAt',
    'Notes',
  ];
  const lines = [header.join(',')];

  for (const p of openPositions) {
    lines.push(
      [
        'OPEN',
        p.symbol,
        p.methodLabel ?? p.methodId ?? 'manual',
        p.shares,
        p.entryPrice,
        p.liveLtp ?? p.entryPrice,
        p.stopLoss,
        p.targets[0] ?? '',
        Math.round(p.buyFeesNpr || 0),
        Math.round(p.unrealizedNetPnlNpr ?? 0),
        p.unrealizedNetPnlPct !== undefined ? p.unrealizedNetPnlPct.toFixed(2) : '',
        p.rMultiple !== undefined && p.rMultiple !== null ? p.rMultiple.toFixed(2) : '',
        p.liveAlertFlag ?? 'Active',
        p.openedAt.slice(0, 10),
        '',
        p.notes ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }

  for (const t of closedTrades) {
    lines.push(
      [
        'CLOSED',
        t.symbol,
        t.methodLabel ?? t.methodId ?? 'manual',
        t.shares,
        t.entryPrice,
        t.exitPrice,
        '',
        '',
        Math.round((t.buyFeesNpr || 0) + (t.sellFeesNpr || 0) + (t.cgtNpr || 0)),
        Math.round(t.netPnlNpr),
        t.netPnlPct.toFixed(2),
        t.rMultiple !== undefined && t.rMultiple !== null ? t.rMultiple.toFixed(2) : '',
        t.exitReason,
        t.openedAt.slice(0, 10),
        t.closedAt.slice(0, 10),
        t.lessonNotes || t.notes || '',
      ]
        .map(csvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}
