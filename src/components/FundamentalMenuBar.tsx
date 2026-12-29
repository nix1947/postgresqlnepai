import React from 'react';
import {
  Award,
  CalendarClock,
  Database,
  FileBarChart2,
  FileText,
  Gem,
  LayoutGrid,
  Scale,
} from 'lucide-react';

export type FundamentalMenuId =
  | 'valuation'
  | 'screener'
  | 'gems'
  | 'monitor'
  | 'quarterly-reports'
  | 'annual-reports'
  | 'strategic-outlook'
  | 'financials-vault';

interface FundamentalMenuBarProps {
  active: FundamentalMenuId;
  activeSymbol?: string | null;
  pendingQuarterCount?: number | null;
  onSelect: (target: FundamentalMenuId, symbol?: string | null) => void;
}

export const FundamentalMenuBar: React.FC<FundamentalMenuBarProps> = ({
  active,
  activeSymbol,
  pendingQuarterCount,
  onSelect,
}) => {
  const items: Array<{
    id: FundamentalMenuId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'valuation', label: 'Pricing & Valuation', icon: Scale },
    { id: 'screener', label: '9-Investor Screener', icon: Award },
    { id: 'gems', label: 'Hidden Gems & KB', icon: Gem },
    {
      id: 'monitor',
      label:
        pendingQuarterCount !== undefined && pendingQuarterCount !== null
          ? `Quarterly Monitor (${pendingQuarterCount})`
          : 'Quarterly Monitor',
      icon: CalendarClock,
    },
    { id: 'quarterly-reports', label: 'Quarterly Reports', icon: FileBarChart2 },
    { id: 'annual-reports', label: 'Annual Reports', icon: FileText },
    { id: 'strategic-outlook', label: 'Strategic Heat Map', icon: LayoutGrid },
    { id: 'financials-vault', label: 'Quarterly Vault', icon: Database },
  ];

  return (
    <nav
      aria-label="Fundamentals navigation"
      className="dup-subnav-hide border border-slate-200 dark:border-[#1c2638] rounded-sm bg-white dark:bg-[#070b14] px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 font-mono"
    >
      <div className="flex flex-wrap items-center gap-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id, activeSymbol)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                isActive
                  ? 'bg-sky-950/90 text-sky-300 border-sky-500/70'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {activeSymbol && (
        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-500 tabular-nums whitespace-nowrap shrink-0">
          TICKER <span className="font-bold text-amber-600 dark:text-amber-400">{activeSymbol}</span>
        </div>
      )}
    </nav>
  );
};
