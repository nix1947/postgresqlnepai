import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import type { SmartBrokerLeaderboardResponse } from '../../types/smartBrokerGuard';
import { WatchlistStarButton } from '../common/WatchlistStarButton';
import { useSessionMode } from '../../context/SessionModeContext';

interface SmartBrokerLeaderboardPanelProps {
  onSelectSymbol: (symbol: string, date?: string) => void;
}

export const SmartBrokerLeaderboardPanel: React.FC<SmartBrokerLeaderboardPanelProps> = ({
  onSelectSymbol,
}) => {
  const { sessionMode } = useSessionMode();
  const [data, setData] = useState<SmartBrokerLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/floorsheet/smart-broker-leaderboard?sessionMode=${encodeURIComponent(sessionMode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: SmartBrokerLeaderboardResponse | null) => {
        if (active && json) setData(json);
      })
      .catch(() => {
        // Non-fatal
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionMode]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-500 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>Computing Smart Alpha tiers &amp; circular broker rings…</span>
      </div>
    );
  }

  if (!data || data.brokers.length === 0) return null;

  const highWashCount = data.topWashRiskSymbols.filter((s) => s.washRiskLevel === 'High').length;
  const smartTop = data.brokers.filter((b) => b.tier === 'Smart Alpha').slice(0, 6);
  const herdTop = data.brokers.filter((b) => b.tier === 'Retail Herd').slice(-6).reverse();

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 space-y-3">
      {/* Calm single-row summary header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Smart Broker &amp; Trap Guard</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
            <span>
              <strong className="text-emerald-700 dark:text-emerald-400">{data.tierCounts.smartAlpha}</strong> Smart Alpha
            </span>
            <span>
              <strong>{data.tierCounts.neutral}</strong> Neutral
            </span>
            <span>
              <strong className="text-rose-700 dark:text-rose-400">{data.tierCounts.retailHerd}</strong> Herd
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className={highWashCount > 0 ? 'text-rose-700 dark:text-rose-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>
              {highWashCount} High Wash Alerts
            </span>
            <span className="text-slate-400">
              ({data.totalContractsAnalyzed.toLocaleString()} tx · {data.sessionsAnalyzed}d
              {data.scoringMode === 'single_session_proxy' ? ' proxy' : ''})
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
        >
          <span>{expanded ? 'Hide Traps & Tiers' : 'Show Traps & Tiers'}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{data.caveat}</p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Market-wide Circular Wash Traps */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>Top Circular / Wash-Risk Stocks</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums text-[11px]">
                {data.topWashRiskSymbols.slice(0, 8).map((s) => (
                  <div
                    key={s.symbol}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectSymbol(s.symbol, data.asOfDate ?? undefined)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSymbol(s.symbol, data.asOfDate ?? undefined);
                      }
                    }}
                    className="w-full py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 px-1 rounded cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <WatchlistStarButton symbol={s.symbol} size="xs" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{s.symbol}</span>
                      <span className="text-[10px] text-slate-500 truncate">
                        {s.topRingLabel ?? 'Mixed loops'}
                      </span>
                    </div>
                    <div className="whitespace-nowrap flex items-center gap-2">
                      <span className="text-[10px] text-slate-500">
                        Rs {s.totalTurnoverCr.toFixed(2)}Cr
                      </span>
                      <span
                        className={`font-semibold ${
                          s.washRiskLevel === 'High'
                            ? 'text-rose-700 dark:text-rose-400'
                            : s.washRiskLevel === 'Elevated'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {s.totalCircularPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Smart Alpha Accumulated Stocks */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Top Smart-Alpha Net Accumulated</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums text-[11px]">
                {data.topSmartAccumSymbols.slice(0, 8).map((s) => (
                  <div
                    key={s.symbol}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectSymbol(s.symbol, data.asOfDate ?? undefined)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectSymbol(s.symbol, data.asOfDate ?? undefined);
                      }
                    }}
                    className="w-full py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 px-1 rounded cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <WatchlistStarButton symbol={s.symbol} size="xs" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{s.symbol}</span>
                      <span className="font-sans text-[10px] text-slate-500 truncate">
                        {s.divergenceLabel}
                      </span>
                    </div>
                    <div className="whitespace-nowrap flex items-center gap-2">
                      {s.supportToLtpTop5AvgCost !== null && (
                        <span
                          title={`Support low Rs ${s.supportLowPrice?.toFixed(1) ?? '—'} (${s.supportLowDate ?? '—'}) → LTP${s.supportToLtpBasis === 'partial_window' ? ' (partial window)' : ''}`}
                          className="text-[10px] text-violet-700 dark:text-violet-400"
                        >
                          Sup {s.supportToLtpTop5AvgCost.toFixed(0)}
                          {s.supportToLtpBasis === 'partial_window' ? '*' : ''}
                        </span>
                      )}
                      {s.top5BuyerAvgCost !== null && (
                        <span
                          title={`Last ${data.sessionsAnalyzed}d Top-5 buyer average cost`}
                          className="text-[10px] text-slate-500"
                        >
                          Top5 {s.top5BuyerAvgCost.toFixed(0)}
                        </span>
                      )}
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        +{s.smartNetValueCr.toFixed(2)}Cr
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Broker Tier Lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1">
                Leading Smart Alpha Brokers
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums text-[11px]">
                {smartTop.map((b) => (
                  <div key={b.brokerId} className="py-1 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">#{b.brokerId}</span>
                      <span className="ml-2 font-sans text-[10px] text-slate-500">
                        Score {b.alphaScore}
                        {b.topNetBuySymbol ? ` · Top ${b.topNetBuySymbol}` : ''}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {b.winRatePct !== null
                        ? `${b.winRatePct.toFixed(0)}% WR · ${b.avgForwardRoiPct !== null && b.avgForwardRoiPct >= 0 ? '+' : ''}${b.avgForwardRoiPct?.toFixed(1)}%`
                        : `Ticket Rs ${(b.avgTicketRs / 1000).toFixed(0)}k · Self ${b.selfMatchPct.toFixed(1)}%`}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400 mb-1">
                Lowest-Ranked / Retail Herd Brokers
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums text-[11px]">
                {herdTop.map((b) => (
                  <div key={b.brokerId} className="py-1 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">#{b.brokerId}</span>
                      <span className="ml-2 font-sans text-[10px] text-slate-500">
                        Score {b.alphaScore}
                        {b.topNetBuySymbol ? ` · Top ${b.topNetBuySymbol}` : ''}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {b.winRatePct !== null
                        ? `${b.winRatePct.toFixed(0)}% WR · ${b.avgForwardRoiPct !== null && b.avgForwardRoiPct >= 0 ? '+' : ''}${b.avgForwardRoiPct?.toFixed(1)}%`
                        : `Ticket Rs ${(b.avgTicketRs / 1000).toFixed(0)}k · Self ${b.selfMatchPct.toFixed(1)}%`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
