import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  PatternDetectionCandidate,
  PatternExecutionGate,
  TradeDeskAlgoOverlay,
} from '../../types/chartPatterns';
import type { PaperTradingState } from '../../types/liveMarket';
import type {
  MultiPortfolioDashboardResponse,
  PaperPortfolioProfileId,
} from '../../types/tradeDeskIntel';
import { calcNepseBuyCost, calcNepseSellProceeds } from '../../utils/nepseFees';

interface PatternInlinePaperPanelProps {
  symbol: string;
  companyName: string;
  sector: string;
  ltp: number;
  prevClose?: number;
  activePattern: PatternDetectionCandidate | null;
  tradeDesk: TradeDeskAlgoOverlay | null;
  executionGate?: PatternExecutionGate;
}

function roundTick(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  return Math.round(price * 10) / 10;
}

function fmtNpr(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  return `${sign}NPR ${Math.abs(Math.round(val)).toLocaleString('en-US')}`;
}

export const PatternInlinePaperPanel: React.FC<PatternInlinePaperPanelProps> = ({
  symbol,
  companyName,
  sector,
  ltp,
  prevClose,
  activePattern,
  tradeDesk,
  executionGate,
}) => {
  const [dashboard, setDashboard] = useState<MultiPortfolioDashboardResponse | null>(null);
  const [accountId, setAccountId] = useState<PaperPortfolioProfileId>('default');
  const [accountState, setAccountState] = useState<PaperTradingState | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyPosId, setBusyPosId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Order Ticket Inputs
  const [sizingMode, setSizingMode] = useState<'risk_pct' | 'manual_shares'>('risk_pct');
  const [riskPct, setRiskPct] = useState<string>('1.5');
  const [manualShares, setManualShares] = useState<string>('100');
  const [roundLot10, setRoundLot10] = useState<boolean>(true);
  const [entryPrice, setEntryPrice] = useState<string>('');
  const [stopLoss, setStopLoss] = useState<string>('');
  const [target1, setTarget1] = useState<string>('');
  const [target2, setTarget2] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const loadPortfolios = useCallback(async (targetId: PaperPortfolioProfileId) => {
    setLoading(true);
    try {
      const [dashRes, acctRes] = await Promise.all([
        fetch(`/api/paper-portfolios?activeAccountId=${encodeURIComponent(targetId)}`),
        fetch(`/api/paper-portfolios/${encodeURIComponent(targetId)}`),
      ]);
      if (dashRes.ok) {
        const dashData = (await dashRes.json()) as MultiPortfolioDashboardResponse;
        setDashboard(dashData);
      }
      if (acctRes.ok) {
        const acctData = (await acctRes.json()) as { state?: PaperTradingState };
        if (acctData.state) setAccountState(acctData.state);
      }
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPortfolios(accountId);
  }, [accountId, loadPortfolios]);

  const syncFromPattern = useCallback(() => {
    const fallbackEntry = ltp > 0 ? roundTick(ltp) : 100;
    const e = activePattern ? roundTick(activePattern.geometry.idealEntry) : fallbackEntry;
    const sl = activePattern
      ? roundTick(activePattern.geometry.stopLoss)
      : roundTick(fallbackEntry * 0.95);
    const t1 = activePattern
      ? roundTick(activePattern.geometry.target1)
      : roundTick(fallbackEntry * 1.08);
    const t2 = activePattern
      ? roundTick(activePattern.geometry.target2)
      : roundTick(fallbackEntry * 1.15);

    setEntryPrice(e > 0 ? e.toFixed(1) : '');
    setStopLoss(sl > 0 ? sl.toFixed(1) : '');
    setTarget1(t1 > 0 ? t1.toFixed(1) : '');
    setTarget2(t2 > 0 ? t2.toFixed(1) : '');

    const algos =
      tradeDesk && tradeDesk.matchedAlgorithms.length > 0
        ? ` · ${tradeDesk.matchedAlgorithms.slice(0, 2).join(', ')}`
        : '';
    setNotes(
      activePattern
        ? `${activePattern.timeframe} ${activePattern.pattern} (${activePattern.stage})${algos}`
        : `Manual pattern desk entry for ${symbol}`
    );
  }, [activePattern, ltp, symbol, tradeDesk]);

  useEffect(() => {
    syncFromPattern();
  }, [syncFromPattern]);

  const parsedEntry = Number(entryPrice) || 0;
  const parsedSl = Number(stopLoss) || 0;
  const parsedT1 = Number(target1) || 0;
  const parsedT2 = Number(target2) || 0;
  const equityNpr = accountState?.metrics.totalEquityNpr ?? 500_000;
  const cashNpr = accountState?.cashBalanceNpr ?? 500_000;
  const slippagePct = accountState?.riskConfig.slippagePct ?? 0.15;
  const cgtRate = (accountState?.riskConfig.cgtRatePct ?? 7.5) / 100;

  const computedShares = useMemo(() => {
    if (sizingMode === 'manual_shares') {
      const raw = Math.max(0, Math.floor(Number(manualShares) || 0));
      return roundLot10 && raw >= 10 ? Math.floor(raw / 10) * 10 : raw;
    }
    if (parsedEntry <= 0) return 0;
    const riskPerShare = Math.max(parsedEntry * 0.025, parsedEntry - parsedSl);
    const riskBudget = (equityNpr * Math.max(0.25, Math.min(10, Number(riskPct) || 1.5))) / 100;
    let shares = Math.floor(riskBudget / riskPerShare);
    const maxAffordable = Math.floor((cashNpr * 0.985) / parsedEntry);
    shares = Math.min(shares, maxAffordable);
    if (roundLot10) shares = Math.floor(shares / 10) * 10;
    return Math.max(shares, roundLot10 ? (cashNpr >= parsedEntry * 10 ? 10 : 0) : 1);
  }, [sizingMode, manualShares, roundLot10, parsedEntry, parsedSl, equityNpr, riskPct, cashNpr]);

  const orderPreview = useMemo(() => {
    if (computedShares <= 0 || parsedEntry <= 0) return null;
    const buy = calcNepseBuyCost(computedShares, parsedEntry, slippagePct);
    const sellAtT1 =
      parsedT1 > 0
        ? calcNepseSellProceeds(computedShares, parsedT1, buy.total, slippagePct, cgtRate)
        : null;
    const sellAtSl =
      parsedSl > 0
        ? calcNepseSellProceeds(computedShares, parsedSl, buy.total, slippagePct, cgtRate)
        : null;
    const maxRiskNpr = sellAtSl ? Math.abs(Math.min(0, sellAtSl.netProfit)) : 0;
    const netProfitT1 = sellAtT1 ? sellAtT1.netProfit : 0;
    const netRr = maxRiskNpr > 0 ? netProfitT1 / maxRiskNpr : null;
    const cashOk = buy.total <= cashNpr;

    return {
      buy,
      netProfitT1,
      maxRiskNpr,
      netRr,
      cashOk,
    };
  }, [computedShares, parsedEntry, parsedT1, parsedSl, slippagePct, cgtRate, cashNpr]);

  // Portfolio Heat & Sector Concentration Guardrails
  const riskTelemetry = useMemo(() => {
    const open = accountState?.openPositions ?? [];
    const openRiskNpr = open.reduce((sum, p) => {
      const perShareRisk = Math.max(0, p.entryPrice - p.stopLoss);
      return sum + p.shares * perShareRisk;
    }, 0);
    const openRiskPct = equityNpr > 0 ? (openRiskNpr / equityNpr) * 100 : 0;
    const orderRiskPct =
      orderPreview && equityNpr > 0 ? (orderPreview.maxRiskNpr / equityNpr) * 100 : 0;
    const projectedHeatPct = openRiskPct + orderRiskPct;

    const currentSectorPct = accountState?.metrics.sectorExposurePct[sector] ?? 0;
    const orderSectorPct =
      orderPreview && equityNpr > 0 ? (orderPreview.buy.total / equityNpr) * 100 : 0;
    const projectedSectorPct = currentSectorPct + orderSectorPct;
    const maxSectorCapPct = accountState?.riskConfig.maxSectorExposurePct ?? 35;
    const minNetRrRequired = accountState?.riskConfig.minNetRr ?? 1.5;

    const warnings: string[] = [];
    if (executionGate?.verdict === 'AVOID') {
      warnings.push('Pre-Trade Gate verdict is AVOID — review risk blockers before buying.');
    }
    if (projectedSectorPct > maxSectorCapPct) {
      warnings.push(
        `${sector} exposure reaches ${projectedSectorPct.toFixed(1)}% (exceeds ${maxSectorCapPct}% sector cap).`
      );
    }
    if (orderPreview?.netRr !== null && orderPreview?.netRr !== undefined && orderPreview.netRr < minNetRrRequired) {
      warnings.push(
        `Net R:R (1 : ${orderPreview.netRr.toFixed(2)}) is below account floor (1 : ${minNetRrRequired.toFixed(1)}).`
      );
    }
    if (projectedHeatPct > 6.5) {
      warnings.push(
        `Portfolio heat at SL reaches ${projectedHeatPct.toFixed(1)}% (> 6.5% capital-at-risk threshold).`
      );
    }

    return {
      openRiskPct,
      projectedHeatPct,
      currentSectorPct,
      projectedSectorPct,
      maxSectorCapPct,
      warnings,
    };
  }, [accountState, equityNpr, executionGate, orderPreview, sector]);

  const handlePlaceOrder = async () => {
    if (!orderPreview || computedShares <= 0 || parsedEntry <= 0) {
      setFeedback({ kind: 'err', text: 'Enter a valid share quantity and entry price.' });
      return;
    }
    if (!orderPreview.cashOk) {
      setFeedback({
        kind: 'err',
        text: `Insufficient paper cash (${fmtNpr(cashNpr)} available vs ${fmtNpr(orderPreview.buy.total)} required).`,
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/paper-portfolios/${encodeURIComponent(accountId)}/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          companyName,
          sector,
          prevClose,
          shares: computedShares,
          entryPrice: parsedEntry,
          stopLoss: parsedSl > 0 ? parsedSl : roundTick(parsedEntry * 0.95),
          targets: [parsedT1, parsedT2].filter((t) => t > 0),
          methodId: tradeDesk?.inTripleLock || tradeDesk?.inAccumExplosive ? 'breakout_momentum' : 'manual',
          methodLabel: activePattern
            ? `${activePattern.timeframe} ${activePattern.pattern}`
            : 'Pattern Desk Order',
          notes,
          tags: [
            activePattern?.timeframe ?? '1D',
            activePattern?.pattern ?? 'Pattern',
            ...(tradeDesk?.matchedAlgorithms.slice(0, 2) ?? []),
          ],
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        state?: PaperTradingState;
      };
      if (!res.ok) {
        throw new Error(body.error || 'Failed to place paper buy order');
      }
      if (body.state) setAccountState(body.state);
      await loadPortfolios(accountId);
      setFeedback({
        kind: 'ok',
        text: `Bought ${computedShares} ${symbol} @ Rs ${parsedEntry.toFixed(1)} in paper account "${accountId}".`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Paper trade failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleScaleOut50 = async (posId: string, posSymbol: string, shares: number, liveLtp: number) => {
    if (shares < 2) return;
    setBusyPosId(posId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/paper-portfolios/${encodeURIComponent(accountId)}/scale-out/${encodeURIComponent(posId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            closePct: 50,
            exitPrice: liveLtp,
            moveSlToBreakeven: true,
            lessonNotes: `50% partial scale-out & SL moved to breakeven from Pattern Desk (${posSymbol})`,
          }),
        }
      );
      const body = (await res.json()) as {
        error?: string;
        breakevenPrice?: number | null;
        closed?: { shares: number; netPnlNpr: number };
        state?: PaperTradingState;
      };
      if (!res.ok) throw new Error(body.error || 'Failed to scale out position');
      if (body.state) setAccountState(body.state);
      await loadPortfolios(accountId);
      const pnlStr = body.closed
        ? ` (Realized ${body.closed.netPnlNpr >= 0 ? '+' : ''}${fmtNpr(body.closed.netPnlNpr)})`
        : '';
      const beStr = body.breakevenPrice ? ` · Stop moved to BE Rs ${body.breakevenPrice.toFixed(1)}` : '';
      setFeedback({
        kind: 'ok',
        text: `Scaled out 50% of ${posSymbol}${pnlStr}${beStr}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to scale out position',
      });
    } finally {
      setBusyPosId(null);
    }
  };

  const handleMoveSlToBreakeven = async (posId: string, posSymbol: string) => {
    setBusyPosId(posId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/paper-portfolios/${encodeURIComponent(accountId)}/positions/${encodeURIComponent(posId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ moveToBreakeven: true }),
        }
      );
      const body = (await res.json()) as { error?: string; state?: PaperTradingState };
      if (!res.ok) throw new Error(body.error || 'Failed to update stop loss');
      if (body.state) setAccountState(body.state);
      await loadPortfolios(accountId);
      setFeedback({
        kind: 'ok',
        text: `Stop Loss on ${posSymbol} moved to fee-adjusted Breakeven.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to move SL to breakeven',
      });
    } finally {
      setBusyPosId(null);
    }
  };

  const handleClosePosition = async (posId: string, posSymbol: string) => {
    setBusyPosId(posId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/paper-portfolios/${encodeURIComponent(accountId)}/close/${encodeURIComponent(posId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            exitReason: 'Manual Exit',
            lessonNotes: `Closed from Pattern Finder (${symbol})`,
          }),
        }
      );
      const body = (await res.json()) as { error?: string; state?: PaperTradingState };
      if (!res.ok) throw new Error(body.error || 'Failed to close position');
      if (body.state) setAccountState(body.state);
      await loadPortfolios(accountId);
      setFeedback({ kind: 'ok', text: `Closed paper position for ${posSymbol}.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to close position',
      });
    } finally {
      setBusyPosId(null);
    }
  };

  const portfolios = dashboard?.portfolios ?? [];
  const openPositions = accountState?.openPositions ?? [];

  return (
    <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Briefcase className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              Pro Paper Execution &amp; Position Management
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Risk-sized ticket · Portfolio heat guardrails · 1-click 50% scale-out &amp; breakeven stop protection
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value as PaperPortfolioProfileId)}
            aria-label="Paper portfolio account"
            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-medium"
          >
            {portfolios.length > 0 ? (
              portfolios.map((p) => (
                <option key={p.profile.accountId} value={p.profile.accountId}>
                  {p.profile.displayName} (Cash {fmtNpr(p.cashBalanceNpr)})
                </option>
              ))
            ) : (
              <option value="default">Default Paper Ledger</option>
            )}
          </select>

          <button
            type="button"
            onClick={syncFromPattern}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Sync Pattern Levels</span>
          </button>

          <button
            type="button"
            onClick={() => void loadPortfolios(accountId)}
            disabled={loading}
            aria-label="Refresh paper portfolio"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-2 text-xs flex items-center justify-between gap-2 border-b ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <XCircle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Risk Guardrail Warnings (when active) */}
      {riskTelemetry.warnings.length > 0 && (
        <div className="px-4 py-2 border-b border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-semibold shrink-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Risk Guardrail:</span>
          </span>
          <span>{riskTelemetry.warnings.join(' · ')}</span>
        </div>
      )}

      {/* Order Entry Form + Account Snapshot */}
      <div className="p-4 grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Form Inputs */}
        <div className="xl:col-span-8 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                Entry Price (Rs)
              </label>
              <input
                type="number"
                step="0.1"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                Stop Loss (Rs)
              </label>
              <input
                type="number"
                step="0.1"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-red-600 dark:text-red-400"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                Target 1 (Rs)
              </label>
              <input
                type="number"
                step="0.1"
                value={target1}
                onChange={(e) => setTarget1(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-emerald-600 dark:text-emerald-400"
              />
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                Target 2 (Rs)
              </label>
              <input
                type="number"
                step="0.1"
                value={target2}
                onChange={(e) => setTarget2(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-emerald-600 dark:text-emerald-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Sizing Method
                </label>
                <div className="inline-flex text-[10px] font-medium gap-2">
                  <button
                    type="button"
                    onClick={() => setSizingMode('risk_pct')}
                    className={
                      sizingMode === 'risk_pct'
                        ? 'text-blue-600 dark:text-blue-400 underline'
                        : 'text-slate-400 hover:text-slate-600'
                    }
                  >
                    Risk %
                  </button>
                  <button
                    type="button"
                    onClick={() => setSizingMode('manual_shares')}
                    className={
                      sizingMode === 'manual_shares'
                        ? 'text-blue-600 dark:text-blue-400 underline'
                        : 'text-slate-400 hover:text-slate-600'
                    }
                  >
                    Manual Qty
                  </button>
                </div>
              </div>

              {sizingMode === 'risk_pct' ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="10"
                    value={riskPct}
                    onChange={(e) => setRiskPct(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <span className="text-xs text-slate-500 shrink-0">% Equity</span>
                </div>
              ) : (
                <input
                  type="number"
                  step={roundLot10 ? '10' : '1'}
                  min="1"
                  value={manualShares}
                  onChange={(e) => setManualShares(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              )}
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mb-1">
                Trade Note / Thesis
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Pattern & trigger rationale…"
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={roundLot10}
                  onChange={(e) => setRoundLot10(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>10-kitta lot</span>
              </label>

              <button
                type="button"
                onClick={() => void handlePlaceOrder()}
                disabled={submitting || !orderPreview || !orderPreview.cashOk}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting ? 'Placing…' : `Paper Buy ${computedShares} ${symbol}`}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Order Cost & Risk Guardrail Telemetry */}
        <div className="xl:col-span-4 border-t xl:border-t-0 xl:border-l border-slate-200 dark:border-slate-800 pt-3 xl:pt-0 xl:pl-4 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Available Paper Cash</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtNpr(cashNpr)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Order Qty · Total Cost</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {computedShares} kitta · {orderPreview ? fmtNpr(orderPreview.buy.total) : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Max Risk at SL / Net Profit T1</span>
            <span className="font-mono tabular-nums">
              <span className="text-red-600 dark:text-red-400">
                {orderPreview ? `-${fmtNpr(orderPreview.maxRiskNpr)}` : '—'}
              </span>
              {' / '}
              <span className="text-emerald-600 dark:text-emerald-400">
                {orderPreview ? `+${fmtNpr(orderPreview.netProfitT1)}` : '—'}
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Portfolio Heat (Now → Post)</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                riskTelemetry.projectedHeatPct > 6.5
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {riskTelemetry.openRiskPct.toFixed(1)}% → {riskTelemetry.projectedHeatPct.toFixed(1)}%
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">{sector} Sector Exposure</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                riskTelemetry.projectedSectorPct > riskTelemetry.maxSectorCapPct
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {riskTelemetry.projectedSectorPct.toFixed(1)}% / {riskTelemetry.maxSectorCapPct}% cap
            </span>
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">After-Cost Net R:R</span>
            <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-blue-400">
              {orderPreview?.netRr ? `1 : ${orderPreview.netRr.toFixed(2)}` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Open Paper Positions Table */}
      <div className="border-t border-slate-200 dark:border-slate-800">
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Open Paper Positions ({openPositions.length})
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Equity {fmtNpr(accountState?.metrics.totalEquityNpr)} · Realized{' '}
            {fmtNpr(accountState?.metrics.realizedPnlNpr)} · Unrealized{' '}
            <span
              className={
                (accountState?.metrics.unrealizedPnlNpr ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }
            >
              {fmtNpr(accountState?.metrics.unrealizedPnlNpr)}
            </span>
          </span>
        </div>

        {openPositions.length === 0 ? (
          <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
            No open paper positions in this account yet — place a trade above to manage live scaling &amp; stops.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-y border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 px-4 font-medium">Symbol</th>
                  <th className="py-2 px-3 font-medium">Method / Pattern</th>
                  <th className="py-2 px-3 font-medium text-right">Shares</th>
                  <th className="py-2 px-3 font-medium text-right">Entry (BE)</th>
                  <th className="py-2 px-3 font-medium text-right">LTP</th>
                  <th className="py-2 px-3 font-medium text-right">SL / T1</th>
                  <th className="py-2 px-3 font-medium text-right">R-Mult</th>
                  <th className="py-2 px-3 font-medium text-right">Net P&amp;L</th>
                  <th className="py-2 px-4 font-medium text-right">Pro Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {openPositions.slice(0, 8).map((pos) => {
                  const netPnlNpr = pos.unrealizedNetPnlNpr ?? 0;
                  const netPnlPct = pos.unrealizedNetPnlPct ?? 0;
                  const posLiveLtp = pos.liveLtp ?? pos.entryPrice;
                  const pnlPositive = netPnlNpr >= 0;
                  const estBe = roundTick(
                    Math.max(pos.entryPrice, (pos.totalBuyCostNpr / Math.max(1, pos.shares)) * 1.0085)
                  );
                  const isBeProtected = pos.stopLoss >= estBe - 0.05;
                  const isBusy = busyPosId === pos.id;
                  return (
                    <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-4 font-bold text-slate-900 dark:text-slate-100">
                        <div>{pos.symbol}</div>
                        {isBeProtected && (
                          <div className="font-sans text-[10px] font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                            <ShieldCheck className="w-3 h-3" />
                            <span>BE Protected</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-600 dark:text-slate-300 max-w-[170px] truncate">
                        {pos.methodLabel ?? pos.setupType}
                      </td>
                      <td className="py-2 px-3 text-right">{pos.shares}</td>
                      <td className="py-2 px-3 text-right">
                        <div>Rs {pos.entryPrice.toFixed(1)}</div>
                        <div className="text-[10px] text-slate-400">BE {estBe.toFixed(1)}</div>
                      </td>
                      <td className="py-2 px-3 text-right">Rs {posLiveLtp.toFixed(1)}</td>
                      <td className="py-2 px-3 text-right text-[11px] text-slate-500">
                        <span className={isBeProtected ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                          {pos.stopLoss.toFixed(1)}
                        </span>{' '}
                        / {pos.targets[0]?.toFixed(1) ?? '—'}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-semibold ${
                          (pos.rMultiple ?? 0) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {pos.rMultiple !== null && pos.rMultiple !== undefined
                          ? `${pos.rMultiple >= 0 ? '+' : ''}${pos.rMultiple.toFixed(1)}R`
                          : '—'}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-semibold ${
                          pnlPositive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {pnlPositive ? '+' : ''}
                        {Math.round(netPnlNpr).toLocaleString()} ({netPnlPct >= 0 ? '+' : ''}
                        {netPnlPct.toFixed(1)}%)
                      </td>
                      <td className="py-2 px-4 text-right font-sans">
                        <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void handleScaleOut50(pos.id, pos.symbol, pos.shares, posLiveLtp)}
                            disabled={isBusy || pos.shares < 2}
                            title="Take 50% partial profits at current price & automatically move SL to Breakeven"
                            className="px-2 py-1 text-[11px] font-medium rounded border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-40"
                          >
                            Scale 50% + BE
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMoveSlToBreakeven(pos.id, pos.symbol)}
                            disabled={isBusy || isBeProtected}
                            title="Move Stop Loss to fee-adjusted Breakeven"
                            className="px-2 py-1 text-[11px] font-medium rounded border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-40"
                          >
                            SL → BE
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleClosePosition(pos.id, pos.symbol)}
                            disabled={isBusy}
                            className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-950/30 dark:hover:text-red-400 disabled:opacity-50"
                          >
                            {isBusy ? '…' : 'Close'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};

