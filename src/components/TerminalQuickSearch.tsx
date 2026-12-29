import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Search, TrendingUp, X } from 'lucide-react';
import type { PaletteNavTarget } from './CommandPaletteModal';
import type { SymbolInfo } from '../types/market';

interface TerminalQuickSearchProps {
  navItems: PaletteNavTarget[];
  symbols: SymbolInfo[];
  onNavigateTab: (id: string) => void;
  onOpenTerminal: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
  onOpenAnnualReports: (symbol: string) => void;
}

export const TerminalQuickSearch: React.FC<TerminalQuickSearchProps> = ({
  navItems,
  symbols,
  onNavigateTab,
  onOpenTerminal,
  onOpenValuation,
  onOpenAnnualReports,
}) => {
  const [menuQuery, setMenuQuery] = useState('');
  const [stockQuery, setStockQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const stockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
      if (stockRef.current && !stockRef.current.contains(target)) setStockOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const filteredMenus = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    if (!q) return navItems.slice(0, 12);
    return navItems
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [navItems, menuQuery]);

  const filteredStocks = useMemo(() => {
    const q = stockQuery.trim().toUpperCase();
    if (!q) return symbols.slice(0, 10);
    const starts: SymbolInfo[] = [];
    const contains: SymbolInfo[] = [];
    for (const s of symbols) {
      const sym = s.symbol.toUpperCase();
      const name = (s.name || '').toUpperCase();
      if (sym === q) {
        starts.unshift(s);
      } else if (sym.startsWith(q)) {
        starts.push(s);
      } else if (sym.includes(q) || name.includes(q)) {
        contains.push(s);
      }
      if (starts.length + contains.length >= 24) break;
    }
    return [...starts, ...contains].slice(0, 12);
  }, [symbols, stockQuery]);

  return (
    <div className="flex items-center gap-1.5 min-w-0">
      {/* Menu & Reports Search */}
      <div ref={menuRef} className="relative">
        <div className="relative flex items-center">
          <FileText className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={menuQuery}
            onFocus={() => {
              setMenuOpen(true);
              setStockOpen(false);
            }}
            onChange={(e) => {
              setMenuQuery(e.target.value);
              setMenuOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setMenuOpen(false);
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Enter' && filteredMenus.length > 0) {
                e.preventDefault();
                onNavigateTab(filteredMenus[0].id);
                setMenuQuery('');
                setMenuOpen(false);
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Menu / report…"
            aria-label="Search menus and reports"
            className="w-28 sm:w-36 lg:w-40 pl-6 pr-5 py-1 text-[10px] font-mono rounded-sm border border-slate-300 dark:border-slate-700/90 bg-white dark:bg-[#090e1a] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
          />
          {menuQuery && (
            <button
              type="button"
              onClick={() => setMenuQuery('')}
              aria-label="Clear menu search"
              className="absolute right-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        {menuOpen && (
          <div className="absolute left-0 top-full mt-1 z-50 w-72 max-h-72 overflow-y-auto rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070b14] shadow-xl divide-y divide-slate-200 dark:divide-slate-800/80 font-mono">
            {filteredMenus.length === 0 ? (
              <div className="px-2.5 py-3 text-[10px] text-slate-500 text-center">
                No menus or reports match &ldquo;{menuQuery}&rdquo;
              </div>
            ) : (
              filteredMenus.map((item) => (
                <button
                  key={`${item.group}-${item.id}`}
                  type="button"
                  onClick={() => {
                    onNavigateTab(item.id);
                    setMenuQuery('');
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-slate-100 dark:hover:bg-sky-950/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.label}
                  </span>
                  <span className="text-[9px] uppercase text-slate-500 dark:text-slate-400 shrink-0 truncate max-w-[105px]">
                    {item.group}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Stock / Ticker Search */}
      <div ref={stockRef} className="relative">
        <div className="relative flex items-center">
          <Search className="w-3 h-3 text-sky-500 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={stockQuery}
            onFocus={() => {
              setStockOpen(true);
              setMenuOpen(false);
            }}
            onChange={(e) => {
              setStockQuery(e.target.value.toUpperCase());
              setStockOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setStockOpen(false);
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Enter' && filteredStocks.length > 0) {
                e.preventDefault();
                onOpenTerminal(filteredStocks[0].symbol);
                setStockQuery('');
                setStockOpen(false);
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="Stock ticker…"
            aria-label="Search stock ticker"
            className="w-24 sm:w-32 lg:w-36 pl-6 pr-5 py-1 text-[10px] font-mono uppercase rounded-sm border border-slate-300 dark:border-slate-700/90 bg-white dark:bg-[#090e1a] text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
          {stockQuery && (
            <button
              type="button"
              onClick={() => setStockQuery('')}
              aria-label="Clear stock search"
              className="absolute right-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        {stockOpen && (
          <div className="absolute right-0 sm:left-0 top-full mt-1 z-50 w-72 max-h-72 overflow-y-auto rounded-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070b14] shadow-xl divide-y divide-slate-200 dark:divide-slate-800/80 font-mono">
            {filteredStocks.length === 0 ? (
              <div className="px-2.5 py-3 text-[10px] text-slate-500 text-center">
                No stocks match &ldquo;{stockQuery}&rdquo;
              </div>
            ) : (
              filteredStocks.map((s) => (
                <div
                  key={s.symbol}
                  onClick={() => {
                    onOpenTerminal(s.symbol);
                    setStockQuery('');
                    setStockOpen(false);
                  }}
                  className="px-2.5 py-1.5 hover:bg-slate-100 dark:hover:bg-sky-950/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                      <span className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                        {s.symbol}
                      </span>
                    </div>
                    {s.name && (
                      <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                        {s.name}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenTerminal(s.symbol);
                        setStockQuery('');
                        setStockOpen(false);
                      }}
                      className="px-1.5 py-0.5 text-[9px] border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-950 cursor-pointer"
                    >
                      360
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenValuation(s.symbol);
                        setStockQuery('');
                        setStockOpen(false);
                      }}
                      className="px-1.5 py-0.5 text-[9px] border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-950 cursor-pointer"
                    >
                      VAL
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAnnualReports(s.symbol);
                        setStockQuery('');
                        setStockOpen(false);
                      }}
                      className="px-1.5 py-0.5 text-[9px] border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-950 cursor-pointer"
                    >
                      AR
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
