import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Compass,
  Crosshair,
  Download,
  Layers,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useSessionMode } from '../context/SessionModeContext';
import { usePortfolioDesk } from '../hooks/usePortfolioDesk';
import { useWatchlist } from '../hooks/useWatchlist';
import type { ArmedPyramidTranche } from '../types/liveMarket';
import type { QuarterlyReportRow, QuarterlyReportsResponse } from '../types/quarterlyReports';
import type {
  BrokerSkillStat,
  ConcentratedCorePick,
  ConcentrationStyle,
  HeldPositionActionAdvice,
  ProAlphaOverviewResponse,
  ProAlphaSetup,
} from '../types/proAlpha';
import type { StockMutualFundSignal } from '../types/mutualFund';

export interface ProAlphaDeskViewProps {
  equityOnly: boolean;
  onInspectInTerminal: (symbol: string) => void;
  onInspectBroker: (brokerId: string, date?: string) => void;
  onOpenPortfolioDesk: () => void;
}

type DeskTab = 'concentration' | 'setups' | 'microstructure' | 'brokers' | 'sectors';

const WEIGHT_BAR_COLORS = [
  'bg-blue-600 dark:bg-blue-500',
  'bg-emerald-600 dark:bg-emerald-500',
  'bg-indigo-600 dark:bg-indigo-500',
  'bg-teal-600 dark:bg-teal-500',
  'bg-amber-600 dark:bg-amber-500',
  'bg-cyan-600 dark:bg-cyan-500',
  'bg-violet-600 dark:bg-violet-500',
  'bg-slate-600 dark:bg-slate-400',
];

function fmtNpr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
}

function fmtRs(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtCr(v: number | null | undefined, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const prefix = signed && v > 0 ? '+' : '';
  return `${prefix}${v.toFixed(2)} Cr`;
}

function regimeTextClass(id: ProAlphaOverviewResponse['regime']['regimeId']): string {
  switch (id) {
    case 'PRESERVATION':
      return 'text-amber-700 dark:text-amber-400';
    case 'EXPANSION':
      return 'text-emerald-700 dark:text-emerald-400';
    default:
      return 'text-blue-700 dark:text-blue-400';
  }
}

export const ProAlphaDeskView: React.FC<ProAlphaDeskViewProps> = ({
  equityOnly,
  onInspectInTerminal,
  onInspectBroker,
  onOpenPortfolioDesk,
}) => {
  const { hasSymbol, toggleSymbol } = useWatchlist();
  const { holdings } = usePortfolioDesk();

  const PREFS_KEY = 'nepse_pro_alpha_prefs_v1';
  const loadPrefs = () => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        capitalInput?: string;
        riskInput?: string;
        concentrationSlots?: 3 | 5 | 8;
        allocationStyle?: ConcentrationStyle;
        cleanFundOnly?: boolean;
        skipHeld?: boolean;
      };
    } catch {
      return null;
    }
  };
  const initialPrefs = useMemo(() => loadPrefs(), []);

  const [capitalInput, setCapitalInput] = useState<string>(() =>
    typeof initialPrefs?.capitalInput === 'string' && initialPrefs.capitalInput.trim() !== ''
      ? initialPrefs.capitalInput
      : '1000000'
  );
  const [riskInput, setRiskInput] = useState<string>(() =>
    typeof initialPrefs?.riskInput === 'string' ? initialPrefs.riskInput : ''
  );
  const [concentrationSlots, setConcentrationSlots] = useState<3 | 5 | 8>(() =>
    initialPrefs?.concentrationSlots === 3 || initialPrefs?.concentrationSlots === 8
      ? initialPrefs.concentrationSlots
      : 5
  );
  const [allocationStyle, setAllocationStyle] = useState<ConcentrationStyle>(() =>
    initialPrefs?.allocationStyle === 'regime_capped' ? 'regime_capped' : 'concentrated'
  );
  const [cleanFundOnly, setCleanFundOnly] = useState<boolean>(() => Boolean(initialPrefs?.cleanFundOnly));
  const [skipHeld, setSkipHeld] = useState<boolean>(() => Boolean(initialPrefs?.skipHeld));
  const [activeTab, setActiveTab] = useState<DeskTab>('concentration');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [archetypeFilter, setArchetypeFilter] = useState<string>('ALL');

  const [data, setData] = useState<ProAlphaOverviewResponse | null>(null);
  const [fundamentalMap, setFundamentalMap] = useState<Map<string, QuarterlyReportRow>>(() => new Map());
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [stagingKey, setStagingKey] = useState<string | null>(null);
  const [tradeFeedback, setTradeFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [pickTooltip, setPickTooltip] = useState<{
    text: string;
    tone: 'clean' | 'risk' | 'info';
    x: number;
    y: number;
  } | null>(null);
  const { sessionMode } = useSessionMode();
  const [mfSignals, setMfSignals] = useState<Record<string, StockMutualFundSignal>>({});

  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          capitalInput,
          riskInput,
          concentrationSlots,
          allocationStyle,
          cleanFundOnly,
          skipHeld,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [capitalInput, riskInput, concentrationSlots, allocationStyle, cleanFundOnly, skipHeld]);

  useEffect(() => {
    if (!pickTooltip) return;
    const hide = () => setPickTooltip(null);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', hide, { capture: true });
  }, [pickTooltip]);

  useEffect(() => {
    fetch('/api/mutual-funds/signals')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (body?.signals) setMfSignals(body.signals as Record<string, StockMutualFundSignal>);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams({
      equityOnly: String(equityOnly),
      sessionMode,
    });
    fetch(`/api/fundamental/quarterly-reports?${qs.toString()}`)
      .then((r) => (r.ok ? (r.json() as Promise<QuarterlyReportsResponse>) : null))
      .then((body) => {
        if (!body?.rows) return;
        const map = new Map<string, QuarterlyReportRow>();
        for (const row of body.rows) {
          map.set(row.symbol.toUpperCase(), row);
        }
        setFundamentalMap(map);
      })
      .catch(() => null);
  }, [equityOnly, sessionMode]);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cap = Math.max(10_000, Math.round(Number(capitalInput) || 1_000_000));
      const riskNum = Number(riskInput);
      const qs = new URLSearchParams({
        equityOnly: String(equityOnly),
        capital: String(cap),
        slots: String(concentrationSlots),
        style: allocationStyle,
        sessionMode,
      });
      if (riskInput.trim() !== '' && Number.isFinite(riskNum) && riskNum >= 0.25 && riskNum <= 5) {
        qs.set('riskPct', String(riskNum));
      }
      const res = await fetch(`/api/pro-alpha/overview?${qs.toString()}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Failed with HTTP ${res.status}`);
      }
      const payload = (await res.json()) as ProAlphaOverviewResponse;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Pro Alpha quant desk');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, capitalInput, riskInput, concentrationSlots, allocationStyle, sessionMode]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const executePaperBuyOrder = useCallback(
    async (params: {
      symbol: string;
      companyName: string;
      sector: string;
      shares: number;
      entryPrice: number;
      stopLoss: number;
      targets: number[];
      notes: string;
      tags: string[];
      pyramidPlan?: ArmedPyramidTranche[];
    }) => {
      const res = await fetch('/api/paper-portfolios/default/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: params.symbol,
          companyName: params.companyName,
          sector: params.sector,
          shares: params.shares,
          entryPrice: params.entryPrice,
          stopLoss: params.stopLoss,
          targets: params.targets,
          methodId: 'concentrated_volume',
          methodLabel: 'Concentration Deploy',
          notes: params.notes,
          tags: params.tags,
          pyramidPlan: params.pyramidPlan,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || `Order failed (${res.status})`);
      }
    },
    []
  );

  const handleStagePaperBuy = useCallback(
    async (setup: ProAlphaSetup) => {
      setStagingKey(`setup:${setup.symbol}`);
      setTradeFeedback(null);
      try {
        await executePaperBuyOrder({
          symbol: setup.symbol,
          companyName: setup.name,
          sector: setup.sector,
          shares: setup.recommendedShares,
          entryPrice: setup.entryPrice,
          stopLoss: setup.stopLoss,
          targets: [setup.target1, setup.target2],
          notes: `Vol-Parity ${setup.recommendedShares} sh · Net R:R ${setup.netRrT1}:1 · ${setup.reasons[0] || ''}`,
          tags: ['pro-alpha', 'vol-parity'],
        });
        setTradeFeedback({
          kind: 'ok',
          text: `Executed paper buy: ${setup.recommendedShares} sh of ${setup.symbol} @ ${fmtRs(setup.entryPrice)} (SL ${fmtRs(setup.stopLoss)}, T1 ${fmtRs(setup.target1)}).`,
        });
        void fetchOverview();
      } catch (err) {
        setTradeFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Could not execute paper order',
        });
      } finally {
        setStagingKey(null);
      }
    },
    [executePaperBuyOrder, fetchOverview]
  );

  const handleDeployCoreTranche = useCallback(
    async (pick: ConcentratedCorePick, mode: 'pilot' | 'full') => {
      const s = pick.setup;
      const shares = mode === 'pilot' ? pick.pilotShares : pick.fullTargetShares;
      const t1 = Math.max(s.target1, pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.04 : s.target1);
      const t2 = Math.max(s.target2, pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.11 : s.target2);
      const armedPlan: ArmedPyramidTranche[] | undefined =
        mode === 'pilot'
          ? pick.tranches
              .filter((tr) => tr.trancheNumber === 2 || tr.trancheNumber === 3)
              .filter((tr) => tr.shares > 0)
              .map((tr) => ({
                trancheNumber: tr.trancheNumber as 2 | 3,
                label: tr.label,
                shares: tr.shares,
                triggerPrice: tr.triggerPrice,
                stopAfterFill: tr.stopAfterFill,
                minRto: 1.15,
                status: 'armed' as const,
              }))
          : undefined;
      setStagingKey(`${mode}:${s.symbol}`);
      setTradeFeedback(null);
      try {
        await executePaperBuyOrder({
          symbol: s.symbol,
          companyName: s.name,
          sector: s.sector,
          shares,
          entryPrice: s.entryPrice,
          stopLoss: s.stopLoss,
          targets: [Math.round(t1 * 10) / 10, Math.round(t2 * 10) / 10],
          notes: `Concentration #${pick.rank} (${mode === 'pilot' ? 'T1 Pilot 40% w/ T2/T3 Armed' : 'Full Conviction 100%'}) · Weight ${pick.convictionWeightPct}% · ${pick.concentrationEdgeSummary}`,
          tags: ['concentration-deploy', mode === 'pilot' ? 't1-pilot' : 'full-target'],
          pyramidPlan: armedPlan,
        });
        setTradeFeedback({
          kind: 'ok',
          text: `Deployed ${mode === 'pilot' ? 'T1 Pilot (T2/T3 auto-pyramid armed)' : 'Full Target'}: ${shares} sh of ${s.symbol} @ ${fmtRs(s.entryPrice)} (${pick.convictionWeightPct}% conviction weight, SL ${fmtRs(s.stopLoss)}).`,
        });
        void fetchOverview();
      } catch (err) {
        setTradeFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : `Could not deploy ${s.symbol}`,
        });
      } finally {
        setStagingKey(null);
      }
    },
    [executePaperBuyOrder, fetchOverview]
  );

  const handleDeployAllPilots = useCallback(async () => {
    if (!data || data.concentrationPlan.picks.length === 0) return;
    setStagingKey('basket:pilots');
    setTradeFeedback(null);
    const executed: string[] = [];
    const failed: string[] = [];

    for (const pick of data.concentrationPlan.picks) {
      const s = pick.setup;
      const t1 = Math.max(s.target1, pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.04 : s.target1);
      const t2 = Math.max(s.target2, pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.11 : s.target2);
      const armedPlan: ArmedPyramidTranche[] = pick.tranches
        .filter((tr) => (tr.trancheNumber === 2 || tr.trancheNumber === 3) && tr.shares > 0)
        .map((tr) => ({
          trancheNumber: tr.trancheNumber as 2 | 3,
          label: tr.label,
          shares: tr.shares,
          triggerPrice: tr.triggerPrice,
          stopAfterFill: tr.stopAfterFill,
          minRto: 1.15,
          status: 'armed' as const,
        }));
      try {
        await executePaperBuyOrder({
          symbol: s.symbol,
          companyName: s.name,
          sector: s.sector,
          shares: pick.pilotShares,
          entryPrice: s.entryPrice,
          stopLoss: s.stopLoss,
          targets: [Math.round(t1 * 10) / 10, Math.round(t2 * 10) / 10],
          notes: `Basket T1 Pilot #${pick.rank} (${pick.convictionWeightPct}% target weight, T2/T3 armed) · ${pick.concentrationEdgeSummary}`,
          tags: ['concentration-deploy', 'basket-pilot'],
          pyramidPlan: armedPlan,
        });
        executed.push(`${s.symbol} (${pick.pilotShares} sh)`);
      } catch (err) {
        failed.push(`${s.symbol}: ${err instanceof Error ? err.message : 'failed'}`);
      }
    }

    if (executed.length > 0 && failed.length === 0) {
      setTradeFeedback({
        kind: 'ok',
        text: `Deployed T1 Pilot Basket (${executed.length} orders w/ T2/T3 armed): ${executed.join(', ')}.`,
      });
    } else if (executed.length > 0) {
      setTradeFeedback({
        kind: 'ok',
        text: `Partial Pilot Basket (${executed.length} ok, ${failed.length} skipped): ${executed.join(', ')} | Skipped: ${failed[0]}`,
      });
    } else {
      setTradeFeedback({
        kind: 'err',
        text: `Pilot basket blocked: ${failed[0] || 'Insufficient cash or portfolio rule limit'}`,
      });
    }
    setStagingKey(null);
    void fetchOverview();
  }, [data, executePaperBuyOrder, fetchOverview]);

  const handleEvaluateLivePyramids = useCallback(async () => {
    setStagingKey('eval:pyramids');
    setTradeFeedback(null);
    try {
      const res = await fetch('/api/paper-portfolios/default/evaluate-pyramids', {
        method: 'POST',
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        filledCount?: number;
        filled?: Array<{ symbol: string; trancheNumber: number; sharesAdded: number; fillPrice: number; newStopLoss: number }>;
      };
      if (!res.ok) throw new Error(body.error || 'Failed to evaluate live triggers');
      if (body.filled && body.filled.length > 0) {
        const msg = body.filled
          .map((f) => `${f.symbol} T${f.trancheNumber} +${f.sharesAdded}sh @ ${fmtRs(f.fillPrice)} (SL -> ${fmtRs(f.newStopLoss)})`)
          .join(', ');
        setTradeFeedback({ kind: 'ok', text: `Auto-pyramid triggered: ${msg}` });
      } else {
        setTradeFeedback({
          kind: 'ok',
          text: 'Checked armed T2/T3 triggers against live tape — no breakout scale-in threshold crossed yet.',
        });
      }
      void fetchOverview();
    } catch (err) {
      setTradeFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to evaluate pyramid triggers',
      });
    } finally {
      setStagingKey(null);
    }
  }, [fetchOverview]);

  const handlePressHeldWinner = useCallback(
    async (action: HeldPositionActionAdvice) => {
      setStagingKey(`pos:${action.posId}`);
      setTradeFeedback(null);
      try {
        if (action.verdict === 'PYRAMID ADD' && action.suggestedAddShares > 0) {
          await executePaperBuyOrder({
            symbol: action.symbol,
            companyName: action.symbol,
            sector: action.sector,
            shares: action.suggestedAddShares,
            entryPrice: action.currentPrice,
            stopLoss: action.recommendedNewStopLoss,
            targets: [Math.round(action.currentPrice * 1.12 * 10) / 10],
            notes: `Pyramid Winner Add (+${action.suggestedAddShares} sh) · ${action.rationale}`,
            tags: ['concentration-deploy', 'pyramid-add'],
          });
          await fetch(`/api/paper-portfolios/default/positions/${action.posId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stopLoss: action.recommendedNewStopLoss,
              notes: `Stop ratcheted on Pyramid Add -> ${fmtRs(action.recommendedNewStopLoss)}`,
            }),
          });
          setTradeFeedback({
            kind: 'ok',
            text: `Pressed winner ${action.symbol}: added +${action.suggestedAddShares} sh @ ${fmtRs(action.currentPrice)} & raised SL to ${fmtRs(action.recommendedNewStopLoss)}.`,
          });
        } else if (action.verdict === 'CUT / ROTATE TO LEADER') {
          const res = await fetch(`/api/paper-portfolios/default/close/${action.posId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              exitReason: 'Manual Exit',
              lessonNotes: `Pro Alpha Rotation Cut: ${action.rationale}`,
            }),
          });
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) throw new Error(body.error || 'Failed to cut position');
          setTradeFeedback({
            kind: 'ok',
            text: `Closed ${action.symbol} (${action.shares} sh) to free capital${action.rotateCandidateSymbol ? ` — ready to deploy into ${action.rotateCandidateSymbol}` : ''}.`,
          });
        } else {
          const res = await fetch(`/api/paper-portfolios/default/positions/${action.posId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stopLoss: action.recommendedNewStopLoss,
              notes: `Trailing SL updated by Pro Alpha Desk -> ${fmtRs(action.recommendedNewStopLoss)}`,
            }),
          });
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) throw new Error(body.error || 'Failed to raise trailing stop');
          setTradeFeedback({
            kind: 'ok',
            text: `Raised ${action.symbol} trailing stop from ${fmtRs(action.currentStopLoss)} to ${fmtRs(action.recommendedNewStopLoss)}.`,
          });
        }
        void fetchOverview();
      } catch (err) {
        setTradeFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Position action failed',
        });
      } finally {
        setStagingKey(null);
      }
    },
    [executePaperBuyOrder, fetchOverview]
  );

  const isFundHardRisk = useCallback(
    (sym: string): { blocked: boolean; label: string | null; row: QuarterlyReportRow | undefined } => {
      const row = fundamentalMap.get(sym.toUpperCase());
      if (!row) return { blocked: false, label: null, row: undefined };
      if (row.coreQuality.flag === 'Data Anomaly') {
        return { blocked: true, label: 'Data Anomaly', row };
      }
      if (row.balanceSheetRisk.isHardRisk || row.balanceSheetRisk.flag === 'Severe Risk') {
        return { blocked: true, label: row.balanceSheetRisk.flag, row };
      }
      return { blocked: false, label: null, row };
    },
    [fundamentalMap]
  );

  const isReliableTtm = (r: QuarterlyReportRow | undefined) =>
    Boolean(
      r &&
        (r.epsSource === 'reported_ttm' ||
          r.epsSource === 'computed_ttm' ||
          r.epsSource === 'annual_filing')
    );

  const portfolioExposure = useMemo(() => {
    const bySymbol = new Map<string, { shares: number; valueNpr: number; weightPct: number; sector: string }>();
    const bySector = new Map<string, { valueNpr: number; weightPct: number; count: number }>();
    if (holdings.length === 0) {
      return { bySymbol, bySector, totalValueNpr: 0, uniqueSymbols: 0 };
    }
    const priceBySym = new Map<string, { price: number; sector: string }>();
    for (const s of data?.setups ?? []) {
      if (s.close > 0) priceBySym.set(s.symbol.toUpperCase(), { price: s.close, sector: s.sector });
    }
    for (const [sym, r] of fundamentalMap.entries()) {
      if (!priceBySym.has(sym) && r.ltp && r.ltp > 0) {
        priceBySym.set(sym, { price: r.ltp, sector: r.sector });
      }
    }
    const agg = new Map<string, { shares: number; valueNpr: number; sector: string }>();
    let totalValueNpr = 0;
    for (const h of holdings) {
      const sym = h.symbol.trim().toUpperCase();
      if (!sym || !(h.shares > 0)) continue;
      const meta = priceBySym.get(sym);
      const qRow = fundamentalMap.get(sym);
      const price = meta?.price ?? (qRow?.ltp && qRow.ltp > 0 ? qRow.ltp : h.buyPrice);
      const val = h.shares * price;
      if (!(val > 0)) continue;
      totalValueNpr += val;
      const prev = agg.get(sym);
      agg.set(sym, {
        shares: (prev?.shares ?? 0) + h.shares,
        valueNpr: (prev?.valueNpr ?? 0) + val,
        sector: meta?.sector ?? qRow?.sector ?? prev?.sector ?? 'Other',
      });
    }
    if (totalValueNpr <= 0) {
      return { bySymbol, bySector, totalValueNpr: 0, uniqueSymbols: 0 };
    }
    for (const [sym, e] of agg.entries()) {
      bySymbol.set(sym, {
        shares: e.shares,
        valueNpr: e.valueNpr,
        weightPct: (e.valueNpr / totalValueNpr) * 100,
        sector: e.sector,
      });
      const prevSec = bySector.get(e.sector) ?? { valueNpr: 0, weightPct: 0, count: 0 };
      const nextVal = prevSec.valueNpr + e.valueNpr;
      bySector.set(e.sector, {
        valueNpr: nextVal,
        weightPct: (nextVal / totalValueNpr) * 100,
        count: prevSec.count + 1,
      });
    }
    return { bySymbol, bySector, totalValueNpr, uniqueSymbols: agg.size };
  }, [holdings, data?.setups, fundamentalMap]);

  const projectedSectorMap = useMemo(() => {
    const out = new Map<string, { currentPct: number; projectedPct: number }>();
    if (!data) return out;
    const basketAddBySector = new Map<string, number>();
    let totalBasketAdd = 0;
    for (const p of data.concentrationPlan.picks) {
      const add = p.pilotCostNpr || 0;
      if (!(add > 0)) continue;
      totalBasketAdd += add;
      basketAddBySector.set(
        p.setup.sector,
        (basketAddBySector.get(p.setup.sector) ?? 0) + add
      );
    }
    const denom = portfolioExposure.totalValueNpr + totalBasketAdd;
    if (denom <= 0) return out;
    const sectors = new Set<string>([
      ...portfolioExposure.bySector.keys(),
      ...basketAddBySector.keys(),
    ]);
    for (const sec of sectors) {
      const curVal = portfolioExposure.bySector.get(sec)?.valueNpr ?? 0;
      const addVal = basketAddBySector.get(sec) ?? 0;
      out.set(sec, {
        currentPct: portfolioExposure.totalValueNpr > 0 ? (curVal / portfolioExposure.totalValueNpr) * 100 : 0,
        projectedPct: ((curVal + addVal) / denom) * 100,
      });
    }
    return out;
  }, [data, portfolioExposure]);

  const buildPickWhyLine = useCallback(
    (s: ProAlphaSetup, rankLabel?: string): { text: string; tone: 'clean' | 'risk' | 'info' } => {
      const risk = isFundHardRisk(s.symbol);
      const q = risk.row;
      const parts: string[] = [];
      if (risk.blocked && risk.label) parts.push(`RISK: ${risk.label}`);
      parts.push(`Vol ${s.volumeConvictionScore}/100`);
      parts.push(`Thrust ${s.turnoverThrustMult.toFixed(1)}x`);
      if (q?.pe !== null && q?.pe !== undefined && q.pe > 0 && q.sectorAvgPe !== null && q.sectorAvgPe > 0) {
        const diff = ((q.pe - q.sectorAvgPe) / q.sectorAvgPe) * 100;
        parts.push(`P/E ${q.pe.toFixed(1)}x (${diff > 0 ? '+' : ''}${diff.toFixed(0)}% vs Ind)`);
      } else if (s.pe !== null && s.pe > 0) {
        parts.push(`P/E ${s.pe.toFixed(1)}x`);
      }
      if (q?.dividendCapacity.impliedYieldPct !== null && q?.dividendCapacity.impliedYieldPct !== undefined && q.dividendCapacity.impliedYieldPct > 0) {
        parts.push(`Yield ${q.dividendCapacity.impliedYieldPct.toFixed(1)}%`);
      }
      if (q) {
        parts.push(isReliableTtm(q) ? '4Q TTM' : `⚠ ${q.epsSourceLabel}`);
      }
      const prefix = rankLabel ? `${rankLabel} ${s.symbol}` : s.symbol;
      return {
        text: `${prefix} · ${s.archetype} · ${parts.slice(0, 5).join(' · ')}`,
        tone: risk.blocked ? 'risk' : isReliableTtm(q) ? 'clean' : 'info',
      };
    },
    [isFundHardRisk]
  );

  const filteredCorePicks = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toUpperCase();
    return data.concentrationPlan.picks.filter((p) => {
      if (cleanFundOnly && isFundHardRisk(p.setup.symbol).blocked) return false;
      if (skipHeld && portfolioExposure.bySymbol.has(p.setup.symbol.toUpperCase())) return false;
      return (
        !q ||
        p.setup.symbol.includes(q) ||
        p.setup.sector.toUpperCase().includes(q) ||
        p.setup.name.toUpperCase().includes(q)
      );
    });
  }, [data, searchQuery, cleanFundOnly, skipHeld, isFundHardRisk, portfolioExposure.bySymbol]);

  const filteredSetups = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toUpperCase();
    return data.setups.filter((s) => {
      if (archetypeFilter !== 'ALL' && s.archetype !== archetypeFilter) return false;
      if (cleanFundOnly && isFundHardRisk(s.symbol).blocked) return false;
      if (skipHeld && portfolioExposure.bySymbol.has(s.symbol.toUpperCase())) return false;
      if (
        q &&
        !s.symbol.includes(q) &&
        !s.sector.toUpperCase().includes(q) &&
        !s.name.toUpperCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, searchQuery, archetypeFilter, cleanFundOnly, skipHeld, isFundHardRisk, portfolioExposure.bySymbol]);

  const coreRiskBlockedCount = useMemo(() => {
    if (!data) return 0;
    return data.concentrationPlan.picks.filter((p) => isFundHardRisk(p.setup.symbol).blocked).length;
  }, [data, isFundHardRisk]);

  const handleExportCsv = useCallback(() => {
    const rows =
      activeTab === 'concentration'
        ? filteredCorePicks.map((p) => ({
            rank: p.rank,
            weightPct: p.convictionWeightPct,
            s: p.setup,
          }))
        : filteredSetups.map((s, idx) => ({
            rank: idx + 1,
            weightPct: s.allocationPctOfCapital,
            s,
          }));
    if (rows.length === 0) return;
    const esc = (v: string | number | null | undefined) => {
      const str = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      'Rank', 'Symbol', 'Sector', 'Archetype', 'Weight %', 'Close', 'Change %',
      'Pro Score', 'Vol Score', 'Thrust x', 'U/D Vol x', 'Entry', 'Stop Loss', 'T1', 'T2',
      'Fund. Gate', 'EPS Basis', 'P/E', 'Ind Avg P/E', 'ROE %', 'Est Div %', 'Eff Yield %',
      'Held Weight %', 'Sector Projected %',
    ];
    const lines = [
      headers.join(','),
      ...rows.map(({ rank, weightPct, s }) => {
        const risk = isFundHardRisk(s.symbol);
        const q = risk.row;
        const held = portfolioExposure.bySymbol.get(s.symbol.toUpperCase());
        const secProj = projectedSectorMap.get(s.sector);
        return [
          rank, s.symbol, s.sector, s.archetype, weightPct, s.close, s.changePct,
          s.proScore, s.volumeConvictionScore, s.turnoverThrustMult, s.upDownVol20,
          s.entryPrice, s.stopLoss, s.target1, s.target2,
          risk.blocked ? `RISK:${risk.label}` : q ? 'CLEAN' : 'UNAVAILABLE',
          q?.epsSourceLabel ?? '', q?.pe ?? s.pe ?? '', q?.sectorAvgPe ?? '', q?.roePct ?? s.roePct ?? '',
          q?.dividendCapacity.estDividendPct ?? '', q?.dividendCapacity.impliedYieldPct ?? '',
          held ? held.weightPct.toFixed(1) : '0',
          secProj ? secProj.projectedPct.toFixed(1) : '',
        ]
          .map(esc)
          .join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pro-alpha-${activeTab}-${data?.regime.asOfDate ?? 'latest'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeTab, filteredCorePicks, filteredSetups, isFundHardRisk, portfolioExposure.bySymbol, projectedSectorMap, data?.regime.asOfDate]);

  const filteredStealth = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toUpperCase();
    return data.stealthSignals.filter(
      (s) => !q || s.symbol.includes(q) || s.sector.toUpperCase().includes(q)
    );
  }, [data, searchQuery]);

  const filteredWash = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toUpperCase();
    return data.washAlerts.filter(
      (w) => !q || w.symbol.includes(q) || w.sector.toUpperCase().includes(q)
    );
  }, [data, searchQuery]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-6 space-y-3">
          <div className="h-5 w-64 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
          <div className="h-4 w-96 bg-slate-100 dark:bg-slate-800/70 rounded animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="border border-rose-200 dark:border-rose-900/60 rounded-lg bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Unable to compute Pro Alpha analytics</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400">{error}</p>
        <button
          type="button"
          onClick={() => void fetchOverview()}
          className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
        >
          Retry Calculation
        </button>
      </div>
    );
  }

  if (!data) return null;

  const {
    regime,
    dataFootprint,
    concentrationPlan,
    positionActions,
    livePositionProximity,
    walkForwardBacktest,
  } = data;
  const totalRewardToPilotRisk =
    concentrationPlan.pilotCombinedRiskNpr > 0
      ? (concentrationPlan.projectedT2ProfitNpr / concentrationPlan.pilotCombinedRiskNpr).toFixed(1)
      : '—';

  return (
    <div className="space-y-4">
      {/* 1. Regime Governor & Exposure Sizing Header */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Institutional Tape &amp; Concentration Desk</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {dataFootprint.floorsheetContractsCount.toLocaleString('en-US')} contracts ({regime.floorsheetSessionsCount} sessions)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {dataFootprint.priceRowsCount.toLocaleString('en-US')} price bars ({regime.priceSessionsCount} days)
              </span>
            </div>
            <h2 className="font-display font-bold text-xl text-slate-900 dark:text-slate-100 text-balance">
              Pro Alpha Desk —{' '}
              <span className={regimeTextClass(regime.regimeId)}>{regime.regimeLabel}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Concentrates capital into high-volume, fundamentally vetted leaders via 3-tranche winner pyramiding, floorsheet stealth slicing, self-cross wash detection, and empirical broker attribution as of{' '}
              <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {regime.asOfDate}
              </span>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Portfolio Capital (Rs)
              </label>
              <input
                type="number"
                min={10000}
                step={50000}
                value={capitalInput}
                onChange={(e) => setCapitalInput(e.target.value)}
                className="w-36 px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Risk / Trade (%)
              </label>
              <input
                type="number"
                min={0.25}
                max={5}
                step={0.25}
                placeholder={`${regime.recommendedRiskPerTradePct}`}
                value={riskInput}
                onChange={(e) => setRiskInput(e.target.value)}
                className="w-24 px-3 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Recalculate</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              title="Export active picks/setups with Quarterly Risk Gate, Eff. Yield %, and Held/Sector weight to CSV"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Clean 5-metric hairline grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Concentration Target</div>
            <div className={`font-mono text-lg font-bold tabular-nums ${regimeTextClass(regime.regimeId)}`}>
              {concentrationPlan.targetTotalEquityPct}% Equity
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {concentrationPlan.cashBufferPct}% Cash · Top {concentrationPlan.slotsRequested} Slots
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Breadth &gt; 20-DMA</div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {regime.aboveSma20Pct}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {regime.aboveSma20Count}/{regime.totalActiveStocks} stocks · {regime.aboveSma50Pct}% &gt; 50D
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Oversold / Near 52W High</div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {regime.oversoldRsi35Count} / {regime.near52wHighCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {regime.oversoldRsi35Pct}% RSI &le; 35 · {regime.momentumRsi60Count} RSI &ge; 60
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Session Turnover vs 20D</div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {regime.latestTurnoverCr.toFixed(1)} Cr
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {fmtSignedPct(regime.turnoverVs20dPct, 1)} vs {regime.avg20dTurnoverCr.toFixed(1)} Cr avg
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Day-1 Pilot Max Risk</div>
            <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtNpr(concentrationPlan.pilotCombinedRiskNpr)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {concentrationPlan.pilotCombinedRiskPct}% combined vs {fmtNpr(concentrationPlan.projectedT2ProfitNpr)} T2
            </div>
          </div>
        </div>

        {/* Tactical rules strip */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Desk Execution Rules for Current Regime</span>
          </div>
          <ul className="grid grid-cols-1 lg:grid-cols-3 gap-2 text-xs text-slate-600 dark:text-slate-400">
            {regime.tacticalDirectives.map((rule) => (
              <li key={rule} className="leading-relaxed">
                • {rule}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {tradeFeedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs ${
            tradeFeedback.kind === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
          }`}
        >
          <span>{tradeFeedback.text}</span>
          {tradeFeedback.kind === 'ok' && (
            <button
              type="button"
              onClick={onOpenPortfolioDesk}
              className="inline-flex items-center gap-1 font-semibold underline whitespace-nowrap shrink-0"
            >
              <span>Open Portfolio Desk</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 2. Workspace Tab Bar + Search / Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-x-auto max-w-full">
          {(
            [
              {
                id: 'concentration',
                label: `Concentration Deploy (${concentrationPlan.picks.length})`,
                icon: Crosshair,
              },
              { id: 'setups', label: `All Setups (${data.setups.length})`, icon: Target },
              {
                id: 'microstructure',
                label: `Stealth & Sweeps (${data.stealthSignals.length})`,
                icon: Layers,
              },
              {
                id: 'brokers',
                label: `Alpha Brokers & Wash (${data.washAlerts.length})`,
                icon: Users,
              },
              {
                id: 'sectors',
                label: `Sector Regime (${data.sectorMatrix.length})`,
                icon: SlidersHorizontal,
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCleanFundOnly((v) => !v)}
            title="Hide stocks flagged with Data Anomaly, Negative Reserve, Debt Stress, or Severe Risk in Quarterly Reports"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cleanFundOnly
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              Clean Fund.{coreRiskBlockedCount > 0 ? ` (${coreRiskBlockedCount} risk)` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSkipHeld((v) => !v)}
            title="Hide stocks you already hold in Portfolio Trade Desk to focus on fresh diversification candidates"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              skipHeld
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span>Skip Held ({portfolioExposure.uniqueSymbols})</span>
          </button>
          {activeTab === 'setups' && (
            <select
              value={archetypeFilter}
              onChange={(e) => setArchetypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Playbooks</option>
              <option value="RS Institutional Leader">RS Institutional Leader</option>
              <option value="Stealth Pullback Absorption">Stealth Pullback Absorption</option>
              <option value="Alpha Broker Divergence">Alpha Broker Divergence</option>
              <option value="Value + Flow Confluence">Value + Flow Confluence</option>
            </select>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter ticker or sector…"
              className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-44"
            />
          </div>
        </div>
      </div>

      {/* 3A. Tab 0: Concentration Deploy & 3-Tranche Winner Pyramiding */}
      {activeTab === 'concentration' && (
        <div className="space-y-4">
          {/* Controls, Capital Split & Proportional Weight Strip */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  {(
                    [
                      { slots: 3 as const, label: 'Sniper 3' },
                      { slots: 5 as const, label: 'Core 5' },
                      { slots: 8 as const, label: 'Wide 8' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.slots}
                      type="button"
                      onClick={() => setConcentrationSlots(opt.slots)}
                      className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                        concentrationSlots === opt.slots
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setAllocationStyle('concentrated')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                      allocationStyle === 'concentrated'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Concentrated Deploy
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocationStyle('regime_capped')}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                      allocationStyle === 'regime_capped'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Regime-Capped ({regime.recommendedMaxExposurePct}%)
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={stagingKey === 'basket:pilots' || concentrationPlan.picks.length === 0}
                onClick={() => void handleDeployAllPilots()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {stagingKey === 'basket:pilots'
                    ? 'Deploying Pilot Basket…'
                    : `Deploy All ${concentrationPlan.picks.length} T1 Pilots (${fmtNpr(concentrationPlan.pilotTotalDeployedNpr)})`}
                </span>
              </button>
            </div>

            {/* 5-Column Capital & Asymmetry Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Target Equity / Cash</div>
                <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {concentrationPlan.targetTotalEquityPct}% / {concentrationPlan.cashBufferPct}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {concentrationPlan.quietLeadersDeferredCount > 0
                    ? `${concentrationPlan.quietLeadersDeferredCount} quiet deferred · Max ${concentrationPlan.maxPerSectorCount}/sec`
                    : `Vol-Gated · Max ${concentrationPlan.maxPerSectorCount}/sec`}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Day-1 Pilot Capital (40%)</div>
                <div className="font-mono text-base font-bold tabular-nums text-blue-600 dark:text-blue-400">
                  {fmtNpr(concentrationPlan.pilotTotalDeployedNpr)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {concentrationPlan.pilotTotalDeployedPct}% initial outlay
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Pilot Max Stop Risk</div>
                <div className="font-mono text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">
                  {fmtNpr(concentrationPlan.pilotCombinedRiskNpr)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {concentrationPlan.pilotCombinedRiskPct}% total account risk
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Full Pyramided Size</div>
                <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtNpr(concentrationPlan.fullPyramidedCostNpr)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {concentrationPlan.fullPyramidedPct}% once winners prove
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">T2 Upside vs Pilot Risk</div>
                <div className="font-mono text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{fmtNpr(concentrationPlan.projectedT2ProfitNpr)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {totalRewardToPilotRisk}:1 asymmetric payoff
                </div>
              </div>
            </div>

            {/* Proportional Conviction Allocation Bar */}
            {concentrationPlan.picks.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Conviction Weight Split Across Core Leaders</span>
                  <span className="font-mono tabular-nums">
                    Sectors:{' '}
                    {concentrationPlan.topSectorFocus
                      .map((sf) => `${sf.sector} (${sf.weightPct}%)`)
                      .join(' · ')}
                  </span>
                </div>
                <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {concentrationPlan.picks.map((pick, idx) => (
                    <div
                      key={pick.setup.symbol}
                      style={{ width: `${Math.max(2, pick.convictionWeightPct)}%` }}
                      className={`${WEIGHT_BAR_COLORS[idx % WEIGHT_BAR_COLORS.length]} h-full border-r border-white/60 dark:border-slate-900/60`}
                      title={`${pick.setup.symbol}: ${pick.convictionWeightPct}% (${fmtNpr(pick.fullTargetCostNpr)})`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {concentrationPlan.picks.map((pick, idx) => (
                    <button
                      key={pick.setup.symbol}
                      type="button"
                      onClick={() => onInspectInTerminal(pick.setup.symbol)}
                      className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      <span
                        className={`inline-block w-2.5 h-2.5 rounded-xs ${WEIGHT_BAR_COLORS[idx % WEIGHT_BAR_COLORS.length]}`}
                      />
                      <span className="font-bold">{pick.setup.symbol}</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {pick.convictionWeightPct}%
                      </span>
                    </button>
                  ))}
                  {concentrationPlan.cashBufferPct > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      Cash Reserve {concentrationPlan.cashBufferPct}%
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Held Portfolio Press-or-Cut Advisor */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Open Position Press-or-Cut Advisor ({positionActions.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Audits open paper trades against live turnover thrust, U/D volume, and self-cross flow to tell you when to pyramid winners, trail stops, or rotate dead laggards.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPortfolioDesk}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <span>Portfolio Desk</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {positionActions.length === 0 ? (
              <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                No open paper positions in the default account yet. Deploy a T1 Pilot from the Concentration Ladder below to activate real-time pyramid scale-in alerts and trailing stop ratchets.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">Ticker</th>
                      <th className="text-left font-medium px-3 py-2">Action Verdict</th>
                      <th className="text-right font-medium px-3 py-2">Size / P&amp;L</th>
                      <th className="text-right font-medium px-3 py-2">SL → Next SL</th>
                      <th className="text-right font-medium px-3 py-2">Vol Thrust / U/D</th>
                      <th className="text-left font-medium px-3 py-2">Desk Rationale</th>
                      <th className="text-right font-medium px-4 py-2">Execute</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {positionActions.map((act) => {
                      const canPress = act.verdict === 'PYRAMID ADD' && act.suggestedAddShares > 0;
                      const canCut = act.verdict === 'CUT / ROTATE TO LEADER';
                      const canRaiseSl = act.recommendedNewStopLoss > act.currentStopLoss;
                      return (
                        <tr key={act.posId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => onInspectInTerminal(act.symbol)}
                              className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                            >
                              {act.symbol}
                            </button>
                            <div className="font-sans text-[11px] text-slate-500">{act.sector}</div>
                          </td>
                          <td
                            className={`px-3 py-2.5 font-sans font-bold whitespace-nowrap ${
                              canPress
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : canCut
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {act.verdict}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="text-slate-900 dark:text-slate-100">
                              {act.shares} sh @ {fmtRs(act.entryPrice)}
                            </div>
                            <div
                              className={
                                act.unrealizedPnlPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {fmtSignedPct(act.unrealizedPnlPct, 2)} ({fmtNpr(act.unrealizedPnlNpr)})
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="text-slate-500">{fmtRs(act.currentStopLoss)}</div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              → {fmtRs(act.recommendedNewStopLoss)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div>{act.turnoverThrustMult.toFixed(2)}x Turn</div>
                            <div className="text-[11px] text-slate-500">
                              U/D {act.upDownVol20.toFixed(2)}x · Wash {act.selfCrossPct.toFixed(1)}%
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-sans text-slate-600 dark:text-slate-400 max-w-sm">
                            {act.rationale}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {(canPress || canCut || canRaiseSl) && (
                                <button
                                  type="button"
                                  disabled={stagingKey === `pos:${act.posId}`}
                                  onClick={() => void handlePressHeldWinner(act)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 disabled:opacity-60 ${
                                    canPress
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                      : canCut
                                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                                        : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {stagingKey === `pos:${act.posId}`
                                    ? 'Working…'
                                    : canPress
                                      ? `Add +${act.suggestedAddShares} Sh`
                                      : canCut
                                        ? 'Close & Free'
                                        : 'Raise SL'}
                                </button>
                              )}
                              {canCut && act.rotateCandidateSymbol && (
                                <button
                                  type="button"
                                  onClick={() => onInspectInTerminal(act.rotateCandidateSymbol!)}
                                  className="px-2 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                                >
                                  View {act.rotateCandidateSymbol}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Live Trigger & Stop Proximity Action Tape */}
          {livePositionProximity.length > 0 && (
            <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Live T2/T3 Pyramid &amp; Stop Proximity Tape ({livePositionProximity.length} armed/open)
                </div>
                <button
                  type="button"
                  disabled={stagingKey === 'eval:pyramids'}
                  onClick={() => void handleEvaluateLivePyramids()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${stagingKey === 'eval:pyramids' ? 'animate-spin' : ''}`} />
                  <span>{stagingKey === 'eval:pyramids' ? 'Checking…' : 'Sync Live Triggers'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                {livePositionProximity.map((lp) => (
                  <div
                    key={lp.posId}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onInspectInTerminal(lp.symbol)}
                        className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                      >
                        {lp.symbol}
                      </button>{' '}
                      <span className="text-[11px] text-slate-500">{lp.statusLabel}</span>
                    </div>
                    <div className="text-right text-[11px]">
                      <div className="text-slate-700 dark:text-slate-300">
                        SL {lp.distanceToStopPct.toFixed(1)}%
                        {lp.liveRto !== null ? ` · RTO ${lp.liveRto.toFixed(1)}x` : ''}
                      </div>
                      {lp.nextTrancheNumber && lp.nextTriggerPrice ? (
                        <div className="text-blue-600 dark:text-blue-400">
                          T{lp.nextTrancheNumber} @ {fmtRs(lp.nextTriggerPrice)} ({fmtSignedPct(lp.distanceToTriggerPct, 1)})
                        </div>
                      ) : (
                        <div className="text-emerald-600 dark:text-emerald-400">Max Tranches Filled</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Concentrated Core Execution Ladder */}
          {filteredCorePicks.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              No concentrated core setups match your current filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredCorePicks.map((pick) => {
                const s = pick.setup;
                const watched = hasSymbol(s.symbol);
                const t1Target = Math.max(
                  s.target1,
                  pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.04 : s.target1
                );
                const t2Target = Math.max(
                  s.target2,
                  pick.tranches[2]?.triggerPrice ? pick.tranches[2].triggerPrice * 1.11 : s.target2
                );
                return (
                  <section
                    key={s.symbol}
                    className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    {/* Header Row */}
                    <div
                      className="p-4 flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800"
                      onMouseEnter={(e) => {
                        const info = buildPickWhyLine(s, `CORE #${pick.rank}`);
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPickTooltip({
                          text: info.text,
                          tone: info.tone,
                          x: Math.min(window.innerWidth - 20, Math.max(12, rect.left + 12)),
                          y: Math.max(8, rect.top - 32),
                        });
                      }}
                      onMouseLeave={() => setPickTooltip(null)}
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                            CORE #{pick.rank} · {pick.convictionWeightPct}% WT
                          </span>
                          <button
                            type="button"
                            onClick={() => onInspectInTerminal(s.symbol)}
                            className="font-mono font-bold text-base text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            {s.symbol}
                          </button>
                          {(() => {
                            const fRisk = isFundHardRisk(s.symbol);
                            const qRow = fRisk.row;
                            const held = portfolioExposure.bySymbol.get(s.symbol.toUpperCase());
                            const secProj = projectedSectorMap.get(s.sector);
                            return (
                              <>
                                {fRisk.blocked && fRisk.label ? (
                                  <span
                                    title={`Quarterly Reports flagged hard risk (${fRisk.label}). Avoid concentrating new capital until resolved.`}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/70"
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    RISK: {fRisk.label}
                                  </span>
                                ) : qRow ? (
                                  <span
                                    title={
                                      isReliableTtm(qRow)
                                        ? `Quarterly check clean · Consistent ${qRow.epsSourceLabel}`
                                        : 'Quarterly check clean, but EPS is single-quarter annualized — verify seasonality.'
                                    }
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                      isReliableTtm(qRow)
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
                                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/60'
                                    }`}
                                  >
                                    {isReliableTtm(qRow) ? `CLEAN · ${qRow.epsSourceLabel}` : `⚠ ${qRow.epsSourceLabel}`}
                                  </span>
                                ) : null}
                                {held && (
                                  <span
                                    title={`Already own ${held.shares.toLocaleString('en-US')} kitta (NPR ${Math.round(held.valueNpr).toLocaleString('en-US')} · ${held.weightPct.toFixed(1)}% of portfolio)`}
                                    className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200"
                                  >
                                    HELD {held.weightPct.toFixed(1)}%
                                  </span>
                                )}
                                {secProj && (portfolioExposure.totalValueNpr > 0 || secProj.projectedPct >= 35) && (
                                  <span
                                    title={`${s.sector} portfolio exposure: current ${secProj.currentPct.toFixed(1)}% → projected ${secProj.projectedPct.toFixed(1)}% after deploying pilot basket`}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                      secProj.projectedPct >= 40
                                        ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300'
                                        : secProj.projectedPct >= 35
                                          ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    Sec {secProj.currentPct.toFixed(0)}%→{secProj.projectedPct.toFixed(0)}%
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-xs">
                            {s.name}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {s.sector}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                            {s.archetype}
                          </span>
                          {mfSignals[s.symbol] && mfSignals[s.symbol].fundsHoldingCount > 0 && (
                            <>
                              <span className="text-xs text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={`text-xs font-mono font-semibold ${
                                  mfSignals[s.symbol].isTopHolding
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {mfSignals[s.symbol].topHoldingLabel ??
                                  `MF Held (${mfSignals[s.symbol].fundsHoldingCount})`}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fmtRs(s.close)}
                          </span>
                          <span
                            className={
                              s.changePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {fmtSignedPct(s.changePct, 2)}
                          </span>
                          <span>Vol Score {s.volumeConvictionScore}/100</span>
                          <span>Thrust {s.turnoverThrustMult.toFixed(2)}x</span>
                          <span>U/D Vol {s.upDownVol20.toFixed(2)}x</span>
                          <span>Close Pos {s.closePosPct.toFixed(0)}%</span>
                          {s.roePct !== null && <span>ROE {s.roePct.toFixed(1)}%</span>}
                          {(() => {
                            const qRow = fundamentalMap.get(s.symbol.toUpperCase());
                            const peVal = qRow?.pe ?? s.pe;
                            const indPe = qRow?.sectorAvgPe ?? null;
                            const effY = qRow?.dividendCapacity.impliedYieldPct ?? null;
                            return (
                              <>
                                {peVal !== null && (
                                  <span
                                    className={
                                      indPe !== null && peVal > 0 && indPe > 0
                                        ? peVal <= indPe
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-red-700 dark:text-red-400'
                                        : undefined
                                    }
                                  >
                                    P/E {peVal.toFixed(1)}x
                                    {indPe !== null && indPe > 0 ? ` (Ind ${indPe.toFixed(1)})` : ''}
                                  </span>
                                )}
                                {effY !== null && effY > 0 && (
                                  <span className="text-emerald-700 dark:text-emerald-400">
                                    Eff.Yield {effY.toFixed(2)}%
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          {s.marginOfSafetyPct !== null && (
                            <span
                              className={
                                s.marginOfSafetyPct >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500'
                              }
                            >
                              MoS {fmtSignedPct(s.marginOfSafetyPct, 0)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-right pr-2">
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            T2 Payoff / Pilot Risk
                          </div>
                          <div className="font-mono text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {pick.rewardToPilotRiskRatio}:1 ({s.proScore}/100)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSymbol(s.symbol)}
                          title={watched ? 'Remove from Watchlist' : 'Add to Watchlist'}
                          className={`p-2 rounded-md border transition-colors ${
                            watched
                              ? 'border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${watched ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectInTerminal(s.symbol)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>360° Terminal</span>
                        </button>
                        <button
                          type="button"
                          disabled={stagingKey === `pilot:${s.symbol}`}
                          onClick={() => void handleDeployCoreTranche(pick, 'pilot')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {stagingKey === `pilot:${s.symbol}`
                              ? 'Buying…'
                              : `Deploy Pilot (${pick.pilotShares})`}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={stagingKey === `full:${s.symbol}`}
                          onClick={() => void handleDeployCoreTranche(pick, 'full')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <span>
                            {stagingKey === `full:${s.symbol}`
                              ? 'Buying…'
                              : `Deploy Full (${pick.fullTargetShares})`}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* 3-Tranche Winner Pyramiding Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="text-left font-medium px-4 py-2">Tranche</th>
                            <th className="text-right font-medium px-3 py-2">Split / Shares</th>
                            <th className="text-right font-medium px-3 py-2">Trigger Price</th>
                            <th className="text-right font-medium px-3 py-2">Capital Cost</th>
                            <th className="text-right font-medium px-3 py-2">Cum. Weight</th>
                            <th className="text-right font-medium px-3 py-2">Ratcheted SL</th>
                            <th className="text-left font-medium px-4 py-2">Risk Lock Rule</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                          {pick.tranches.map((tr) => (
                            <tr key={tr.trancheNumber} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                              <td className="px-4 py-2 font-sans font-semibold text-slate-900 dark:text-slate-100">
                                T{tr.trancheNumber}: {tr.label}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {tr.portionPct}% · {tr.shares} sh
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                                {fmtRs(tr.triggerPrice)}
                              </td>
                              <td className="px-3 py-2 text-right">{fmtNpr(tr.trancheCostNpr)}</td>
                              <td className="px-3 py-2 text-right">{tr.cumulativeAllocationPct}%</td>
                              <td
                                className={`px-3 py-2 text-right font-semibold ${
                                  tr.trancheNumber === 1
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : tr.trancheNumber === 2
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {fmtRs(tr.stopAfterFill)}
                              </td>
                              <td className="px-4 py-2 font-sans text-slate-600 dark:text-slate-400">
                                {tr.stopNote}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Footer Targets & Edge Strip */}
                    <div className="px-4 py-3 bg-slate-50/60 dark:bg-slate-800/30 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 text-slate-600 dark:text-slate-400">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {pick.concentrationEdgeSummary}
                          {!s.volumeGatePassed && (
                            <span className="ml-2 text-amber-700 dark:text-amber-400">
                              (Fallback Slot: quiet current volume)
                            </span>
                          )}
                        </div>
                        {s.catalystNote && (
                          <div className="text-blue-700 dark:text-blue-400 font-medium">
                            Catalyst / Filing: {s.catalystNote}
                          </div>
                        )}
                        {s.reasons[0] && <div>+ {s.reasons[0]}</div>}
                        {s.cautions[0] && (
                          <div className="text-amber-700 dark:text-amber-400">! {s.cautions[0]}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                        <div>
                          <span className="text-[10px] font-sans text-slate-400 block">Pilot Risk</span>
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {fmtNpr(pick.pilotRiskNpr)} ({pick.pilotRiskPctOfCapital}%)
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-sans text-slate-400 block">
                            Full T1 ({fmtRs(t1Target)})
                          </span>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            +{fmtNpr(pick.fullProfitAtT1Npr)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-sans text-slate-400 block">
                            Full T2 ({fmtRs(t2Target)})
                          </span>
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            +{fmtNpr(pick.fullProfitAtT2Npr)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* Walk-Forward Historical Backtest Proof */}
          {walkForwardBacktest && (
            <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Walk-Forward Historical Proof ({walkForwardBacktest.sessionsEvaluated} NEPSE Sessions · {walkForwardBacktest.dateRange})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Zero-lookahead next-open simulation net of 0.85% round-trip NEPSE friction and 7.5% CGT. Compares Concentrated Core-{concentrationSlots} + 3-Tranche Pyramiding vs Equal-Weight 15-Stock Baseline.
                  </p>
                </div>
                <div
                  className={`font-mono text-sm font-bold tabular-nums ${
                    walkForwardBacktest.alphaSpreadPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  Alpha Spread: {fmtSignedPct(walkForwardBacktest.alphaSpreadPct, 2)}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="text-left font-medium px-4 py-2">Strategy</th>
                      <th className="text-right font-medium px-3 py-2">Net Return</th>
                      <th className="text-right font-medium px-3 py-2">Ending Equity</th>
                      <th className="text-right font-medium px-3 py-2">Trades</th>
                      <th className="text-right font-medium px-3 py-2">Win Rate</th>
                      <th className="text-right font-medium px-3 py-2">Profit Factor</th>
                      <th className="text-right font-medium px-3 py-2">Expectancy</th>
                      <th className="text-right font-medium px-3 py-2">Max Drawdown</th>
                      <th className="text-right font-medium px-4 py-2">Pyramided Wins</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {[
                      walkForwardBacktest.concentratedPyramid,
                      walkForwardBacktest.equalWeightBaseline,
                    ].map((row, idx) => (
                      <tr key={row.label} className={idx === 0 ? 'bg-blue-50/30 dark:bg-blue-950/20' : ''}>
                        <td className="px-4 py-2.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                          {row.label}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-bold ${
                            row.totalReturnPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {fmtSignedPct(row.totalReturnPct, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right">{fmtNpr(row.endingEquityNpr)}</td>
                        <td className="px-3 py-2.5 text-right">{row.tradesCount}</td>
                        <td className="px-3 py-2.5 text-right">{row.winRatePct.toFixed(1)}%</td>
                        <td className="px-3 py-2.5 text-right">
                          {row.profitFactor !== null ? `${row.profitFactor.toFixed(2)}x` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {fmtSignedPct(row.expectancyPct, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-rose-600 dark:text-rose-400">
                          -{row.maxDrawdownPct.toFixed(2)}%
                        </td>
                        <td className="px-4 py-2.5 text-right">{row.pyramidedWinnersCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {walkForwardBacktest.equityCurve.length >= 2 && (
                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Walk-Forward Equity Curve ({walkForwardBacktest.dateRange})</span>
                    <div className="flex items-center gap-4 font-mono">
                      <span className="text-blue-600 dark:text-blue-400">
                        — Concentrated Pyramid
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        -- Equal-Weight 15
                      </span>
                    </div>
                  </div>
                  {(() => {
                    const pts = walkForwardBacktest.equityCurve;
                    const vals = pts.flatMap((p) => [p.concentratedEquity, p.baselineEquity]);
                    const minV = Math.min(...vals);
                    const maxV = Math.max(...vals);
                    const span = Math.max(1, maxV - minV);
                    const W = 720;
                    const H = 84;
                    const concPath = pts
                      .map((p, idx) => {
                        const x = (idx / (pts.length - 1)) * W;
                        const y = H - ((p.concentratedEquity - minV) / span) * (H - 10) - 5;
                        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    const basePath = pts
                      .map((p, idx) => {
                        const x = (idx / (pts.length - 1)) * W;
                        const y = H - ((p.baselineEquity - minV) / span) * (H - 10) - 5;
                        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(' ');
                    return (
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full h-20 overflow-visible"
                        preserveAspectRatio="none"
                      >
                        <path
                          d={basePath}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                          className="text-slate-400 dark:text-slate-500"
                        />
                        <path
                          d={concPath}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          className="text-blue-600 dark:text-blue-400"
                        />
                      </svg>
                    );
                  })()}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* 3B. Tab 1: All Volatility-Parity Asymmetric Setups */}
      {activeTab === 'setups' && (
        <div className="space-y-3">
          {filteredSetups.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              No asymmetric setups match your current filter criteria.
            </div>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredSetups.map((s) => {
                const watched = hasSymbol(s.symbol);
                return (
                  <div key={s.symbol} className="p-4 space-y-3">
                    <div
                      className="flex flex-wrap items-start justify-between gap-3"
                      onMouseEnter={(e) => {
                        const info = buildPickWhyLine(s);
                        const rect = e.currentTarget.getBoundingClientRect();
                        setPickTooltip({
                          text: info.text,
                          tone: info.tone,
                          x: Math.min(window.innerWidth - 20, Math.max(12, rect.left + 8)),
                          y: Math.max(8, rect.top - 30),
                        });
                      }}
                      onMouseLeave={() => setPickTooltip(null)}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onInspectInTerminal(s.symbol)}
                            className="font-mono font-bold text-base text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                          >
                            {s.symbol}
                          </button>
                          {(() => {
                            const fRisk = isFundHardRisk(s.symbol);
                            const qRow = fRisk.row;
                            const held = portfolioExposure.bySymbol.get(s.symbol.toUpperCase());
                            return (
                              <>
                                {fRisk.blocked && fRisk.label ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/70">
                                    <AlertTriangle className="w-3 h-3" />
                                    {fRisk.label}
                                  </span>
                                ) : qRow ? (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      isReliableTtm(qRow)
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                                    }`}
                                  >
                                    {isReliableTtm(qRow) ? qRow.epsSourceLabel : `⚠ ${qRow.epsSourceLabel}`}
                                  </span>
                                ) : null}
                                {held && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200">
                                    HELD {held.weightPct.toFixed(1)}%
                                  </span>
                                )}
                              </>
                            );
                          })()}
                          <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-xs">
                            {s.name}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {s.sector}
                          </span>
                          <span className="text-xs text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                            {s.archetype}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {fmtRs(s.close)}
                          </span>
                          <span
                            className={
                              s.changePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {fmtSignedPct(s.changePct, 2)}
                          </span>
                          <span>20D {fmtSignedPct(s.ret20dPct, 1)}</span>
                          <span>Thrust {s.turnoverThrustMult.toFixed(2)}x</span>
                          <span>U/D Vol {s.upDownVol20.toFixed(2)}x</span>
                          <span>Vol {s.volumeConvictionScore}/100</span>
                          <span>RSI {s.rsi14.toFixed(1)}</span>
                          <span>ATR {s.atrPct.toFixed(2)}%</span>
                          {s.marginOfSafetyPct !== null && (
                            <span
                              className={
                                s.marginOfSafetyPct >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500'
                              }
                            >
                              MoS {fmtSignedPct(s.marginOfSafetyPct, 0)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-right pr-2">
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            Pro Edge Score
                          </div>
                          <div className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {s.proScore}/100
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSymbol(s.symbol)}
                          title={watched ? 'Remove from Watchlist' : 'Add to Watchlist'}
                          className={`p-2 rounded-md border transition-colors ${
                            watched
                              ? 'border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${watched ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onInspectInTerminal(s.symbol)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                        >
                          <Compass className="w-3.5 h-3.5" />
                          <span>360° Terminal</span>
                        </button>
                        <button
                          type="button"
                          disabled={stagingKey === `setup:${s.symbol}`}
                          onClick={() => void handleStagePaperBuy(s)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {stagingKey === `setup:${s.symbol}` ? 'Buying…' : `Paper Buy ${s.recommendedShares}`}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* ATR Volatility-Parity Trade Plan Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">Entry Ref</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fmtRs(s.entryPrice)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">1.5x ATR Stop</span>
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {fmtRs(s.stopLoss)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">Fee BE (+0.85%)</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {fmtRs(s.breakevenFeePrice)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          T1 ({s.netRrT1}:1 Net)
                        </span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {fmtRs(s.target1)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          T2 ({s.netRrT2}:1 Net)
                        </span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {fmtRs(s.target2)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          Vol-Parity Qty
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {s.recommendedShares} sh ({s.allocationPctOfCapital}%)
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-400 block">
                          Capital / Max Risk
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fmtNpr(s.recommendedCostNpr)} / {fmtNpr(s.riskAmountNpr)}
                        </span>
                      </div>
                    </div>

                    {/* Evidence & Cautions */}
                    <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                      <div className="space-y-0.5 text-slate-600 dark:text-slate-400">
                        {s.reasons.map((r, rIdx) => (
                          <div key={`${s.symbol}-r-${rIdx}-${r}`}>+ {r}</div>
                        ))}
                      </div>
                      {s.cautions.length > 0 && (
                        <div className="space-y-0.5 text-amber-700 dark:text-amber-400">
                          {s.cautions.map((c, cIdx) => (
                            <div key={`${s.symbol}-c-${cIdx}-${c}`}>! {c}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. Tab 2: Stealth Icebergs & Closing-Hour Sweeps */}
      {activeTab === 'microstructure' && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                Institutional Tape Forensics ({regime.floorsheetDate || regime.asOfDate})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Detects 60-second algorithmic order slicing (4+ fills inside 1.25% spread), clean final-hour (14:30–15:00 NST) sweeps vs Late VWAP, and Alpha-vs-Crowd flow divergence.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Ticker</th>
                  <th className="text-left font-medium px-3 py-2.5">Tape Signature</th>
                  <th className="text-right font-medium px-3 py-2.5">Close / %</th>
                  <th className="text-right font-medium px-3 py-2.5">60s Bursts</th>
                  <th className="text-right font-medium px-3 py-2.5">Late 14:30+ Flow</th>
                  <th className="text-right font-medium px-3 py-2.5">Late VWAP</th>
                  <th className="text-right font-medium px-3 py-2.5">Smart-Crowd</th>
                  <th className="text-right font-medium px-3 py-2.5">Self-Cross</th>
                  <th className="text-right font-medium px-4 py-2.5">Tape Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {filteredStealth.map((m) => (
                  <tr key={m.symbol} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onInspectInTerminal(m.symbol)}
                        className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                      >
                        {m.symbol}
                      </button>
                      <div className="font-sans text-[11px] text-slate-500 truncate max-w-[140px]">
                        {m.sector}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-sans">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {m.tapeSignature}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {m.stealthBrokers.length > 0
                          ? `Slicers: ${m.stealthBrokers.map((b) => `#${b}`).join(', ')}`
                          : `${m.lateBuyersCount} late buyers (${m.avgCrPerLateBuyer.toFixed(2)} Cr/broker)`}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="text-slate-900 dark:text-slate-100">{fmtRs(m.close)}</div>
                      <div
                        className={
                          m.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {fmtSignedPct(m.changePct, 2)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.stealthBurstCount}
                      </div>
                      <div className="text-[11px] text-slate-500">{fmtCr(m.stealthVolumeCr)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="text-slate-900 dark:text-slate-100">
                        {m.lateSweepSharePct.toFixed(1)}%
                      </div>
                      <div className="text-[11px] text-slate-500">{fmtCr(m.lateSweepTurnoverCr)}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div>{m.lateSweepVwap ? fmtRs(m.lateSweepVwap) : '—'}</div>
                      <div
                        className={`font-sans text-[11px] ${
                          m.closedAboveLateVwap
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {m.closedAboveLateVwap ? 'Closed >= VWAP' : 'Below VWAP'}
                      </div>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-semibold ${
                        m.smartVsCrowdSpreadCr >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtCr(m.smartVsCrowdSpreadCr, true)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-400">
                      {m.selfCrossPct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900 dark:text-slate-100">
                      {m.microstructureScore}/100
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 5. Tab 3: Empirical Broker Skill Attribution & Wash-Print Trap Radar */}
      {activeTab === 'brokers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              {
                title: 'Alpha Leader Brokers (Highest Forward Edge)',
                subtitle:
                  'Ranked by empirical forward return vs entry VWAP on net accumulations (>= Rs 15L) after 0.85% fee',
                rows: data.alphaBrokers,
                accent: 'text-emerald-600 dark:text-emerald-400',
              },
              {
                title: 'Crowd / Lagging Brokers (Lowest Forward Hit Rate)',
                subtitle:
                  'Brokers whose heavy net accumulations experienced negative forward returns — strong contrarian sell signal when they chase tops',
                rows: data.crowdBrokers,
                accent: 'text-rose-600 dark:text-rose-400',
              },
            ].map((panel) => (
              <section
                key={panel.title}
                className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    {panel.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{panel.subtitle}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left font-medium px-3 py-2">Broker</th>
                        <th className="text-right font-medium px-2 py-2">Bets</th>
                        <th className="text-right font-medium px-2 py-2">Net Win %</th>
                        <th className="text-right font-medium px-2 py-2">Avg Fwd %</th>
                        <th className="text-right font-medium px-2 py-2">Deployed</th>
                        <th className="text-left font-medium px-3 py-2">Latest Accumulation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {panel.rows.map((b: BrokerSkillStat) => (
                        <tr key={b.brokerId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() =>
                                onInspectBroker(b.brokerId, regime.floorsheetDate || undefined)
                              }
                              className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Broker #{b.brokerId}
                            </button>
                          </td>
                          <td className="px-2 py-2 text-right">{b.evaluatedPositions}</td>
                          <td className="px-2 py-2 text-right">{b.netWinRatePct.toFixed(1)}%</td>
                          <td className={`px-2 py-2 text-right font-semibold ${panel.accent}`}>
                            {fmtSignedPct(b.avgForwardReturnPct, 2)}
                          </td>
                          <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-400">
                            {b.totalDeployedCr.toFixed(1)} Cr
                          </td>
                          <td className="px-3 py-2">
                            {b.latestTopAccumSymbols.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {b.latestTopAccumSymbols.map((sym) => (
                                  <button
                                    key={sym}
                                    type="button"
                                    onClick={() => onInspectInTerminal(sym)}
                                    className="text-slate-800 dark:text-slate-200 hover:text-blue-600 underline"
                                  >
                                    {sym}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>

          {/* Self-Cross & Wash-Print Trap Radar */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <div>
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  Self-Cross &amp; Artificial Volume Trap Radar ({regime.floorsheetDate || regime.asOfDate})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Stocks where a high share of daily turnover came from identical buyer &amp; seller broker IDs or a single reciprocal pair. Avoid chasing breakouts on artificial volume.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Ticker</th>
                    <th className="text-left font-medium px-3 py-2.5">Risk Verdict</th>
                    <th className="text-right font-medium px-3 py-2.5">Self-Cross %</th>
                    <th className="text-right font-medium px-3 py-2.5">Self-Cross Cr</th>
                    <th className="text-right font-medium px-3 py-2.5">Total Turn Cr</th>
                    <th className="text-right font-medium px-3 py-2.5">Top Pair %</th>
                    <th className="text-left font-medium px-4 py-2.5">Forensic Finding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {filteredWash.map((w) => (
                    <tr key={w.symbol} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onInspectInTerminal(w.symbol)}
                          className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400"
                        >
                          {w.symbol}
                        </button>
                        <div className="font-sans text-[11px] text-slate-500">{w.sector}</div>
                      </td>
                      <td
                        className={`px-3 py-2.5 font-sans font-semibold ${
                          w.riskVerdict === 'Severe Artificial Churn'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {w.riskVerdict}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                        {w.selfCrossPct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right">{w.selfCrossTurnoverCr.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right">{w.totalTurnoverCr.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right">
                        {w.reciprocalPairPct.toFixed(1)}%
                        {w.topPairLabel && (
                          <div className="font-sans text-[10px] text-slate-400">{w.topPairLabel}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-sans text-slate-600 dark:text-slate-400">
                        {w.explanation}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* 6. Tab 4: Sector Regime & Capital Rotation Matrix */}
      {activeTab === 'sectors' && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              Sector Breadth, Alpha Broker Flow &amp; Leadership Matrix
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Shows which sectors actually hold structure above 20-DMA with positive smart-broker accumulation rather than dead-cat bounces.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Sector</th>
                  <th className="text-left font-medium px-3 py-2.5">Posture</th>
                  <th className="text-right font-medium px-3 py-2.5">&gt; 20-DMA %</th>
                  <th className="text-right font-medium px-3 py-2.5">5D Avg %</th>
                  <th className="text-right font-medium px-3 py-2.5">20D Avg %</th>
                  <th className="text-right font-medium px-3 py-2.5">Turnover Cr</th>
                  <th className="text-right font-medium px-3 py-2.5">Alpha Net Cr</th>
                  <th className="text-right font-medium px-3 py-2.5">Avg Self-Cross</th>
                  <th className="text-left font-medium px-4 py-2.5">RS Leader</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {data.sectorMatrix.map((sec) => (
                  <tr key={sec.sector} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-sans font-semibold text-slate-900 dark:text-slate-100">
                      {sec.sector}{' '}
                      <span className="font-mono text-[11px] font-normal text-slate-400">
                        ({sec.stockCount})
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2.5 font-sans font-semibold ${
                        sec.posture === 'Leading'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : sec.posture === 'Rotating In'
                            ? 'text-blue-600 dark:text-blue-400'
                            : sec.posture === 'Weak / Avoid'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {sec.posture}
                    </td>
                    <td className="px-3 py-2.5 text-right">{sec.aboveSma20Pct.toFixed(1)}%</td>
                    <td
                      className={`px-3 py-2.5 text-right ${
                        sec.avgRet5dPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtSignedPct(sec.avgRet5dPct, 2)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right ${
                        sec.avgRet20dPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtSignedPct(sec.avgRet20dPct, 2)}
                    </td>
                    <td className="px-3 py-2.5 text-right">{sec.turnoverCr.toFixed(1)} Cr</td>
                    <td
                      className={`px-3 py-2.5 text-right font-semibold ${
                        sec.cleanNetSmartCr >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtCr(sec.cleanNetSmartCr, true)}
                    </td>
                    <td className="px-3 py-2.5 text-right">{sec.avgSelfCrossPct.toFixed(1)}%</td>
                    <td className="px-4 py-2.5">
                      {sec.topLeaderSymbol ? (
                        <button
                          type="button"
                          onClick={() => onInspectInTerminal(sec.topLeaderSymbol!)}
                          className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {sec.topLeaderSymbol}{' '}
                          <span className="font-normal text-slate-500">
                            ({fmtSignedPct(sec.topLeaderRet20dPct, 1)})
                          </span>
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {pickTooltip && (
        <div
          style={{ left: `${pickTooltip.x}px`, top: `${pickTooltip.y}px` }}
          className={`fixed z-50 pointer-events-none px-2.5 py-1 rounded shadow-lg border text-[11px] font-medium whitespace-nowrap max-w-[92vw] truncate ${
            pickTooltip.tone === 'risk'
              ? 'bg-red-950/95 text-red-100 border-red-700'
              : pickTooltip.tone === 'clean'
                ? 'bg-emerald-950/95 text-emerald-100 border-emerald-700'
                : 'bg-slate-900/95 text-slate-100 border-slate-700'
          }`}
        >
          {pickTooltip.text}
        </div>
      )}
    </div>
  );
};
