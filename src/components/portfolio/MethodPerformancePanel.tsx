import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { PaperTradingState, RiskManagementConfig } from '../../types/liveMarket';
import { TRADE_DESK_METHOD_LABELS, type TradeDeskMethodId } from '../../types/tradeDesk';
import { calcNepseBuyCost, calcNepseSellProceeds } from '../../utils/nepseFees';
import {
  buildPaperJournalCsv,
  computePaperProStats,
  computeRiskPositionSize,
  computeSlTpProgressPct,
} from '../../utils/paperAnalytics';

interface MethodPerformancePanelProps {
  paperState: PaperTradingState | null;
  loading: boolean;
  availableSymbols: Array<{ symbol: string; companyName: string; ltp?: number | null }>;
  watchlistSymbols?: string[];
  onRefreshState: () => Promise<void>;
  onEvaluateSlTp: () => Promise<void>;
  onManualBuy: (payload: {
    symbol: string;
    shares: number;
    entryPrice: number;
    stopLoss: number;
    targets: number[];
    methodId: TradeDeskMethodId;
    notes?: string;
  }) => Promise<void>;
  onClosePosition: (id: string, exitPrice?: number, lessonNotes?: string) => Promise<void>;
  onUpdateStopLoss?: (id: string, stopLoss: number, symbol: string) => Promise<void>;
  onUpdateConfig: (patch: Partial<RiskManagementConfig> & { resetAccount?: boolean }) => Promise<void>;
  onInspectSymbol: (symbol: string) => void;
}

function fmtNpr(val: number | null | undefined, decimals = 0): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return val < 0 ? `-Rs ${abs}` : `Rs ${abs}`;
}

function fmtPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const MethodPerformancePanel: React.FC<MethodPerformancePanelProps> = ({
  paperState,
  loading,
  availableSymbols,
  watchlistSymbols = [],
  onRefreshState,
  onEvaluateSlTp,
  onManualBuy,
  onClosePosition,
  onUpdateStopLoss,
  onUpdateConfig,
  onInspectSymbol,
}) => {
  const [selectedMethodFilter, setSelectedMethodFilter] = useState<'all' | TradeDeskMethodId>('all');
  const [showQuickOrder, setShowQuickOrder] = useState<boolean>(true);
  const [showSettings, setShowSettings] = useState<boolean>(false);

  // Quick Pro Order Ticket state
  const [qSymbol, setQSymbol] = useState<string>('');
  const [qShares, setQShares] = useState<string>('50');
  const [qEntry, setQEntry] = useState<string>('');
  const [qStop, setQStop] = useState<string>('');
  const [qTarget, setQTarget] = useState<string>('');
  const [qRiskPct, setQRiskPct] = useState<number>(1);
  const [qRoundLot10, setQRoundLot10] = useState<boolean>(true);
  const [qMethodId, setQMethodId] = useState<TradeDeskMethodId>('manual');
  const [qNotes, setQNotes] = useState<string>('');
  const [submittingOrder, setSubmittingOrder] = useState<boolean>(false);

  // Closed journal filters
  const [closedFilter, setClosedFilter] = useState<'all' | 'wins' | 'losses'>('all');
  const [closedSearch, setClosedSearch] = useState<string>('');
  const [closedSort, setClosedSort] = useState<'date' | 'pnl' | 'r'>('date');

  // Inline close modal/row state
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingExitPrice, setClosingExitPrice] = useState<string>('');
  const [closingLesson, setClosingLesson] = useState<string>('');

  // Settings edit state
  const [capitalInput, setCapitalInput] = useState<string>(
    String(paperState?.startingCapitalNpr ?? 1_000_000)
  );
  const [cgtRateInput, setCgtRateInput] = useState<5 | 7.5>(
    paperState?.riskConfig.cgtRatePct ?? 7.5
  );
  const [autoSlTpInput, setAutoSlTpInput] = useState<boolean>(
    paperState?.riskConfig.autoCloseOnSlTp ?? false
  );

  const methodRows = paperState?.metrics.methodPerformance ?? [];
  const bestMethodId = paperState?.metrics.bestWorkingMethodId ?? null;
  const bestMethodRow = methodRows.find((m) => m.methodId === bestMethodId) ?? null;
  const metrics = paperState?.metrics;
  const proStats = useMemo(() => computePaperProStats(paperState), [paperState]);

  const filteredOpen = useMemo(() => {
    const list = paperState?.openPositions ?? [];
    if (selectedMethodFilter === 'all') return list;
    return list.filter((p) => (p.methodId ?? 'manual') === selectedMethodFilter);
  }, [paperState, selectedMethodFilter]);

  const filteredClosed = useMemo(() => {
    let list = [...(paperState?.closedTrades ?? [])];
    if (selectedMethodFilter !== 'all') {
      list = list.filter((t) => (t.methodId ?? 'manual') === selectedMethodFilter);
    }
    if (closedFilter === 'wins') list = list.filter((t) => t.netPnlNpr > 0);
    if (closedFilter === 'losses') list = list.filter((t) => t.netPnlNpr < 0);
    const q = closedSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.symbol.toLowerCase().includes(q) ||
          (t.lessonNotes ?? '').toLowerCase().includes(q) ||
          (t.exitReason ?? '').toLowerCase().includes(q)
      );
    }
    if (closedSort === 'pnl') {
      list.sort((a, b) => b.netPnlNpr - a.netPnlNpr);
    } else if (closedSort === 'r') {
      list.sort((a, b) => (b.rMultiple ?? -999) - (a.rMultiple ?? -999));
    } else {
      list.sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));
    }
    return list;
  }, [paperState, selectedMethodFilter, closedFilter, closedSearch, closedSort]);

  const maxAbsMethodPnl = useMemo(() => {
    const vals = methodRows.map((r) => Math.abs(r.netTotalPnlNpr));
    return Math.max(1000, ...vals);
  }, [methodRows]);

  const handleSymbolPick = (symRaw: string) => {
    const clean = symRaw.trim().toUpperCase();
    setQSymbol(clean);
    const match = availableSymbols.find((s) => s.symbol === clean);
    if (match?.ltp && match.ltp > 0) {
      const entry = match.ltp;
      const sl = Number((entry * 0.94).toFixed(1));
      const tp = Number((entry * 1.12).toFixed(1));
      setQEntry(String(entry));
      setQStop(String(sl));
      setQTarget(String(tp));
      if (paperState) {
        const auto = computeRiskPositionSize({
          equityNpr: paperState.metrics.totalEquityNpr,
          riskPct: qRiskPct,
          entryPrice: entry,
          stopLoss: sl,
          cashAvailableNpr: paperState.cashBalanceNpr,
          roundLot10: qRoundLot10,
        });
        if (auto.shares > 0) setQShares(String(auto.shares));
      }
    }
  };

  const applySlPct = (pct: number) => {
    const entry = Number(qEntry);
    if (!(entry > 0)) return;
    const sl = Number((entry * (1 - pct / 100)).toFixed(1));
    setQStop(String(sl));
    if (paperState) {
      const auto = computeRiskPositionSize({
        equityNpr: paperState.metrics.totalEquityNpr,
        riskPct: qRiskPct,
        entryPrice: entry,
        stopLoss: sl,
        cashAvailableNpr: paperState.cashBalanceNpr,
        roundLot10: qRoundLot10,
      });
      if (auto.shares > 0) setQShares(String(auto.shares));
    }
  };

  const applyTargetR = (rMult: number) => {
    const entry = Number(qEntry);
    const sl = Number(qStop);
    if (!(entry > 0) || !(sl > 0) || sl >= entry) return;
    const risk = entry - sl;
    setQTarget(String((entry + risk * rMult).toFixed(1)));
  };

  const applyAutoSize = (riskPct: number, lot10 = qRoundLot10) => {
    setQRiskPct(riskPct);
    const entry = Number(qEntry);
    const sl = Number(qStop);
    if (!paperState || !(entry > 0) || !(sl > 0) || sl >= entry) return;
    const auto = computeRiskPositionSize({
      equityNpr: paperState.metrics.totalEquityNpr,
      riskPct,
      entryPrice: entry,
      stopLoss: sl,
      cashAvailableNpr: paperState.cashBalanceNpr,
      roundLot10: lot10,
    });
    if (auto.shares > 0) setQShares(String(auto.shares));
  };

  // Live NEPSE Order Preview
  const orderPreview = useMemo(() => {
    const shares = Number(qShares);
    const entry = Number(qEntry);
    const sl = Number(qStop);
    const tp = Number(qTarget);
    if (!(shares > 0) || !(entry > 0)) return null;

    const cgtDec = (paperState?.riskConfig.cgtRatePct ?? 7.5) / 100;
    const buy = calcNepseBuyCost(shares, entry);
    const stopExit = sl > 0 ? calcNepseSellProceeds(shares, sl, buy.total, 0, cgtDec) : null;
    const targetExit = tp > 0 ? calcNepseSellProceeds(shares, tp, buy.total, 0, cgtDec) : null;
    const riskAtStop = stopExit ? buy.total - stopExit.netReceivable : null;
    const rewardAtTarget = targetExit ? targetExit.netReceivable - buy.total : null;
    const rrRatio =
      riskAtStop !== null && riskAtStop > 0 && rewardAtTarget !== null && rewardAtTarget > 0
        ? rewardAtTarget / riskAtStop
        : null;
    const cashAfter = paperState ? paperState.cashBalanceNpr - buy.total : null;
    const equity = paperState?.metrics.totalEquityNpr ?? 1_000_000;
    const riskPctEq = riskAtStop !== null && equity > 0 ? (riskAtStop / equity) * 100 : null;
    const insufficientCash = cashAfter !== null && cashAfter < 0;

    return {
      gross: buy.gross,
      fees: buy.fee,
      totalDebit: buy.total,
      riskAtStop,
      rewardAtTarget,
      rrRatio,
      cashAfter,
      riskPctEq,
      insufficientCash,
    };
  }, [qShares, qEntry, qStop, qTarget, paperState]);

  const handleQuickOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sym = qSymbol.trim().toUpperCase();
    const shares = Number(qShares);
    const entry = Number(qEntry);
    const sl = Number(qStop);
    const tp = Number(qTarget);
    if (!sym || !(shares > 0) || !(entry > 0)) return;
    if (orderPreview?.insufficientCash) return;
    setSubmittingOrder(true);
    try {
      await onManualBuy({
        symbol: sym,
        shares,
        entryPrice: entry,
        stopLoss: sl > 0 ? sl : Number((entry * 0.94).toFixed(1)),
        targets: tp > 0 ? [tp] : [Number((entry * 1.1).toFixed(1))],
        methodId: qMethodId,
        notes: qNotes,
      });
      setQSymbol('');
      setQEntry('');
      setQStop('');
      setQTarget('');
      setQNotes('');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const renderEquityCurve = () => {
    const pts = proStats.equityPoints;
    const base = paperState?.startingCapitalNpr ?? 1_000_000;
    if (pts.length === 0) return null;

    const vals = [base, ...pts.map((p) => p.equityNpr)];
    const minV = Math.min(...vals) * 0.992;
    const maxV = Math.max(...vals) * 1.008;
    const span = Math.max(1000, maxV - minV);
    const w = 640;
    const h = 112;
    const xAt = (i: number) => (pts.length === 1 ? w / 2 : 16 + (i / (pts.length - 1)) * (w - 32));
    const yAt = (v: number) => h - 18 - ((v - minV) / span) * (h - 30);
    const linePath = pts.map((p, i) => `${xAt(i)},${yAt(p.equityNpr)}`).join(' ');
    const latestEq = pts[pts.length - 1].equityNpr;
    const isUp = latestEq >= base;
    const strokeColor = isUp ? '#10b981' : '#f43f5e';
    const baseY = yAt(base);

    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Paper Equity Curve vs Starting Capital ({fmtNpr(base)})
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
            <span className={isUp ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
              {fmtNpr(latestEq)} ({fmtPct(((latestEq - base) / base) * 100)})
            </span>
            <span className="text-slate-500">
              Max DD {metrics ? metrics.maxDrawdownPct.toFixed(1) : '0.0'}%
            </span>
          </div>
        </div>
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full h-28 rounded bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800"
        >
          <line
            x1="12"
            x2={w - 12}
            y1={baseY}
            y2={baseY}
            stroke="#94a3b8"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          {pts.length > 1 && (
            <polyline fill="none" stroke={strokeColor} strokeWidth="2.2" points={linePath} />
          )}
          {pts.map((p, i) => (
            <circle key={`${p.timestamp}-${i}`} cx={xAt(i)} cy={yAt(p.equityNpr)} r="3" fill={strokeColor}>
              <title>
                {p.timestamp.slice(0, 10)}: {fmtNpr(p.equityNpr)} ({fmtPct(p.returnPct)}, DD {p.drawdownPct.toFixed(2)}%)
              </title>
            </circle>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Paper Command Header */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Paper Trading Desk &amp; Performance Tracker
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-sizes NEPSE 10-kitta lots by your risk %, previews real brokerage/SEBON/DP/CGT fees before you buy, and ranks which strategies actually make money.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void onRefreshState()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Live MTM</span>
            </button>
            <button
              type="button"
              onClick={() => void onEvaluateSlTp()}
              disabled={loading || (paperState?.openPositions.length ?? 0) === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              title="Check all open positions against live LTP stop-loss and target levels"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Auto-Check SL/TP</span>
            </button>
            <button
              type="button"
              onClick={() => setShowQuickOrder((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showQuickOrder ? 'Hide Ticket' : 'Quick Order Ticket'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!paperState) return;
                const csv = buildPaperJournalCsv(paperState.closedTrades, paperState.openPositions);
                triggerCsvDownload('nepse-paper-journal.csv', csv);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              title="Export open and closed paper trades as CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (paperState) {
                  setCapitalInput(String(paperState.startingCapitalNpr));
                  setCgtRateInput(paperState.riskConfig.cgtRatePct);
                  setAutoSlTpInput(paperState.riskConfig.autoCloseOnSlTp);
                }
                setShowSettings((v) => !v);
              }}
              className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Account Setup
            </button>
          </div>
        </div>

        {/* Account Setup Drawer */}
        {showSettings && paperState && (
          <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-end justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Starting Capital (NPR)</span>
                <input
                  type="number"
                  min={10000}
                  step={50000}
                  value={capitalInput}
                  onChange={(e) => setCapitalInput(e.target.value)}
                  className="w-36 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">CGT Rate</span>
                <select
                  value={cgtRateInput}
                  onChange={(e) => setCgtRateInput(Number(e.target.value) as 5 | 7.5)}
                  className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value={7.5}>7.5% Short-Term</option>
                  <option value={5}>5.0% Long-Term</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 pb-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSlTpInput}
                  onChange={(e) => setAutoSlTpInput(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Auto-close on live SL/T1 trigger</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void onUpdateConfig({
                    accountCapitalNpr: Number(capitalInput) || 1_000_000,
                    cgtRatePct: cgtRateInput,
                    autoCloseOnSlTp: autoSlTpInput,
                  });
                  setShowSettings(false);
                }}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-medium"
              >
                Save Config
              </button>
              <button
                type="button"
                onClick={() => {
                  void onUpdateConfig({
                    accountCapitalNpr: Number(capitalInput) || 1_000_000,
                    cgtRatePct: cgtRateInput,
                    autoCloseOnSlTp: autoSlTpInput,
                    resetAccount: true,
                  });
                  setShowSettings(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-rose-300 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Paper Ledger</span>
              </button>
            </div>
          </div>
        )}

        {/* Pro Quick Paper Order Ticket (with Risk-% Sizer + Live NEPSE Fee Preview) */}
        {showQuickOrder && (
          <form
            onSubmit={(e) => void handleQuickOrderSubmit(e)}
            className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Smart Paper Order Ticket (Risk-Sized + Fee Preview)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Risk %:</span>
                {[0.5, 1, 1.5, 2].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyAutoSize(pct)}
                    className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                      qRiskPct === pct
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
                <label className="inline-flex items-center gap-1 ml-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qRoundLot10}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setQRoundLot10(next);
                      applyAutoSize(qRiskPct, next);
                    }}
                    className="rounded border-slate-300"
                  />
                  <span>10-kitta lot</span>
                </label>
              </div>
            </div>

            {watchlistSymbols.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">Quick Pick:</span>
                {watchlistSymbols.slice(0, 10).map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleSymbolPick(sym)}
                    className={`px-2 py-0.5 rounded border font-mono font-medium transition-colors ${
                      qSymbol === sym
                        ? 'border-blue-500 bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Symbol</span>
                <input
                  type="text"
                  value={qSymbol}
                  onChange={(e) => handleSymbolPick(e.target.value)}
                  list="paper-symbol-datalist"
                  placeholder="NABIL"
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-semibold uppercase"
                />
                <datalist id="paper-symbol-datalist">
                  {availableSymbols.map((s) => (
                    <option key={s.symbol} value={s.symbol}>
                      {s.companyName}
                    </option>
                  ))}
                </datalist>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Entry (Rs)</span>
                <input
                  type="number"
                  min={1}
                  step="0.1"
                  value={qEntry}
                  onChange={(e) => setQEntry(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Stop-Loss</span>
                  <span className="flex gap-1 text-[9px] font-mono">
                    <button type="button" onClick={() => applySlPct(4)} className="text-rose-600 hover:underline">-4%</button>
                    <button type="button" onClick={() => applySlPct(6)} className="text-rose-600 hover:underline">-6%</button>
                    <button type="button" onClick={() => applySlPct(8)} className="text-rose-600 hover:underline">-8%</button>
                  </span>
                </span>
                <input
                  type="number"
                  min={1}
                  step="0.1"
                  value={qStop}
                  onChange={(e) => setQStop(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Target 1</span>
                  <span className="flex gap-1 text-[9px] font-mono">
                    <button type="button" onClick={() => applyTargetR(1.5)} className="text-emerald-600 hover:underline">1.5R</button>
                    <button type="button" onClick={() => applyTargetR(2)} className="text-emerald-600 hover:underline">2R</button>
                    <button type="button" onClick={() => applyTargetR(3)} className="text-emerald-600 hover:underline">3R</button>
                  </span>
                </span>
                <input
                  type="number"
                  min={1}
                  step="0.1"
                  value={qTarget}
                  onChange={(e) => setQTarget(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Kitta</span>
                  <button
                    type="button"
                    onClick={() => applyAutoSize(qRiskPct)}
                    className="text-[9px] font-mono text-blue-600 hover:underline"
                  >
                    Auto
                  </button>
                </span>
                <input
                  type="number"
                  min={1}
                  value={qShares}
                  onChange={(e) => setQShares(e.target.value)}
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums font-semibold"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Method Tag</span>
                <select
                  value={qMethodId}
                  onChange={(e) => setQMethodId(e.target.value as TradeDeskMethodId)}
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                >
                  {(Object.keys(TRADE_DESK_METHOD_LABELS) as TradeDeskMethodId[]).map((id) => (
                    <option key={id} value={id}>
                      {TRADE_DESK_METHOD_LABELS[id]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Setup Thesis</span>
                <input
                  type="text"
                  value={qNotes}
                  onChange={(e) => setQNotes(e.target.value)}
                  placeholder="Why buy now?"
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={submittingOrder || !qSymbol.trim() || Boolean(orderPreview?.insufficientCash)}
                  className="w-full px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-semibold whitespace-nowrap"
                >
                  {submittingOrder ? 'Placing…' : 'Buy Paper'}
                </button>
              </div>
            </div>

            {orderPreview && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-blue-200/70 dark:border-blue-900/50 text-[11px] font-mono tabular-nums">
                <span className="text-slate-600 dark:text-slate-300">
                  Debit: <strong className="text-slate-900 dark:text-slate-100">{fmtNpr(orderPreview.totalDebit)}</strong>{' '}
                  <span className="text-slate-400">(incl. {fmtNpr(orderPreview.fees)} fees)</span>
                </span>
                {orderPreview.riskAtStop !== null && (
                  <span className="text-rose-600 dark:text-rose-400">
                    Max Risk: {fmtNpr(orderPreview.riskAtStop)}{' '}
                    {orderPreview.riskPctEq !== null ? `(${orderPreview.riskPctEq.toFixed(2)}%)` : ''}
                  </span>
                )}
                {orderPreview.rewardAtTarget !== null && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Target Profit: {fmtNpr(orderPreview.rewardAtTarget)}
                    {orderPreview.rrRatio !== null ? ` (${orderPreview.rrRatio.toFixed(2)}R)` : ''}
                  </span>
                )}
                {orderPreview.cashAfter !== null && (
                  <span className={orderPreview.insufficientCash ? 'text-rose-600 font-bold' : 'text-slate-500'}>
                    {orderPreview.insufficientCash
                      ? `Insufficient cash (short ${fmtNpr(Math.abs(orderPreview.cashAfter))})`
                      : `Cash Left: ${fmtNpr(orderPreview.cashAfter)}`}
                  </span>
                )}
              </div>
            )}
          </form>
        )}

        {/* 4 Primary Paper Portfolio KPIs */}
        {metrics && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
              <div className="text-slate-500">Paper Total Equity</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {fmtNpr(metrics.totalEquityNpr)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                Cash {fmtNpr(metrics.cashBalanceNpr)} · Return {fmtPct(metrics.totalReturnPct)}
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
              <div className="text-slate-500">Realized + Live MTM Net P&amp;L</div>
              <div
                className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                  metrics.realizedPnlNpr + metrics.unrealizedPnlNpr >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {fmtNpr(metrics.realizedPnlNpr + metrics.unrealizedPnlNpr)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                Realized {fmtNpr(metrics.realizedPnlNpr)} · Open {fmtNpr(metrics.unrealizedPnlNpr)}
              </div>
            </div>

            <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
              <div className="text-slate-500">Win Rate &amp; Profit Factor</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {metrics.totalClosedTrades > 0 ? `${metrics.winRatePct.toFixed(0)}%` : '—'}
                <span className="text-xs font-normal text-slate-500 ml-2">
                  PF{' '}
                  {metrics.profitFactor === null
                    ? '∞'
                    : metrics.profitFactor > 0
                      ? metrics.profitFactor.toFixed(2)
                      : '—'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                {metrics.totalClosedTrades} closed · Max DD {metrics.maxDrawdownPct.toFixed(1)}%
              </div>
            </div>

            <div className="p-3 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                <span>Top Working Method</span>
                <Activity className="w-3.5 h-3.5" />
              </div>
              <div className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {bestMethodRow ? bestMethodRow.methodLabel : 'Place 1+ paper trades to rank'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                {bestMethodRow
                  ? `${fmtNpr(bestMethodRow.netTotalPnlNpr)} net · ${
                      bestMethodRow.winRatePct !== null
                        ? `${bestMethodRow.winRatePct.toFixed(0)}% win`
                        : `${bestMethodRow.openCount} active`
                    }`
                  : 'Every buy auto-tags its strategy'}
              </div>
            </div>
          </div>
        )}

        {/* Pro Institutional Edge Metrics Strip */}
        {paperState && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[11px] pt-1">
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Payoff (Avg W/L)</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {proStats.payoffRatio !== null ? `${proStats.payoffRatio.toFixed(2)}x` : '—'}
              </div>
            </div>
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Expectancy / Trade</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {proStats.expectancyNpr !== null ? fmtNpr(proStats.expectancyNpr) : '—'}
              </div>
            </div>
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Streak (Now / Best)</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {proStats.currentStreak.type === 'NONE'
                  ? '—'
                  : `${proStats.currentStreak.count}${proStats.currentStreak.type}`}{' '}
                <span className="text-slate-400 font-normal">
                  / {proStats.maxWinStreak}W · {proStats.maxLossStreak}L
                </span>
              </div>
            </div>
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Open Risk at Stop</div>
              <div className="font-mono font-semibold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums">
                {fmtNpr(proStats.openRiskAtStopNpr)} ({proStats.openRiskPctOfEquity.toFixed(1)}%)
              </div>
            </div>
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Invested / Avg Hold</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {proStats.capitalUtilizationPct.toFixed(0)}%{' '}
                <span className="text-slate-400 font-normal">
                  · {proStats.avgHoldingDays !== null ? `${proStats.avgHoldingDays}d` : '—'}
                </span>
              </div>
            </div>
            <div className="px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="text-slate-500">Total Fees + CGT</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {fmtNpr(proStats.totalFeesAndCgtNpr)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Equity Curve */}
      {renderEquityCurve()}

      {/* Method-by-Method Performance Leaderboard */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Strategy &amp; Method Performance Leaderboard (Realized + Live MTM)
            </h4>
            <p className="text-[11px] text-slate-500">
              Click any method row to filter open positions and closed history below.
            </p>
          </div>
          {selectedMethodFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedMethodFilter('all')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Show All Methods
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-950/60">
                <th className="py-2.5 px-3 font-medium">Method</th>
                <th className="py-2.5 px-3 font-medium text-right">Trades (O / C)</th>
                <th className="py-2.5 px-3 font-medium text-right">Win Rate</th>
                <th className="py-2.5 px-3 font-medium text-right">Realized P&amp;L</th>
                <th className="py-2.5 px-3 font-medium text-right">Open MTM</th>
                <th className="py-2.5 px-3 font-medium text-right">Total Net P&amp;L</th>
                <th className="py-2.5 px-3 font-medium text-right">Avg R / PF</th>
                <th className="py-2.5 px-3 font-medium text-right">Expectancy</th>
                <th className="py-2.5 px-3 font-medium">Best / Worst Script</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {methodRows.map((row) => {
                const isBest = row.methodId === bestMethodId && row.netTotalPnlNpr > 0;
                const isSelected = selectedMethodFilter === row.methodId;
                const barWidth = Math.min(100, (Math.abs(row.netTotalPnlNpr) / maxAbsMethodPnl) * 100);
                return (
                  <tr
                    key={row.methodId}
                    onClick={() => setSelectedMethodFilter(isSelected ? 'all' : row.methodId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-sans">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.methodLabel}
                        </span>
                        {isBest && (
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                            TOP
                          </span>
                        )}
                      </div>
                      {row.totalTrades > 0 && (
                        <div className="mt-1 h-1 w-32 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${row.netTotalPnlNpr >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                            style={{ width: `${Math.max(4, barWidth)}%` }}
                          />
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.totalTrades}{' '}
                      <span className="text-[10px] text-slate-500">
                        ({row.openCount}O / {row.closedCount}C)
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.winRatePct !== null ? `${row.winRatePct.toFixed(0)}%` : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        row.realizedPnlNpr >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {row.closedCount > 0 ? fmtNpr(row.realizedPnlNpr) : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right ${
                        row.unrealizedPnlNpr >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {row.openCount > 0 ? fmtNpr(row.unrealizedPnlNpr) : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        row.totalTrades === 0
                          ? 'text-slate-400'
                          : row.netTotalPnlNpr >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {row.totalTrades > 0 ? fmtNpr(row.netTotalPnlNpr) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div>
                        {row.avgRMultiple !== null
                          ? `${row.avgRMultiple >= 0 ? '+' : ''}${row.avgRMultiple.toFixed(2)}R`
                          : '—'}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        PF {row.profitFactor !== null ? (row.profitFactor >= 90 ? '∞' : row.profitFactor.toFixed(2)) : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.expectancyNpr !== null ? fmtNpr(row.expectancyNpr) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      {row.bestSymbol ? (
                        <div>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {row.bestSymbol} ({fmtNpr(row.bestPnlNpr)})
                          </span>
                          {row.worstSymbol && row.worstSymbol !== row.bestSymbol && (
                            <div className="text-rose-600 dark:text-rose-400">
                              {row.worstSymbol} ({fmtNpr(row.worstPnlNpr)})
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Open Paper Positions with Visual SL/TP Gauge & Breakeven Ratchet */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Open Paper Positions ({filteredOpen.length})
          </h4>
          <span className="text-[11px] text-slate-500">
            Marked after NEPSE fees &amp; {paperState?.riskConfig.cgtRatePct ?? 7.5}% CGT
          </span>
        </div>
        {filteredOpen.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No open paper trades{selectedMethodFilter !== 'all' ? ' for this method' : ''}. Use the Smart Paper Order Ticket above to place your first risk-sized trade in seconds.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-950/60">
                  <th className="py-2.5 px-3 font-medium">Ticker &amp; Method</th>
                  <th className="py-2.5 px-3 font-medium text-right">Kitta</th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry / Cost</th>
                  <th className="py-2.5 px-3 font-medium text-right">Live LTP</th>
                  <th className="py-2.5 px-3 font-medium">SL ↔ T1 Progress</th>
                  <th className="py-2.5 px-3 font-medium text-right">Live Net P&amp;L / R</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {filteredOpen.map((pos) => {
                  const pnl = pos.unrealizedNetPnlNpr ?? 0;
                  const ltp = pos.liveLtp ?? pos.entryPrice;
                  const isClosingRow = closingId === pos.id;
                  const progressPct = computeSlTpProgressPct(ltp, pos.stopLoss, pos.targets[0]);
                  const canMoveToBe = Boolean(
                    onUpdateStopLoss && ltp > pos.entryPrice * 1.015 && pos.stopLoss < pos.entryPrice
                  );
                  return (
                    <tr key={pos.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="py-2.5 px-3 font-sans">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(pos.symbol)}
                            className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {pos.symbol}
                          </button>
                          {pos.liveAlertFlag && (
                            <span
                              className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                                pos.liveAlertFlag === 'Target 1 Reached'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900'
                              }`}
                            >
                              {pos.liveAlertFlag}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          {pos.methodLabel || TRADE_DESK_METHOD_LABELS[pos.methodId ?? 'manual']}
                        </div>
                        {pos.notes && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                            {pos.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">{pos.shares}</td>
                      <td className="py-2.5 px-3 text-right">
                        <div>Rs {pos.entryPrice.toFixed(1)}</div>
                        <div className="text-[10px] text-slate-500">{fmtNpr(pos.totalBuyCostNpr)}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">Rs {ltp.toFixed(1)}</td>
                      <td className="py-2.5 px-3 min-w-[150px]">
                        <div className="flex justify-between text-[10px] mb-1">
                          <span className="text-rose-600 dark:text-rose-400">SL {pos.stopLoss}</span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            T1 {pos.targets[0] ?? '—'}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 relative overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pnl >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.max(4, progressPct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div
                          className={`font-semibold ${
                            pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtNpr(pnl)} ({fmtPct(pos.unrealizedNetPnlPct)})
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {pos.rMultiple !== null && pos.rMultiple !== undefined
                            ? `${pos.rMultiple >= 0 ? '+' : ''}${pos.rMultiple.toFixed(2)}R`
                            : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-sans">
                        {isClosingRow ? (
                          <div className="space-y-1 text-right">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                value={closingExitPrice}
                                onChange={(e) => setClosingExitPrice(e.target.value)}
                                className="w-20 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-right"
                                placeholder="Exit Rs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const px = Number(closingExitPrice);
                                  void onClosePosition(pos.id, px > 0 ? px : ltp, closingLesson);
                                  setClosingId(null);
                                  setClosingLesson('');
                                }}
                                className="px-2 py-1 rounded bg-emerald-600 text-white font-medium"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setClosingId(null)}
                                className="px-1.5 py-1 text-slate-500"
                              >
                                Cancel
                              </button>
                            </div>
                            <input
                              type="text"
                              value={closingLesson}
                              onChange={(e) => setClosingLesson(e.target.value)}
                              placeholder="Optional trade lesson note…"
                              className="w-44 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                            />
                          </div>
                        ) : (
                          <div className="inline-flex flex-wrap items-center gap-1 justify-end">
                            {canMoveToBe && (
                              <button
                                type="button"
                                onClick={() => void onUpdateStopLoss?.(pos.id, pos.entryPrice, pos.symbol)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold whitespace-nowrap"
                                title={`Lock Stop-Loss to entry Rs ${pos.entryPrice.toFixed(1)}`}
                              >
                                <Lock className="w-2.5 h-2.5" />
                                <span>SL→BE</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onClosePosition(pos.id, ltp)}
                              className="px-2 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium hover:opacity-90 whitespace-nowrap"
                              title={`Close immediately at live LTP Rs ${ltp.toFixed(1)}`}
                            >
                              <CheckCircle2 className="w-3 h-3 inline mr-1" />
                              Close @ LTP
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClosingId(pos.id);
                                setClosingExitPrice(String(ltp));
                                setClosingLesson('');
                              }}
                              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Custom
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Closed Trades Audit Journal (Filterable + Sortable) */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Closed Paper Trades Journal ({filteredClosed.length})
          </h4>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={closedSearch}
                onChange={(e) => setClosedSearch(e.target.value)}
                placeholder="Search ticker or note…"
                className="w-40 pl-6 pr-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
              />
            </div>
            <div className="inline-flex rounded border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
              {(['all', 'wins', 'losses'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setClosedFilter(f)}
                  className={`px-2 py-1 capitalize ${
                    closedFilter === f
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <select
              value={closedSort}
              onChange={(e) => setClosedSort(e.target.value as 'date' | 'pnl' | 'r')}
              aria-label="Sort closed paper trades"
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
            >
              <option value="date">Newest First</option>
              <option value="pnl">Best Net P&amp;L</option>
              <option value="r">Highest R-Multiple</option>
            </select>
          </div>
        </div>
        {filteredClosed.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500">
            No closed paper trades match this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-950/60">
                  <th className="py-2 px-3 font-medium">Ticker &amp; Method</th>
                  <th className="py-2 px-3 font-medium">Exit Reason</th>
                  <th className="py-2 px-3 font-medium text-right">Kitta</th>
                  <th className="py-2 px-3 font-medium text-right">Entry → Exit</th>
                  <th className="py-2 px-3 font-medium text-right">Fees + CGT</th>
                  <th className="py-2 px-3 font-medium text-right">Net P&amp;L</th>
                  <th className="py-2 px-3 font-medium text-right">R-Mult</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {filteredClosed.slice(0, 60).map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-sans">
                      <div className="flex items-center gap-1.5">
                        {tr.netPnlNpr >= 0 ? (
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <TrendingDown className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(tr.symbol)}
                          className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {tr.symbol}
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        {tr.methodLabel || TRADE_DESK_METHOD_LABELS[tr.methodId ?? 'manual']}
                      </div>
                      {tr.lessonNotes && (
                        <div className="text-[10px] text-slate-500 truncate max-w-[200px]">
                          {tr.lessonNotes}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-600 dark:text-slate-300">
                      <div>{tr.exitReason}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {tr.closedAt.slice(0, 10)}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">{tr.shares}</td>
                    <td className="py-2 px-3 text-right">
                      {tr.entryPrice.toFixed(1)} &rarr; {tr.exitPrice.toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-500">
                      Rs {Math.round(tr.buyFeesNpr + tr.sellFeesNpr + tr.cgtNpr).toLocaleString()}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        tr.netPnlNpr >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtNpr(tr.netPnlNpr)} ({fmtPct(tr.netPnlPct)})
                    </td>
                    <td className="py-2 px-3 text-right">
                      {tr.rMultiple !== null && tr.rMultiple !== undefined
                        ? `${tr.rMultiple >= 0 ? '+' : ''}${tr.rMultiple.toFixed(2)}R`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
