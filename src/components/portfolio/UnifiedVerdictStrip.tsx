import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MinusCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  UnifiedDecisionVerdict,
  UnifiedVerdictAction,
  UnifiedVoteStatus,
} from '../../types/tradeDesk';

interface UnifiedVerdictStripProps {
  verdict?: UnifiedDecisionVerdict | null;
}

const ACTION_STYLE: Record<UnifiedVerdictAction, string> = {
  BUY: 'bg-emerald-600 text-white border-emerald-700',
  ADD: 'bg-emerald-600 text-white border-emerald-700',
  HOLD: 'bg-blue-600 text-white border-blue-700',
  TRIM: 'bg-amber-500 text-white border-amber-600',
  WAIT: 'bg-amber-500 text-white border-amber-600',
  AVOID: 'bg-rose-600 text-white border-rose-700',
};

const VOTE_CARD_STYLE: Record<UnifiedVoteStatus, string> = {
  BULL: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30',
  NEUTRAL: 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40',
  BEAR: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30',
  NO_DATA: 'border-dashed border-slate-300 dark:border-slate-700 bg-transparent',
};

const VOTE_TEXT_STYLE: Record<UnifiedVoteStatus, string> = {
  BULL: 'text-emerald-700 dark:text-emerald-400',
  NEUTRAL: 'text-slate-700 dark:text-slate-300',
  BEAR: 'text-rose-700 dark:text-rose-400',
  NO_DATA: 'text-slate-400 dark:text-slate-500',
};

function renderVoteIcon(status: UnifiedVoteStatus) {
  if (status === 'BULL') return <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />;
  if (status === 'BEAR') return <XCircle className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />;
  return <MinusCircle className={`w-3 h-3 shrink-0 ${status === 'NO_DATA' ? 'text-slate-400' : 'text-amber-600 dark:text-amber-400'}`} />;
}

export const UnifiedVerdictStrip: React.FC<UnifiedVerdictStripProps> = ({ verdict }) => {
  if (!verdict) return null;

  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-2.5 space-y-2">
      {/* Top Row: Action Badge + Consensus + NEPSE Net R:R + Event Countdowns */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold tracking-wide ${ACTION_STYLE[verdict.action]}`}
          >
            {verdict.action}
          </span>
          {verdict.trapDowngraded && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
              title={verdict.trapReason ?? 'Downgraded by risk guard'}
            >
              <ShieldAlert className="w-3 h-3 shrink-0" />
              <span>{verdict.rawAction} → {verdict.action}</span>
            </span>
          )}
          <span className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">{verdict.bullVotes}B</span>
            {' / '}
            <span className="text-slate-500">{verdict.neutralVotes}N</span>
            {' / '}
            <span className="font-semibold text-rose-700 dark:text-rose-400">{verdict.bearVotes}R</span>
            <span className="text-slate-400 ml-1.5">
              · {verdict.convictionScore}% · {verdict.dataVotesCount}/{verdict.totalVotes} data
            </span>
          </span>
          {verdict.marketSizeMultiplier !== null && verdict.marketSizeMultiplier !== undefined && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${
                verdict.marketSizeMultiplier >= 0.9
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                  : verdict.marketSizeMultiplier >= 0.65
                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              }`}
              title={`Recommended position sizing multiplier based on market regime${verdict.marketRegimeBadge?.sectorQuadrant ? ` and ${verdict.marketRegimeBadge.sectorQuadrant} sector` : ''}`}
            >
              Size {verdict.marketSizeMultiplier.toFixed(2)}x
            </span>
          )}
          {verdict.spikeRisk && verdict.spikeRisk.level !== 'NONE' && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                verdict.spikeRisk.level === 'HIGH'
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
              }`}
              title={verdict.spikeRisk.summary}
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>{verdict.spikeRisk.level === 'HIGH' ? 'Fake Spike Risk' : 'Spike Caution'}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono tabular-nums">
          {verdict.netRrAfterCosts !== null && (
            <span
              className={`px-1.5 py-0.5 rounded border font-semibold ${
                verdict.netRrAfterCosts >= 2
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                  : verdict.netRrAfterCosts >= 1.4
                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              }`}
              title={`Net Reward ${verdict.netRewardPct ?? '—'}% vs Net Risk ${verdict.netRiskPct ?? '—'}% after NEPSE broker slab, SEBON 0.015%, DP Rs 25×2, and ${verdict.cgtRatePct}% CGT`}
            >
              Net R:R {verdict.netRrAfterCosts.toFixed(2)}x (after fees+{verdict.cgtRatePct}% CGT)
            </span>
          )}
          {verdict.events.slice(0, 2).map((ev) => (
            <span
              key={`${ev.kind}-${ev.date}`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-semibold ${
                ev.severity === 'danger'
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : ev.severity === 'warn'
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
              title={ev.detail}
            >
              <CalendarClock className="w-3 h-3 shrink-0" />
              <span>{ev.label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* 6-Vote Consensus Grid with Per-Vote Data Freshness */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {verdict.votes.map((vote) => (
          <div
            key={vote.id}
            className={`rounded border px-2 py-1.5 min-w-0 ${VOTE_CARD_STYLE[vote.status]}`}
            title={`${vote.label}: ${vote.summary} (${vote.freshness})`}
          >
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 min-w-0">
                {renderVoteIcon(vote.status)}
                <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {vote.label}
                </span>
              </div>
              <span className={`text-[9px] font-mono uppercase font-semibold shrink-0 ${VOTE_TEXT_STYLE[vote.status]}`}>
                {vote.status === 'NO_DATA' ? 'N/A' : vote.status}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-700 dark:text-slate-300 truncate">
              {vote.summary}
            </div>
            <div className="text-[9px] font-mono text-slate-400 dark:text-slate-500 truncate">
              {vote.freshness}
            </div>
          </div>
        ))}
      </div>

      {/* 1-Line Why & 1-Line Risk */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-[11px] leading-snug">
        <div className="text-emerald-800 dark:text-emerald-300 min-w-0 truncate" title={verdict.whyBuy}>
          <span className="font-semibold">Why: </span>
          <span>{verdict.whyBuy}</span>
        </div>
        <div
          className={`flex items-center gap-1 min-w-0 truncate ${
            verdict.trapDowngraded
              ? 'text-amber-800 dark:text-amber-300 font-medium'
              : 'text-rose-700 dark:text-rose-300'
          }`}
          title={verdict.keyRisk}
        >
          {verdict.trapDowngraded && <AlertTriangle className="w-3 h-3 shrink-0" />}
          <span className="font-semibold">Risk: </span>
          <span className="truncate">{verdict.keyRisk}</span>
        </div>
      </div>
    </div>
  );
};
