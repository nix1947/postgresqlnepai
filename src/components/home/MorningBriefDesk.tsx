import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Briefcase,
  Calendar,
  CandlestickChart,
  CheckCircle2,
  Compass,
  Crosshair,
  Flame,
  Layers,
  RefreshCw,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import type {
  CatalystCalendarResponse,
  MasterScreenerRow,
} from '../../types/fundamental';
import type { ArmedPyramidTranche } from '../../types/liveMarket';
import type { HomepagePulseResponse } from '../../types/market';
import type {
  ConcentratedCorePick,
  ProAlphaOverviewResponse,
} from '../../types/proAlpha';
import { buildPlainEnglishVerdict } from '../../utils/plainEnglish';

interface MorningBriefDeskProps {
  proAlpha: ProAlphaOverviewResponse | null;
  loadingProAlpha: boolean;
  homepagePulse: HomepagePulseResponse | null;
  catalysts: CatalystCalendarResponse | null;
  masterRows: MasterScreenerRow[];
  onRefreshProAlpha: () => void;
  onOpenValuation: (symbol: string) => void;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenProAlpha?: () => void;
  onOpenPatternFinder?: (symbol?: string) => void;
  onOpenPortfolioDesk?: () => void;
  onJumpToPulseTab?: () => void;
}

function fmtRs(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toFixed(digits)}`;
}

function fmtCr(npr: number | null | undefined, digits = 1): string {
  if (npr === null || npr === undefined || !Number.isFinite(npr)) return '—';
  return `Rs ${(npr / 1e7).toFixed(digits)} Cr`;
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function toneTextClass(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return 'text-slate-500 dark:text-slate-400';
  }
  if (v > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (v < 0) return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const MorningBriefDesk: React.FC<MorningBriefDeskProps> = ({
  proAlpha,
  loadingProAlpha,
  homepagePulse,
  catalysts,
  masterRows,
  onRefreshProAlpha,
  onOpenValuation,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenProAlpha,
  onOpenPatternFinder,
  onOpenPortfolioDesk,
  onJumpToPulseTab,
}) => {
  const [queueTab, setQueueTab] = useState<'trades' | 'confluence'>('trades');
  const [shieldTab, setShieldTab] = useState<'wash' | 'distribution' | 'lockin'>('wash');
  const [buyingSymbol, setBuyingSymbol] = useState<string | null>(null);
  const [syncingTriggers, setSyncingTriggers] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  const masterBySymbol = useMemo(
    () => new Map(masterRows.map((r) => [r.symbol.toUpperCase(), r])),
    [masterRows]
  );

  // Investor + Trader Confluence candidates: clean valuation + active trend/flow
  const investorConfluence = useMemo(() => {
    return [...masterRows]
      .filter(
        (r) =>
          r.hasFundamentalData &&
          !r.fundamentals.lockInOverhangFlag &&
          r.fundamentals.regulatoryStanding !== 'Alert' &&
          (r.valuation.marginOfSafetyPct ?? -99) >= 5 &&
          (r.valuation.pe === null || (r.valuation.pe > 0 && r.valuation.pe <= 45)) &&
          r.liquidity.avgTurnover20Cr >= 0.4 &&
          r.ltp !== null &&
          r.ltp > 0
      )
      .sort((a, b) => {
        const scoreA =
          (a.valuation.marginOfSafetyPct ?? 0) * 0.55 +
          a.liquidity.playerInterestScore * 0.35 +
          a.technical.technicalScore * 0.35 +
          (a.valuation.fdSpreadPct ?? 0) * 1.4;
        const scoreB =
          (b.valuation.marginOfSafetyPct ?? 0) * 0.55 +
          b.liquidity.playerInterestScore * 0.35 +
          b.technical.technicalScore * 0.35 +
          (b.valuation.fdSpreadPct ?? 0) * 1.4;
        return scoreB - scoreA;
      })
      .slice(0, 6);
  }, [masterRows]);

  // Fundamental traps & lock-in overhangs for the Risk Shield
  const lockInAndTrapRows = useMemo(() => {
    const recentLocks = (catalysts?.lockInEvents ?? [])
      .filter(
        (e): e is typeof e & { daysRemaining: number } =>
          typeof e.daysRemaining === 'number' && e.daysRemaining >= -21 && e.daysRemaining <= 60
      )
      .sort((a, b) => a.daysRemaining - b.daysRemaining)
      .slice(0, 5);

    const activeTraps = [...masterRows]
      .filter(
        (r) =>
          r.hasFundamentalData &&
          r.liquidity.avgTurnover20Cr >= 0.35 &&
          ((r.valuation.pe !== null && r.valuation.pe > 75) ||
            (r.earnings.eps !== null && r.earnings.eps <= 0) ||
            r.fundamentals.lockInOverhangFlag)
      )
      .sort((a, b) => b.liquidity.avgTurnover20Cr - a.liquidity.avgTurnover20Cr)
      .slice(0, 4);

    return { recentLocks, activeTraps };
  }, [catalysts?.lockInEvents, masterRows]);

  // Top Distribution / Short traps from HomepagePulse
  const distributionWarnings = useMemo(() => {
    const unusualBear = (homepagePulse?.unusualActivity ?? [])
      .filter(
        (u) =>
          u.activityTag === 'Heavy Distribution' ||
          u.activityTag === 'Wick Churn / Trap' ||
          (u.diffPct <= -2.5 && u.turnoverMultN >= 1.3)
      )
      .slice(0, 6);
    const shortLeads = homepagePulse?.shortScripts ?? [];
    return { unusualBear, shortLeads };
  }, [homepagePulse]);

  // Sector leading vs lagging summary
  const sectorBias = useMemo(() => {
    const rows = proAlpha?.sectorMatrix ?? [];
    const sorted = [...rows].sort((a, b) => b.cleanNetSmartCr - a.cleanNetSmartCr);
    return {
      leading: sorted.filter((s) => s.cleanNetSmartCr >= 0 || s.posture === 'Leading').slice(0, 3),
      lagging: [...sorted].reverse().slice(0, 2),
    };
  }, [proAlpha?.sectorMatrix]);

  // Real Catalysts (Earnings inflections + Corporate Actions + Deadlines)
  const catalystFeed = useMemo(() => {
    const valTriggers = (catalysts?.valuationTriggers ?? []).slice(0, 3);
    const todayIso = new Date().toISOString().slice(0, 10);
    const corpActions = (catalysts?.corporateActions ?? [])
      .filter((c) => {
        const dt = c.bookClosureDate || c.agmDate || c.exDate;
        return Boolean(dt && dt >= todayIso) || c.status === 'Proposed' || c.status === 'Approved';
      })
      .sort((a, b) => {
        const da = a.bookClosureDate || a.agmDate || a.exDate || '9999-99-99';
        const db = b.bookClosureDate || b.agmDate || b.exDate || '9999-99-99';
        return da.localeCompare(db);
      })
      .slice(0, 3);
    const deadlines = (catalysts?.fiscalDeadlines ?? [])
      .filter((d) => d.daysRemaining >= -3 && d.daysRemaining <= 45)
      .slice(0, 2);
    return { valTriggers, corpActions, deadlines };
  }, [catalysts]);

  const handleArmPilotBuy = async (pick: ConcentratedCorePick) => {
    const s = pick.setup;
    const t1 = pick.tranches.find((t) => t.trancheNumber === 1);
    const shares = t1?.shares ?? pick.pilotShares;
    if (shares <= 0) return;

    const pyramidPlan: ArmedPyramidTranche[] = pick.tranches
      .filter((t): t is typeof t & { trancheNumber: 2 | 3 } => t.trancheNumber === 2 || t.trancheNumber === 3)
      .map((t) => ({
        trancheNumber: t.trancheNumber,
        label: t.label,
        shares: t.shares,
        triggerPrice: t.triggerPrice,
        stopAfterFill: t.stopAfterFill,
        minRto: 1.15,
        status: 'armed',
      }));

    setBuyingSymbol(s.symbol);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/paper-portfolios/default/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: s.symbol,
          companyName: s.name,
          sector: s.sector,
          shares,
          entryPrice: s.entryPrice,
          stopLoss: s.stopLoss,
          invalidationLevel: s.stopLoss,
          targets: [s.target1, s.target2],
          setupType: 'Early Breakout',
          confirmationTier: s.volumeGatePassed ? 'Confirmed' : 'Watch',
          methodId: 'concentrated_volume',
          methodLabel: 'Concentrated Volume + Pyramid',
          notes: `Briefing T1 Pilot (${pick.convictionWeightPct}% target weight). T2/T3 auto-pyramid armed.`,
          tags: ['Today Briefing', s.archetype],
          pyramidPlan,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      setFeedbackMsg({
        tone: 'ok',
        text: `Armed T1 Pilot for ${s.symbol}: ${shares} sh @ Rs ${s.entryPrice} (SL Rs ${s.stopLoss}, T2/T3 auto-armed).`,
      });
      onRefreshProAlpha();
    } catch (err) {
      setFeedbackMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to arm paper pilot buy.',
      });
    } finally {
      setBuyingSymbol(null);
    }
  };

  const handleSyncLiveTriggers = async () => {
    setSyncingTriggers(true);
    setFeedbackMsg(null);
    try {
      const res = await fetch('/api/paper-portfolios/default/evaluate-pyramids', {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setFeedbackMsg({
        tone: 'ok',
        text:
          json.filledCount > 0
            ? `Executed ${json.filledCount} armed T2/T3 pyramid scale-in(s) against live ticks.`
            : 'All armed T2/T3 pyramid triggers checked — waiting for price + 1.15x volume confirmation.',
      });
      onRefreshProAlpha();
    } catch (err) {
      setFeedbackMsg({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to evaluate live triggers.',
      });
    } finally {
      setSyncingTriggers(false);
    }
  };

  if (loadingProAlpha && !proAlpha) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 h-72 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
          <div className="lg:col-span-5 h-72 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
        </div>
      </div>
    );
  }

  if (!proAlpha) return null;

  const { regime, concentrationPlan, positionActions, livePositionProximity, washAlerts, stealthSignals, alphaBrokers } =
    proAlpha;

  const regimeColor =
    regime.regimeId === 'EXPANSION'
      ? 'text-emerald-700 dark:text-emerald-400'
      : regime.regimeId === 'SELECTIVE_ROTATION'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-rose-700 dark:text-rose-400';

  const summary = homepagePulse?.summary;
  const td = summary?.ticketDistribution;
  const ticketTotal = td
    ? Math.max(1, td.retailCount + td.midCount + td.hniCount + td.institutionalCount)
    : 1;
  const instHniPct = td
    ? (((td.institutionalCount + td.hniCount) / ticketTotal) * 100).toFixed(1)
    : null;

  const pressCount = positionActions.filter((p) => p.verdict === 'PYRAMID ADD').length;
  const cutCount = positionActions.filter((p) => p.verdict === 'CUT / ROTATE TO LEADER').length;
  const proxMap = new Map(livePositionProximity.map((p) => [p.posId, p]));

  return (
    <div className="space-y-4">
      {feedbackMsg && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            feedbackMsg.tone === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{feedbackMsg.text}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-[11px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. 4-Column Institutional Mandate & Pulse Strip */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-display font-bold text-slate-900 dark:text-slate-100">
              Today&apos;s Market Mandate &amp; Risk Posture
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Price {regime.asOfDate} · Floorsheet {regime.floorsheetDate ?? 'EOD Sync Pending'}
            </span>
          </div>
          {onJumpToPulseTab && (
            <button
              type="button"
              onClick={onJumpToPulseTab}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              View 14D Chart &amp; Full Heat Map →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Cell 1: Regime & Exposure Cap */}
          <div className="p-4 space-y-1.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Market Regime Governor</span>
              <span className="font-mono tabular-nums">
                {regime.aboveSma20Pct.toFixed(0)}% &gt; 20DMA
              </span>
            </div>
            <div className={`font-display text-lg font-bold tracking-tight ${regimeColor}`}>
              {regime.regimeLabel}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              Max Equity {regime.recommendedMaxExposurePct}% · Max {regime.maxOpenPositions} Core Slots
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              {regime.tacticalDirectives[0] ?? 'Size conservatively and require volume confirmation.'}
            </p>
          </div>

          {/* Cell 2: Liquidity & Institutional Participation */}
          <div className="p-4 space-y-1.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Session Liquidity &amp; Flow</span>
              <span className={`font-mono font-semibold tabular-nums ${toneTextClass(regime.turnoverVs20dPct)}`}>
                {fmtPct(regime.turnoverVs20dPct, 1)} vs 20D
              </span>
            </div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              Rs {regime.latestTurnoverCr.toFixed(1)} Cr
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              {regime.advancers} Up / {regime.decliners} Dn
              {summary ? ` · Net Tilt ${fmtPct(summary.netFlowTiltPct, 0)}` : ''}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug font-mono tabular-nums">
              {instHniPct ? `${instHniPct}% HNI/Inst tickets` : `20D Avg Rs ${regime.avg20dTurnoverCr.toFixed(1)} Cr`}
              {summary ? ` · ${summary.smartMoneyAccumCount} Accum / ${summary.smartMoneyExitCount} Exit` : ''}
            </p>
          </div>

          {/* Cell 3: Sector Tailwind & Headwind */}
          <div className="p-4 space-y-1.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Sector Capital Rotation
            </div>
            {sectorBias.leading[0] ? (
              <>
                <div className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  Lead: {sectorBias.leading[0].sector}
                </div>
                <div className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  Smart Flow {sectorBias.leading[0].cleanNetSmartCr >= 0 ? '+' : ''}
                  {sectorBias.leading[0].cleanNetSmartCr.toFixed(2)} Cr · Top:{' '}
                  <button
                    type="button"
                    onClick={() =>
                      sectorBias.leading[0].topLeaderSymbol &&
                      onInspectSymbol(sectorBias.leading[0].topLeaderSymbol)
                    }
                    className="underline font-bold"
                  >
                    {sectorBias.leading[0].topLeaderSymbol ?? '—'}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-sm font-semibold text-slate-500">Balanced rotation</div>
            )}
            {sectorBias.lagging[0] && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono tabular-nums">
                Weakest: {sectorBias.lagging[0].sector} ({sectorBias.lagging[0].cleanNetSmartCr.toFixed(2)} Cr)
              </p>
            )}
          </div>

          {/* Cell 4: Portfolio & Risk Shield Summary */}
          <div className="p-4 space-y-1.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Book Triage &amp; Trap Shield</span>
              {onOpenPortfolioDesk && (
                <button
                  type="button"
                  onClick={onOpenPortfolioDesk}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  Open Book
                </button>
              )}
            </div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {positionActions.length > 0
                ? `${positionActions.length} Open Position${positionActions.length > 1 ? 's' : ''}`
                : `${concentrationPlan.picks.length} Core Pick${concentrationPlan.picks.length === 1 ? '' : 's'} Ready`}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {positionActions.length > 0
                ? `${pressCount} Pyramid · ${cutCount} Cut/Rotate`
                : `Pilot Risk ${concentrationPlan.pilotCombinedRiskPct}% Cap · ${concentrationPlan.cashBufferPct}% Cash`}
            </div>
            <p className="text-[11px] text-rose-600 dark:text-rose-400 font-mono tabular-nums">
              {washAlerts.length} Wash Traps · {lockInAndTrapRows.recentLocks.length} Lock-in Notices
            </p>
          </div>
        </div>
      </section>

      {/* 2. Held Book Action Triage (shown immediately whenever user has open paper/tracked positions) */}
      {positionActions.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Action Required on Your Open Book ({positionActions.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Press winners on volume thrust, protect fee-breakeven stops, or rotate out of wash/lagging tape
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSyncLiveTriggers}
                disabled={syncingTriggers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingTriggers ? 'animate-spin' : ''}`} />
                <span>{syncingTriggers ? 'Syncing…' : 'Sync Live Triggers'}</span>
              </button>
              {onOpenPortfolioDesk && (
                <button
                  type="button"
                  onClick={onOpenPortfolioDesk}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>Manage Book</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left font-medium px-4 py-2">Symbol / Shares</th>
                  <th className="text-right font-medium px-3 py-2">Entry / Live</th>
                  <th className="text-right font-medium px-3 py-2">Net P&amp;L</th>
                  <th className="text-right font-medium px-3 py-2">Stop / Buffer</th>
                  <th className="text-right font-medium px-3 py-2">Next Trigger</th>
                  <th className="text-left font-medium px-3 py-2">Desk Verdict &amp; Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {positionActions.map((act) => {
                  const prox = proxMap.get(act.posId);
                  const verdictTone =
                    act.verdict === 'PYRAMID ADD'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : act.verdict === 'CUT / ROTATE TO LEADER'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-blue-600 dark:text-blue-400';

                  return (
                    <tr
                      key={act.posId}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/35"
                    >
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(act.symbol)}
                          className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {act.symbol}
                        </button>
                        <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {act.shares} sh · {act.sector}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100 font-semibold">
                          {fmtRs(act.currentPrice)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Avg {fmtRs(act.entryPrice)}
                        </div>
                      </td>
                      <td className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${toneTextClass(act.unrealizedPnlPct)}`}>
                        <div>{fmtPct(act.unrealizedPnlPct, 2)}</div>
                        <div className="text-[10px] font-normal">
                          {act.unrealizedPnlNpr >= 0 ? '+' : ''}
                          {act.unrealizedPnlNpr.toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100">
                          SL {fmtRs(act.currentStopLoss)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {prox ? `${prox.distanceToStopPct.toFixed(1)}% away` : `Trail -> ${fmtRs(act.recommendedNewStopLoss)}`}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {prox?.nextTriggerPrice ? (
                          <>
                            <div className="text-slate-900 dark:text-slate-100">
                              T{prox.nextTrancheNumber} {fmtRs(prox.nextTriggerPrice)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {fmtPct(prox.distanceToTriggerPct, 1)} away
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">No armed add</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className={`font-semibold text-[11px] ${verdictTone}`}>
                          {act.verdict}
                          {act.suggestedAddShares > 0 ? ` (+${act.suggestedAddShares} sh)` : ''}
                          {act.rotateCandidateSymbol ? ` → ${act.rotateCandidateSymbol}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1">
                          {act.rationale}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3. Main 2-Column Split: Conviction Execution Queue (7 cols) vs Risk & Trap Shield (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* LEFT: Today's Execution Queue */}
        <section className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <Crosshair className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Today&apos;s High-Conviction Execution Queue
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Volume-gated trade plans with ATR stops, fee-breakeven &amp; fundamental safety overlay
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setQueueTab('trades')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  queueTab === 'trades'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                Concentrated Trade Plans ({concentrationPlan.picks.length})
              </button>
              <button
                type="button"
                onClick={() => setQueueTab('confluence')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  queueTab === 'confluence'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                Investor + Flow Confluence ({investorConfluence.length})
              </button>
            </div>
          </div>

          {queueTab === 'trades' ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {concentrationPlan.picks.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No setups passed strict regime &amp; volume-thrust gates today. Hold cash per Regime Governor.
                </div>
              ) : (
                concentrationPlan.picks.map((pick) => {
                  const s = pick.setup;
                  const mRow = masterBySymbol.get(s.symbol);
                  const isBuying = buyingSymbol === s.symbol;
                  return (
                    <div
                      key={s.symbol}
                      className="px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            #{pick.rank}
                          </span>
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(s.symbol)}
                            className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {s.symbol}
                          </button>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {s.sector} · {s.archetype}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fmtRs(s.entryPrice, 1)}
                          </span>
                          <span className={`font-semibold ${toneTextClass(s.changePct)}`}>
                            {fmtPct(s.changePct, 2)}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            Thrust {s.turnoverThrustMult.toFixed(2)}x
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                        <div>
                          <span className="text-slate-400">SL / BE: </span>
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">
                            {fmtRs(s.stopLoss, 1)}
                          </span>
                          <span className="text-slate-400"> / {fmtRs(s.breakevenFeePrice, 1)}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">T1 / Net R:R: </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            {fmtRs(s.target1, 1)} ({s.netRrT1.toFixed(1)}R)
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Pilot / Weight: </span>
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            {pick.pilotShares} sh ({pick.convictionWeightPct}%)
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Fund: </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {mRow?.hasFundamentalData
                              ? `P/E ${mRow.valuation.pe?.toFixed(1) ?? '—'} · ROE ${mRow.fundamentals.roePct?.toFixed(0) ?? '—'}%`
                              : `Pro ${s.proScore} · Vol ${s.volumeConvictionScore}`}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-md">
                          {s.catalystNote ? `${s.catalystNote} · ` : ''}
                          {s.reasons[0] ?? pick.concentrationEdgeSummary}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleArmPilotBuy(pick)}
                            disabled={isBuying}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{isBuying ? 'Arming…' : `Arm T1 (${pick.pilotShares}sh)`}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(s.symbol)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            <Compass className="w-3 h-3" />
                            <span>360°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectInAnalyzer(s.symbol)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            <CandlestickChart className="w-3 h-3" />
                            <span>Chart</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {investorConfluence.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No scripts simultaneously meet MoS &ge; 5%, P/E &le; 45, clean lock-in status, and liquid turnover today.
                </div>
              ) : (
                investorConfluence.map((r) => {
                  const v = buildPlainEnglishVerdict(r);
                  return (
                    <div
                      key={r.symbol}
                      className="px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenValuation(r.symbol)}
                            className="font-mono text-sm font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {r.symbol}
                          </button>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {r.sector} · {v.actionCue}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fmtRs(r.ltp)}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                            MoS {fmtPct(r.valuation.marginOfSafetyPct, 0)}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <div>
                          Fair Value: <span className="font-semibold">{fmtRs(r.valuation.compositeFairValue)}</span>
                        </div>
                        <div>
                          P/E {r.valuation.pe?.toFixed(1) ?? '—'} · ROE {r.fundamentals.roePct?.toFixed(1) ?? '—'}%
                        </div>
                        <div>
                          FD Spread:{' '}
                          <span className={toneTextClass(r.valuation.fdSpreadPct)}>
                            {fmtPct(r.valuation.fdSpreadPct, 1)}
                          </span>
                        </div>
                        <div>
                          Flow {r.liquidity.playerInterestScore.toFixed(0)} · {r.technical.trendState}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400 truncate">{v.headline}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenValuation(r.symbol)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 whitespace-nowrap shrink-0"
                          >
                            <Scale className="w-3 h-3" />
                            <span>Valuation</span>
                          </button>
                          {onOpenPatternFinder && (
                            <button
                              type="button"
                              onClick={() => onOpenPatternFinder(r.symbol)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                            >
                              <CandlestickChart className="w-3 h-3" />
                              <span>Pattern</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {onOpenProAlpha && (
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {concentrationPlan.quietLeadersDeferredCount} quiet-volume stocks deferred · Sector cap max {concentrationPlan.maxPerSectorCount}/sector
              </span>
              <button
                type="button"
                onClick={onOpenProAlpha}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Open Full Concentration Desk &amp; Backtest →
              </button>
            </div>
          )}
        </section>

        {/* RIGHT: Risk Shield — Wash Traps, Distribution & Lock-In Overhangs */}
        <section className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Risk Shield: Do Not Chase Today
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Artificial broker self-cross churn, heavy distribution &amp; supply overhangs
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setShieldTab('wash')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  shieldTab === 'wash'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                Wash ({washAlerts.length})
              </button>
              <button
                type="button"
                onClick={() => setShieldTab('distribution')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  shieldTab === 'distribution'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                Dist ({distributionWarnings.unusualBear.length + distributionWarnings.shortLeads.length})
              </button>
              <button
                type="button"
                onClick={() => setShieldTab('lockin')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  shieldTab === 'lockin'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                Lock-In / Traps
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {shieldTab === 'wash' && (
              washAlerts.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No elevated same-broker self-cross churn alerts on latest floorsheet.
                </div>
              ) : (
                washAlerts.slice(0, 6).map((w) => (
                  <div
                    key={w.symbol}
                    className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(w.symbol)}
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          {w.symbol}
                        </button>
                        <span className="text-[11px] text-slate-500 truncate">{w.sector}</span>
                      </div>
                      <div className="font-mono text-xs tabular-nums shrink-0">
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {w.selfCrossPct.toFixed(1)}% Self-Cross
                        </span>
                        <span className="text-slate-400"> · {w.totalTurnoverCr.toFixed(2)} Cr</span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                      {w.riskVerdict} ({w.topPairLabel ?? 'Circular Flow'}) — {w.selfCrossTurnoverCr.toFixed(2)} Cr matched same-broker.
                    </p>
                  </div>
                ))
              )
            )}

            {shieldTab === 'distribution' && (
              distributionWarnings.unusualBear.length === 0 &&
              distributionWarnings.shortLeads.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No extreme distribution spikes detected in today&apos;s turnover tape.
                </div>
              ) : (
                <>
                  {distributionWarnings.unusualBear.map((u) => (
                    <div
                      key={`u-${u.symbol}`}
                      className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(u.symbol)}
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                        >
                          {u.symbol}{' '}
                          <span className="font-sans font-normal text-slate-500">· {u.activityTag}</span>
                        </button>
                        <div className="font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                          {fmtPct(u.diffPct, 1)} · {u.turnoverMultN.toFixed(1)}x TO
                        </div>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        LTP {fmtRs(u.ltp)} · Close in {u.closePosPct.toFixed(0)}% of day range · {fmtCr(u.turnover, 2)}
                      </div>
                    </div>
                  ))}
                  {distributionWarnings.shortLeads.slice(0, 3).map((s) => (
                    <div
                      key={`s-${s.symbol}`}
                      className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(s.symbol)}
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                        >
                          {s.symbol}{' '}
                          <span className="font-sans font-normal text-slate-500">· {s.setupLabel}</span>
                        </button>
                        <span className="font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                          {fmtPct(s.diffPct, 1)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1">
                        {s.headline}
                      </p>
                    </div>
                  ))}
                </>
              )
            )}

            {shieldTab === 'lockin' && (
              lockInAndTrapRows.recentLocks.length === 0 &&
              lockInAndTrapRows.activeTraps.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  No immediate promoter lock-in expiries or high-turnover valuation traps detected.
                </div>
              ) : (
                <>
                  {lockInAndTrapRows.recentLocks.map((l) => (
                    <div
                      key={l.id}
                      className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenValuation(l.symbol)}
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                        >
                          {l.symbol}{' '}
                          <span className="font-sans font-normal text-slate-500">
                            · {l.shareholderCategory} Lock-In
                          </span>
                        </button>
                        <span className="font-mono text-[11px] tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                          {l.unlockDate} ({l.daysRemaining >= 0 ? `in ${l.daysRemaining}d` : `${Math.abs(l.daysRemaining)}d ago`})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1">
                        {l.headline}
                      </p>
                    </div>
                  ))}
                  {lockInAndTrapRows.activeTraps.map((t) => (
                    <div
                      key={`trap-${t.symbol}`}
                      className="px-4 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenValuation(t.symbol)}
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                        >
                          {t.symbol}{' '}
                          <span className="font-sans font-normal text-slate-500">· Valuation Trap Risk</span>
                        </button>
                        <span className="font-mono text-[11px] tabular-nums text-rose-600 dark:text-rose-400 font-semibold">
                          P/E {t.valuation.pe?.toFixed(1) ?? '≤0'} · EPS {t.earnings.eps?.toFixed(1) ?? '—'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        LTP {fmtRs(t.ltp)} · MoS {fmtPct(t.valuation.marginOfSafetyPct, 0)} · 20D Avg{' '}
                        {t.liquidity.avgTurnover20Cr.toFixed(1)} Cr/d
                      </div>
                    </div>
                  ))}
                </>
              )
            )}
          </div>
        </section>
      </div>

      {/* 4. 3-Column Institutional Edge: Stealth Iceberg & Alpha Brokers · Sector Rotation · Catalysts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Column 1: Stealth Icebergs & Proven Alpha Brokers */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Stealth 60s Icebergs &amp; Alpha Brokers
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Closing absorption sweeps &amp; brokers with highest 7-day forward win rate
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {stealthSignals.slice(0, 3).map((st) => (
              <div key={st.symbol} className="px-4 py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(st.symbol)}
                    className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {st.symbol}
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                    {st.stealthBurstCount} bursts · {st.lateSweepSharePct.toFixed(0)}% late sweep
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  Smart vs Crowd:{' '}
                  <span className={toneTextClass(st.smartVsCrowdSpreadCr)}>
                    {st.smartVsCrowdSpreadCr >= 0 ? '+' : ''}
                    {st.smartVsCrowdSpreadCr.toFixed(2)} Cr
                  </span>{' '}
                  · Brokers {st.stealthBrokers.slice(0, 3).join(', ')}
                </div>
              </div>
            ))}

            {alphaBrokers.length > 0 && (
              <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Top Proven Alpha Brokers (7D Attribution)
                </div>
                {alphaBrokers.slice(0, 3).map((b) => (
                  <div
                    key={b.brokerId}
                    className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                  >
                    <span className="text-slate-800 dark:text-slate-200 font-semibold">
                      Broker #{b.brokerId} ({b.netWinRatePct.toFixed(0)}% win)
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {b.latestTopAccumSymbols.slice(0, 3).join(', ') || b.bestSymbol || '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Column 2: Sector Rotation Matrix */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Sector Capital Rotation Matrix
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Where smart-money turnover &amp; breadth above 20DMA are expanding vs draining
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {sectorBias.leading.map((sec) => (
              <div key={sec.sector} className="px-4 py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{sec.sector}</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                    {sec.cleanNetSmartCr >= 0 ? '+' : ''}
                    {sec.cleanNetSmartCr.toFixed(2)} Cr
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    {sec.aboveSma20Pct.toFixed(0)}% &gt; 20DMA · {sec.turnoverCr.toFixed(1)} Cr
                  </span>
                  {sec.topLeaderSymbol && (
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(sec.topLeaderSymbol!)}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                    >
                      Lead: {sec.topLeaderSymbol}
                    </button>
                  )}
                </div>
              </div>
            ))}

            {sectorBias.lagging.map((sec) => (
              <div key={`lag-${sec.sector}`} className="px-4 py-2.5 bg-slate-50/50 dark:bg-slate-950/30 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                    <ArrowDownRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="truncate">{sec.sector}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                    {sec.cleanNetSmartCr.toFixed(2)} Cr
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {sec.posture} · {sec.aboveSma20Pct.toFixed(0)}% &gt; 20DMA
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Column 3: Catalyst, Earnings & Compliance Radar */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Earnings Inflections &amp; Catalyst Radar
              </h4>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Quarterly blow-up inflections, corporate actions &amp; fiscal compliance windows
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {catalystFeed.valTriggers.map((vt) => (
              <div key={`vt-${vt.symbol}`} className="px-4 py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenValuation(vt.symbol)}
                    className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {vt.symbol}{' '}
                    <span className="font-sans font-normal text-slate-500">· {vt.triggerType}</span>
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                    {vt.comingQuarterDirection} · MoS {fmtPct(vt.marginOfSafetyPct, 0)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                  {vt.headline}
                </p>
              </div>
            ))}

            {catalystFeed.corpActions.map((ca) => (
              <div key={ca.id} className="px-4 py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenValuation(ca.symbol)}
                    className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                  >
                    {ca.symbol} · {ca.actionType}
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {ca.bookClosureDate || ca.agmDate || ca.exDate || ca.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1">
                  {ca.headline}
                </p>
              </div>
            ))}

            {catalystFeed.deadlines.map((dl) => (
              <div key={dl.id} className="px-4 py-2 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-700 dark:text-slate-300 truncate">{dl.title}</span>
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                  {dl.date} ({dl.daysRemaining}d)
                </span>
              </div>
            ))}

            {catalystFeed.valTriggers.length === 0 &&
              catalystFeed.corpActions.length === 0 &&
              catalystFeed.deadlines.length === 0 && (
                <div className="p-6 text-xs text-slate-500 text-center">
                  Loading catalyst &amp; earnings calendar…
                </div>
              )}
          </div>
        </section>
      </div>
    </div>
  );
};
