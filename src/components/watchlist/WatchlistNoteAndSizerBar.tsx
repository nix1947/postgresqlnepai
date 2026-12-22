import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, StickyNote } from 'lucide-react';
import { calcNepseBuyCost, calcNepseSellProceeds } from '../../utils/nepseFees';
import { formatNum } from '../../utils/format';

const SIZER_PREFS_KEY = 'nepse_watchlist_sizer_v1';

function readSizerPrefs(): { capital: string; riskPct: string } {
  try {
    const raw = localStorage.getItem(SIZER_PREFS_KEY);
    if (!raw) return { capital: '500000', riskPct: '1.5' };
    const parsed = JSON.parse(raw) as { capital?: string; riskPct?: string };
    return {
      capital: parsed.capital && Number(parsed.capital) > 0 ? String(parsed.capital) : '500000',
      riskPct: parsed.riskPct && Number(parsed.riskPct) > 0 ? String(parsed.riskPct) : '1.5',
    };
  } catch {
    return { capital: '500000', riskPct: '1.5' };
  }
}

interface WatchlistNoteAndSizerBarProps {
  symbol: string;
  ltp: number | null;
  brokerAvgCost: number | null;
  top5BrokerAvgCost?: number | null;
  note: string;
  onSaveNote: (symbol: string, note: string) => void;
}

export const WatchlistNoteAndSizerBar: React.FC<WatchlistNoteAndSizerBarProps> = ({
  symbol,
  ltp,
  brokerAvgCost,
  top5BrokerAvgCost = null,
  note,
  onSaveNote,
}) => {
  const [draftNote, setDraftNote] = useState(note);
  const [savedHint, setSavedHint] = useState(false);
  const [sizerOpen, setSizerOpen] = useState(false);

  const [initialPrefs] = useState(() => readSizerPrefs());
  const [capital, setCapital] = useState<string>(initialPrefs.capital);
  const [riskPct, setRiskPct] = useState<string>(initialPrefs.riskPct);

  useEffect(() => {
    try {
      localStorage.setItem(SIZER_PREFS_KEY, JSON.stringify({ capital, riskPct }));
    } catch {
      // ignore storage errors
    }
  }, [capital, riskPct]);
  const [entryPrice, setEntryPrice] = useState<string>('');
  const [stopPrice, setStopPrice] = useState<string>('');
  const [targetPrice, setTargetPrice] = useState<string>('');

  useEffect(() => {
    setDraftNote(note);
    setSavedHint(false);
  }, [symbol, note]);

  // Seed sensible defaults when symbol changes (real LTP -> 5% SL, 10% Target)
  useEffect(() => {
    if (ltp && ltp > 0) {
      setEntryPrice(ltp.toFixed(1));
      setStopPrice((ltp * 0.95).toFixed(1));
      setTargetPrice((ltp * 1.1).toFixed(1));
    } else {
      setEntryPrice('');
      setStopPrice('');
      setTargetPrice('');
    }
  }, [symbol, ltp]);

  const handleNoteCommit = () => {
    if (draftNote !== note) {
      onSaveNote(symbol, draftNote);
      setSavedHint(true);
      window.setTimeout(() => setSavedHint(false), 1600);
    }
  };

  const calc = useMemo(() => {
    const cap = Number(capital);
    const rPct = Number(riskPct);
    const entry = Number(entryPrice);
    const sl = Number(stopPrice);
    const tp = Number(targetPrice);
    if (!cap || cap <= 0 || !rPct || rPct <= 0 || !entry || entry <= 0 || !sl || sl <= 0 || sl >= entry) {
      return null;
    }

    const maxRiskRs = cap * (rPct / 100);
    const perShareRisk = entry - sl;
    const rawQty = Math.floor(maxRiskRs / perShareRisk);
    const maxCapQty = Math.floor(cap / (entry * 1.0045));
    const qty = Math.max(0, Math.min(rawQty, maxCapQty));
    if (qty <= 0) return null;

    const buy = calcNepseBuyCost(qty, entry, 0);
    const stopSell = calcNepseSellProceeds(qty, sl, buy.total, 0, 0.075);
    const maxLossRs = Math.max(0, -stopSell.netProfit);
    const tpValid = Number.isFinite(tp) && tp > entry;
    const targetSell = tpValid ? calcNepseSellProceeds(qty, tp, buy.total, 0, 0.075) : null;
    const rr = targetSell && maxLossRs > 0 ? targetSell.netProfit / maxLossRs : null;

    return {
      qty,
      buyTotal: buy.total,
      buyFee: buy.fee,
      maxLossRs,
      lossPctCap: (maxLossRs / cap) * 100,
      netProfitRs: targetSell?.netProfit ?? null,
      rr,
      cappedByCash: rawQty > maxCapQty,
    };
  }, [capital, riskPct, entryPrice, stopPrice, targetPrice]);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 space-y-2">
      {/* Row 1: 1-line Personal Note + Position Sizer Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <input
            type="text"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onBlur={handleNoteCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            maxLength={280}
            placeholder={`Add personal note for ${symbol} (e.g. "Buy near support, SL below swing low")…`}
            className="flex-1 min-w-0 bg-transparent text-[11px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none border-b border-transparent focus:border-blue-400 py-0.5"
          />
          {savedHint && (
            <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
              Saved
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSizerOpen((v) => !v)}
          className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
        >
          <Calculator className="w-3 h-3 text-blue-600 dark:text-blue-400" />
          <span>Position Sizer</span>
          {calc && (
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              ({calc.qty} kitta)
            </span>
          )}
          {sizerOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {/* Row 2: Expandable Quick Position Sizer (NEPSE fee & CGT accurate) */}
      {sizerOpen && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 block">Capital (Rs)</span>
              <input
                type="number"
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] text-slate-500 block">Risk / Trade (%)</span>
              <input
                type="number"
                step="0.1"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                <span>Entry (Rs)</span>
                <span className="inline-flex items-center gap-1.5">
                  {brokerAvgCost && (
                    <button
                      type="button"
                      onClick={() => {
                        setEntryPrice(brokerAvgCost.toFixed(1));
                        setStopPrice((brokerAvgCost * 0.95).toFixed(1));
                        setTargetPrice((brokerAvgCost * 1.1).toFixed(1));
                      }}
                      title="Use Support→LTP Broker Avg Cost as entry"
                      className="text-violet-600 dark:text-violet-400 hover:underline"
                    >
                      Sup {brokerAvgCost.toFixed(0)}
                    </button>
                  )}
                  {top5BrokerAvgCost &&
                    (!brokerAvgCost ||
                      Math.abs(top5BrokerAvgCost - brokerAvgCost) / brokerAvgCost > 0.002) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEntryPrice(top5BrokerAvgCost.toFixed(1));
                          setStopPrice((top5BrokerAvgCost * 0.95).toFixed(1));
                          setTargetPrice((top5BrokerAvgCost * 1.1).toFixed(1));
                        }}
                        title="Use Top-5 Broker Avg Cost (20d) as entry"
                        className="text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Top5 {top5BrokerAvgCost.toFixed(0)}
                      </button>
                    )}
                </span>
              </div>
              <input
                type="number"
                step="0.1"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] text-rose-600 dark:text-rose-400 block">Stop Loss (Rs)</span>
              <input
                type="number"
                step="0.1"
                value={stopPrice}
                onChange={(e) => setStopPrice(e.target.value)}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block">Target (Rs)</span>
              <input
                type="number"
                step="0.1"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          {calc ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 pt-1">
              <span>
                <span className="font-sans text-slate-400">Qty </span>
                <strong className="text-slate-900 dark:text-slate-100">{calc.qty.toLocaleString()} kitta</strong>
                {calc.cappedByCash && (
                  <span className="ml-1 font-sans text-[10px] text-amber-600">(cash cap)</span>
                )}
              </span>
              <span>
                <span className="font-sans text-slate-400">Cost (w/ fee) </span>
                Rs {formatNum(calc.buyTotal, 0)}
              </span>
              <span>
                <span className="font-sans text-slate-400">Max Loss </span>
                <strong className="text-rose-600 dark:text-rose-400">
                  -Rs {formatNum(calc.maxLossRs, 0)} ({calc.lossPctCap.toFixed(2)}%)
                </strong>
              </span>
              {calc.netProfitRs !== null && (
                <span>
                  <span className="font-sans text-slate-400">Target Net </span>
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    +Rs {formatNum(calc.netProfitRs, 0)}
                  </strong>
                </span>
              )}
              {calc.rr !== null && (
                <span>
                  <span className="font-sans text-slate-400">Net R:R </span>
                  <strong
                    className={
                      calc.rr >= 2
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : calc.rr >= 1.5
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    1 : {calc.rr.toFixed(2)}
                  </strong>
                </span>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">
              Enter valid Entry &gt; Stop Loss to calculate fee-adjusted NEPSE position size.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
