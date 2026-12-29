import React from 'react';
import {
  Award,
  CandlestickChart,
  Crosshair,
  Database,
  FileText,
  GitCompare,
  Scale,
  Star,
} from 'lucide-react';
import { useCompareList, useWatchlist } from '../hooks/useWatchlist';
import type { MasterScreenerRow } from '../types/fundamental';
import { buildPlainEnglishVerdict } from '../utils/plainEnglish';

export type Stock360Tab =
  | 'valuation'
  | 'screener'
  | 'annual-reports'
  | 'financials-vault'
  | 'explorer'
  | 'analyzer';

interface Stock360BarProps {
  symbol: string;
  activeView: Stock360Tab;
  row?: MasterScreenerRow;
  onSwitchView: (view: Stock360Tab, symbol: string) => void;
  onOpenTerminal?: (symbol: string) => void;
  onOpenCompareDrawer: () => void;
}

const TONE_TEXT: Record<'emerald' | 'blue' | 'amber' | 'red', string> = {
  emerald: 'text-emerald-700 dark:text-emerald-300',
  blue: 'text-blue-700 dark:text-blue-300',
  amber: 'text-amber-700 dark:text-amber-300',
  red: 'text-red-700 dark:text-red-300',
};

export const Stock360Bar: React.FC<Stock360BarProps> = ({
  symbol,
  activeView,
  row,
  onSwitchView,
  onOpenTerminal,
  onOpenCompareDrawer,
}) => {
  const { hasSymbol, toggleSymbol } = useWatchlist();
  const { compareSymbols, hasCompare, toggleCompare } = useCompareList();

  const starred = hasSymbol(symbol);
  const compared = hasCompare(symbol);
  const verdict = row ? buildPlainEnglishVerdict(row) : null;

  const views: Array<{
    id: Stock360Tab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'valuation', label: 'Valuation', icon: Scale },
    { id: 'screener', label: '9-Investor', icon: Award },
    { id: 'annual-reports', label: 'Annual', icon: FileText },
    { id: 'financials-vault', label: 'Vault', icon: Database },
    { id: 'explorer', label: 'Chart', icon: CandlestickChart },
    { id: 'analyzer', label: 'ICT/SMC', icon: Crosshair },
  ];

  return (
    <div className="border border-slate-200 dark:border-[#243044] rounded-sm bg-white dark:bg-[#000000] px-2.5 py-1 space-y-1 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-[11px]">
          <span className="font-bold text-amber-600 dark:text-amber-400 tracking-wide">
            {symbol}
          </span>
          {row && (
            <>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[170px]">
                {row.companyName}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                |
              </span>
              <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {row.ltp !== null ? `Rs ${row.ltp.toFixed(0)}` : '—'}
              </span>
              {row.changePct !== null && (
                <span
                  className={`text-[10px] font-semibold tabular-nums ${
                    row.changePct > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : row.changePct < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                  }`}
                >
                  {row.changePct >= 0 ? '+' : ''}
                  {row.changePct.toFixed(1)}%
                </span>
              )}
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden sm:inline">
                |
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase hidden sm:inline">
                {row.sector}
              </span>
              {row.mutualFund && row.mutualFund.fundsHoldingCount > 0 && (
                <span
                  title={`Held by ${row.mutualFund.fundsHoldingCount}/${row.mutualFund.totalSchemesInMonth} Mutual Funds (${row.mutualFund.latestMonthLabel ?? ''})`}
                  className={`text-[10px] font-semibold whitespace-nowrap ${
                    row.mutualFund.isTopHolding
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  · {row.mutualFund.topHoldingLabel ?? `MF ${row.mutualFund.fundsHoldingCount}`}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 shrink-0">
          {onOpenTerminal && (
            <button
              type="button"
              onClick={() => onOpenTerminal(symbol)}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase rounded-sm bg-amber-500 hover:bg-amber-400 text-black transition-colors whitespace-nowrap shrink-0"
            >
              <span>360 &lt;GO&gt;</span>
            </button>
          )}
          <div className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-sm border border-slate-200 dark:border-[#1f293b] bg-slate-50 dark:bg-[#06090f]">
            {views.map((v) => {
              const Icon = v.icon;
              const isActive = activeView === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSwitchView(v.id, symbol)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase rounded-sm transition-colors whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'border-amber-500 bg-amber-500 text-black'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-[#0c121d] hover:text-slate-900 dark:hover:text-amber-300'
                  }`}
                >
                  <Icon className="w-2.5 h-2.5" />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => toggleSymbol(symbol)}
            title={starred ? 'Remove from Watchlist' : 'Add to Watchlist'}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
              starred
                ? 'border-amber-500/50 bg-amber-950/40 text-amber-300'
                : 'border-slate-200 dark:border-[#1c2638] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <Star className={`w-3 h-3 ${starred ? 'fill-amber-400 text-amber-400' : ''}`} />
            <span>{starred ? 'WATCHED' : 'WATCH'}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleCompare(symbol)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border transition-colors whitespace-nowrap shrink-0 ${
              compared
                ? 'border-sky-500/60 bg-sky-950/50 text-sky-300'
                : 'border-slate-200 dark:border-[#1c2638] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900'
            }`}
          >
            <GitCompare className="w-3 h-3" />
            <span>{compared ? 'CMP' : '+CMP'}</span>
          </button>

          {compareSymbols.length >= 2 && (
            <button
              type="button"
              onClick={onOpenCompareDrawer}
              className="px-1.5 py-0.5 text-[10px] font-bold rounded-sm bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
            >
              CMP({compareSymbols.length})
            </button>
          )}
        </div>
      </div>

      {verdict && row && (
        <div className="pt-1 border-t border-slate-100 dark:border-[#151e2e] flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className={`font-bold uppercase shrink-0 ${TONE_TEXT[verdict.tone]}`}>
              {verdict.actionCue}:
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate">{verdict.summary}</span>
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            MSTR <span className="text-slate-200">{row.masterScore.toFixed(0)}</span> · HLTH{' '}
            <span className="text-slate-200">{row.valuation.valuationHealthScore?.toFixed(0) ?? '—'}</span> · MOS{' '}
            <span
              className={
                (row.valuation.marginOfSafetyPct ?? 0) >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }
            >
              {row.valuation.marginOfSafetyPct !== null
                ? `${row.valuation.marginOfSafetyPct >= 0 ? '+' : ''}${row.valuation.marginOfSafetyPct.toFixed(1)}%`
                : '—'}
            </span>{' '}
            · 10X <span className="text-slate-200">{row.tenX.tenXScore.toFixed(0)}</span>
            {row.mutualFund && row.mutualFund.fundsHoldingCount > 0
              ? ` · MF ${row.mutualFund.fundsHoldingCount}/${row.mutualFund.totalSchemesInMonth}`
              : ''}
          </div>
        </div>
      )}
    </div>
  );
};
