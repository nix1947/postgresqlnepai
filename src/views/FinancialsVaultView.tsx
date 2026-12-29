import React, { useCallback, useEffect, useState } from 'react';
import { Database } from 'lucide-react';
import { FinancialsVaultPanel } from '../components/FinancialsVaultPanel';
import {
  FundamentalMenuBar,
  type FundamentalMenuId,
} from '../components/FundamentalMenuBar';
import type { SymbolInfo } from '../types/market';

interface FinancialsVaultViewProps {
  allSymbols: SymbolInfo[];
  initialSymbol?: string | null;
  onSymbolChange?: (symbol: string) => void;
  onInspectChart: (symbol: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

export const FinancialsVaultView: React.FC<FinancialsVaultViewProps> = ({
  allSymbols,
  initialSymbol,
  onSymbolChange,
  onInspectChart,
  onSelectFundamentalMenu,
}) => {
  const [fallbackSymbols, setFallbackSymbols] = useState<string[]>([]);
  const [currentSymbol, setCurrentSymbol] = useState<string>(initialSymbol || 'NABIL');

  useEffect(() => {
    if (initialSymbol) {
      setCurrentSymbol(initialSymbol.toUpperCase());
    }
  }, [initialSymbol]);

  useEffect(() => {
    if (allSymbols.length > 0) return;
    fetch('/api/financials')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.items)) {
          setFallbackSymbols(data.items.map((item: { symbol: string }) => item.symbol));
        }
      })
      .catch(() => null);
  }, [allSymbols.length]);

  const availableSymbols =
    allSymbols.length > 0 ? allSymbols.map((s) => s.symbol) : fallbackSymbols;

  const handleSymbolChange = useCallback(
    (sym: string) => {
      const clean = sym.toUpperCase();
      setCurrentSymbol(clean);
      onSymbolChange?.(clean);
    },
    [onSymbolChange]
  );

  return (
    <div className="space-y-2 font-mono">
      <FundamentalMenuBar
        active="financials-vault"
        activeSymbol={currentSymbol}
        onSelect={onSelectFundamentalMenu}
      />

      <section className="border border-slate-200 dark:border-[#1f293b] rounded-sm bg-white dark:bg-[#06090f] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="bbg-fn-tag">FA &lt;GO&gt;</span>
          <Database className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 dark:text-amber-400 truncate">
            Quarterly Financials Vault · BS / P&amp;L / Ratios
          </h2>
        </div>
        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tabular-nums">
          ACTIVE: <strong className="text-amber-500">{currentSymbol}</strong>
        </span>
      </section>

      <FinancialsVaultPanel
        availableSymbols={availableSymbols}
        selectedSymbolExternal={initialSymbol}
        onInspectChart={onInspectChart}
        onSymbolChange={handleSymbolChange}
      />
    </div>
  );
};
