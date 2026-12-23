import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Flame,
  Landmark,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useSessionMode } from '../../context/SessionModeContext';
import type {
  MarketPulseResponse,
  MarketTrafficLight,
  SectorQuadrant,
} from '../../types/marketPulse';

const LIGHT_BADGE: Record<MarketTrafficLight, string> = {
  RISK_ON: 'bg-emerald-600 text-white border-emerald-700',
  SELECTIVE: 'bg-blue-600 text-white border-blue-700',
  CHOP: 'bg-amber-500 text-white border-amber-600',
  DEFENSIVE: 'bg-rose-600 text-white border-rose-700',
};

const QUADRANT_STYLE: Record<SectorQuadrant, string> = {
  Leading: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  Improving: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  Weakening: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  Lagging: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
};

function fmtSigned(v: number | null | undefined, digits = 1, suffix = '%'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

export const MarketTrendCommandBar: React.FC = () => {
  const { sessionMode } = useSessionMode();
  const [pulse, setPulse] = useState<MarketPulseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const loadPulse = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(`/api/market-trend?sessionMode=${encodeURIComponent(sessionMode)}`);
      if (!resp.ok) return;
      const json = (await resp.json()) as MarketPulseResponse;
      setPulse(json);
    } catch {
      // Keep previous reading gracefully
    } finally {
      setLoading(false);
    }
  }, [sessionMode]);

  useEffect(() => {
    void loadPulse();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPulse();
      }
    }, 90_000);
    return () => window.clearInterval(id);
  }, [loadPulse]);

  if (!pulse) {
    return null;
  }

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm">
      {/* Compact Always-Visible Command Strip */}
      <div className="max-w-[1620px] mx-auto px-4 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          {/* Traffic Light + Score + Deploy Guidance */}
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold tracking-wide shrink-0 ${LIGHT_BADGE[pulse.trafficLight]}`}
            title={pulse.actionHeadline}
          >
            <Activity className="w-3 h-3" />
            <span>{pulse.trafficLightLabel}</span>
            <span className="opacity-85 font-mono">({pulse.score})</span>
          </span>

          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
            Deploy <strong className="text-slate-900 dark:text-white">{pulse.recommendedDeployPctRange}</strong>
            <span className="text-slate-400"> · Cash {pulse.recommendedCashPctRange}</span>
          </span>

          {/* Breadth */}
          <span className="font-mono tabular-nums whitespace-nowrap">
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{pulse.breadth.advancers}A</span>
            <span className="text-slate-400">/</span>
            <span className="text-rose-700 dark:text-rose-400 font-semibold">{pulse.breadth.decliners}D</span>
            <span className="text-slate-400 ml-1">({pulse.breadth.breadthPct.toFixed(0)}%)</span>
          </span>

          {/* Turnover Pulse */}
          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
            Rs {pulse.liquidity.turnoverCr.toFixed(0)} Cr
            {pulse.volumeProjectionFactor && pulse.volumeProjectionFactor > 1 && (
              <span className="text-blue-600 dark:text-blue-400 ml-1">
                (proj {pulse.liquidity.projectedTurnoverCr.toFixed(0)})
              </span>
            )}
            {pulse.liquidity.turnoverRatioVs20d !== null && (
              <span className="text-slate-400 ml-1">
                · {pulse.liquidity.turnoverRatioVs20d.toFixed(2)}×
              </span>
            )}
          </span>

          {/* NRB Macro Liquidity */}
          {pulse.macro.status !== 'NO_DATA' && (
            <span
              className={`inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap ${
                pulse.macro.status === 'SUPPORTIVE'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : pulse.macro.status === 'TIGHT'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-600 dark:text-slate-300'
              }`}
              title={pulse.macro.summary}
            >
              <Landmark className="w-3 h-3 shrink-0" />
              {pulse.macro.cdRatioPct !== null && <span>CD {pulse.macro.cdRatioPct.toFixed(1)}%</span>}
              {pulse.macro.interbankRatePct !== null && (
                <span>· IB {pulse.macro.interbankRatePct.toFixed(2)}%</span>
              )}
            </span>
          )}

          {/* Hot Sectors */}
          {pulse.hotSectors.length > 0 && (
            <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 whitespace-nowrap">
              <Flame className="w-3 h-3 text-amber-500 shrink-0" />
              <span className="font-medium">
                {pulse.hotSectors.map((s) => `${s.sector} (${fmtSigned(s.avgChangePct, 1)})`).join(' · ')}
              </span>
            </span>
          )}

          {/* FTD / Distribution Day Alert Chips */}
          {pulse.turnSignals.ftdDetected && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
              title={pulse.turnSignals.ftdNote ?? 'Follow-Through Day detected'}
            >
              <TrendingUp className="w-3 h-3" />
              <span>FTD Rally Start</span>
            </span>
          )}
          {pulse.turnSignals.distributionAlertLevel === 'HIGH' && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-[10px] font-semibold text-rose-700 dark:text-rose-300"
              title={pulse.turnSignals.topWarning ?? 'Heavy distribution'}
            >
              <ShieldAlert className="w-3 h-3" />
              <span>{pulse.turnSignals.distributionDays25d} Dist Days</span>
            </span>
          )}
          {pulse.turnSignals.distributionAlertLevel === 'WATCH' && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
              title={pulse.turnSignals.topWarning ?? 'Watch distribution days'}
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{pulse.turnSignals.distributionDays25d} Dist Days</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadPulse()}
            className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Refresh market pulse"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <span>{expanded ? 'Hide Sectors' : 'Trend & Sectors'}</span>
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Expandable Full Trend + Sector Rotation Drawer */}
      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="max-w-[1620px] mx-auto px-4 sm:px-6 py-3 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                {pulse.actionHeadline}
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {pulse.activeSessionMode} · {pulse.tradingDate ?? 'No date'} · {pulse.historySessions} session(s) in DB
              </div>
            </div>

            {pulse.caveat && (
              <div className="text-[10px] px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                {pulse.caveat}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {/* Trend & Breadth */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Index &amp; Market Breadth
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono tabular-nums text-[11px]">
                  <div>
                    <span className="font-sans text-slate-500">NEPSE: </span>
                    <span className="font-semibold">
                      {pulse.index.value !== null ? pulse.index.value.toFixed(1) : '—'}
                    </span>{' '}
                    {pulse.index.changePct !== null && (
                      <span className={pulse.index.changePct >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                        ({fmtSigned(pulse.index.changePct, 2)})
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">Avg Chg: </span>
                    <span className={(pulse.index.marketAvgChangePct ?? 0) >= 0 ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                      {fmtSigned(pulse.index.marketAvgChangePct, 2)}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">&gt;EMA20: </span>
                    <span>{pulse.index.aboveEma20Pct !== null ? `${pulse.index.aboveEma20Pct.toFixed(0)}%` : '—'}</span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">&gt;EMA50: </span>
                    <span>{pulse.index.aboveEma50Pct !== null ? `${pulse.index.aboveEma50Pct.toFixed(0)}%` : '—'}</span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">5D / 20D: </span>
                    <span>{fmtSigned(pulse.index.return5dPct, 1)} / {fmtSigned(pulse.index.return20dPct, 1)}</span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">20D H/L: </span>
                    <span>
                      {pulse.breadth.new20dHighs !== null
                        ? `${pulse.breadth.new20dHighs} / ${pulse.breadth.new20dLows}`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Liquidity & NRB Macro */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Liquidity &amp; NRB Macro
                </div>
                <div className="font-mono tabular-nums text-[11px] space-y-1">
                  <div>
                    <span className="font-sans text-slate-500">Turnover Pulse: </span>
                    <span className="font-semibold">{pulse.liquidity.label}</span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">20D Avg: </span>
                    <span>
                      {pulse.liquidity.avg20dTurnoverCr !== null
                        ? `Rs ${pulse.liquidity.avg20dTurnoverCr.toFixed(0)} Cr`
                        : 'Needs ≥4 sessions'}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">NRB Macro: </span>
                    <span
                      className={
                        pulse.macro.status === 'SUPPORTIVE'
                          ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                          : pulse.macro.status === 'TIGHT'
                            ? 'text-rose-700 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-300'
                      }
                    >
                      {pulse.macro.summary}
                    </span>
                  </div>
                </div>
              </div>

              {/* Turn Signals */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Early Bottom / Top Signals
                </div>
                <div className="text-[11px] space-y-1">
                  <div>
                    <span className="text-slate-500">Distribution Days (25D): </span>
                    <span className="font-mono font-semibold">
                      {pulse.turnSignals.distributionDays25d !== null
                        ? `${pulse.turnSignals.distributionDays25d} (${pulse.turnSignals.distributionAlertLevel})`
                        : 'Needs ≥6 sessions'}
                    </span>
                  </div>
                  <div className={pulse.turnSignals.ftdDetected ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-500'}>
                    {pulse.turnSignals.ftdDetected
                      ? pulse.turnSignals.ftdNote
                      : 'No active Follow-Through Day rally trigger.'}
                  </div>
                  {pulse.turnSignals.topWarning && (
                    <div className="text-rose-700 dark:text-rose-400 font-medium">
                      {pulse.turnSignals.topWarning}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Sector Rotation Table */}
            {pulse.sectors.length > 0 && (
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-[11px] font-mono tabular-nums">
                  <thead className="bg-slate-100/80 dark:bg-slate-800/70 font-sans text-[10px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="text-left px-2.5 py-1.5">Sector</th>
                      <th className="text-left px-2 py-1.5">Quadrant</th>
                      <th className="text-right px-2 py-1.5">Today</th>
                      <th className="text-right px-2 py-1.5">5D RS</th>
                      <th className="text-right px-2 py-1.5">20D RS</th>
                      <th className="text-right px-2 py-1.5">A / D</th>
                      <th className="text-right px-2 py-1.5">Turn (Cr)</th>
                      <th className="text-right px-2.5 py-1.5">Share Surge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pulse.sectors.slice(0, 12).map((sec) => (
                      <tr key={sec.sector} className={sec.isHotSector ? 'bg-emerald-50/30 dark:bg-emerald-950/15' : ''}>
                        <td className="px-2.5 py-1.5 font-sans font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {sec.isHotSector && <Flame className="inline w-3 h-3 text-amber-500 mr-1 -mt-0.5" />}
                          {sec.sector}
                        </td>
                        <td className="px-2 py-1.5 font-sans">
                          <span className={`inline-block px-1.5 py-0.5 rounded border text-[9px] font-semibold ${QUADRANT_STYLE[sec.quadrant]}`}>
                            {sec.quadrant}
                          </span>
                        </td>
                        <td className={`px-2 py-1.5 text-right font-semibold ${sec.avgChangePct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                          {fmtSigned(sec.avgChangePct, 2)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-600 dark:text-slate-300">
                          {fmtSigned(sec.rs5dPct, 1)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-600 dark:text-slate-300">
                          {fmtSigned(sec.rs20dPct, 1)}
                        </td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          <span className="text-emerald-700 dark:text-emerald-400">{sec.advancers}</span>
                          <span className="text-slate-400">/</span>
                          <span className="text-rose-700 dark:text-rose-400">{sec.decliners}</span>
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-700 dark:text-slate-300">
                          {sec.turnoverCr.toFixed(1)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-slate-600 dark:text-slate-300">
                          {sec.turnoverSurgeRatio !== null
                            ? `${sec.turnoverSurgeRatio.toFixed(2)}×`
                            : `${sec.turnoverSharePct.toFixed(1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
