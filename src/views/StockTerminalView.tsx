import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  GitCompare,
  Globe,
  Layers,
  Radio,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { ChartLevel } from '../components/TradingViewChart';
import { PatternChartCanvas } from '../components/patterns/PatternChartCanvas';
import { PatternInlinePaperPanel } from '../components/patterns/PatternInlinePaperPanel';
import { ForensicAuditPanel } from '../components/stock/ForensicAuditPanel';
import { QuarterlyReportPanel } from '../components/stock/QuarterlyReportPanel';
import { StockPositionCalculator } from '../components/stock/StockPositionCalculator';
import { ValuationPeersPanel } from '../components/stock/ValuationPeersPanel';
import { usePortfolioDesk } from '../hooks/usePortfolioDesk';
import { useTradingSettings } from '../hooks/useTradingSettings';
import { useCompareList, useWatchlist } from '../hooks/useWatchlist';
import type {
  PatternDetectionCandidate,
  PatternSymbolDetailResponse,
  SinglePatternTimeframe,
} from '../types/chartPatterns';
import type { StockFloorSheetDetailResponse } from '../types/floorSheet';
import type {
  ExplorerOverviewResponse,
  MasterScreenerResponse,
  MasterScreenerRow,
} from '../types/fundamental';
import type { LiveStockQuantum, LiveTerminalSnapshot } from '../types/liveMarket';
import type { PriceRow, SymbolInfo } from '../types/market';
import type { CompanyRiskNewsResponse } from '../types/tradeDeskIntel';
import { buildPlainEnglishVerdict } from '../utils/plainEnglish';
import { buildEquityDossierAnalysis } from '../utils/stockDossierEngine';

const TradingViewChart = lazy(() =>
  import('../components/TradingViewChart').then((m) => ({ default: m.TradingViewChart }))
);

interface CompanyComprehensivePayload {
  symbol: string;
  profile: Record<string, unknown> | null;
  statementLines: Array<Record<string, unknown>>;
  announcements: Array<Record<string, unknown>>;
  dividends: Array<Record<string, unknown>>;
  agms: Array<Record<string, unknown>>;
  rightShares: Array<Record<string, unknown>>;
  auctions: Array<Record<string, unknown>>;
  annualReports: Array<Record<string, unknown>>;
  researchAnalytics: Array<Record<string, unknown>>;
}

interface LongTrendSummaryLite {
  symbol: string;
  stage: string;
  trendScore: number;
  rsRank: number;
  rsNewHigh: boolean;
  mas: {
    ema10: number | null;
    ema20: number | null;
    sma50: number | null;
    longMa: number | null;
    longMaLabel: string;
    alignedCount: number;
  };
  metrics: {
    return20dPct: number | null;
    return60dPct: number | null;
    adx14: number | null;
    upDownVolRatio20: number | null;
    volumeRatio20: number | null;
    pivot20High: number | null;
    posRangePct: number | null;
  };
  tradePlan: {
    entryZoneLow: number;
    entryZoneHigh: number;
    initialStopLoss: number;
    stopRiskPct: number;
    chandelierStop: number;
    maExitRule: string;
    target2R: number;
    target3R: number;
    actionHint: string;
  };
  bullRun?: {
    archetype: string;
    bullRunScore: number;
    closeLocationPct: number | null;
    pocketPivot: boolean;
    nearUpperCircuit: boolean;
    rangeTightness10dPct: number | null;
    momentumBurst5dPct: number | null;
    pyramidPlan: {
      starterEntry: number;
      addOn1Breakout: number;
      addOn2Pullback: number;
      swingExitRule: string;
      coreTrendExitRule: string;
    };
    marginOverlay: {
      available: boolean;
      regime: string | null;
      opportunityScore: number | null;
      riskScore: number | null;
      estMarginCallPrice: number | null;
      confluenceNote: string | null;
      scoreDelta: number;
      crowdedWarning: boolean;
    };
  };
  reasons: string[];
  warnings: string[];
}

export interface StockTerminalViewProps {
  equityOnly: boolean;
  allSymbols: SymbolInfo[];
  masterData: MasterScreenerResponse | null;
  initialSymbol?: string | null;
  onSymbolChange?: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
  onInspectInScreener: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenAnnualReports: (symbol: string) => void;
  onOpenFinancialsVault: (symbol: string) => void;
  onInspectStockFloorSheet: (symbol: string, date?: string) => void;
  onInspectBroker: (brokerId: string, date?: string) => void;
  onOpenCompareDrawer: () => void;
  onAskAiAgents?: (symbol: string) => void;
  onOpenLiveTerminal?: () => void;
}

type TerminalTab = 'decision' | 'fundamentals' | 'valuation' | 'technicals' | 'risks';
type ScreenerPresetFilter = 'all' | 'watchlist' | 'confluence' | 'undervalued_breakout';
type RailSortKey = 'score' | 'change' | 'mos';

const RECENT_TICKERS_KEY = 'nepse_stock360_recent_v1';

function loadRecentTickers(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_TICKERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, 7)
      : [];
  } catch {
    return [];
  }
}

function fmtNum(v: number | null | undefined, digits = 1, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtRs(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtCr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${(v / 1e7).toFixed(2)} Cr`;
}

function pillarBarClass(status: 'Strong' | 'Constructive' | 'Neutral' | 'Caution'): string {
  switch (status) {
    case 'Strong':
      return 'bg-emerald-600 dark:bg-emerald-500';
    case 'Constructive':
      return 'bg-blue-600 dark:bg-blue-500';
    case 'Neutral':
      return 'bg-amber-500';
    case 'Caution':
      return 'bg-rose-600 dark:bg-rose-500';
  }
}

export const StockTerminalView: React.FC<StockTerminalViewProps> = ({
  equityOnly,
  allSymbols,
  masterData,
  initialSymbol,
  onSymbolChange,
  onOpenValuation,
  onInspectInScreener,
  onInspectInAnalyzer,
  onOpenAnnualReports,
  onOpenFinancialsVault,
  onInspectStockFloorSheet,
  onInspectBroker,
  onOpenCompareDrawer,
  onAskAiAgents,
  onOpenLiveTerminal,
}) => {
  const { settings } = useTradingSettings();
  const { watchlist, hasSymbol, toggleSymbol, setAlertRule } = useWatchlist();
  const { compareSymbols, hasCompare, toggleCompare } = useCompareList();
  const { holdings } = usePortfolioDesk();

  const defaultTicker = useMemo(() => {
    if (initialSymbol) return initialSymbol.toUpperCase();
    if (masterData?.rows && masterData.rows.length > 0) return masterData.rows[0].symbol;
    if (allSymbols.length > 0) return allSymbols[0].symbol;
    return 'NABIL';
  }, [initialSymbol, masterData, allSymbols]);

  const [selectedSymbol, setSelectedSymbol] = useState<string>(defaultTicker);
  const [tickerQuery, setTickerQuery] = useState<string>('');
  const [railFilter, setRailFilter] = useState<ScreenerPresetFilter>('all');
  const [railSort, setRailSort] = useState<RailSortKey>('score');
  const [recentTickers, setRecentTickers] = useState<string[]>(() => loadRecentTickers());
  const [terminalTab, setTerminalTab] = useState<TerminalTab>('decision');
  const [liveMap, setLiveMap] = useState<Map<string, LiveStockQuantum>>(() => new Map());
  const [liveAsOf, setLiveAsOf] = useState<string | null>(null);

  const [explorer, setExplorer] = useState<ExplorerOverviewResponse | null>(null);
  const [patternDetail, setPatternDetail] = useState<PatternSymbolDetailResponse | null>(null);
  const [rawHistory, setRawHistory] = useState<PriceRow[]>([]);
  const [comprehensive, setComprehensive] = useState<CompanyComprehensivePayload | null>(null);
  const [floorSheet, setFloorSheet] = useState<StockFloorSheetDetailResponse | null>(null);
  const [riskNews, setRiskNews] = useState<CompanyRiskNewsResponse | null>(null);
  const [longTrend, setLongTrend] = useState<LongTrendSummaryLite | null>(null);

  const [loadingCore, setLoadingCore] = useState<boolean>(false);
  const [loadingDeep, setLoadingDeep] = useState<boolean>(false);
  const [chartMode, setChartMode] = useState<'pattern' | 'tradingview'>('pattern');
  const [chartTf, setChartTf] = useState<SinglePatternTimeframe>('1D');
  const [activePatternId, setActivePatternId] = useState<string | null>(null);
  const [showEmas, setShowEmas] = useState<boolean>(true);
  const [showTradeLevels, setShowTradeLevels] = useState<boolean>(true);

  useEffect(() => {
    if (initialSymbol && initialSymbol.toUpperCase() !== selectedSymbol) {
      setSelectedSymbol(initialSymbol.toUpperCase());
    }
  }, [initialSymbol, selectedSymbol]);

  useEffect(() => {
    if (!selectedSymbol) return;
    setRecentTickers((prev) => {
      const next = [selectedSymbol, ...prev.filter((s) => s !== selectedSymbol)].slice(0, 7);
      try {
        localStorage.setItem(RECENT_TICKERS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [selectedSymbol]);

  useEffect(() => {
    let active = true;
    const fetchLive = async () => {
      try {
        const res = await fetch('/api/live/snapshot');
        if (!res.ok || !active) return;
        const data = (await res.json()) as LiveTerminalSnapshot;
        if (!active || !Array.isArray(data.stocks)) return;
        const m = new Map<string, LiveStockQuantum>();
        for (const s of data.stocks) m.set(s.symbol.toUpperCase(), s);
        setLiveMap(m);
        setLiveAsOf(data.summary?.tradingDate ?? null);
      } catch {
        // optional live intraday enrichment
      }
    };
    void fetchLive();
    const timer = window.setInterval(() => void fetchLive(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const loadUnifiedStock = useCallback(
    async (sym: string) => {
      const clean = sym.trim().toUpperCase();
      if (!clean) return;
      setSelectedSymbol(clean);
      onSymbolChange?.(clean);

      setLoadingCore(true);
      setLoadingDeep(true);

      const corePromise = Promise.allSettled([
        fetch(`/api/explorer/${encodeURIComponent(clean)}?equityOnly=${equityOnly}`).then((r) =>
          r.ok ? (r.json() as Promise<ExplorerOverviewResponse>) : null
        ),
        fetch(`/api/patterns/symbol/${encodeURIComponent(clean)}`).then((r) =>
          r.ok ? (r.json() as Promise<PatternSymbolDetailResponse>) : null
        ),
        fetch(`/api/symbol/${encodeURIComponent(clean)}`).then((r) =>
          r.ok ? (r.json() as Promise<{ history?: PriceRow[] }>) : null
        ),
        fetch(`/api/pro/long-trend?symbols=${encodeURIComponent(clean)}`).then((r) =>
          r.ok ? (r.json() as Promise<{ candidates?: LongTrendSummaryLite[] }>) : null
        ),
      ]).then(([expRes, patRes, histRes, ltRes]) => {
        const expData = expRes.status === 'fulfilled' ? expRes.value : null;
        const patData = patRes.status === 'fulfilled' ? patRes.value : null;
        const histData = histRes.status === 'fulfilled' ? histRes.value : null;
        const ltData = ltRes.status === 'fulfilled' ? ltRes.value : null;

        setExplorer(expData);
        setPatternDetail(patData);
        setRawHistory(histData?.history ?? []);
        setLongTrend(ltData?.candidates?.[0] ?? null);

        if (patData) {
          const recTf = patData.mtf.recommendedTimeframe ?? '1D';
          const best =
            patData.timeframes[recTf]?.bestPattern ??
            patData.bestSuggestedSetup ??
            patData.allPatterns[0] ??
            null;
          setChartTf(best ? best.timeframe : recTf);
          setActivePatternId(best ? best.id : null);
        } else {
          setActivePatternId(null);
        }
        setLoadingCore(false);
      });

      const deepPromise = Promise.allSettled([
        fetch(`/api/company/${encodeURIComponent(clean)}/comprehensive`).then((r) =>
          r.ok ? (r.json() as Promise<CompanyComprehensivePayload>) : null
        ),
        fetch(`/api/floorsheet/stock/${encodeURIComponent(clean)}`).then((r) =>
          r.ok ? (r.json() as Promise<StockFloorSheetDetailResponse>) : null
        ),
        fetch(
          `/api/trade-desk/company-risk-news/${encodeURIComponent(clean)}?nDays=${settings.lookbackDays}`
        ).then((r) => (r.ok ? (r.json() as Promise<CompanyRiskNewsResponse>) : null)),
      ]).then(([compRes, fsRes, rnRes]) => {
        setComprehensive(compRes.status === 'fulfilled' ? compRes.value : null);
        setFloorSheet(fsRes.status === 'fulfilled' ? fsRes.value : null);
        setRiskNews(rnRes.status === 'fulfilled' ? rnRes.value : null);
        setLoadingDeep(false);
      });

      await Promise.all([corePromise, deepPromise]);
    },
    [equityOnly, onSymbolChange, settings.lookbackDays]
  );

  useEffect(() => {
    void loadUnifiedStock(selectedSymbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol, equityOnly]);

  const masterRowMap = useMemo(() => {
    const m = new Map<string, MasterScreenerRow>();
    for (const r of masterData?.rows ?? []) m.set(r.symbol, r);
    return m;
  }, [masterData]);

  const activeMasterRow = masterRowMap.get(selectedSymbol) ?? null;
  const activeVerdict = useMemo(
    () => (activeMasterRow ? buildPlainEnglishVerdict(activeMasterRow) : null),
    [activeMasterRow]
  );

  const liveQuote = liveMap.get(selectedSymbol.toUpperCase()) ?? null;
  const ltp =
    liveQuote?.ltp ?? patternDetail?.ltp ?? activeMasterRow?.ltp ?? riskNews?.ltp ?? null;
  const changePct =
    liveQuote?.changePct ??
    patternDetail?.changePct ??
    activeMasterRow?.changePct ??
    riskNews?.changePct ??
    null;
  const companyName =
    explorer?.companyName ?? patternDetail?.companyName ?? activeMasterRow?.companyName ?? selectedSymbol;
  const sector = explorer?.sector ?? patternDetail?.sector ?? activeMasterRow?.sector ?? 'NEPSE';

  const portfolioCtx = useMemo(() => {
    if (!holdings || holdings.length === 0) return null;
    let totalMv = 0;
    const sectorMv = new Map<string, number>();
    let targetShares = 0;
    let targetCost = 0;
    let targetMv = 0;
    for (const h of holdings) {
      const sym = h.symbol.toUpperCase();
      const row = masterRowMap.get(sym);
      const px = liveMap.get(sym)?.ltp ?? row?.ltp ?? h.buyPrice;
      const mv = h.shares * px;
      const sec = row?.sector ?? 'Other';
      totalMv += mv;
      sectorMv.set(sec, (sectorMv.get(sec) ?? 0) + mv);
      if (sym === selectedSymbol.toUpperCase()) {
        targetShares += h.shares;
        targetCost += h.shares * h.buyPrice;
        targetMv += mv;
      }
    }
    if (totalMv <= 0) return null;
    const currentSectorMv = sectorMv.get(sector) ?? 0;
    return {
      isHeld: targetShares > 0,
      shares: targetShares,
      avgCost: targetShares > 0 ? targetCost / targetShares : 0,
      unrealizedRs: targetMv - targetCost,
      unrealizedPct: targetCost > 0 ? ((targetMv - targetCost) / targetCost) * 100 : 0,
      weightPct: (targetMv / totalMv) * 100,
      sectorWeightPct: (currentSectorMv / totalMv) * 100,
    };
  }, [holdings, masterRowMap, liveMap, selectedSymbol, sector]);

  const dossier = useMemo(
    () =>
      buildEquityDossierAnalysis({
        explorer,
        masterRow: activeMasterRow,
        ltp,
        sectorFallback: sector,
      }),
    [explorer, activeMasterRow, ltp, sector]
  );

  const railItems = useMemo(() => {
    const watchSet = new Set(watchlist);
    const q = tickerQuery.trim().toUpperCase();
    const base: Array<{
      symbol: string;
      name: string;
      sector: string;
      ltp: number | null;
      changePct: number | null;
      masterScore: number | null;
      mosPct: number | null;
    }> = [];

    if (masterData && masterData.rows.length > 0) {
      for (const r of masterData.rows) {
        if (railFilter === 'watchlist' && !watchSet.has(r.symbol)) continue;
        if (railFilter === 'confluence' && r.masterScore < 60) continue;
        if (
          railFilter === 'undervalued_breakout' &&
          ((r.valuation.marginOfSafetyPct ?? -99) < 0 || r.technical.technicalScore < 55)
        ) {
          continue;
        }
        if (q && !r.symbol.includes(q) && !r.companyName.toUpperCase().includes(q)) continue;
        base.push({
          symbol: r.symbol,
          name: r.companyName,
          sector: r.sector,
          ltp: r.ltp,
          changePct: r.changePct,
          masterScore: r.masterScore,
          mosPct: r.valuation.marginOfSafetyPct,
        });
      }
    } else {
      for (const s of allSymbols) {
        if (railFilter === 'watchlist' && !watchSet.has(s.symbol)) continue;
        if (q && !s.symbol.includes(q) && !s.name.toUpperCase().includes(q)) continue;
        base.push({
          symbol: s.symbol,
          name: s.name,
          sector: '',
          ltp: null,
          changePct: null,
          masterScore: null,
          mosPct: null,
        });
      }
    }
    if (railSort === 'change') {
      base.sort((a, b) => (b.changePct ?? -999) - (a.changePct ?? -999));
    } else if (railSort === 'mos') {
      base.sort((a, b) => (b.mosPct ?? -999) - (a.mosPct ?? -999));
    } else {
      base.sort((a, b) => (b.masterScore ?? -999) - (a.masterScore ?? -999));
    }
    return base.slice(0, 80);
  }, [masterData, allSymbols, watchlist, railFilter, railSort, tickerQuery]);

  const activePattern: PatternDetectionCandidate | null = useMemo(() => {
    if (!patternDetail) return null;
    if (activePatternId) {
      const hit = patternDetail.allPatterns.find((p) => p.id === activePatternId);
      if (hit) return hit;
    }
    return (
      patternDetail.timeframes[chartTf]?.bestPattern ??
      patternDetail.bestSuggestedSetup ??
      patternDetail.allPatterns[0] ??
      null
    );
  }, [patternDetail, activePatternId, chartTf]);

  const tradingViewLevels: ChartLevel[] = useMemo(() => {
    if (!activePattern) return [];
    const g = activePattern.geometry;
    return [
      { label: `Trigger (${activePattern.pattern})`, value: g.necklinePrice, color: '#2563eb' },
      { label: 'Ideal Entry', value: g.idealEntry, color: '#0284c7' },
      { label: 'Stop Loss', value: g.stopLoss, color: '#dc2626' },
      { label: 'Target 1', value: g.target1, color: '#16a34a' },
      { label: 'Target 2', value: g.target2, color: '#059669' },
    ];
  }, [activePattern]);

  const handleToggleStar = () => {
    const already = hasSymbol(selectedSymbol);
    toggleSymbol(selectedSymbol);
    if (!already && activePattern) {
      setAlertRule(selectedSymbol, {
        targetBuyPrice: activePattern.geometry.idealEntry,
        targetSellPrice: activePattern.geometry.target1,
        alertOnBuyZone: true,
        alertOnBreakout: true,
      });
    }
  };

  const rangeLow = explorer?.technical?.rangeLow ?? null;
  const rangeHigh = explorer?.technical?.rangeHigh ?? null;
  const rangePctPos =
    ltp !== null && rangeLow !== null && rangeHigh !== null && rangeHigh > rangeLow
      ? Math.max(0, Math.min(100, ((ltp - rangeLow) / (rangeHigh - rangeLow)) * 100))
      : null;

  const q4 = explorer?.fundamental?.growth.q4Benchmark ?? null;
  const eqCaution = explorer?.fundamental?.growth.earningsQuality;
  const playbook = explorer?.decisionPlaybook ?? null;
  const gate = patternDetail?.executionGate ?? null;
  const outlook = explorer?.fundamental?.summary?.comingQuarterOutlook ?? null;
  const criticalOrWarnAuditCount = dossier.auditFlags.filter(
    (f) => f.severity === 'Critical' || f.severity === 'Warning'
  ).length;

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-start">
      {/* Left Discovery Rail */}
      <aside className="w-full lg:w-[276px] shrink-0 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 flex flex-col lg:max-h-[calc(100vh-116px)] lg:sticky lg:top-20 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-xs text-slate-900 dark:text-slate-100">
              Stock 360 Terminal
            </h2>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {railItems.length} scripts
            </span>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={tickerQuery}
              onChange={(e) => setTickerQuery(e.target.value)}
              placeholder="Search ticker or name…"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
            {(
              [
                { id: 'all', label: 'All Ranked' },
                { id: 'watchlist', label: `Watch (${watchlist.length})` },
                { id: 'confluence', label: 'High Score' },
                { id: 'undervalued_breakout', label: 'Value + Tech' },
              ] as Array<{ id: ScreenerPresetFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setRailFilter(f.id)}
                className={`px-2 py-1 rounded font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                  railFilter === f.id
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <span className="text-slate-500">Sort:</span>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded bg-slate-100 dark:bg-slate-800">
              {(
                [
                  { id: 'score', label: 'Score' },
                  { id: 'change', label: 'Chg %' },
                  { id: 'mos', label: 'MoS %' },
                ] as Array<{ id: RailSortKey; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setRailSort(s.id)}
                  className={`px-1.5 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                    railSort === s.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {recentTickers.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <span className="text-[10px] text-slate-400">Recent:</span>
              {recentTickers.slice(0, 6).map((sym) => (
                <button
                  key={`rec-${sym}`}
                  type="button"
                  onClick={() => setSelectedSymbol(sym)}
                  className={`font-mono text-[10px] hover:underline cursor-pointer ${
                    sym === selectedSymbol
                      ? 'text-blue-600 dark:text-blue-400 font-bold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {railItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No stocks match the current filter.
            </div>
          ) : (
            railItems.map((item) => {
              const active = item.symbol === selectedSymbol;
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(item.symbol)}
                  className={`w-full px-3 py-2 text-left transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-blue-50/80 dark:bg-blue-950/35'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                        {item.symbol}
                      </span>
                      {hasSymbol(item.symbol) && (
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500 shrink-0" />
                      )}
                      <span className="text-[10px] text-slate-400 truncate">{item.sector}</span>
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      {item.masterScore !== null ? `Confl ${item.masterScore.toFixed(0)}` : item.name}
                      {item.mosPct !== null ? ` · MoS ${fmtSignedPct(item.mosPct, 0)}` : ''}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.ltp !== null ? `Rs ${item.ltp.toFixed(0)}` : '—'}
                    </div>
                    {item.changePct !== null && (
                      <div
                        className={
                          item.changePct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {fmtSignedPct(item.changePct, 1)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Institutional Research Workstation */}
      <div className="flex-1 min-w-0 w-full space-y-4">
        {/* Executive Decision Header */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="font-mono font-bold text-xl text-slate-900 dark:text-slate-100">
                  {selectedSymbol}
                </h1>
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {companyName}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">· {sector}</span>
                {explorer?.sectorBenchmark?.rankInSector && (
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    · Rank #{explorer.sectorBenchmark.rankInSector}/
                    {explorer.sectorBenchmark.rankedTotal}
                  </span>
                )}
                {dossier.periodLabel && (
                  <span className="font-mono text-xs text-blue-700 dark:text-blue-400">
                    · {dossier.periodLabel}
                  </span>
                )}
                {dossier.highlights.impliedParValue && dossier.highlights.impliedParValue !== 100 && (
                  <span className="font-mono text-xs text-amber-700 dark:text-amber-400 font-semibold">
                    · Par Rs {dossier.highlights.impliedParValue}
                  </span>
                )}
                {explorer?.kbEntry?.creditRating.ratingGrade && (
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                    · {explorer.kbEntry.creditRating.ratingGrade}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs tabular-nums">
                <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  {fmtRs(ltp, 1)}
                </span>
                {changePct !== null && (
                  <span
                    className={`font-semibold ${
                      changePct >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {fmtSignedPct(changePct, 2)}
                  </span>
                )}
                {dossier.valuation.livePe !== null && (
                  <span className="text-slate-600 dark:text-slate-300">
                    P/E {dossier.valuation.livePe.toFixed(1)}x
                  </span>
                )}
                {dossier.valuation.livePb !== null && (
                  <span className="text-slate-600 dark:text-slate-300">
                    P/B {dossier.valuation.livePb.toFixed(2)}x
                  </span>
                )}
                {dossier.highlights.roePct !== null && (
                  <span className="text-slate-600 dark:text-slate-300">
                    ROE {dossier.highlights.roePct.toFixed(1)}%
                  </span>
                )}
                {longTrend?.bullRun && (
                  <span className="text-blue-700 dark:text-blue-400 font-semibold">
                    {longTrend.bullRun.archetype} ({longTrend.bullRun.bullRunScore})
                    {longTrend.bullRun.pocketPivot ? ' · Pocket Pivot' : ''}
                  </span>
                )}
              </div>

              {/* Period Range Bar */}
              {rangeLow !== null && rangeHigh !== null && rangePctPos !== null && (
                <div className="flex items-center gap-2.5 pt-0.5 max-w-md text-[11px] font-mono tabular-nums text-slate-500">
                  <span>L {rangeLow.toFixed(0)}</span>
                  <div className="relative flex-1 h-1.5 rounded bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded bg-slate-400 dark:bg-slate-600"
                      style={{ width: `${rangePctPos}%` }}
                    />
                    <div
                      className="w-2.5 h-2.5 rounded-full bg-blue-600 border-2 border-white dark:border-slate-900 absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                      style={{ left: `${rangePctPos}%` }}
                    />
                  </div>
                  <span>H {rangeHigh.toFixed(0)}</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    ({rangePctPos.toFixed(0)}%)
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
              <button
                type="button"
                onClick={handleToggleStar}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  hasSymbol(selectedSymbol)
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    hasSymbol(selectedSymbol) ? 'fill-amber-500 text-amber-500' : ''
                  }`}
                />
                <span>{hasSymbol(selectedSymbol) ? 'Watchlisted' : 'Watchlist'}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleCompare(selectedSymbol)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  hasCompare(selectedSymbol)
                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>{hasCompare(selectedSymbol) ? 'In Compare' : '+ Compare'}</span>
              </button>

              {compareSymbols.length >= 2 && (
                <button
                  type="button"
                  onClick={onOpenCompareDrawer}
                  className="px-3 py-1.5 rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium whitespace-nowrap"
                >
                  Compare ({compareSymbols.length})
                </button>
              )}

              {onOpenLiveTerminal && (
                <button
                  type="button"
                  onClick={onOpenLiveTerminal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Live Terminal</span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('nepse-verify-symbol', { detail: { symbol: selectedSymbol } })
                  )
                }
                title="Verify latest annual report, early info & notices against local DB"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Verify vs Web</span>
              </button>

              {onAskAiAgents && (
                <button
                  type="button"
                  onClick={() => onAskAiAgents(selectedSymbol)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ask AI Agents</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Intraday & Portfolio Exposure Strip */}
          {(liveQuote || portfolioCtx) && (
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono tabular-nums">
              {liveQuote && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
                  <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">
                    Session{liveAsOf ? ` (${liveAsOf})` : ''}:
                  </span>
                  <span>O {liveQuote.open.toFixed(1)}</span>
                  <span>H {liveQuote.high.toFixed(1)}</span>
                  <span>L {liveQuote.low.toFixed(1)}</span>
                  {liveQuote.vwap !== null && <span>VWAP {liveQuote.vwap.toFixed(1)}</span>}
                  <span>RVOL {liveQuote.rvol.toFixed(2)}x</span>
                  <span>RTO {liveQuote.rto.toFixed(2)}x</span>
                  <span>Turn {(liveQuote.turnover / 1e7).toFixed(2)} Cr</span>
                  <span>Tx {liveQuote.transactions.toLocaleString()}</span>
                </div>
              )}

              {portfolioCtx && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  {portfolioCtx.isHeld ? (
                    <>
                      <span className="font-sans font-semibold text-emerald-700 dark:text-emerald-400">
                        Held {portfolioCtx.shares.toLocaleString()} kitta
                      </span>
                      <span className="text-slate-500">
                        WACC Rs {portfolioCtx.avgCost.toFixed(1)}
                      </span>
                      <span
                        className={
                          portfolioCtx.unrealizedRs >= 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-rose-600 dark:text-rose-400 font-semibold'
                        }
                      >
                        P&amp;L {portfolioCtx.unrealizedRs >= 0 ? '+' : ''}
                        Rs {Math.round(portfolioCtx.unrealizedRs).toLocaleString()} (
                        {portfolioCtx.unrealizedPct >= 0 ? '+' : ''}
                        {portfolioCtx.unrealizedPct.toFixed(1)}%)
                      </span>
                      <span className="text-slate-500">
                        Wt {portfolioCtx.weightPct.toFixed(1)}%
                      </span>
                    </>
                  ) : (
                    <span className="font-sans text-slate-500">Not in portfolio</span>
                  )}
                  <span
                    className={
                      portfolioCtx.sectorWeightPct >= 40
                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                        : portfolioCtx.sectorWeightPct >= 30
                          ? 'text-amber-600 dark:text-amber-400 font-semibold'
                          : 'text-slate-500'
                    }
                  >
                    · {sector} Exp {portfolioCtx.sectorWeightPct.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Unified Decision Summary Strip */}
          {(playbook || activeVerdict || gate) && (
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                {gate && (
                  <span
                    className={`font-mono font-bold ${
                      gate.verdict === 'GO'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : gate.verdict === 'AVOID'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    Gate: {gate.verdict}
                  </span>
                )}
                {playbook && (
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {playbook.actionPosture}
                  </span>
                )}
                <span className="text-slate-600 dark:text-slate-300">
                  {activeVerdict?.summary ?? playbook?.summaryHeadline}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenValuation(selectedSymbol)}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  DCF Sandbox
                </button>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => onInspectInScreener(selectedSymbol)}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  9-Investor Dossier
                </button>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <button
                  type="button"
                  onClick={() => onInspectInAnalyzer(selectedSymbol)}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                >
                  SMC Analyzer
                </button>
              </div>
            </div>
          )}

          {/* 5-Tab Institutional Bar */}
          <div className="pt-1 flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            {(
              [
                { id: 'decision', label: 'Overview & Thesis', icon: Target },
                { id: 'fundamentals', label: 'Quarterly Report & KPIs', icon: Scale },
                { id: 'valuation', label: 'Valuation & Peers', icon: Users },
                { id: 'technicals', label: 'Trend, Patterns & Flow', icon: Layers },
                {
                  id: 'risks',
                  label:
                    criticalOrWarnAuditCount > 0
                      ? `Audit, Risks & Filings (${criticalOrWarnAuditCount})`
                      : 'Audit, Risks & Filings',
                  icon: ShieldAlert,
                },
              ] as Array<{
                id: TerminalTab;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
              }>
            ).map((t) => {
              const Icon = t.icon;
              const active = terminalTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTerminalTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {loadingCore ? (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
            Assembling complete Quarterly Report, Sector KPIs, Valuation, Bull-Run &amp; Floor Sheet dossier for{' '}
            {selectedSymbol}…
          </div>
        ) : (
          <>
            {/* TAB 1: OVERVIEW & THESIS */}
            {terminalTab === 'decision' && (
              <div className="space-y-4">
                {/* 4-Pillar Synthesis */}
                {playbook && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {playbook.pillars.map((p) => (
                      <div
                        key={p.key}
                        className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 bg-white dark:bg-slate-900 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {p.label}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {p.score.toFixed(0)} · {p.status}
                          </span>
                        </div>
                        <div className="h-1.5 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded ${pillarBarClass(p.status)}`}
                            style={{ width: `${Math.min(100, Math.max(4, p.score))}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                          {p.headline}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Bull-Run & Trend Catcher Playbook Strip */}
                {longTrend && (
                  <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                          {longTrend.bullRun?.archetype ?? longTrend.stage}
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                          · {longTrend.stage} · Trend {longTrend.trendScore}/100 · RS {longTrend.rsRank}/99
                          {longTrend.bullRun ? ` · Bull Score ${longTrend.bullRun.bullRunScore}` : ''}
                          {longTrend.bullRun?.pocketPivot ? ' · Pocket Pivot' : ''}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                        {longTrend.tradePlan.actionHint}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums">
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Starter Entry</span>
                        <span className="font-semibold">
                          {fmtRs(longTrend.bullRun?.pyramidPlan.starterEntry ?? ltp, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Add-On #1 (BO)</span>
                        <span className="font-semibold">
                          {fmtRs(longTrend.bullRun?.pyramidPlan.addOn1Breakout, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Initial SL</span>
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {fmtRs(longTrend.tradePlan.initialStopLoss, 1)} (-{longTrend.tradePlan.stopRiskPct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Target 2R / 3R</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {longTrend.tradePlan.target2R.toFixed(0)} / {longTrend.tradePlan.target3R.toFixed(0)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Close Loc / 5D</span>
                        <span className="font-semibold">
                          {fmtNum(longTrend.bullRun?.closeLocationPct, 0, '%')} /{' '}
                          {fmtSignedPct(longTrend.bullRun?.momentumBurst5dPct, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">Margin Overlay</span>
                        <span className="font-sans font-semibold text-slate-700 dark:text-slate-300">
                          {longTrend.bullRun?.marginOverlay.available
                            ? `${longTrend.bullRun.marginOverlay.regime}`
                            : 'Neutral / N/A'}
                        </span>
                      </div>
                    </div>
                  </section>
                )}

                {/* Chart + Pre-Trade Gate + Snapshot */}
                {patternDetail && (
                  <div className="space-y-4">
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                            <button
                              type="button"
                              onClick={() => setChartMode('pattern')}
                              className={`px-3 py-1 rounded font-medium transition-colors ${
                                chartMode === 'pattern'
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Pattern Overlay Chart
                            </button>
                            <button
                              type="button"
                              onClick={() => setChartMode('tradingview')}
                              className={`px-3 py-1 rounded font-medium transition-colors ${
                                chartMode === 'tradingview'
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              TradingView Pro
                            </button>
                          </div>

                          {chartMode === 'pattern' && (
                            <div className="inline-flex p-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                              {(['1D', '1W', '1M'] as SinglePatternTimeframe[]).map((tf) => (
                                <button
                                  key={tf}
                                  type="button"
                                  onClick={() => {
                                    setChartTf(tf);
                                    setActivePatternId(
                                      patternDetail.timeframes[tf].bestPattern?.id ?? null
                                    );
                                  }}
                                  className={`px-2.5 py-1 rounded font-mono font-medium transition-colors ${
                                    chartTf === tf
                                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                                      : 'text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {tf} ({patternDetail.timeframes[tf].patterns.length})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {chartMode === 'pattern' && (
                          <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={showEmas}
                                onChange={(e) => setShowEmas(e.target.checked)}
                                className="rounded border-slate-300 text-blue-600"
                              />
                              <span>EMA 20 / 50</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={showTradeLevels}
                                onChange={(e) => setShowTradeLevels(e.target.checked)}
                                className="rounded border-slate-300 text-blue-600"
                              />
                              <span>Entry / SL / Targets</span>
                            </label>
                          </div>
                        )}
                      </div>

                      {chartMode === 'pattern' ? (
                        <PatternChartCanvas
                          symbol={patternDetail.symbol}
                          timeframe={chartTf}
                          bars={patternDetail.barsByTimeframe[chartTf] ?? []}
                          activePattern={activePattern}
                          showEmas={showEmas}
                          showTradeLevels={showTradeLevels}
                          onOpenTradingViewPro={() => setChartMode('tradingview')}
                        />
                      ) : (
                        <Suspense
                          fallback={
                            <div className="h-[460px] flex items-center justify-center text-xs text-slate-500">
                              Loading TradingView Pro chart…
                            </div>
                          }
                        >
                          <TradingViewChart
                            symbol={patternDetail.symbol}
                            history={rawHistory}
                            lookbackDays={settings.lookbackDays}
                            levels={tradingViewLevels}
                            symbols={allSymbols}
                            onSelectSymbol={(sym) => setSelectedSymbol(sym)}
                            watchlist={watchlist}
                            isStarred={hasSymbol(selectedSymbol)}
                            onToggleStar={handleToggleStar}
                          />
                        </Suspense>
                      )}
                    </div>

                    {/* Side-by-Side Execution Gate + Fundamental & Smart-Money Snapshot */}
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                      {gate && (
                        <div className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <ShieldCheck
                                className={`w-4 h-4 ${
                                  gate.verdict === 'GO'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : gate.verdict === 'AVOID'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              />
                              <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                                Pre-Trade Gate:{' '}
                                <span
                                  className={
                                    gate.verdict === 'GO'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : gate.verdict === 'AVOID'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  {gate.verdict}
                                </span>
                              </span>
                            </div>
                            {gate.historicalEdge && (
                              <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                                Hist {gate.historicalEdge.winRatePct.toFixed(0)}% WR ·{' '}
                                {gate.historicalEdge.totalTrades} trades
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{gate.summary}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {gate.checks.map((chk) => (
                              <div
                                key={chk.id}
                                className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-0.5"
                              >
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
                                    {chk.status === 'PASS' ? (
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <AlertTriangle
                                        className={`w-3 h-3 ${
                                          chk.status === 'FAIL'
                                            ? 'text-rose-600 dark:text-rose-400'
                                            : 'text-amber-600 dark:text-amber-400'
                                        }`}
                                      />
                                    )}
                                    <span>{chk.label}</span>
                                  </span>
                                  <span
                                    className={`font-mono font-bold text-[10px] ${
                                      chk.status === 'PASS'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : chk.status === 'FAIL'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {chk.status}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                                  {chk.detail}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div
                        className={`${
                          gate ? 'xl:col-span-5' : 'xl:col-span-12'
                        } border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3`}
                      >
                        <div className="flex items-center justify-between">
                          <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Compass className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                            <span>Quarterly &amp; Valuation Snapshot</span>
                          </h3>
                          <button
                            type="button"
                            onClick={() => setTerminalTab('fundamentals')}
                            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Full Report →
                          </button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              Fair Value / MoS
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {fmtRs(dossier.valuation.compositeFairValue, 0)} (
                              {fmtSignedPct(dossier.valuation.marginOfSafetyPct, 0)})
                            </span>
                          </div>
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              Graham Number
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {fmtRs(dossier.valuation.grahamNumber, 0)}
                            </span>
                          </div>
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              EPS / BVPS
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {fmtNum(dossier.highlights.reportedEps, 1)} /{' '}
                              {fmtNum(dossier.highlights.bvps, 0)}
                            </span>
                          </div>
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              Net Profit (Qtr)
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {dossier.highlights.netProfitCr !== null
                                ? `${dossier.highlights.netProfitCr.toFixed(1)} Cr`
                                : '—'}
                            </span>
                          </div>
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              Floor Sheet NAS
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {floorSheet ? `${floorSheet.stock.metrics.nas.toFixed(0)}/100` : '—'}
                            </span>
                          </div>
                          <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                            <span className="font-sans text-[10px] text-slate-500 block">
                              Audit Flags
                            </span>
                            <span
                              className={`font-semibold ${
                                criticalOrWarnAuditCount > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {criticalOrWarnAuditCount > 0
                                ? `${criticalOrWarnAuditCount} Watch/Warn`
                                : 'Clean'}
                            </span>
                          </div>
                        </div>

                        {outlook && (
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {outlook.comingQuarterLabel} Outlook
                              </span>
                              <span
                                className={`font-mono font-bold text-[11px] ${
                                  outlook.score > 10
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : outlook.score < -10
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {outlook.direction} ({outlook.score >= 0 ? '+' : ''}
                                {outlook.score})
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                              {outlook.headline}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bull vs Bear Thesis */}
                    {playbook && (playbook.bullPoints.length > 0 || playbook.riskPoints.length > 0) && (
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2">
                          <h3 className="font-display font-bold text-sm text-emerald-700 dark:text-emerald-400">
                            Bull Case &amp; Catalysts ({playbook.bullPoints.length})
                          </h3>
                          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                            {playbook.bullPoints.slice(0, 5).map((b, i) => (
                              <li key={i} className="leading-snug">
                                • {b}
                              </li>
                            ))}
                          </ul>
                        </section>
                        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2">
                          <h3 className="font-display font-bold text-sm text-rose-700 dark:text-rose-400">
                            Bear Case &amp; Invalidations ({playbook.riskPoints.length})
                          </h3>
                          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                            {playbook.riskPoints.slice(0, 5).map((r, i) => (
                              <li key={i} className="leading-snug">
                                • {r}
                              </li>
                            ))}
                          </ul>
                        </section>
                      </div>
                    )}

                    {/* SEBON Fee-Aware Position Size & Break-Even Calculator */}
                    <StockPositionCalculator
                      symbol={selectedSymbol}
                      ltp={ltp}
                      suggestedEntry={
                        activePattern?.geometry.idealEntry ??
                        longTrend?.bullRun?.pyramidPlan.starterEntry ??
                        ltp
                      }
                      suggestedStopLoss={
                        activePattern?.geometry.stopLoss ??
                        longTrend?.tradePlan.initialStopLoss ??
                        null
                      }
                      suggestedTarget={
                        activePattern?.geometry.target1 ??
                        longTrend?.tradePlan.target2R ??
                        null
                      }
                    />

                    {/* Direct Paper Execution & Portfolio Heat */}
                    <PatternInlinePaperPanel
                      symbol={patternDetail.symbol}
                      companyName={companyName}
                      sector={sector}
                      ltp={patternDetail.ltp}
                      prevClose={patternDetail.prevClose}
                      activePattern={activePattern}
                      tradeDesk={patternDetail.tradeDesk}
                      executionGate={patternDetail.executionGate}
                    />
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: QUARTERLY REPORT, SECTOR KPIS & DUPONT */}
            {terminalTab === 'fundamentals' && (
              <QuarterlyReportPanel
                symbol={selectedSymbol}
                dossier={dossier}
                q4={q4}
                comprehensive={comprehensive}
                loadingDeep={loadingDeep}
                hasNonOperatingCaution={eqCaution?.hasNonOperatingCaution}
                cautionMessage={eqCaution?.cautionMessage}
                onOpenFinancialsVault={onOpenFinancialsVault}
                onOpenValuation={onOpenValuation}
              />
            )}

            {/* TAB 3: VALUATION SENSITIVITY & SECTOR PEERS */}
            {terminalTab === 'valuation' && (
              <ValuationPeersPanel
                symbol={selectedSymbol}
                dossier={dossier}
                sectorBenchmark={explorer?.sectorBenchmark}
                onSelectSymbol={(sym) => setSelectedSymbol(sym)}
                onOpenValuation={onOpenValuation}
              />
            )}

            {/* TAB 4: TREND, MTF PATTERNS, FLOOR SHEET & MARGIN */}
            {terminalTab === 'technicals' && (
              <div className="space-y-4">
                {longTrend && (
                  <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                        Bull-Run Structure, Moving Averages &amp; Pyramiding Plan
                      </h3>
                      <span className="font-mono text-blue-600 dark:text-blue-400 font-semibold">
                        {longTrend.stage} · {longTrend.mas.alignedCount}/4 MAs Aligned
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">EMA 10 / 20</span>
                        <span>
                          {fmtNum(longTrend.mas.ema10, 1)} / {fmtNum(longTrend.mas.ema20, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">
                          SMA 50 / {longTrend.mas.longMaLabel}
                        </span>
                        <span>
                          {fmtNum(longTrend.mas.sma50, 1)} / {fmtNum(longTrend.mas.longMa, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">
                          20D / 60D Return
                        </span>
                        <span>
                          {fmtSignedPct(longTrend.metrics.return20dPct, 1)} /{' '}
                          {fmtSignedPct(longTrend.metrics.return60dPct, 1)}
                        </span>
                      </div>
                      <div className="p-2 rounded border border-slate-100 dark:border-slate-800">
                        <span className="font-sans text-[10px] text-slate-500 block">
                          ADX(14) / U:D Vol
                        </span>
                        <span>
                          {fmtNum(longTrend.metrics.adx14, 1)} /{' '}
                          {fmtNum(longTrend.metrics.upDownVolRatio20, 2, 'x')}
                        </span>
                      </div>
                    </div>
                    {longTrend.bullRun && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1">
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            Execution &amp; Exit Rules
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            • Add-On #2 (Pullback):{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {fmtRs(longTrend.bullRun.pyramidPlan.addOn2Pullback, 1)}
                            </span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            • Swing Exit: {longTrend.bullRun.pyramidPlan.swingExitRule}
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            • Core Trend Exit: {longTrend.bullRun.pyramidPlan.coreTrendExitRule}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            Key Trend Signals
                          </div>
                          {longTrend.reasons.slice(0, 4).map((r) => (
                            <div key={r} className="text-slate-600 dark:text-slate-400">
                              • {r}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {patternDetail && (
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                    <section className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                        <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                          MTF Chart Patterns ({patternDetail.allPatterns.length})
                        </span>
                        <span className="font-mono text-blue-600 dark:text-blue-400 font-semibold">
                          MTF Score {patternDetail.mtf.mtfScore.toFixed(0)}/100
                        </span>
                      </div>
                      {patternDetail.allPatterns.length === 0 ? (
                        <div className="p-6 text-xs text-slate-500 text-center">
                          No geometric patterns detected for {selectedSymbol} yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {patternDetail.allPatterns.map((pat) => (
                            <button
                              key={pat.id}
                              type="button"
                              onClick={() => {
                                setChartTf(pat.timeframe);
                                setActivePatternId(pat.id);
                                setTerminalTab('decision');
                              }}
                              className="w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors space-y-1"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  <span className="font-mono text-blue-600 dark:text-blue-400 mr-2">
                                    {pat.timeframe}
                                  </span>
                                  {pat.pattern} ({pat.stage})
                                </span>
                                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  Score {pat.confidenceScore.toFixed(0)} · 1:{pat.netRrT1.toFixed(1)} RR
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                {pat.entrySuggestion}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                        Indicators &amp; Trade Desk Algos
                      </h3>
                      {explorer?.technical && (
                        <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                          <div>
                            <span className="font-sans text-[11px] text-slate-500 block">
                              Trend / Regime
                            </span>
                            <span className="font-sans font-semibold">
                              {explorer.technical.trendState}
                            </span>
                          </div>
                          <div>
                            <span className="font-sans text-[11px] text-slate-500 block">
                              RSI (14 · {chartTf})
                            </span>
                            <span className="font-semibold">
                              {fmtNum(patternDetail.timeframes[chartTf]?.rsi14, 1)}
                            </span>
                          </div>
                          <div>
                            <span className="font-sans text-[11px] text-slate-500 block">
                              EMA 20 / 50 ({chartTf})
                            </span>
                            <span className="font-semibold">
                              {fmtRs(patternDetail.timeframes[chartTf]?.ema20, 0)} /{' '}
                              {fmtRs(patternDetail.timeframes[chartTf]?.ema50, 0)}
                            </span>
                          </div>
                          <div>
                            <span className="font-sans text-[11px] text-slate-500 block">
                              Range Low / High
                            </span>
                            <span className="font-semibold">
                              {fmtRs(explorer.technical.rangeLow, 0)} /{' '}
                              {fmtRs(explorer.technical.rangeHigh, 0)}
                            </span>
                          </div>
                        </div>
                      )}
                      {patternDetail.tradeDesk.matchedAlgorithms.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-500">
                            Matched Trade Desk Algorithms
                          </div>
                          <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                            {patternDetail.tradeDesk.matchedAlgorithms.map((a) => (
                              <li key={a}>• {a}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* Live Floor Sheet Flow */}
                <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                        Floor Sheet Broker Accumulation &amp; Concentration
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {floorSheet
                          ? `Session ${floorSheet.tradingDate} · ${floorSheet.stock.concentration.contextualInterpretation}`
                          : 'No single-session floor sheet archive found for this stock'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectStockFloorSheet(selectedSymbol)}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Open Full Floor Sheet →
                    </button>
                  </div>

                  {floorSheet && (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono tabular-nums">
                        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          <span className="font-sans text-[11px] text-slate-500 block">NAS</span>
                          <span className="font-bold">
                            {floorSheet.stock.metrics.nas.toFixed(0)}/100
                          </span>
                        </div>
                        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          <span className="font-sans text-[11px] text-slate-500 block">
                            Top-5 Net Flow
                          </span>
                          <span
                            className={`font-bold ${
                              floorSheet.stock.netTop5FlowValue >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtCr(floorSheet.stock.netTop5FlowValue)}
                          </span>
                        </div>
                        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          <span className="font-sans text-[11px] text-slate-500 block">
                            Top-5 Buy Share
                          </span>
                          <span className="font-bold">
                            {floorSheet.stock.concentration.top5BuyerPct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          <span className="font-sans text-[11px] text-slate-500 block">
                            Top-5 Sell Share
                          </span>
                          <span className="font-bold">
                            {floorSheet.stock.concentration.top5SellerPct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="p-2.5 rounded border border-slate-100 dark:border-slate-800">
                          <span className="font-sans text-[11px] text-slate-500 block">
                            Ticket Profile
                          </span>
                          <span className="font-sans font-semibold">
                            {floorSheet.stock.tradeSizeProxy.proxyLabel}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                        <div>
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-1.5">
                            Top 5 Buying Brokers
                          </div>
                          <table className="w-full text-xs">
                            <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="text-left py-1">Broker</th>
                                <th className="text-right py-1">Qty</th>
                                <th className="text-right py-1">Avg Rate</th>
                                <th className="text-right py-1">Share %</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                              {floorSheet.stock.topBuyBrokers.slice(0, 5).map((b) => (
                                <tr key={b.brokerId}>
                                  <td className="py-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onInspectBroker(b.brokerId, floorSheet.tradingDate)
                                      }
                                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                                    >
                                      #{b.brokerId}
                                    </button>
                                  </td>
                                  <td className="py-1.5 text-right">{b.qty.toLocaleString()}</td>
                                  <td className="py-1.5 text-right">{b.avgRate.toFixed(1)}</td>
                                  <td className="py-1.5 text-right">{b.sharePct.toFixed(1)}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-rose-700 dark:text-rose-400 mb-1.5">
                            Top 5 Selling Brokers
                          </div>
                          <table className="w-full text-xs">
                            <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="text-left py-1">Broker</th>
                                <th className="text-right py-1">Qty</th>
                                <th className="text-right py-1">Avg Rate</th>
                                <th className="text-right py-1">Share %</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                              {floorSheet.stock.topSellBrokers.slice(0, 5).map((b) => (
                                <tr key={b.brokerId}>
                                  <td className="py-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onInspectBroker(b.brokerId, floorSheet.tradingDate)
                                      }
                                      className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                                    >
                                      #{b.brokerId}
                                    </button>
                                  </td>
                                  <td className="py-1.5 text-right">{b.qty.toLocaleString()}</td>
                                  <td className="py-1.5 text-right">{b.avgRate.toFixed(1)}</td>
                                  <td className="py-1.5 text-right">{b.sharePct.toFixed(1)}%</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}

            {/* TAB 5: FORENSIC AUDIT, RISKS, REGULATORY & FILINGS */}
            {terminalTab === 'risks' && (
              <ForensicAuditPanel
                symbol={selectedSymbol}
                dossier={dossier}
                explorer={explorer}
                riskNews={riskNews}
                annualReports={comprehensive?.annualReports ?? []}
                announcements={comprehensive?.announcements ?? []}
                onOpenAnnualReports={onOpenAnnualReports}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};
