import React, { useEffect, useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import {
  calcNepseBuyCost,
  calcNepseSellProceeds,
  solvePriceForNetProceeds,
} from '../../utils/nepseFees';

interface StockPositionCalculatorProps {
  symbol: string;
  ltp: number | null;
  suggestedEntry?: number | null;
  suggestedStopLoss?: number | null;
  suggestedTarget?: number | null;
}

export const StockPositionCalculator: React.FC<StockPositionCalculatorProps> = ({
  symbol,
  ltp,
  suggestedEntry,
  suggestedStopLoss,
  suggestedTarget,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [capitalRs, setCapitalRs] = useState('500000');
  const [riskPct, setRiskPct] = useState('1.5');
  const [entryPrice, setEntryPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [cgtTerm, setCgtTerm] = useState<'short' | 'long'>('short');

  useEffect(() => {
    const baseEntry = suggestedEntry ?? ltp ?? 0;
    const baseSl = suggestedStopLoss ?? (baseEntry > 0 ? baseEntry * 0.94 : 0);
    const baseTp = suggestedTarget ?? (baseEntry > 0 ? baseEntry * 1.12 : 0);
    setEntryPrice(baseEntry > 0 ? baseEntry.toFixed(1) : '');
    setStopLoss(baseSl > 0 ? baseSl.toFixed(1) : '');
    setTargetPrice(baseTp > 0 ? baseTp.toFixed(1) : '');
  }, [symbol, suggestedEntry, suggestedStopLoss, suggestedTarget, ltp]);

  const calc = useMemo(() => {
    const cap = Number(capitalRs);
    const rPct = Number(riskPct);
    const entry = Number(entryPrice);
    const sl = Number(stopLoss);
    const tp = Number(targetPrice);
    const cgtRate = cgtTerm === 'long' ? 0.05 : 0.075;

    if (!Number.isFinite(cap) || cap <= 0 || !Number.isFinite(entry) || entry <= 0) {
      return null;
    }

    const riskBudget = cap * (Math.max(0.1, Number.isFinite(rPct) ? rPct : 1.5) / 100);
    const perShareRisk = Number.isFinite(sl) && sl > 0 && sl < entry ? entry - sl : entry * 0.06;
    const rawSharesByRisk = Math.floor(riskBudget / Math.max(0.5, perShareRisk));
    const maxAffordable = Math.floor(cap / (entry * 1.005));
    const shares = Math.max(0, Math.min(rawSharesByRisk, maxAffordable));
    if (shares <= 0) return null;

    const buy = calcNepseBuyCost(shares, entry, 0);
    const breakEven = solvePriceForNetProceeds(shares, buy.total, cgtRate, buy.total);
    const stopOut =
      Number.isFinite(sl) && sl > 0
        ? calcNepseSellProceeds(shares, sl, buy.total, 0, cgtRate)
        : null;
    const targetOut =
      Number.isFinite(tp) && tp > 0
        ? calcNepseSellProceeds(shares, tp, buy.total, 0, cgtRate)
        : null;

    const netRr =
      stopOut && targetOut && stopOut.netProfit < 0 && targetOut.netProfit > 0
        ? targetOut.netProfit / Math.abs(stopOut.netProfit)
        : null;

    return {
      shares,
      buy,
      breakEven,
      stopOut,
      targetOut,
      netRr,
      allocPct: (buy.total / cap) * 100,
    };
  }, [capitalRs, riskPct, entryPrice, stopLoss, targetPrice, cgtTerm]);

  return (
    <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Calculator className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
            Position Size &amp; NEPSE Break-Even Calculator
          </span>
          {calc && !expanded && (
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
              · {calc.shares.toLocaleString()} kitta · BE Rs {calc.breakEven.toFixed(1)}
              {calc.netRr !== null ? ` · Net 1:${calc.netRr.toFixed(2)}` : ''}
            </span>
          )}
        </div>
        <span className="text-xs font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0">
          {expanded ? 'Hide' : 'Open Calculator'}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Portfolio Capital (Rs)</span>
              <input
                type="number"
                value={capitalRs}
                onChange={(e) => setCapitalRs(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Max Risk %</span>
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Entry Price</span>
              <input
                type="number"
                step="0.1"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Stop Loss</span>
              <input
                type="number"
                step="0.1"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Target Price</span>
              <input
                type="number"
                step="0.1"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[11px] text-slate-500 block">Holding Term (CGT)</span>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setCgtTerm('short')}
                  className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                    cgtTerm === 'short'
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  7.5%
                </button>
                <button
                  type="button"
                  onClick={() => setCgtTerm('long')}
                  className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                    cgtTerm === 'long'
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  5.0%
                </button>
              </div>
            </div>
          </div>

          {calc ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums pt-1">
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Suggested Qty</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {calc.shares.toLocaleString()} kitta
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Total Cost (w/ Fees)</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  Rs {Math.round(calc.buy.total).toLocaleString()} ({calc.allocPct.toFixed(0)}%)
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Break-Even Price</span>
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  Rs {calc.breakEven.toFixed(2)}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Net Risk at SL</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  {calc.stopOut ? `Rs ${Math.round(calc.stopOut.netProfit).toLocaleString()}` : '—'}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Net Gain at Target</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {calc.targetOut
                    ? `+Rs ${Math.round(calc.targetOut.netProfit).toLocaleString()}`
                    : '—'}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                <span className="font-sans text-[10px] text-slate-500 block">Net After-Cost R:R</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {calc.netRr !== null ? `1 : ${calc.netRr.toFixed(2)}` : '—'}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              Enter valid capital, entry price, and stop loss to calculate SEBON fee-adjusted sizing.
            </div>
          )}

          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Includes SEBON broker slab (0.24%–0.36%), SEBON fee (0.015%), DP Rs 25, and {cgtTerm === 'long' ? '5%' : '7.5%'} CGT.
          </div>
        </div>
      )}
    </section>
  );
};
