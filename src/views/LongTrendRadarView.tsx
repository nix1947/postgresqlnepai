import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BookmarkPlus,
  CheckCircle2,
  Download,
  RefreshCw,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type {
  BigMoveTier,
  LongTrendCandidate,
  LongTrendReport,
  LongTrendStage,
} from '../../server/tradeDesk/longTrendEngine';
import { computeRiskPositionSize } from '../utils/paperAnalytics';
import { calcNepseBuyCost, calcNepseSellProceeds } from '../utils/nepseFees';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';

interface LongTrendReportWithMeta extends LongTrendReport {
  filteredCount?: number;
  sectorMix?: Record<string, number>;
  diversifiedApplied?: boolean;
}

interface LongTrendRadarViewProps {
  onInspectSymbol: (symbol: string) => void;
  onInspectStockFloorSheet?: (symbol: string) => void;
  onOpenPortfolio?: () => void;
}

type SetupViewId =
  | 'actionable_20'
  | 'Prime 20–40%+ Setup'
  | 'Launchpad Coil (20%+)'
  | 'blue_sky'
  | 'Deep-Base Reversal'
  | '20%+ Trend Ride'
  | 'all';

const SETUP_VIEWS: Array<{ id: SetupViewId; label: string; hint: string }> = [
  { id: 'actionable_20', label: 'All 20%+ Setups', hint: 'Every non-extended setup with >= 20% measured upside' },
  { id: 'Prime 20–40%+ Setup', label: 'Prime 20–40%+', hint: 'Highest-conviction >= 25% upside with <= 8% stop risk' },
  { id: 'Launchpad Coil (20%+)', label: 'Launchpad Coils', hint: 'Tight VCP squeezes ready to expand 20%+' },
  { id: 'blue_sky', label: 'Blue-Sky Breakouts', hint: 'Near or above period highs with minimal overhead resistance' },
  { id: 'Deep-Base Reversal', label: 'Deep-Base Reversals', hint: 'Reclaiming EMA20 with >= 22% headroom to prior high' },
  { id: '20%+ Trend Ride', label: 'Trend Rides', hint: 'Active trend setups with >= 20% measured runway' },
  { id: 'all', label: 'Entire Market', hint: 'Include <20% and extended stocks for comparison' },
];

function tierTextTone(tier: BigMoveTier): string {
  switch (tier) {
    case 'Prime 20–40%+ Setup':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Launchpad Coil (20%+)':
      return 'text-indigo-700 dark:text-indigo-400';
    case 'Deep-Base Reversal':
      return 'text-teal-700 dark:text-teal-400';
    case '20%+ Trend Ride':
      return 'text-blue-700 dark:text-blue-400';
    case 'Extended / Avoid':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function regimeTone(label: string): string {
  if (label === 'Confirmed Uptrend') {
    return 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200';
  }
  if (label === 'Selective Rotation') {
    return 'border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200';
  }
  if (label === 'Defensive / Downtrend') {
    return 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200';
  }
  return 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200';
}

function shortStageLabel(stage: LongTrendStage): string {
  return stage.replace('Stage ', 'S').replace(': ', ' · ');
}

function TrendSparkline({ candidate }: { candidate: LongTrendCandidate }) {
  const pts = candidate.sparkline;
  if (pts.length < 5) {
    return <div className="text-xs text-slate-400 py-8 text-center">Not enough price bars</div>;
  }

  const w = 520;
  const h = 180;
  const padL = 8;
  const padR = 54;
  const padT = 12;
  const padB = 22;

  const t20 = candidate.swingOpportunity.target20PctPrice;
  const tMeas = candidate.swingOpportunity.measuredTargetPrice;

  const vals: number[] = [];
  for (const p of pts) {
    vals.push(p.close);
    if (p.ema20 !== null) vals.push(p.ema20);
    if (p.sma50 !== null) vals.push(p.sma50);
  }
  vals.push(candidate.tradePlan.initialStopLoss, candidate.metrics.pivot20High, t20);
  // Include measured target if within 45% above LTP so candles remain readable
  if (tMeas <= candidate.ltp * 1.45) vals.push(tMeas);
  const mCall = candidate.bullRun?.marginOverlay?.estMarginCallPrice ?? null;
  if (mCall && mCall > 0) vals.push(mCall);

  const minV = Math.min(...vals) * 0.985;
  const maxV = Math.max(...vals) * 1.015;
  const span = Math.max(1, maxV - minV);

  const xOf = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * (w - padL - padR);
  const yOf = (v: number) => padT + (1 - (v - minV) / span) * (h - padT - padB);

  const pathFor = (getter: (p: (typeof pts)[number]) => number | null) => {
    let d = '';
    pts.forEach((p, i) => {
      const v = getter(p);
      if (v === null) return;
      d += d ? ` L ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}` : `M ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`;
    });
    return d;
  };

  const closePath = pathFor((p) => p.close);
  const ema20Path = pathFor((p) => p.ema20);
  const sma50Path = pathFor((p) => p.sma50);
  const t20Y = yOf(t20);
  const slY = yOf(candidate.tradePlan.initialStopLoss);
  const pivY = yOf(candidate.metrics.pivot20High);
  const mCallY = mCall && mCall > 0 ? yOf(mCall) : null;
  const last = pts[pts.length - 1];

  return (
    <div className="w-full overflow-hidden">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44">
        <line x1={padL} x2={w - padR} y1={t20Y} y2={t20Y} stroke="#10b981" strokeDasharray="4 2" strokeWidth="1.2" />
        <text x={w - padR + 3} y={t20Y + 3} fontSize="8.5" fill="#10b981" fontWeight="600">
          +20% {t20.toFixed(0)}
        </text>
        <line x1={padL} x2={w - padR} y1={pivY} y2={pivY} stroke="#6366f1" strokeDasharray="2 3" strokeWidth="1" />
        <text x={w - padR + 3} y={pivY + 3} fontSize="8.5" fill="#6366f1">
          Piv {candidate.metrics.pivot20High.toFixed(0)}
        </text>
        <line x1={padL} x2={w - padR} y1={slY} y2={slY} stroke="#f43f5e" strokeDasharray="3 3" strokeWidth="1.1" />
        <text x={w - padR + 3} y={slY + 3} fontSize="8.5" fill="#f43f5e">
          SL {candidate.tradePlan.initialStopLoss.toFixed(0)}
        </text>
        {mCallY !== null && mCall !== null && (
          <>
            <line x1={padL} x2={w - padR} y1={mCallY} y2={mCallY} stroke="#d97706" strokeDasharray="2 2" strokeWidth="1" />
            <text x={w - padR + 3} y={mCallY + 3} fontSize="8" fill="#d97706">
              MC {mCall.toFixed(0)}
            </text>
          </>
        )}
        {sma50Path && <path d={sma50Path} fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeOpacity="0.9" />}
        {ema20Path && <path d={ema20Path} fill="none" stroke="#3b82f6" strokeWidth="1.4" strokeOpacity="0.95" />}
        <path d={closePath} fill="none" stroke="#0f172a" className="dark:stroke-slate-100" strokeWidth="2" />
        <circle cx={xOf(pts.length - 1)} cy={yOf(last.close)} r="3.5" fill="#2563eb" />
        <text x={padL} y={h - 6} fontSize="9" fill="#64748b">
          {pts[0].date}
        </text>
        <text x={w - padR - 4} y={h - 6} fontSize="9" textAnchor="end" fill="#64748b">
          {last.date}
        </text>
      </svg>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 px-1 tabular-nums">
        <span>Close (solid)</span>
        <span>·</span>
        <span className="text-blue-600 dark:text-blue-400">EMA20</span>
        <span>·</span>
        <span className="text-amber-600 dark:text-amber-400">SMA50</span>
        <span>·</span>
        <span className="text-emerald-600 dark:text-emerald-400">+20% Target</span>
        <span>·</span>
        <span className="text-rose-600 dark:text-rose-400">Stop Loss</span>
      </div>
    </div>
  );
}

export const LongTrendRadarView: React.FC<LongTrendRadarViewProps> = ({
  onInspectSymbol,
  onInspectStockFloorSheet,
  onOpenPortfolio,
}) => {
  const [report, setReport] = useState<LongTrendReportWithMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User-centric 20–40%+ defaults — zero hardcoded stock names!
  const [setupView, setSetupView] = useState<SetupViewId>('actionable_20');
  const [minUpside, setMinUpside] = useState<number>(20);
  const [maxRisk, setMaxRisk] = useState<number>(8);
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [diversifySector, setDiversifySector] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<string>('bigMoveScore');
  const [minRs, setMinRs] = useState<number>(0);
  const [onlyClean, setOnlyClean] = useState<boolean>(true);
  const [onlyPocketPivot, setOnlyPocketPivot] = useState<boolean>(false);
  const [customWatchlist, setCustomWatchlist] = useState<string>(() => {
    try {
      return localStorage.getItem('nepse_bull_run_watchlist') || '';
    } catch {
      return '';
    }
  });
  const [watchlistMode, setWatchlistMode] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Paper desk + custom capital position sizing state
  const [paperCash, setPaperCash] = useState<number>(1_000_000);
  const [paperEquity, setPaperEquity] = useState<number>(1_000_000);
  const [customCapitalInput, setCustomCapitalInput] = useState<string>(() => {
    try {
      return localStorage.getItem('nepse_trend_capital_npr') || '';
    } catch {
      return '';
    }
  });
  const [buyRiskPct, setBuyRiskPct] = useState<number>(1.5);
  const [buyingCandidate, setBuyingCandidate] = useState<LongTrendCandidate | null>(null);
  const [buyShares, setBuyShares] = useState<string>('100');
  const [submittingBuy, setSubmittingBuy] = useState<boolean>(false);
  const [marginBadges, setMarginBadges] = useState<
    Record<
      string,
      { regime: string; opportunityScore: number; riskScore: number; isEligible: boolean; isActiveLatest: boolean }
    >
  >({});

  const activeQueryString = useMemo(() => {
    const qs = new URLSearchParams({
      setupTier: setupView,
      stage: 'all',
      sector: sectorFilter,
      sortBy,
      minRs: String(minRs),
      minUpside: setupView === 'all' ? '0' : String(minUpside),
      maxRisk: maxRisk > 0 ? String(maxRisk) : '0',
      onlyClean: String(onlyClean),
      onlyPocketPivot: String(onlyPocketPivot),
      limit: '250',
    });
    if (diversifySector && sectorFilter === 'all' && !watchlistMode) {
      qs.set('maxPerSector', '2');
    }
    if (watchlistMode && customWatchlist.trim()) {
      qs.set('symbols', customWatchlist.trim());
    }
    return qs.toString();
  }, [
    setupView,
    minUpside,
    maxRisk,
    sectorFilter,
    diversifySector,
    sortBy,
    minRs,
    onlyClean,
    onlyPocketPivot,
    watchlistMode,
    customWatchlist,
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/pro/long-trend?${activeQueryString}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to scan trend-ride setups');
      setReport(json as LongTrendReportWithMeta);
      setSelectedSymbol((prev) => {
        if (prev && (json as LongTrendReportWithMeta).candidates.some((c) => c.symbol === prev)) return prev;
        return (json as LongTrendReportWithMeta).candidates[0]?.symbol ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load trend-ride report');
    } finally {
      setLoading(false);
    }
  }, [activeQueryString]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    fetch('/api/live/paper')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.cashBalanceNpr) setPaperCash(Number(d.cashBalanceNpr));
        if (d?.metrics?.totalEquityNpr) setPaperEquity(Number(d.metrics.totalEquityNpr));
      })
      .catch(() => {});
    fetch('/api/margin-trades/badges')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.badgeMap) setMarginBadges(d.badgeMap);
      })
      .catch(() => {});
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4500);
  };

  const filteredCandidates = useMemo(() => {
    const list = report?.candidates ?? [];
    const q = search.trim().toUpperCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.symbol.toUpperCase().includes(q) ||
        c.companyName.toUpperCase().includes(q) ||
        c.sector.toUpperCase().includes(q)
    );
  }, [report, search]);

  const selectedCandidate = useMemo(
    () =>
      filteredCandidates.find((c) => c.symbol === selectedSymbol) ??
      filteredCandidates[0] ??
      null,
    [filteredCandidates, selectedSymbol]
  );

  const effectiveCapitalNpr = useMemo(() => {
    const parsed = Number(customCapitalInput.replace(/,/g, '').trim());
    return Number.isFinite(parsed) && parsed >= 10_000 ? parsed : paperEquity;
  }, [customCapitalInput, paperEquity]);

  const selectedSizing = useMemo(() => {
    if (!selectedCandidate) return null;
    const isCustom = effectiveCapitalNpr !== paperEquity;
    const sized = computeRiskPositionSize({
      equityNpr: effectiveCapitalNpr,
      riskPct: buyRiskPct,
      entryPrice: selectedCandidate.ltp,
      stopLoss: selectedCandidate.tradePlan.initialStopLoss,
      cashAvailableNpr: isCustom ? effectiveCapitalNpr : paperCash,
      roundLot10: true,
    });
    const shares = Math.max(0, sized.shares);
    const buy = calcNepseBuyCost(shares, selectedCandidate.ltp);
    const sw = selectedCandidate.swingOpportunity;
    const net20 = shares > 0 ? calcNepseSellProceeds(shares, sw.target20PctPrice, buy.total, 0, 0.075).netProfit : 0;
    const net30 = shares > 0 ? calcNepseSellProceeds(shares, sw.target30PctPrice, buy.total, 0, 0.075).netProfit : 0;
    const net40 = shares > 0 ? calcNepseSellProceeds(shares, sw.target40PctPrice, buy.total, 0, 0.075).netProfit : 0;
    const slSell = shares > 0 ? calcNepseSellProceeds(shares, selectedCandidate.tradePlan.initialStopLoss, buy.total, 0, 0.075).netProfit : 0;
    return {
      shares,
      invested: Math.round(buy.total),
      riskRs: Math.round(Math.abs(slSell)),
      profit20: Math.round(net20),
      profit30: Math.round(net30),
      profit40: Math.round(net40),
    };
  }, [selectedCandidate, effectiveCapitalNpr, paperEquity, paperCash, buyRiskPct]);

  const concentrationWarning = useMemo(() => {
    if (!report?.sectorMix || !report.filteredCount || report.filteredCount < 5 || sectorFilter !== 'all') {
      return null;
    }
    const entries = Object.entries(report.sectorMix).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return null;
    const [topSector, topCount] = entries[0];
    const pct = Math.round((topCount / report.filteredCount) * 100);
    if (pct < 55) return null;
    return { sector: topSector, count: topCount, total: report.filteredCount, pct };
  }, [report, sectorFilter]);

  const sectorOptions = useMemo(() => {
    return (report?.sectorLeaders ?? []).map((s) => s.sector);
  }, [report]);

  const openPaperBuy = (c: LongTrendCandidate) => {
    setBuyingCandidate(c);
    const sized = computeRiskPositionSize({
      equityNpr: paperEquity,
      riskPct: buyRiskPct,
      entryPrice: c.ltp,
      stopLoss: c.tradePlan.initialStopLoss,
      cashAvailableNpr: paperCash,
      roundLot10: true,
    });
    setBuyShares(String(sized.shares > 0 ? sized.shares : 10));
  };

  const handleRecalcShares = (pct: number) => {
    setBuyRiskPct(pct);
    if (!buyingCandidate) return;
    const sized = computeRiskPositionSize({
      equityNpr: paperEquity,
      riskPct: pct,
      entryPrice: buyingCandidate.ltp,
      stopLoss: buyingCandidate.tradePlan.initialStopLoss,
      cashAvailableNpr: paperCash,
      roundLot10: true,
    });
    setBuyShares(String(sized.shares > 0 ? sized.shares : 10));
  };

  const handleExecutePaperBuy = async () => {
    if (!buyingCandidate) return;
    const shares = Math.max(1, Math.floor(Number(buyShares)));
    if (!(shares > 0)) return;
    setSubmittingBuy(true);
    try {
      const sw = buyingCandidate.swingOpportunity;
      const res = await fetch('/api/live/paper/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: buyingCandidate.symbol,
          companyName: buyingCandidate.companyName,
          sector: buyingCandidate.sector,
          shares,
          entryPrice: buyingCandidate.ltp,
          stopLoss: buyingCandidate.tradePlan.initialStopLoss,
          targets: [sw.target20PctPrice, sw.target30PctPrice, sw.target40PctPrice],
          methodId: 'custom_positional_trend',
          methodLabel: '20-40%+ Trend Ride',
          notes: `${sw.tier} · Move Score ${sw.bigMoveScore} · Upside +${sw.projectedUpsidePct}% · BE @ Rs ${sw.breakevenTriggerPrice}`,
          tags: ['trend_20plus', sw.tier],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Paper buy failed');
      if (json?.state?.cashBalanceNpr) setPaperCash(Number(json.state.cashBalanceNpr));
      if (json?.state?.metrics?.totalEquityNpr) setPaperEquity(Number(json.state.metrics.totalEquityNpr));
      flashNotice(
        `Paper bought ${shares} kitta ${buyingCandidate.symbol} @ Rs ${buyingCandidate.ltp} (SL Rs ${buyingCandidate.tradePlan.initialStopLoss}, +20% @ Rs ${sw.target20PctPrice}).`
      );
      setBuyingCandidate(null);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Paper order failed');
    } finally {
      setSubmittingBuy(false);
    }
  };

  const handleLogCall = async (c: LongTrendCandidate) => {
    try {
      const sw = c.swingOpportunity;
      const res = await fetch('/api/pro/track-record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: c.symbol,
          source: 'long_trend',
          archetype: sw.tier,
          verdict: sw.tier === 'Prime 20–40%+ Setup' ? 'BUY' : 'WATCH',
          conviction: sw.bigMoveScore,
          entryPrice: c.ltp,
          entryDate: report?.marketDate ?? undefined,
          notes: `Upside +${sw.projectedUpsidePct}% · R:R20 ${sw.rrTo20Pct}x · ADR ${sw.adr14Pct}% · SL Rs ${c.tradePlan.initialStopLoss}`,
        }),
      });
      if (!res.ok) throw new Error('Failed to log call');
      flashNotice(`Logged ${c.symbol} (+${sw.projectedUpsidePct}% target) to Track Record.`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Could not log call');
    }
  };

  const handleCreatePivotAlert = async (c: LongTrendCandidate) => {
    try {
      const targetPrice = Number(c.metrics.pivot20High.toFixed(1));
      const res = await fetch('/api/pro/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: c.symbol,
          ruleType: 'price_above',
          threshold: targetPrice,
          label: `${c.symbol} breakout trigger (>= Rs ${targetPrice}, target +20%: Rs ${c.swingOpportunity.target20PctPrice})`,
        }),
      });
      if (!res.ok) throw new Error('Failed to create breakout alert');
      flashNotice(`Alert set: notify when ${c.symbol} crosses Rs ${targetPrice}.`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : 'Could not create alert');
    }
  };

  const buyPreview = useMemo(() => {
    if (!buyingCandidate) return null;
    const shares = Math.floor(Number(buyShares));
    if (!(shares > 0)) return null;
    const cost = calcNepseBuyCost(shares, buyingCandidate.ltp);
    return {
      totalDebit: Math.round(cost.total),
      fee: Math.round(cost.fee),
      cashLeft: Math.round(paperCash - cost.total),
      insufficient: cost.total > paperCash,
    };
  }, [buyingCandidate, buyShares, paperCash]);

  const counts = report?.bigMoveCounts;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              20–40%+ Trend-Ride Scanner
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dynamically scans the entire NEPSE equity universe for high-velocity, tight-risk setups with objective measured upside of 20% to 40%+. Small &lt;20% moves are automatically filtered out.
            {report && (
              <span className="ml-2 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {report.longMaLabel} · {report.totalSessionsAvailable} sessions
                {report.marketLeverageRegime ? ` · Margin: ${report.marketLeverageRegime}` : ''}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={`/api/pro/export/long-trend.csv?${activeQueryString}`}
            title="Export currently filtered setups to CSV"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </a>
          {onOpenPortfolio && (
            <button
              type="button"
              onClick={onOpenPortfolio}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Paper Desk
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Rescan
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="px-4 py-3 rounded-md border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Market Regime & Live Opportunity Counts */}
      {report && (
        <div className={`rounded-lg border p-4 grid grid-cols-1 xl:grid-cols-12 gap-4 ${regimeTone(report.regime.label)}`}>
          <div className="xl:col-span-5 space-y-1">
            <div className="text-[11px] uppercase tracking-wider font-semibold opacity-75">
              Market Trend Regime · {report.marketDate ?? 'Latest'}
            </div>
            <div className="text-lg font-display font-bold">{report.regime.label}</div>
            <p className="text-xs opacity-90">{report.regime.guidance}</p>
          </div>
          <div className="xl:col-span-7 grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono tabular-nums">
            <div className="rounded-md bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 p-2.5">
              <div className="font-sans text-[10px] uppercase text-slate-500 dark:text-slate-400">Prime 20–40%+</div>
              <div className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                {counts?.['Prime 20–40%+ Setup'] ?? 0}
              </div>
            </div>
            <div className="rounded-md bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 p-2.5">
              <div className="font-sans text-[10px] uppercase text-slate-500 dark:text-slate-400">Coils (20%+)</div>
              <div className="text-base font-bold text-indigo-700 dark:text-indigo-400">
                {counts?.['Launchpad Coil (20%+)'] ?? 0}
              </div>
            </div>
            <div className="rounded-md bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 p-2.5">
              <div className="font-sans text-[10px] uppercase text-slate-500 dark:text-slate-400">Reversals</div>
              <div className="text-base font-bold text-teal-700 dark:text-teal-400">
                {counts?.['Deep-Base Reversal'] ?? 0}
              </div>
            </div>
            <div className="rounded-md bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 p-2.5">
              <div className="font-sans text-[10px] uppercase text-slate-500 dark:text-slate-400">Above EMA20</div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                {report.regime.pctAboveEma20}%
              </div>
            </div>
            <div className="rounded-md bg-white/75 dark:bg-slate-900/60 border border-black/5 dark:border-white/10 p-2.5">
              <div className="font-sans text-[10px] uppercase text-slate-500 dark:text-slate-400">20D Med Ret</div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                {report.regime.medianReturn20dPct !== null
                  ? `${report.regime.medianReturn20dPct > 0 ? '+' : ''}${report.regime.medianReturn20dPct}%`
                  : '—'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sector Trend Leadership Strip */}
      {report && report.sectorLeaders.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
          <div className="flex items-center justify-between gap-2 mb-2 px-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Leading Sectors (click to filter)
            </span>
            {sectorFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSectorFilter('all')}
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
              >
                Clear sector
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {report.sectorLeaders.slice(0, 8).map((s) => {
              const active = sectorFilter === s.sector;
              return (
                <button
                  key={s.sector}
                  type="button"
                  onClick={() => setSectorFilter(active ? 'all' : s.sector)}
                  className={`px-2.5 py-1.5 rounded-md border text-left transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-200'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{s.sector}</div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Score {s.avgTrendScore} · {s.stage2Count} S2
                    {s.avgReturn20dPct !== null ? ` · ${s.avgReturn20dPct > 0 ? '+' : ''}${s.avgReturn20dPct}%` : ''}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 20–40%+ Setup Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-3">
        {/* Dynamic Setup Tier Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {SETUP_VIEWS.map((sv) => {
              const active = !watchlistMode && setupView === sv.id;
              return (
                <button
                  key={sv.id}
                  type="button"
                  title={sv.hint}
                  onClick={() => {
                    setWatchlistMode(false);
                    setSetupView(sv.id);
                    if (sv.id === 'all') setMinUpside(0);
                    else if (minUpside === 0) setMinUpside(20);
                  }}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {sv.label}
                </button>
              );
            })}
          </div>

          {/* Min Target Return Quick Buttons */}
          <div className="flex items-center gap-1 text-xs font-mono">
            <span className="font-sans text-[11px] text-slate-500 mr-1">Min Target:</span>
            {[
              { val: 20, label: '20%+' },
              { val: 30, label: '30%+' },
              { val: 40, label: '40%+' },
              { val: 0, label: 'Any' },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => {
                  setMinUpside(opt.val);
                  if (opt.val > 0 && setupView === 'all') setSetupView('actionable_20');
                }}
                className={`px-2 py-1 rounded border font-semibold transition-colors ${
                  minUpside === opt.val
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search, Risk Cap, Sort & Clean Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 min-w-[160px] max-w-[210px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter symbol or sector..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={String(maxRisk)}
              onChange={(e) => setMaxRisk(Number(e.target.value))}
              className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="6">Max SL ≤ 6%</option>
              <option value="8">Max SL ≤ 8%</option>
              <option value="10">Max SL ≤ 10%</option>
              <option value="0">Any SL Risk</option>
            </select>
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="all">All Sectors</option>
              {sectorOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="bigMoveScore">Sort: 20–40%+ Move Score</option>
              <option value="projectedUpside">Sort: Highest Upside %</option>
              <option value="rrTo20">Sort: Best +20% R:R</option>
              <option value="fastest20">Sort: Fastest to +20%</option>
              <option value="adr">Sort: Highest ADR% Velocity</option>
              <option value="bullRunScore">Sort: Bull-Run Score</option>
              <option value="rsRank">Sort: RS Rank</option>
              <option value="vcp">Sort: Tightest VCP Coil</option>
              <option value="upDownVol">Sort: Up/Down Vol</option>
              <option value="return5d">Sort: 5D Momentum</option>
              <option value="return20d">Sort: 20D Return</option>
            </select>
            <select
              value={String(minRs)}
              onChange={(e) => setMinRs(Number(e.target.value))}
              className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              <option value="0">Any RS</option>
              <option value="60">RS ≥ 60</option>
              <option value="75">RS ≥ 75</option>
              <option value="85">RS ≥ 85</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 ml-auto text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap" title="Keep top 2 setups per sector to avoid correlated bets">
              <input
                type="checkbox"
                checked={diversifySector}
                onChange={(e) => setDiversifySector(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Max 2/sector
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyPocketPivot}
                onChange={(e) => setOnlyPocketPivot(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              Pocket Pivot
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyClean}
                onChange={(e) => setOnlyClean(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Hide risky/illiquid
            </label>
          </div>
        </div>

        {/* Custom Watchlist Tracker (user-entered only, no hardcoded symbols) */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Your Watchlist:
          </span>
          <input
            value={customWatchlist}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              setCustomWatchlist(v);
              try {
                localStorage.setItem('nepse_bull_run_watchlist', v);
              } catch {
                // ignore storage quota
              }
            }}
            placeholder="Enter ticker symbols separated by comma"
            className="flex-1 min-w-[200px] max-w-sm px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={!customWatchlist.trim()}
            onClick={() => setWatchlistMode((v) => !v)}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border disabled:opacity-40 whitespace-nowrap ${
              watchlistMode
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {watchlistMode ? 'Showing Watchlist (Clear)' : 'Filter Watchlist'}
          </button>
        </div>
      </div>

      {/* Main Split Grid: Scanner Table + Trend-Ride Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {concentrationWarning && !diversifySector && (
            <div className="px-4 py-2 border-b border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Correlation alert: <strong>{concentrationWarning.count}/{concentrationWarning.total}</strong> setups ({concentrationWarning.pct}%) are in <strong>{concentrationWarning.sector}</strong>. Avoid taking multiple correlated bets at once.
                </span>
              </span>
              <button
                type="button"
                onClick={() => setDiversifySector(true)}
                className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold whitespace-nowrap"
              >
                Diversify (Max 2/sector)
              </button>
            </div>
          )}
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {filteredCandidates.length} qualifying setups
              {report?.diversifiedApplied && report.filteredCount ? ` (capped from ${report.filteredCount})` : ''}
              {minUpside > 0 ? ` · Target ≥ +${minUpside}%` : ''}
              {maxRisk > 0 ? ` · Stop ≤ ${maxRisk}%` : ''}
            </span>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              {(sectorFilter !== 'all' || diversifySector || minRs > 0 || onlyPocketPivot || maxRisk !== 8 || minUpside !== 20 || setupView !== 'actionable_20') && (
                <button
                  type="button"
                  onClick={() => {
                    setSetupView('actionable_20');
                    setMinUpside(20);
                    setMaxRisk(8);
                    setSectorFilter('all');
                    setDiversifySector(false);
                    setMinRs(0);
                    setOnlyPocketPivot(false);
                    setOnlyClean(true);
                    setWatchlistMode(false);
                    setSearch('');
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  Reset filters
                </button>
              )}
              <span>Click any row to inspect +20–40% ladder &amp; net profit</span>
            </div>
          </div>
          <div className="overflow-x-auto max-h-[580px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-3 py-2">Symbol</th>
                  <th className="text-left px-2 py-2">Setup Tier</th>
                  <th className="text-right px-2 py-2">Score</th>
                  <th className="text-right px-2 py-2">Upside%</th>
                  <th className="text-right px-2 py-2">+20% R:R</th>
                  <th className="text-right px-2 py-2">SL Risk</th>
                  <th className="text-right px-2 py-2">ADR / ~D</th>
                  <th className="text-right px-2 py-2">LTP</th>
                  <th className="text-right px-2 py-2">5D / 20D</th>
                  <th className="text-right px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {loading && !report && (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                      Scanning NEPSE for 20–40%+ trend-ride opportunities...
                    </td>
                  </tr>
                )}
                {!loading && filteredCandidates.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center space-y-2 text-slate-500">
                      <div>No stocks match your current target/risk threshold right now.</div>
                      <button
                        type="button"
                        onClick={() => {
                          setMaxRisk(10);
                          setMinUpside(20);
                          setSetupView('actionable_20');
                          setOnlyPocketPivot(false);
                        }}
                        className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-semibold"
                      >
                        Relax Max SL to 10%
                      </button>
                    </td>
                  </tr>
                )}
                {filteredCandidates.map((c) => {
                  const sw = c.swingOpportunity;
                  const active = selectedCandidate?.symbol === c.symbol;
                  return (
                    <tr
                      key={c.symbol}
                      onClick={() => setSelectedSymbol(c.symbol)}
                      className={`cursor-pointer transition-colors ${
                        active
                          ? 'bg-blue-50/75 dark:bg-blue-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          <WatchlistStarButton symbol={c.symbol} size="xs" />
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {c.symbol}
                          </span>
                          {(c.flags.lockInOverhang || c.flags.illiquid) && (
                            <AlertTriangle className="w-3 h-3 text-amber-500" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[165px] tabular-nums">
                          {c.sector}
                          {sw.isBlueSky ? ' · Blue-Sky' : ''}
                          {c.bullRun?.pocketPivot ? ' · Pocket Pivot' : ''}
                          {(() => {
                            const mb = marginBadges[c.symbol];
                            if (!mb) return '';
                            if (mb.regime === 'Margin-Call Risk') return ' · M-Risk';
                            if (mb.regime === 'Accumulation Opportunity') return ' · M-Opp';
                            if (mb.regime === 'Crowded / Caution') return ' · M-Heat';
                            return '';
                          })()}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className={`text-[11px] font-semibold whitespace-nowrap ${tierTextTone(sw.tier)}`}>
                          {sw.tier}
                        </div>
                        <div className="text-[10px] text-slate-500 whitespace-nowrap tabular-nums">
                          {shortStageLabel(c.stage)} · RS {c.rsRank} · {c.metrics.avgTurnover20Cr.toFixed(1)}Cr
                          {c.tradePlan.actionHint === 'Buy Zone' ? ' · Buy' : c.tradePlan.actionHint === 'Avoid' ? ' · Avoid' : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {sw.bigMoveScore}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div
                          className={
                            sw.projectedUpsidePct >= 30
                              ? 'font-bold text-emerald-700 dark:text-emerald-400'
                              : sw.projectedUpsidePct >= 20
                                ? 'font-semibold text-blue-700 dark:text-blue-400'
                                : 'text-slate-500'
                          }
                        >
                          +{sw.projectedUpsidePct.toFixed(1)}%
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Rs {sw.measuredTargetPrice.toFixed(0)}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <span
                          className={
                            sw.rrTo20Pct >= 3.0
                              ? 'font-bold text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {sw.rrTo20Pct.toFixed(1)}R
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        -{c.tradePlan.stopRiskPct.toFixed(1)}%
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className="text-slate-800 dark:text-slate-200">{sw.adr14Pct.toFixed(1)}%</div>
                        <div className="text-[10px] text-slate-500">~{sw.estSessionsTo20Pct}d</div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{c.ltp.toFixed(1)}</div>
                        <div className={`text-[10px] ${c.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {c.changePct >= 0 ? '+' : ''}
                          {c.changePct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">
                        <div className={(c.bullRun?.momentumBurst5dPct ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {c.bullRun?.momentumBurst5dPct !== null && c.bullRun?.momentumBurst5dPct !== undefined
                            ? `${c.bullRun.momentumBurst5dPct > 0 ? '+' : ''}${c.bullRun.momentumBurst5dPct.toFixed(1)}%`
                            : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {c.metrics.return20dPct !== null ? `${c.metrics.return20dPct > 0 ? '+' : ''}${c.metrics.return20dPct.toFixed(1)}%` : '—'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openPaperBuy(c)}
                            title="Paper Buy with stop loss & 20–40% targets"
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <ShoppingCart className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleLogCall(c)}
                            title="Log setup to Track Record"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <BookmarkPlus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(c.symbol)}
                            title="Open in Stock 360 Terminal"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Trend-Ride Inspector */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
          {!selectedCandidate ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a setup to inspect its 20–40%+ target ladder and sizing plan.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-mono font-bold text-slate-900 dark:text-slate-100">
                      {selectedCandidate.symbol}
                    </span>
                    <span className={`text-[11px] font-semibold ${tierTextTone(selectedCandidate.swingOpportunity.tier)}`}>
                      {selectedCandidate.swingOpportunity.tier}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedCandidate.companyName} · {selectedCandidate.sector}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Rs {selectedCandidate.ltp.toFixed(1)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Move {selectedCandidate.swingOpportunity.bigMoveScore}/100 · RS {selectedCandidate.rsRank}
                  </div>
                </div>
              </div>

              <TrendSparkline candidate={selectedCandidate} />

              {/* +20% to +40%+ Profit Ladder */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <span>20–40%+ Ride Ladder</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400 normal-case">
                    ~{selectedCandidate.swingOpportunity.estSessionsTo20Pct} sessions to +20%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[10px] text-rose-600 dark:text-rose-400">Stop Loss</div>
                    <div className="font-bold text-rose-600 dark:text-rose-400">
                      Rs {selectedCandidate.tradePlan.initialStopLoss}
                    </div>
                    <div className="text-[10px] text-slate-500">-{selectedCandidate.tradePlan.stopRiskPct}%</div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-slate-500">BE Trigger (+10%)</div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">
                      Rs {selectedCandidate.swingOpportunity.breakevenTriggerPrice}
                    </div>
                    <div className="text-[10px] text-slate-500">Move SL to cost</div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-emerald-700 dark:text-emerald-400">+20% (Trim 1/3)</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">
                      Rs {selectedCandidate.swingOpportunity.target20PctPrice}
                    </div>
                    <div className="text-[10px] text-slate-500">{selectedCandidate.swingOpportunity.rrTo20Pct}R</div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-blue-700 dark:text-blue-400">+30% Runner</div>
                    <div className="font-bold text-blue-700 dark:text-blue-400">
                      Rs {selectedCandidate.swingOpportunity.target30PctPrice}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-indigo-700 dark:text-indigo-400">+40% Runner</div>
                    <div className="font-bold text-indigo-700 dark:text-indigo-400">
                      Rs {selectedCandidate.swingOpportunity.target40PctPrice}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[10px] text-slate-500">Measured Target</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      Rs {selectedCandidate.swingOpportunity.measuredTargetPrice}
                    </div>
                    <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                      +{selectedCandidate.swingOpportunity.projectedUpsidePct}%
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug pt-1 border-t border-slate-200/70 dark:border-slate-800">
                  {selectedCandidate.swingOpportunity.holdRule}
                </p>
              </div>

              {/* Instant Position & Net-of-Fee Profit Preview */}
              {selectedSizing && (
                <div className="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Position Size &amp; Net Profit (after fees + 7.5% CGT)
                    </span>
                    <div className="flex gap-1 font-mono text-[11px]">
                      {[1, 1.5, 2].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setBuyRiskPct(pct)}
                          className={`px-1.5 py-0.5 rounded ${
                            buyRiskPct === pct
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-slate-500 whitespace-nowrap">Capital (NPR):</span>
                    <input
                      type="number"
                      min={10000}
                      step={50000}
                      value={customCapitalInput}
                      placeholder={String(Math.round(paperEquity))}
                      onChange={(e) => {
                        setCustomCapitalInput(e.target.value);
                        try {
                          localStorage.setItem('nepse_trend_capital_npr', e.target.value);
                        } catch {
                          // ignore quota
                        }
                      }}
                      className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[11px]">
                    <div className="text-slate-600 dark:text-slate-300">
                      Qty: <strong className="text-slate-900 dark:text-slate-100">{selectedSizing.shares}</strong> kitta (Rs {(selectedSizing.invested / 1000).toFixed(0)}k)
                    </div>
                    <div className="text-right text-rose-600 dark:text-rose-400">
                      SL Loss: -Rs {selectedSizing.riskRs.toLocaleString()}
                    </div>
                    <div className="col-span-2 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>+20%: +{(selectedSizing.profit20 / 1000).toFixed(1)}k</span>
                      <span>+30%: +{(selectedSizing.profit30 / 1000).toFixed(1)}k</span>
                      <span>+40%: +{(selectedSizing.profit40 / 1000).toFixed(1)}k</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 5-Factor Big-Move Score Breakdown */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  20–40%+ Setup Score ({selectedCandidate.swingOpportunity.bigMoveScore}/100)
                </div>
                {[
                  { label: 'Upside Runway (Measured Move)', val: selectedCandidate.swingOpportunity.components.runway, max: 28 },
                  { label: 'R:R Asymmetry to +20%', val: selectedCandidate.swingOpportunity.components.asymmetry, max: 22 },
                  { label: 'ADR% Velocity (Move Speed)', val: selectedCandidate.swingOpportunity.components.velocity, max: 18 },
                  { label: 'Base Coil & Pocket Pivot Volume', val: selectedCandidate.swingOpportunity.components.baseAndVolume, max: 20 },
                  { label: 'RS, Trend & Liquidity Fuel', val: selectedCandidate.swingOpportunity.components.trendFuel, max: 12 },
                ].map((p) => (
                  <div key={p.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300">{p.label}</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {p.val}/{p.max}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                        style={{ width: `${Math.round((p.val / p.max) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Reasons & Warnings */}
              {selectedCandidate.reasons.length > 0 && (
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {selectedCandidate.reasons.slice(0, 5).map((r) => (
                    <li key={r} className="flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              )}

              {selectedCandidate.warnings.length > 0 && (
                <ul className="space-y-1 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900 rounded-md p-2.5">
                  {selectedCandidate.warnings.map((w) => (
                    <li key={w} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openPaperBuy(selectedCandidate)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Paper Buy
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogCall(selectedCandidate)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Track
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreatePivotAlert(selectedCandidate)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                >
                  <Bell className="w-3.5 h-3.5" />
                  Alert
                </button>
                <WatchlistStarButton symbol={selectedCandidate.symbol} size="sm" showLabel />
                <button
                  type="button"
                  onClick={() => onInspectSymbol(selectedCandidate.symbol)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  360°
                </button>
                {onInspectStockFloorSheet && (
                  <button
                    type="button"
                    onClick={() => onInspectStockFloorSheet(selectedCandidate.symbol)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Brokers
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Execution Rules Footer */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">1. Skip Low-Upside Trades (&lt;20%)</div>
          <p className="text-slate-500 dark:text-slate-400">
            Require at least +20% objective runway from base height or prior high headroom, with stop loss capped at 6%–8% so every winner pays 2.5R to 5R+.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">2. Never Sell a Winner at +8%</div>
          <p className="text-slate-500 dark:text-slate-400">
            At +10%, raise your stop to breakeven (risk-free). Lock in 1/3 at +20%, then trail the remaining 2/3 under EMA20/SMA50 to capture the full +30–40%+ leg.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">3. Demand Velocity (ADR%) &amp; Liquidity</div>
          <p className="text-slate-500 dark:text-slate-400">
            Stocks with 2.8%–6.5% daily range and active turnover can deliver +20%–40% in weeks rather than dead capital stuck for months.
          </p>
        </div>
      </div>

      {/* Paper Buy Modal */}
      {buyingCandidate && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Paper Buy · {buyingCandidate.symbol}
                </h3>
                <p className="text-xs text-slate-500">
                  {buyingCandidate.swingOpportunity.tier} · Target +{buyingCandidate.swingOpportunity.projectedUpsidePct}%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBuyingCandidate(null)}
                className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Risk % Auto-Size (10-kitta lots)</span>
                <div className="flex gap-1">
                  {[0.5, 1, 1.5, 2].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleRecalcShares(pct)}
                      className={`px-2 py-0.5 rounded font-mono ${
                        buyRiskPct === pct
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] text-slate-500">Kitta (Shares)</span>
                  <input
                    type="number"
                    value={buyShares}
                    onChange={(e) => setBuyShares(e.target.value)}
                    className="mt-0.5 w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </label>
                <div className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                  <div className="text-[11px] text-slate-500">Entry / Stop Loss</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {buyingCandidate.ltp} / {buyingCandidate.tradePlan.initialStopLoss}
                  </div>
                </div>
              </div>

              {buyPreview && (
                <div className="rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 space-y-1 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Targets (+20 / +30 / +40%)</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {buyingCandidate.swingOpportunity.target20PctPrice} / {buyingCandidate.swingOpportunity.target30PctPrice} / {buyingCandidate.swingOpportunity.target40PctPrice}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">NEPSE Buy Fee + DP</span>
                    <span>Rs {buyPreview.fee.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Total Debit</span>
                    <span>Rs {buyPreview.totalDebit.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Cash Remaining</span>
                    <span className={buyPreview.insufficient ? 'text-rose-600 font-bold' : 'text-emerald-600'}>
                      Rs {buyPreview.cashLeft.toLocaleString()}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setBuyingCandidate(null)}
                className="flex-1 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingBuy || Boolean(buyPreview?.insufficient)}
                onClick={() => void handleExecutePaperBuy()}
                className="flex-1 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {submittingBuy ? 'Placing...' : buyPreview?.insufficient ? 'Insufficient Cash' : 'Execute Paper Buy'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
