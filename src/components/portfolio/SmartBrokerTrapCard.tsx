import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import type {
  BrokerAlphaTier,
  SmartBrokerSymbolGuard,
} from '../../types/smartBrokerGuard';
import { useSessionMode } from '../../context/SessionModeContext';

interface SmartBrokerTrapCardProps {
  symbol: string;
  compact?: boolean;
  defaultExpanded?: boolean;
}

// Lightweight client-side session cache so switching tabs in 360° view is instant
const guardClientCache = new Map<string, { data: SmartBrokerSymbolGuard; fetchedAt: number }>();
const CLIENT_CACHE_TTL_MS = 120_000;

function tierTextClass(tier: BrokerAlphaTier): string {
  if (tier === 'Smart Alpha') return 'text-emerald-700 dark:text-emerald-400';
  if (tier === 'Retail Herd') return 'text-rose-700 dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-400';
}

function tierShortLabel(tier: BrokerAlphaTier): string {
  if (tier === 'Smart Alpha') return 'Smart';
  if (tier === 'Retail Herd') return 'Herd';
  return 'Neutral';
}

function fmtSignedCr(v: number): string {
  return `${v >= 0 ? '+' : '-'}Rs ${Math.abs(v).toFixed(2)} Cr`;
}

function fmtSignedPct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtShortDate(iso: string | null): string {
  if (!iso) return '—';
  return iso.length >= 10 ? iso.slice(5, 10) : iso;
}

function buildSupportTooltip(data: SmartBrokerSymbolGuard): string {
  const parts: string[] = [];
  if (data.supportLowPrice !== null && data.supportLowDate) {
    parts.push(`Swing low: Rs ${data.supportLowPrice.toFixed(1)} on ${data.supportLowDate}`);
  }
  if (data.supportToLtpFromDate) {
    parts.push(
      `Floorsheet covered: ${data.supportToLtpFromDate} → ${data.asOfDate ?? 'latest'} (${data.supportToLtpSessions}d)`
    );
  }
  if (data.supportToLtpSmartAvgCost !== null) {
    parts.push(`Smart Alpha cost: Rs ${data.supportToLtpSmartAvgCost.toFixed(1)}`);
  }
  if (data.supportToLtpAllAvgCost !== null) {
    parts.push(`All-broker VWAP: Rs ${data.supportToLtpAllAvgCost.toFixed(1)}`);
  }
  if (data.supportToLtpBasis === 'partial_window') {
    parts.push('Partial window: archived floorsheet does not yet reach back to the swing low date.');
  }
  return parts.join(' | ');
}

export const SmartBrokerTrapCard: React.FC<SmartBrokerTrapCardProps> = ({
  symbol,
  compact = false,
  defaultExpanded = false,
}) => {
  const { sessionMode } = useSessionMode();
  const sym = symbol.toUpperCase().trim();
  const cacheKey = `${sym}|${sessionMode}`;
  const [data, setData] = useState<SmartBrokerSymbolGuard | null>(() => {
    const hit = guardClientCache.get(cacheKey);
    return hit && Date.now() - hit.fetchedAt < CLIENT_CACHE_TTL_MS ? hit.data : null;
  });
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(defaultExpanded);

  useEffect(() => {
    let active = true;
    const hit = guardClientCache.get(cacheKey);
    if (hit && Date.now() - hit.fetchedAt < CLIENT_CACHE_TTL_MS) {
      setData(hit.data);
      return;
    }
    setLoading(true);
    fetch(
      `/api/floorsheet/smart-broker-guard/${encodeURIComponent(sym)}?sessionMode=${encodeURIComponent(sessionMode)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json: SmartBrokerSymbolGuard | null) => {
        if (!active || !json) return;
        guardClientCache.set(cacheKey, { data: json, fetchedAt: Date.now() });
        setData(json);
      })
      .catch(() => {
        // Non-fatal; fail quietly without noisy error walls
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sym, sessionMode, cacheKey]);

  if (loading && !data) {
    return (
      <div className="rounded border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 px-2.5 py-2 text-[11px] text-slate-500 flex items-center gap-1.5">
        <RefreshCw className="w-3 h-3 animate-spin" />
        <span>Checking smart broker flow & circular wash loops…</span>
      </div>
    );
  }

  if (!data || data.totalContracts === 0) {
    return null;
  }

  const isHighWash = data.washRiskLevel === 'High';
  const isElevatedWash = data.washRiskLevel === 'Elevated';
  const borderClass = isHighWash
    ? 'border-rose-300/80 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20'
    : isElevatedWash
      ? 'border-amber-300/80 dark:border-amber-900/70 bg-amber-50/35 dark:bg-amber-950/15'
      : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50';

  const statusTextClass = isHighWash
    ? 'text-rose-700 dark:text-rose-400'
    : isElevatedWash
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-emerald-700 dark:text-emerald-400';

  const divClass =
    data.divergenceLabel === 'Smart Accumulation'
      ? 'text-emerald-700 dark:text-emerald-400'
      : data.divergenceLabel === 'Smart Distribution' || data.divergenceLabel === 'Herd Chasing'
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-slate-600 dark:text-slate-300';

  const smartBarWidth = Math.max(4, Math.min(96, data.smartBuySharePct));

  // Ultra-calm 1-line inline strip for Decision & Risks tab
  if (compact) {
    return (
      <div className={`rounded border ${borderClass} px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums`}>
        <div className="flex items-center gap-1.5 font-sans">
          {isHighWash ? (
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : isElevatedWash ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="font-semibold text-slate-900 dark:text-slate-100">Broker Guard:</span>
          {data.isLiveLtp && (
            <span className="font-mono text-[9px] font-bold text-emerald-700 dark:text-emerald-400">
              LIVE
            </span>
          )}
          <span className={`font-semibold ${statusTextClass}`}>
            {isHighWash ? 'High Wash Risk' : isElevatedWash ? 'Wash Caution' : 'Clean Flow'} ({data.totalCircularPct.toFixed(1)}%)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
          <span>
            Smart <strong className={data.smartNetValueCr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>{fmtSignedCr(data.smartNetValueCr)}</strong>
          </span>
          <span>
            Herd <strong className={data.herdNetValueCr >= 0 ? 'text-slate-800 dark:text-slate-200' : 'text-slate-500'}>{fmtSignedCr(data.herdNetValueCr)}</strong>
          </span>
          {data.supportToLtpTop5AvgCost !== null && (
            <span title={buildSupportTooltip(data)}>
              Sup→LTP{' '}
              <strong className="text-violet-700 dark:text-violet-400">
                Rs {data.supportToLtpTop5AvgCost.toFixed(1)}
              </strong>{' '}
              <span
                className={
                  data.supportToLtpTop5PnlPct !== null && data.supportToLtpTop5PnlPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }
              >
                ({fmtSignedPct(data.supportToLtpTop5PnlPct, 1)})
              </span>
              {data.supportToLtpBasis === 'partial_window' && (
                <span className="ml-1 font-sans text-[10px] text-amber-600 dark:text-amber-400">
                  partial
                </span>
              )}
            </span>
          )}
          {data.top5BuyerAvgCost !== null && (
            <span
              title={`Last ${data.sessionsAnalyzed} archived floorsheet session${data.sessionsAnalyzed === 1 ? '' : 's'} (not swing-low anchored)`}
            >
              Top-5 ({data.sessionsAnalyzed}d) <strong>Rs {data.top5BuyerAvgCost.toFixed(1)}</strong>{' '}
              <span className={data.top5UnrealizedPnlPct !== null && data.top5UnrealizedPnlPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                ({fmtSignedPct(data.top5UnrealizedPnlPct, 1)})
              </span>
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-md border ${borderClass} p-2.5 space-y-2.5`}>
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isHighWash ? (
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : isElevatedWash ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Smart Broker &amp; Trap Guard
          </span>
          <span className={`text-[11px] font-semibold ${statusTextClass}`}>
            {isHighWash ? 'High Wash Risk' : isElevatedWash ? 'Wash Caution' : 'Clean Flow'}
          </span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data.asOfDate ?? '—'} · {data.sessionsAnalyzed}d
            {data.scoringMode === 'single_session_proxy' ? ' (proxy)' : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <span>{expanded ? 'Hide Rings & Tiers' : `Rings (${data.rings.length}) & Tiers`}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* 4 Compact KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px] font-mono tabular-nums">
        <div title={buildSupportTooltip(data)}>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <span>Sup→LTP Cost Basis</span>
            {data.supportToLtpBasis === 'partial_window' && (
              <span className="text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                partial
              </span>
            )}
          </div>
          <div className="font-semibold text-violet-700 dark:text-violet-400">
            {data.supportToLtpTop5AvgCost !== null ? `Rs ${data.supportToLtpTop5AvgCost.toFixed(1)}` : '—'}
            {data.supportToLtpTop5PnlPct !== null && (
              <span
                className={`ml-1.5 ${
                  data.supportToLtpTop5PnlPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {fmtSignedPct(data.supportToLtpTop5PnlPct, 1)}
              </span>
            )}
          </div>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
            {data.supportLowPrice !== null && data.supportLowDate
              ? `Low Rs ${data.supportLowPrice.toFixed(1)} (${fmtShortDate(data.supportLowDate)}) → LTP`
              : 'No swing low yet'}
            {data.supportToLtpBasis === 'partial_window' && data.supportToLtpFromDate
              ? ` · fs ${fmtShortDate(data.supportToLtpFromDate)} (${data.supportToLtpSessions}d)`
              : data.supportToLtpSessions > 0
                ? ` · ${data.supportToLtpSessions}d exact`
                : ''}
          </div>
        </div>

        <div>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
            Top-5 Buyer Cost ({data.sessionsAnalyzed}d)
          </div>
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {data.top5BuyerAvgCost !== null ? `Rs ${data.top5BuyerAvgCost.toFixed(1)}` : '—'}
            {data.top5UnrealizedPnlPct !== null && (
              <span
                className={`ml-1.5 ${
                  data.top5UnrealizedPnlPct >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {fmtSignedPct(data.top5UnrealizedPnlPct, 1)}
              </span>
            )}
          </div>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
            {data.costZoneLabel}
            {data.smartAlphaAvgCost !== null ? ` · Smart Rs ${data.smartAlphaAvgCost.toFixed(1)}` : ''}
          </div>
        </div>

        <div>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
            Circular Volume (Self / Pair / Triad)
          </div>
          <div className={`font-semibold ${statusTextClass}`}>
            {data.totalCircularPct.toFixed(1)}%
            <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 text-[10px]">
              ({data.selfCrossPct.toFixed(1)}% / {data.pairPingPongPct.toFixed(1)}% / {data.triadCyclePct.toFixed(1)}%)
            </span>
          </div>
          <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
            {data.rings.length > 0
              ? `Top loop: ${data.rings[0].label} (${data.rings[0].shareOfTurnoverPct.toFixed(1)}%)`
              : `${data.totalContracts.toLocaleString()} contracts · no heavy loops`}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between font-sans text-[10px] text-slate-500 dark:text-slate-400">
            <span>Smart vs Herd Net Flow</span>
            <span className={`font-semibold ${divClass}`}>{data.divergenceLabel}</span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded-full overflow-hidden bg-rose-200/80 dark:bg-rose-900/50 flex">
            <div
              className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all"
              style={{ width: `${smartBarWidth}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px]">
            <span className={data.smartNetValueCr >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
              Smart {fmtSignedCr(data.smartNetValueCr)}
            </span>
            <span className={data.herdNetValueCr >= 0 ? 'text-slate-700 dark:text-slate-300' : 'text-slate-500'}>
              Herd {fmtSignedCr(data.herdNetValueCr)}
            </span>
          </div>
        </div>
      </div>

      {/* Expandable Rings + Smart/Herd Broker Tables */}
      {expanded && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5 text-[11px]">
          {data.rings.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Detected Circular / Syndicate Loops
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
                {data.rings.map((ring, idx) => (
                  <span key={`${ring.kind}-${idx}`} className="text-slate-800 dark:text-slate-200">
                    <span className={ring.kind === 'self' ? 'text-rose-700 dark:text-rose-400 font-semibold' : 'text-amber-700 dark:text-amber-400 font-semibold'}>
                      {ring.label}
                    </span>{' '}
                    <span className="text-slate-500">
                      {ring.shareOfTurnoverPct.toFixed(1)}% · Rs {ring.matchedValueCr.toFixed(2)} Cr ({ring.contractCount} tx)
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1">
                Top Net Buyers (Tier · Avg Cost · Live PnL)
              </div>
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80 font-mono tabular-nums">
                {data.topAccumulators.map((b) => (
                  <div key={b.brokerId} className="py-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">#{b.brokerId}</span>
                      <span className={`font-sans text-[10px] font-semibold ${tierTextClass(b.tier)}`}>
                        {tierShortLabel(b.tier)}
                      </span>
                    </div>
                    <div className="text-right text-[10px] whitespace-nowrap">
                      <span className="text-slate-600 dark:text-slate-300">
                        {b.avgBuyRate !== null ? `Rs ${b.avgBuyRate.toFixed(1)}` : '—'}
                      </span>
                      <span className="mx-1 text-slate-400">·</span>
                      <span className={b.unrealizedPnlPct !== null && b.unrealizedPnlPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}>
                        {fmtSignedPct(b.unrealizedPnlPct, 1)}
                      </span>
                      <span className="mx-1 text-slate-400">·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        +{b.netValueCr.toFixed(2)}Cr
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400 mb-1">
                Top Net Sellers (Tier · Avg Sell · Net Flow)
              </div>
              <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80 font-mono tabular-nums">
                {data.topDistributors.map((b) => (
                  <div key={b.brokerId} className="py-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">#{b.brokerId}</span>
                      <span className={`font-sans text-[10px] font-semibold ${tierTextClass(b.tier)}`}>
                        {tierShortLabel(b.tier)}
                      </span>
                    </div>
                    <div className="text-right text-[10px] whitespace-nowrap">
                      <span className="text-slate-600 dark:text-slate-300">
                        {b.avgSellRate !== null ? `Rs ${b.avgSellRate.toFixed(1)}` : '—'}
                      </span>
                      <span className="mx-1 text-slate-400">·</span>
                      <span className="text-rose-700 dark:text-rose-400 font-semibold">
                        {b.netValueCr.toFixed(2)}Cr
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {data.notes.length > 0 && (
            <div className="space-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              {data.notes.map((n, i) => (
                <div key={i}>{n}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
