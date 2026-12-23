import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useSessionMode } from '../../context/SessionModeContext';
import type { AutoLabCoachPicksReport, AutoLabPlanId } from '../../types/strategyAutoLab';

interface CoachPicksPanelProps {
  onSelectPlanTab: (planId: AutoLabPlanId) => void;
  onOpenAutoLab: () => void;
  onInspectSymbol?: (symbol: string) => void;
  refreshSignal?: string | number;
}

export const CoachPicksPanel: React.FC<CoachPicksPanelProps> = ({
  onSelectPlanTab,
  onOpenAutoLab,
  onInspectSymbol,
  refreshSignal,
}) => {
  const { sessionMode } = useSessionMode();
  const [data, setData] = useState<AutoLabCoachPicksReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLessons, setShowLessons] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);

  const loadPicks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/trade-desk/coach-picks?horizon=weekly&sessionMode=${encodeURIComponent(sessionMode)}`
      );
      const json = (await res.json()) as AutoLabCoachPicksReport & { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Coach Picks');
    } finally {
      setLoading(false);
    }
  }, [sessionMode]);

  useEffect(() => {
    void loadPicks();
  }, [loadPicks, refreshSignal]);

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 px-4 py-3 text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        Running Self-Improving Win-Rate Coach filter on today&apos;s setups...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/20 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
        Coach Picks unavailable: {error}
      </div>
    );
  }

  if (!data) return null;

  const { learnedProfile } = data;
  const isBuy = data.decision === 'SELECTIVE_BUY';

  return (
    <div
      className={`rounded-xl border shadow-sm overflow-hidden ${
        isBuy
          ? 'border-emerald-300 dark:border-emerald-800/80 bg-white dark:bg-slate-900'
          : 'border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-900'
      }`}
    >
      {/* Header banner clearly separated from standard scanner */}
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-start justify-between gap-3 ${
          isBuy
            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30'
            : 'border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/25'
        }`}
      >
        <div className="space-y-1 min-w-[240px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold uppercase tracking-wide">
              <Brain className="w-3 h-3" />
              Separate Coach Picks
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                isBuy
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              }`}
            >
              {isBuy ? (
                <>
                  <CheckCircle2 className="w-3 h-3" />
                  High-Conviction Buy Only
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3 h-3" />
                  Hold Cash — No Force Buy
                </>
              )}
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {data.asOfDate}
            </span>
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{data.headline}</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {data.plainEnglishSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <button
            type="button"
            onClick={() => void loadPicks()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            title="Re-evaluate with latest self-feedback"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Re-check
          </button>
          <button
            type="button"
            onClick={onOpenAutoLab}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
          >
            <span>Open Coach Lab</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Self-Learned Filter Rule Strip */}
      <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
          <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          Buy Bar: <strong className="text-slate-900 dark:text-white">≥{learnedProfile.minBuyConfidencePct}%</strong>
          {learnedProfile.minBuyConfidencePct > learnedProfile.baseMinBuyConfidencePct && (
            <span className="text-amber-600 dark:text-amber-400">(raised from {learnedProfile.baseMinBuyConfidencePct}%)</span>
          )}
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          Min R:R: <strong className="text-slate-900 dark:text-white">{learnedProfile.minRewardRiskRatio.toFixed(1)}R</strong>
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          Market Mode: <strong className="text-slate-900 dark:text-white">{learnedProfile.marketModeLabel}</strong>
        </span>
        <span className="text-slate-600 dark:text-slate-300">
          Past WR:{' '}
          <strong className="text-slate-900 dark:text-white">
            {learnedProfile.overallWinRatePct !== null ? `${learnedProfile.overallWinRatePct.toFixed(1)}%` : '—'}
          </strong>{' '}
          ({learnedProfile.sampleClosedCount} closed)
        </span>
        <span className="text-slate-500 dark:text-slate-400 ml-auto">
          Screened {data.screenedCount} setups · Skipped {data.skippedCount}
        </span>
      </div>

      {/* Main content: High-Conviction Buy Candidates OR Hold Cash + Watch List */}
      <div className="p-4 space-y-3">
        {data.buyPicks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.buyPicks.map((pick) => (
              <div
                key={`${pick.symbol}-${pick.planId}`}
                className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onInspectSymbol?.(pick.symbol)}
                      className="text-base font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      {pick.symbol}
                    </button>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {pick.sector} · {pick.planLabel}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                      {pick.adjustedConvictionPct}%
                    </div>
                    <div className="text-[10px] text-slate-500">Conviction</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-emerald-100 dark:border-emerald-900/40">
                  <div>
                    <div className="font-sans text-[10px] text-slate-400">Entry</div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      {pick.entryPrice.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-rose-500">Stop Loss</div>
                    <div className="font-semibold text-rose-600 dark:text-rose-400">
                      {pick.stopLoss.toFixed(1)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-emerald-600">Target 1</div>
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {pick.target1.toFixed(1)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                  {pick.plainEnglishWhy}
                </div>

                <ul className="space-y-0.5 text-[10px] text-emerald-800 dark:text-emerald-300">
                  {pick.reasonsPassed.slice(0, 3).map((r, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0 mt-0.5" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>

                <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-emerald-200/60 dark:border-emerald-900/40">
                  <span className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                    Net R:R {pick.netRewardRisk !== null ? `${pick.netRewardRisk.toFixed(2)}R` : '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPlanTab(pick.planId)}
                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Open in {pick.planLabel.split(' ')[0]} →
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong>Why staying in cash is smart today:</strong> The regular scanner lists below
              still show stocks to study, but <em>none</em> of them cleared my self-learned win-rate
              filter right now. I will automatically unlock picks when breadth improves or a rare
              high-conviction setup appears.
            </div>
          </div>
        )}

        {/* Watch-only near-misses */}
        {data.watchList.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-blue-500" />
              On Coach Watchlist (Close — Wait for Better Entry or Stronger Market)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {data.watchList.map((w) => (
                <div
                  key={`watch-${w.symbol}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectSymbol?.(w.symbol)}
                      className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                    >
                      {w.symbol}
                    </button>
                    <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                      {w.adjustedConvictionPct}%
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {w.planLabel} · R:R {w.netRewardRisk !== null ? `${w.netRewardRisk.toFixed(1)}R` : '—'}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                    {w.reasonsBlocked[0] ?? 'Waiting for higher conviction'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Expandable Self-Feedback & Skipped Reasons */}
        <div className="flex flex-wrap gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
          <button
            type="button"
            onClick={() => setShowLessons((v) => !v)}
            className="inline-flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            {showLessons ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            What I learned from past trades ({learnedProfile.feedbackLessons.length})
          </button>
          {data.skippedExamples.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSkipped((v) => !v)}
              className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-400 hover:underline"
            >
              {showSkipped ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              Why I skipped {data.skippedCount} weaker stock{data.skippedCount === 1 ? '' : 's'}
            </button>
          )}
        </div>

        {showLessons && (
          <div className="rounded-lg border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
            <div className="font-semibold text-indigo-900 dark:text-indigo-200">
              {learnedProfile.selfReviewSummary}
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[11px]">
              {learnedProfile.feedbackLessons.map((lesson, idx) => (
                <li key={idx}>{lesson}</li>
              ))}
            </ul>
          </div>
        )}

        {showSkipped && data.skippedExamples.length > 0 && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-1.5 text-[11px]">
            {data.skippedExamples.map((s) => (
              <div key={`skip-${s.symbol}`} className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800 dark:text-slate-100">{s.symbol}</strong>{' '}
                  ({s.adjustedConvictionPct}%, {s.planLabel}): {s.reasonsBlocked[0] ?? 'Below conviction bar'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
