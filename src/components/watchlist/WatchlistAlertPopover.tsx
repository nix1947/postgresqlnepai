import React, { useEffect, useRef, useState } from 'react';
import { Bell, Trash2, X } from 'lucide-react';
import type { WatchlistAlertRule } from '../../hooks/useWatchlist';
import { formatNum } from '../../utils/format';

interface WatchlistAlertPopoverProps {
  symbol: string;
  currentPrice: number | null;
  rule: WatchlistAlertRule | null;
  onSave: (symbol: string, rule: WatchlistAlertRule) => void;
  onClear: (symbol: string) => void;
}

export const WatchlistAlertPopover: React.FC<WatchlistAlertPopoverProps> = ({
  symbol,
  currentPrice,
  rule,
  onSave,
  onClear,
}) => {
  const [open, setOpen] = useState(false);
  const [buyTarget, setBuyTarget] = useState('');
  const [sellTarget, setSellTarget] = useState('');
  const [onBuyZone, setOnBuyZone] = useState(false);
  const [onBreakout, setOnBreakout] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBuyTarget(rule?.targetBuyPrice ? String(rule.targetBuyPrice) : '');
    setSellTarget(rule?.targetSellPrice ? String(rule.targetSellPrice) : '');
    setOnBuyZone(Boolean(rule?.alertOnBuyZone));
    setOnBreakout(Boolean(rule?.alertOnBreakout));
  }, [symbol, rule, open]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const hasRule = Boolean(
    rule && (rule.targetBuyPrice || rule.targetSellPrice || rule.alertOnBuyZone || rule.alertOnBreakout)
  );
  const buyHit = Boolean(
    currentPrice !== null && rule?.targetBuyPrice && currentPrice <= rule.targetBuyPrice
  );
  const sellHit = Boolean(
    currentPrice !== null && rule?.targetSellPrice && currentPrice >= rule.targetSellPrice
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const b = buyTarget.trim() ? Number(buyTarget) : null;
    const s = sellTarget.trim() ? Number(sellTarget) : null;
    const cleanB = b !== null && Number.isFinite(b) && b > 0 ? b : null;
    const cleanS = s !== null && Number.isFinite(s) && s > 0 ? s : null;
    if (!cleanB && !cleanS && !onBuyZone && !onBreakout) {
      onClear(symbol);
    } else {
      onSave(symbol, {
        targetBuyPrice: cleanB,
        targetSellPrice: cleanS,
        alertOnBuyZone: onBuyZone,
        alertOnBreakout: onBreakout,
      });
    }
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`Set price alert for ${symbol}`}
        className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors ${
          buyHit
            ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
            : sellHit
              ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
              : hasRule
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
      >
        <Bell className={`w-3 h-3 ${hasRule ? 'fill-amber-400/50' : ''}`} />
        <span className="hidden sm:inline">
          {buyHit ? 'Buy Hit' : sellHit ? 'Sell Hit' : hasRule ? 'Alert On' : 'Alert'}
        </span>
      </button>

      {open && (
        <form
          onSubmit={handleSave}
          className="absolute right-0 top-[calc(100%+4px)] z-40 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-3 space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {symbol} Price Alert
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {currentPrice !== null && (
            <div className="text-[10px] font-mono tabular-nums text-slate-500">
              Current LTP: <strong className="text-slate-800 dark:text-slate-200">Rs {formatNum(currentPrice, 2)}</strong>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium block">
                Buy Target (≤)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={buyTarget}
                onChange={(e) => setBuyTarget(e.target.value)}
                placeholder={currentPrice ? (currentPrice * 0.96).toFixed(0) : 'Price'}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium block">
                Sell Target (≥)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={sellTarget}
                onChange={(e) => setSellTarget(e.target.value)}
                placeholder={currentPrice ? (currentPrice * 1.08).toFixed(0) : 'Price'}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </label>
          </div>

          <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onBuyZone}
                onChange={(e) => setOnBuyZone(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Alert on Buy / Valuation Zone</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={onBreakout}
                onChange={(e) => setOnBreakout(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Alert on Breakout Signal</span>
            </label>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            {hasRule ? (
              <button
                type="button"
                onClick={() => {
                  onClear(symbol);
                  setOpen(false);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium"
            >
              Save Alert
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
