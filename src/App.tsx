import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Brain,
  Briefcase,
  CalendarClock,
  CandlestickChart,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Database,
  FileBarChart2,
  FileText,
  FileWarning,
  Gauge,
  GitCompare,
  Globe,
  HelpCircle,
  Home,
  Landmark,
  Layers,
  LayoutGrid,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  Radio,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  GraduationCap,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type { PaletteNavTarget } from './components/CommandPaletteModal';
import { type FundamentalMenuId } from './components/FundamentalMenuBar';
import { InfoTip } from './components/InfoTip';
import type { GuideStepTarget } from './components/OnboardingGuideModal';
import { Stock360Bar, type Stock360Tab } from './components/Stock360Bar';
import { ViewErrorBoundary } from './components/ViewErrorBoundary';
import { GlobalSessionModeSwitch } from './context/SessionModeContext';
import { MarketTrendCommandBar } from './components/common/MarketTrendCommandBar';
import { useOnboardingGuide } from './hooks/useOnboardingGuide';
import { useTradingSettings } from './hooks/useTradingSettings';
import { useCompareList, useWatchlist } from './hooks/useWatchlist';
import type { MasterScreenerResponse } from './types/fundamental';
import type { DailyAggregate, SchedulerStatus, SymbolInfo } from './types/market';
import { formatTimeUntil } from './utils/format';
import {
  prefetchTradeDeskAndPaper,
  readInstantCache,
  writeInstantCache,
} from './utils/clientCache';
import { evaluateWatchlistAlerts } from './utils/plainEnglish';
import { TodayBriefingView } from './views/TodayBriefingView';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      await new Promise((r) => setTimeout(r, 350));
      try {
        return await loader();
      } catch (secondErr) {
        try {
          const lastReload = Number(window.sessionStorage.getItem('nepse_lazy_reload_at') || '0');
          if (!lastReload || Date.now() - lastReload > 15_000) {
            window.sessionStorage.setItem('nepse_lazy_reload_at', String(Date.now()));
            window.location.reload();
          }
        } catch {
          // ignore storage errors
        }
        throw secondErr ?? firstErr;
      }
    }
  });
}

const CommandPaletteModal = lazyWithRetry(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const CompareStocksDrawer = lazyWithRetry(() =>
  import('./components/CompareStocksDrawer').then((m) => ({ default: m.CompareStocksDrawer }))
);
const OnboardingGuideModal = lazyWithRetry(() =>
  import('./components/OnboardingGuideModal').then((m) => ({ default: m.OnboardingGuideModal }))
);
const OnboardingResumeBar = lazyWithRetry(() =>
  import('./components/OnboardingGuideModal').then((m) => ({ default: m.OnboardingResumeBar }))
);
const WatchlistAlertsDrawer = lazyWithRetry(() =>
  import('./components/WatchlistAlertsDrawer').then((m) => ({ default: m.WatchlistAlertsDrawer }))
);
const NepseAnalystChatbox = lazyWithRetry(() =>
  import('./components/chat/NepseAnalystChatbox').then((m) => ({ default: m.NepseAnalystChatbox }))
);

import type {
  FloorSheetHubSubTab,
  FundamentalsHubSubTab,
  MarketFlowHubSubTab,
  RiskMacroHubSubTab,
  ScreenerHubSubTab,
} from './views/GroupedWorkspaceHubs';

const AlgorithmsView = lazyWithRetry(() =>
  import('./views/AlgorithmsView').then((m) => ({ default: m.AlgorithmsView }))
);
const LiveMarketView = lazyWithRetry(() =>
  import('./views/LiveMarketView').then((m) => ({ default: m.LiveMarketView }))
);
const PatternFinderView = lazyWithRetry(() =>
  import('./views/PatternFinderView').then((m) => ({ default: m.PatternFinderView }))
);
const PortfolioTradeDeskView = lazyWithRetry(() =>
  import('./views/PortfolioTradeDeskView').then((m) => ({ default: m.PortfolioTradeDeskView }))
);
const StockTerminalView = lazyWithRetry(() =>
  import('./views/StockTerminalView').then((m) => ({ default: m.StockTerminalView }))
);
const ProAlphaDeskView = lazyWithRetry(() =>
  import('./views/ProAlphaDeskView').then((m) => ({ default: m.ProAlphaDeskView }))
);
const SchedulerView = lazyWithRetry(() =>
  import('./views/SchedulerView').then((m) => ({ default: m.SchedulerView }))
);
const SettingsView = lazyWithRetry(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const UnifiedScreenerHub = lazyWithRetry(() =>
  import('./views/GroupedWorkspaceHubs').then((m) => ({ default: m.UnifiedScreenerHub }))
);
const MarketFlowHub = lazyWithRetry(() =>
  import('./views/GroupedWorkspaceHubs').then((m) => ({ default: m.MarketFlowHub }))
);
const FloorSheetHub = lazyWithRetry(() =>
  import('./views/GroupedWorkspaceHubs').then((m) => ({ default: m.FloorSheetHub }))
);
const FundamentalsHub = lazyWithRetry(() =>
  import('./views/GroupedWorkspaceHubs').then((m) => ({ default: m.FundamentalsHub }))
);
const RiskMacroHub = lazyWithRetry(() =>
  import('./views/GroupedWorkspaceHubs').then((m) => ({ default: m.RiskMacroHub }))
);
const MutualFundHoldingsView = lazyWithRetry(() =>
  import('./views/MutualFundHoldingsView').then((m) => ({ default: m.MutualFundHoldingsView }))
);
const AiAgentsView = lazyWithRetry(() =>
  import('./views/AiAgentsView').then((m) => ({ default: m.AiAgentsView }))
);
const ProCommandCenterView = lazyWithRetry(() =>
  import('./views/ProCommandCenterView').then((m) => ({ default: m.ProCommandCenterView }))
);
const LongTrendRadarView = lazyWithRetry(() =>
  import('./views/LongTrendRadarView').then((m) => ({ default: m.LongTrendRadarView }))
);
const MarginTradesView = lazyWithRetry(() =>
  import('./views/MarginTradesView').then((m) => ({ default: m.MarginTradesView }))
);
const LearnAcademyView = lazyWithRetry(() =>
  import('./views/LearnAcademyView').then((m) => ({ default: m.LearnAcademyView }))
);
const EdgeRiskLabView = lazyWithRetry(() =>
  import('./views/EdgeRiskLabView').then((m) => ({ default: m.EdgeRiskLabView }))
);

const WatchlistChartView = lazyWithRetry(() =>
  import('./views/WatchlistChartView').then((m) => ({ default: m.WatchlistChartView }))
);

type NavTab =
  | 'today'
  | 'watchlist'
  | 'stock-terminal'
  | 'pro-alpha'
  | 'pattern-finder'
  | 'portfolio'
  | 'live-market'
  | 'screener-hub'
  | 'market-flow-hub'
  | 'floorsheet-hub'
  | 'fundamentals-hub'
  | 'risk-hub'
  | 'master-screener'
  | 'screener'
  | 'quarterly-reports'
  | 'annual-reports'
  | 'strategic-outlook'
  | 'financials-vault'
  | 'catalyst-calendar'
  | 'valuation'
  | 'overview'
  | 'pulse'
  | 'turnover'
  | 'sector-rotation'
  | 'signal-scorecard'
  | 'radar'
  | 'direction'
  | 'scanners'
  | 'explorer'
  | 'analyzer'
  | 'macro'
  | 'fundamentally-risky'
  | 'technically-risky'
  | 'do-not-buy'
  | 'opportunity-vs-risk'
  | 'algorithms'
  | 'settings'
  | 'scheduler'
  | 'floor-sheet-dashboard'
  | 'broker-intelligence'
  | 'stock-floor-sheet'
  | 'trading-intelligence'
  | 'trade-opportunity-radar'
  | 'market-memory-dna'
  | 'market-wide-phase2'
  | 'regulatory-intelligence'
  | 'archive-monitor'
  | 'knowledge-alpha-setups'
  | 'mutual-funds'
  | 'ai-agents'
  | 'long-trend'
  | 'margin-trades'
  | 'learn-academy'
  | 'edge-risk-lab'
  | 'pro-command';

type NavGroupId = 'start' | 'discovery' | 'research' | 'system';

interface NavGroupConfig {
  id: NavGroupId;
  label: string;
  items: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'start',
    label: 'Command & Execution',
    items: [
      { id: 'today', label: 'Today Briefing', icon: Home },
      { id: 'watchlist', label: 'Watchlist & Charts', icon: Star },
      { id: 'stock-terminal', label: 'Stock 360 Terminal', icon: Compass },
      { id: 'pro-alpha', label: 'Pro Alpha Desk', icon: Crosshair },
      { id: 'pattern-finder', label: 'Pattern Finder & Paper', icon: CandlestickChart },
      { id: 'portfolio', label: 'Portfolio & Trade Desk', icon: Briefcase },
      { id: 'long-trend', label: 'Bull-Run & Trend Catcher', icon: TrendingUp },
      { id: 'live-market', label: 'Live Market Intel', icon: Radio },
      { id: 'ai-agents', label: 'AI Trader & Value Agents', icon: Bot },
      { id: 'pro-command', label: 'Track Record & Alerts', icon: ShieldCheck },
      { id: 'edge-risk-lab', label: 'Edge & Risk Lab', icon: Gauge },
      { id: 'learn-academy', label: 'Learn Academy (4-Yr)', icon: GraduationCap },
    ],
  },
  {
    id: 'discovery',
    label: 'Screeners & Market Flow',
    items: [
      { id: 'screener-hub', label: 'Unified Screener Hub', icon: SlidersHorizontal },
      { id: 'margin-trades', label: 'Margin Trades Intel', icon: Activity },
      { id: 'mutual-funds', label: 'Mutual Fund Holdings', icon: Landmark },
      { id: 'market-flow-hub', label: 'Market & Sector Flow', icon: BarChart3 },
      { id: 'floorsheet-hub', label: 'Floor Sheet & Brokers', icon: Layers },
    ],
  },
  {
    id: 'research',
    label: 'Fundamentals & Risk',
    items: [
      { id: 'quarterly-reports', label: 'Quarterly Reports', icon: FileBarChart2 },
      { id: 'fundamentals-hub', label: 'Fundamentals & Filings', icon: Scale },
      { id: 'risk-hub', label: 'Risk & Macro Shield', icon: ShieldAlert },
    ],
  },
  {
    id: 'system',
    label: 'Methodology & System',
    items: [
      { id: 'algorithms', label: 'Algorithms', icon: BookOpen },
      { id: 'scheduler', label: 'Scheduler & Data', icon: CalendarClock },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

const PALETTE_NAV_ITEMS: PaletteNavTarget[] = [
  ...NAV_GROUPS.flatMap((g) =>
    g.items.map((item) => ({ id: item.id, label: item.label, group: g.label }))
  ),
  { id: 'master-screener', label: 'Master Confluence Screener', group: 'Unified Screener Hub' },
  { id: 'screener', label: '9-Investor & Hidden Gems', group: 'Unified Screener Hub' },
  { id: 'radar', label: 'Opportunity Radar', group: 'Unified Screener Hub' },
  { id: 'knowledge-alpha-setups', label: 'Knowledge Alpha Setups', group: 'Unified Screener Hub' },
  { id: 'signal-scorecard', label: 'Signal Scorecard', group: 'Unified Screener Hub' },
  { id: 'valuation', label: 'Pricing & Valuation', group: 'Fundamentals & Filings' },
  { id: 'financials-vault', label: 'Quarterly Financials Vault', group: 'Fundamentals & Filings' },
  { id: 'annual-reports', label: 'Annual Reports', group: 'Fundamentals & Filings' },
  { id: 'strategic-outlook', label: 'Strategic Outlook Heat Map', group: 'Fundamentals & Filings' },
  { id: 'catalyst-calendar', label: 'Catalysts & Lock-Ins', group: 'Fundamentals & Filings' },
  { id: 'regulatory-intelligence', label: 'Regulatory Updates & Intel', group: 'Fundamentals & Filings' },
  { id: 'archive-monitor', label: 'Company Intel Archive', group: 'Fundamentals & Filings' },
  { id: 'floor-sheet-dashboard', label: 'Floor Sheet Dashboard', group: 'Floor Sheet & Brokers' },
  { id: 'broker-intelligence', label: 'Broker Intelligence', group: 'Floor Sheet & Brokers' },
  { id: 'stock-floor-sheet', label: 'Stock Floor Sheet', group: 'Floor Sheet & Brokers' },
  { id: 'trading-intelligence', label: 'Trading Intelligence', group: 'Floor Sheet & Brokers' },
  { id: 'trade-opportunity-radar', label: 'Trade Opportunity Radar', group: 'Floor Sheet & Brokers' },
  { id: 'market-memory-dna', label: 'Pattern DNA & Memory', group: 'Floor Sheet & Brokers' },
  { id: 'market-wide-phase2', label: 'Market Rotation & Alerts', group: 'Floor Sheet & Brokers' },
  { id: 'overview', label: 'Market Overview', group: 'Market & Sector Flow' },
  { id: 'pulse', label: 'Market Pulse', group: 'Market & Sector Flow' },
  { id: 'turnover', label: 'Top Turnover', group: 'Market & Sector Flow' },
  { id: 'sector-rotation', label: 'Sector Rotation', group: 'Market & Sector Flow' },
  { id: 'direction', label: 'Turnover × Direction', group: 'Market & Sector Flow' },
  { id: 'scanners', label: 'Quant Scanners', group: 'Market & Sector Flow' },
  { id: 'explorer', label: 'Stock Explorer', group: 'Market & Sector Flow' },
  { id: 'analyzer', label: 'ICT/SMC Auto Analyzer', group: 'Market & Sector Flow' },
  { id: 'macro', label: 'Macro & Risks', group: 'Risk & Macro Shield' },
  { id: 'do-not-buy', label: 'DO NOT BUY – High Risk Stocks', group: 'Risk & Macro Shield' },
  { id: 'fundamentally-risky', label: 'Fundamentally Risky Stocks', group: 'Risk & Macro Shield' },
  { id: 'technically-risky', label: 'Technically Risky Stocks', group: 'Risk & Macro Shield' },
  { id: 'opportunity-vs-risk', label: 'Market Opportunity vs Risk', group: 'Risk & Macro Shield' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [screenerSubTab, setScreenerSubTab] = useState<ScreenerHubSubTab>('master-screener');
  const [marketFlowSubTab, setMarketFlowSubTab] = useState<MarketFlowHubSubTab>('overview');
  const [floorSheetSubTab, setFloorSheetSubTab] = useState<FloorSheetHubSubTab>('floor-sheet-dashboard');
  const [fundamentalsSubTab, setFundamentalsSubTab] = useState<FundamentalsHubSubTab>('valuation');
  const [riskSubTab, setRiskSubTab] = useState<RiskMacroHubSubTab>('macro');
  const [expandedGroups, setExpandedGroups] = useState<Record<NavGroupId, boolean>>({
    start: true,
    discovery: true,
    research: true,
    system: true,
  });
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [menuSearch, setMenuSearch] = useState<string>('');
  const [proUnreadAlerts, setProUnreadAlerts] = useState<number>(0);
  const [proCommandTab, setProCommandTab] = useState<'track-record' | 'alerts' | 'presets'>('track-record');

  useEffect(() => {
    let active = true;
    fetch('/api/pro/alerts')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { unreadCount?: number } | null) => {
        if (active && typeof d?.unreadCount === 'number') setProUnreadAlerts(d.unreadCount);
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      active = false;
    };
  }, []);

  const [initialMetaBoot] = useState<{
    dates: string[];
    daily: DailyAggregate[];
    sched: SchedulerStatus | null;
  } | null>(() =>
    readInstantCache<{ dates: string[]; daily: DailyAggregate[]; sched: SchedulerStatus | null }>(
      'nepse_app_meta_v1',
      900_000
    )
  );
  const [dates, setDates] = useState<string[]>(() => initialMetaBoot?.dates ?? []);
  const [daily, setDaily] = useState<DailyAggregate[]>(() => initialMetaBoot?.daily ?? []);
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatus | null>(
    () => initialMetaBoot?.sched ?? null
  );
  const [equityOnly, setEquityOnly] = useState<boolean>(true);
  const [explorerSymbol, setExplorerSymbol] = useState<string | null>(null);
  const [valuationSymbol, setValuationSymbol] = useState<string | null>(null);
  const [annualReportSymbol, setAnnualReportSymbol] = useState<string | null>(null);
  const [vaultSymbol, setVaultSymbol] = useState<string | null>(null);
  const [floorSheetSymbol, setFloorSheetSymbol] = useState<string | null>(null);
  const [floorSheetDate, setFloorSheetDate] = useState<string | null>(null);
  const [brokerFocusId, setBrokerFocusId] = useState<string | null>(null);
  const [screenerTarget, setScreenerTarget] = useState<{ symbol: string; tick: number } | null>(null);
  const [screenerSubViewTarget, setScreenerSubViewTarget] = useState<{
    view: 'screener' | 'gems' | 'monitor';
    tick: number;
  } | null>(null);
  const [quantSymbol, setQuantSymbol] = useState<string | null>(null);
  const [quantNavTick, setQuantNavTick] = useState<number>(0);
  const [activeTicker, setActiveTicker] = useState<string | null>(null);
  const [navHistory, setNavHistory] = useState<
    Array<{ tab: NavTab; explorerSymbol: string | null; quantSymbol: string | null }>
  >([]);
  const [loadingMeta, setLoadingMeta] = useState<boolean>(() => !initialMetaBoot);
  const [pulling, setPulling] = useState<boolean>(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [allSymbols, setAllSymbols] = useState<SymbolInfo[]>(
    () => readInstantCache<SymbolInfo[]>('nepse_symbols_v1', 900_000) ?? []
  );

  const [masterData, setMasterData] = useState<MasterScreenerResponse | null>(() =>
    readInstantCache<MasterScreenerResponse>('nepse_master_true_70_v1', 900_000)
  );
  const [loadingMaster, setLoadingMaster] = useState<boolean>(
    () => !readInstantCache<MasterScreenerResponse>('nepse_master_true_70_v1', 900_000)
  );

  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [watchlistOpen, setWatchlistOpen] = useState<boolean>(false);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);

  const { watchlist, alertRules } = useWatchlist();
  const { compareSymbols } = useCompareList();
  const { settings } = useTradingSettings();
  const {
    onboardingState,
    guideOpen,
    pausedAtStep,
    markTabVisited,
    setCurrentStep,
    completeGuide,
    skipGuide,
    pauseAndTryInApp,
    openGuide,
    resumeGuide,
    dismissPausedBanner,
  } = useOnboardingGuide();

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Auto-expand sidebar group containing activeTab & record explored tab
  useEffect(() => {
    const parent = NAV_GROUPS.find((g) => g.items.some((i) => i.id === activeTab));
    if (parent) {
      setExpandedGroups((prev) => (prev[parent.id] ? prev : { ...prev, [parent.id]: true }));
    }
    markTabVisited(activeTab);
  }, [activeTab, markTabVisited]);

  const loadMeta = useCallback(async (attempt = 0) => {
    try {
      const [metaRes, schedRes] = await Promise.all([
        fetch('/api/meta'),
        fetch('/api/scheduler/status'),
      ]);
      if (!metaRes.ok || !schedRes.ok) {
        throw new Error('Market server returned an unexpected response');
      }
      const meta = await metaRes.json();
      const sched = await schedRes.json();
      const nextDates = meta.dates || [];
      const nextDaily = meta.daily || [];
      setDates(nextDates);
      setDaily(nextDaily);
      setSchedulerStatus(sched);
      writeInstantCache('nepse_app_meta_v1', {
        dates: nextDates,
        daily: nextDaily,
        sched,
      });
      setLoadingMeta(false);
    } catch (err) {
      if (attempt < 2) {
        setTimeout(() => {
          void loadMeta(attempt + 1);
        }, 1000);
        return;
      }
      setToast({
        kind: 'error',
        text: err instanceof Error ? `Unable to reach server: ${err.message}` : 'Unable to reach server',
      });
      setLoadingMeta(false);
    }
  }, []);

  const loadMasterData = useCallback(async () => {
    const cacheKey = `nepse_master_${equityOnly}_70_v1`;
    const cached = readInstantCache<MasterScreenerResponse>(cacheKey, 900_000);
    if (cached) {
      setMasterData(cached);
      setLoadingMaster(false);
    } else {
      setLoadingMaster(true);
    }
    try {
      const res = await fetch(`/api/master-screener?equityOnly=${equityOnly}&annualWeightPct=70`);
      if (res.ok) {
        const body = (await res.json()) as MasterScreenerResponse;
        setMasterData(body);
        writeInstantCache(cacheKey, body);
      }
    } catch {
      // Non-fatal; individual views can also fetch their own datasets
    } finally {
      setLoadingMaster(false);
    }
  }, [equityOnly]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadMasterData();
  }, [loadMasterData]);

  useEffect(() => {
    // Prefetch Portfolio & Trade Desk JS chunk + API data in background after initial paint
    const timer = window.setTimeout(() => {
      void import('./views/PortfolioTradeDeskView');
      void prefetchTradeDeskAndPaper();
    }, 350);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const latest = dates[dates.length - 1];
    const query = latest
      ? `day=${encodeURIComponent(latest)}&equityOnly=${equityOnly}`
      : `equityOnly=${equityOnly}`;
    fetch(`/api/symbols?${query}`)
      .then((r) => r.json())
      .then((d) => {
        const syms = d.symbols || [];
        setAllSymbols(syms);
        if (equityOnly && syms.length > 0) writeInstantCache('nepse_symbols_v1', syms);
      })
      .catch(() => null);
  }, [dates, equityOnly]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (!isEditable && e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (!isEditable && e.shiftKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleQuickPull = async () => {
    setPulling(true);
    setToast(null);
    try {
      const res = await fetch('/api/scraper/latest', { method: 'POST' });
      const data = await res.json();
      if (data.entry?.status === 'success') {
        setToast({ kind: 'success', text: data.entry.message });
        await Promise.all([loadMeta(), loadMasterData()]);
      } else {
        setToast({ kind: 'error', text: data.entry?.message || 'Pull failed' });
      }
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Network error pulling latest data',
      });
    } finally {
      setPulling(false);
    }
  };

  const resolveHubDestination = useCallback(
    (
      requestedTab: NavTab
    ): {
      hubTab: NavTab;
    } => {
      if (
        requestedTab === 'master-screener' ||
        requestedTab === 'screener' ||
        requestedTab === 'radar' ||
        requestedTab === 'knowledge-alpha-setups' ||
        requestedTab === 'signal-scorecard'
      ) {
        setScreenerSubTab(requestedTab);
        return { hubTab: 'screener-hub' };
      }
      if (
        requestedTab === 'overview' ||
        requestedTab === 'pulse' ||
        requestedTab === 'turnover' ||
        requestedTab === 'sector-rotation' ||
        requestedTab === 'direction' ||
        requestedTab === 'scanners' ||
        requestedTab === 'explorer' ||
        requestedTab === 'analyzer'
      ) {
        setMarketFlowSubTab(requestedTab);
        return { hubTab: 'market-flow-hub' };
      }
      if (
        requestedTab === 'floor-sheet-dashboard' ||
        requestedTab === 'broker-intelligence' ||
        requestedTab === 'stock-floor-sheet' ||
        requestedTab === 'trading-intelligence' ||
        requestedTab === 'trade-opportunity-radar' ||
        requestedTab === 'market-memory-dna' ||
        requestedTab === 'market-wide-phase2'
      ) {
        setFloorSheetSubTab(requestedTab);
        return { hubTab: 'floorsheet-hub' };
      }
      if (
        requestedTab === 'valuation' ||
        requestedTab === 'quarterly-reports' ||
        requestedTab === 'financials-vault' ||
        requestedTab === 'annual-reports' ||
        requestedTab === 'strategic-outlook' ||
        requestedTab === 'catalyst-calendar' ||
        requestedTab === 'regulatory-intelligence' ||
        requestedTab === 'archive-monitor'
      ) {
        setFundamentalsSubTab(requestedTab);
        return { hubTab: 'fundamentals-hub' };
      }
      if (
        requestedTab === 'macro' ||
        requestedTab === 'do-not-buy' ||
        requestedTab === 'fundamentally-risky' ||
        requestedTab === 'technically-risky' ||
        requestedTab === 'opportunity-vs-risk'
      ) {
        setRiskSubTab(requestedTab);
        return { hubTab: 'risk-hub' };
      }
      return { hubTab: requestedTab };
    },
    []
  );

  const navigateTo = useCallback(
    (
      nextTab: NavTab,
      opts?: { explorerSymbol?: string | null; quantSymbol?: string | null; bumpQuantTick?: boolean }
    ) => {
      const { hubTab } = resolveHubDestination(nextTab);
      const nextExp = opts?.explorerSymbol !== undefined ? opts.explorerSymbol : explorerSymbol;
      const nextQuant = opts?.quantSymbol !== undefined ? opts.quantSymbol : quantSymbol;
      if (
        hubTab === activeTab &&
        nextExp === explorerSymbol &&
        nextQuant === quantSymbol
      ) {
        return;
      }
      setNavHistory((prev) => [
        ...prev.slice(-29),
        { tab: activeTab, explorerSymbol, quantSymbol },
      ]);
      if (opts?.explorerSymbol !== undefined) setExplorerSymbol(opts.explorerSymbol);
      if (opts?.quantSymbol !== undefined) setQuantSymbol(opts.quantSymbol);
      if (opts?.bumpQuantTick) setQuantNavTick((n) => n + 1);
      setActiveTab(hubTab);
    },
    [activeTab, explorerSymbol, quantSymbol, resolveHubDestination]
  );

  const handleBack = useCallback(() => {
    setNavHistory((prev) => {
      if (prev.length === 0) return prev;
      const target = prev[prev.length - 1];
      setExplorerSymbol(target.explorerSymbol);
      setQuantSymbol(target.quantSymbol);
      setActiveTab(target.tab);
      return prev.slice(0, -1);
    });
  }, []);

  const inspectInTerminal = useCallback(
    (symbol?: string) => {
      if (symbol) {
        const clean = symbol.toUpperCase();
        setActiveTicker(clean);
        navigateTo('stock-terminal', { explorerSymbol: clean });
      } else {
        navigateTo('stock-terminal');
      }
    },
    [navigateTo]
  );

  const inspectSymbol = useCallback(
    (symbol: string) => {
      const clean = symbol.toUpperCase();
      setActiveTicker(clean);
      navigateTo('explorer', { explorerSymbol: clean });
    },
    [navigateTo]
  );

  const inspectInQuant = useCallback(
    (symbol: string) => {
      const clean = symbol.toUpperCase();
      setActiveTicker(clean);
      navigateTo('scanners', { quantSymbol: clean, bumpQuantTick: true });
    },
    [navigateTo]
  );

  const inspectInAnalyzer = useCallback(
    (symbol: string) => {
      const clean = symbol.toUpperCase();
      setActiveTicker(clean);
      navigateTo('analyzer', { explorerSymbol: clean });
    },
    [navigateTo]
  );

  const inspectInValuation = useCallback(
    (symbol?: string) => {
      if (symbol) {
        const clean = symbol.toUpperCase();
        setActiveTicker(clean);
        setValuationSymbol(clean);
      }
      navigateTo('valuation');
    },
    [navigateTo]
  );

  const inspectInScreener = useCallback(
    (symbol: string) => {
      const clean = symbol.toUpperCase();
      setActiveTicker(clean);
      setScreenerTarget({ symbol: clean, tick: Date.now() });
      navigateTo('screener');
    },
    [navigateTo]
  );

  const inspectInAnnualReports = useCallback(
    (symbol?: string) => {
      if (symbol) {
        const clean = symbol.toUpperCase();
        setActiveTicker(clean);
        setAnnualReportSymbol(clean);
      }
      navigateTo('annual-reports');
    },
    [navigateTo]
  );

  const inspectInFinancialsVault = useCallback(
    (symbol?: string) => {
      if (symbol) {
        const clean = symbol.toUpperCase();
        setActiveTicker(clean);
        setVaultSymbol(clean);
      }
      navigateTo('financials-vault');
    },
    [navigateTo]
  );

  const inspectStockFloorSheet = useCallback(
    (symbol: string, date?: string) => {
      const clean = symbol.toUpperCase();
      setActiveTicker(clean);
      setFloorSheetSymbol(clean);
      if (date) setFloorSheetDate(date);
      navigateTo('stock-floor-sheet');
    },
    [navigateTo]
  );

  const inspectBroker = useCallback(
    (brokerId: string, date?: string) => {
      setBrokerFocusId(brokerId);
      if (date) setFloorSheetDate(date);
      navigateTo('broker-intelligence');
    },
    [navigateTo]
  );

  const inspectInAiAgents = useCallback(
    (symbol?: string) => {
      if (symbol) {
        const clean = symbol.toUpperCase();
        setActiveTicker(clean);
      }
      navigateTo('ai-agents');
    },
    [navigateTo]
  );

  const handleSelectFundamentalMenu = useCallback(
    (target: FundamentalMenuId, symbol?: string | null) => {
      const clean = symbol ? symbol.toUpperCase() : undefined;
      if (target === 'valuation') {
        inspectInValuation(clean);
      } else if (target === 'quarterly-reports') {
        if (clean) setActiveTicker(clean);
        navigateTo('quarterly-reports');
      } else if (target === 'annual-reports') {
        inspectInAnnualReports(clean);
      } else if (target === 'strategic-outlook') {
        if (clean) setActiveTicker(clean);
        navigateTo('strategic-outlook');
      } else if (target === 'financials-vault') {
        inspectInFinancialsVault(clean);
      } else {
        if (clean) setActiveTicker(clean);
        setScreenerTarget(null);
        setScreenerSubViewTarget({ view: target, tick: Date.now() });
        navigateTo('screener');
      }
    },
    [inspectInValuation, inspectInAnnualReports, inspectInFinancialsVault, navigateTo]
  );

  const handleStock360Switch = useCallback(
    (view: Stock360Tab, sym: string) => {
      const clean = sym.toUpperCase();
      if (view === 'valuation') inspectInValuation(clean);
      else if (view === 'screener') inspectInScreener(clean);
      else if (view === 'annual-reports') inspectInAnnualReports(clean);
      else if (view === 'financials-vault') inspectInFinancialsVault(clean);
      else if (view === 'explorer') inspectSymbol(clean);
      else inspectInAnalyzer(clean);
    },
    [
      inspectInValuation,
      inspectInScreener,
      inspectInAnnualReports,
      inspectInFinancialsVault,
      inspectSymbol,
      inspectInAnalyzer,
    ]
  );

  const handleScreenerSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
  }, []);

  const handleAnnualReportSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
    setAnnualReportSymbol(sym);
  }, []);

  const handleStrategicOutlookSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
  }, []);

  const handleVaultSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
    setVaultSymbol(sym);
  }, []);

  const handleValuationSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
    setValuationSymbol(sym);
  }, []);

  const handleExplorerSymbolChange = useCallback((sym: string) => {
    setActiveTicker(sym);
    setExplorerSymbol(sym);
  }, []);

  const handleOpenCompareDrawer = useCallback(() => setCompareOpen(true), []);
  const handleOpenScheduler = useCallback(() => navigateTo('scheduler'), [navigateTo]);
  const handleClosePalette = useCallback(() => setPaletteOpen(false), []);
  const handleCloseWatchlist = useCallback(() => setWatchlistOpen(false), []);
  const handleCloseCompare = useCallback(() => setCompareOpen(false), []);
  const handleNavigateTabById = useCallback((id: string) => navigateTo(id as NavTab), [navigateTo]);

  const handleTryGuideTarget = (target: GuideStepTarget, stepIndex: number) => {
    pauseAndTryInApp(stepIndex);
    if (target.action === 'palette') {
      setPaletteOpen(true);
    } else if (target.action === 'watchlist') {
      setWatchlistOpen(true);
    } else if (target.action === 'compare') {
      setCompareOpen(true);
    } else if (target.tabId) {
      navigateTo(target.tabId as NavTab);
    }
  };

  const masterRowMap = useMemo(() => {
    const m = new Map<string, NonNullable<typeof masterData>['rows'][number]>();
    for (const r of masterData?.rows ?? []) m.set(r.symbol, r);
    return m;
  }, [masterData]);

  const watchlistAlertCount = useMemo(() => {
    let count = 0;
    for (const sym of watchlist) {
      count += evaluateWatchlistAlerts(masterRowMap.get(sym), alertRules[sym]).length;
    }
    return count;
  }, [watchlist, masterRowMap, alertRules]);

  const previousNavItem =
    navHistory.length > 0
      ? NAV_ITEMS.find((n) => n.id === navHistory[navHistory.length - 1].tab) ?? null
      : null;

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const needsMarketData =
    activeTab === 'market-flow-hub' ||
    (activeTab === 'risk-hub' && riskSubTab !== 'macro');

  const stock360View: Stock360Tab | null =
    activeTab === 'fundamentals-hub' &&
    (fundamentalsSubTab === 'valuation' ||
      fundamentalsSubTab === 'annual-reports' ||
      fundamentalsSubTab === 'financials-vault')
      ? fundamentalsSubTab
      : activeTab === 'screener-hub' && screenerSubTab === 'screener'
        ? 'screener'
        : activeTab === 'market-flow-hub' &&
            (marketFlowSubTab === 'explorer' || marketFlowSubTab === 'analyzer')
          ? marketFlowSubTab
          : null;

  const resolved360Ticker =
    activeTicker ||
    (fundamentalsSubTab === 'valuation' ? valuationSymbol : null) ||
    (fundamentalsSubTab === 'annual-reports' ? annualReportSymbol : null) ||
    (fundamentalsSubTab === 'financials-vault' ? vaultSymbol : null) ||
    (marketFlowSubTab === 'explorer' || marketFlowSubTab === 'analyzer' ? explorerSymbol : null);

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            navigateTo('today');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 min-w-0 text-left"
        >
          <Compass className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            NEPSE Workbench
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Inline Quick Search Menu Filter */}
      <div className="px-3 pt-3 pb-1">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setMenuSearch('');
            }}
            placeholder="Find page… (/ or ⌘K)"
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
            aria-label="Quick search navigation menu"
          />
          {menuSearch && (
            <button
              type="button"
              onClick={() => setMenuSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              aria-label="Clear menu search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <nav className="flex-1 px-3 py-2 space-y-2 overflow-y-auto">
        {menuSearch.trim() ? (
          <div className="space-y-0.5">
            {PALETTE_NAV_ITEMS.filter((t) => {
              const q = menuSearch.trim().toLowerCase();
              return t.label.toLowerCase().includes(q) || t.group.toLowerCase().includes(q);
            }).map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={`${t.group}-${t.id}`}
                  type="button"
                  onClick={() => {
                    navigateTo(t.id as NavTab);
                    setMenuSearch('');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="truncate font-medium">{t.label}</div>
                  <div className="truncate text-[10px] text-slate-400">{t.group}</div>
                </button>
              );
            })}
            {PALETTE_NAV_ITEMS.filter((t) => {
              const q = menuSearch.trim().toLowerCase();
              return t.label.toLowerCase().includes(q) || t.group.toLowerCase().includes(q);
            }).length === 0 && (
              <div className="px-2.5 py-4 text-[11px] text-slate-400 text-center">
                No pages match &ldquo;{menuSearch}&rdquo;
              </div>
            )}
          </div>
        ) : (
          NAV_GROUPS.map((group) => {
            const isOpen = expandedGroups[group.id];
            const hasActive = group.items.some((i) => i.id === activeTab);
            return (
              <div key={group.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                  }
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  <span className={hasActive ? 'text-blue-600 dark:text-blue-400' : ''}>
                    {group.label}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>

                {isOpen && (
                  <div className="space-y-0.5 pl-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active =
                        item.id === 'quarterly-reports'
                          ? activeTab === 'fundamentals-hub' && fundamentalsSubTab === 'quarterly-reports'
                          : item.id === 'fundamentals-hub'
                            ? activeTab === 'fundamentals-hub' && fundamentalsSubTab !== 'quarterly-reports'
                            : activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigateTo(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate flex-1 text-left">{item.label}</span>
                          {item.id === 'watchlist' && watchlist.length > 0 && (
                            <span className="font-mono text-[10px] font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {watchlist.length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
        <label className="flex items-start gap-2.5 cursor-pointer text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={equityOnly}
            onChange={(e) => setEquityOnly(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span>
            <span className="font-medium block">Equities only</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug block">
              Exclude funds &amp; debentures
            </span>
          </span>
        </label>

        <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800/70">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Data feed</span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300">
              <span>NEPSE EOD</span>
              <InfoTip
                title="EOD / Historical Data Policy"
                body="All prices, volumes, and rolling N-day signals are computed from loaded End-of-Day (EOD) CSV sessions rather than live streaming ticks."
                align="left"
              />
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Rolling window</span>
            <button
              type="button"
              onClick={() => {
                navigateTo('settings');
                setMobileMenuOpen(false);
              }}
              className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline tabular-nums"
            >
              N = {settings.lookbackDays}d
            </button>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Sessions loaded</span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {dates.length}
            </span>
          </div>
          {dates.length > 0 && (
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {dates[0]} → {dates[dates.length - 1]}
            </div>
          )}
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 pt-1">
            <span>Daily pull</span>
            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
              {schedulerStatus?.config.enabled
                ? `${schedulerStatus.config.time} (${formatTimeUntil(schedulerStatus.nextRunIso)})`
                : 'Paused'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            openGuide(0);
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>App Guide &amp; Tour</span>
          </span>
          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
            {onboardingState.visitedTabs.length} views
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {!focusMode && (
        <aside className="hidden md:block w-56 lg:w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
          {sidebarContent}
        </aside>
      )}

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        <div className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
          <header className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white shrink-0 whitespace-nowrap shadow-xs"
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4 shrink-0" />
                <span>Menu</span>
              </button>
              <button
                type="button"
                onClick={() => setFocusMode((v) => !v)}
                title={focusMode ? 'Show sidebar navigation menu (Shift+F)' : 'Hide sidebar menu for full-width view (Shift+F)'}
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                  focusMode
                    ? 'border-blue-500 bg-blue-600 text-white hover:bg-blue-700'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {focusMode ? (
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                ) : (
                  <PanelLeftClose className="w-3.5 h-3.5" />
                )}
                <span>{focusMode ? 'Show Menu' : 'Hide Menu'}</span>
              </button>
              {navHistory.length > 0 && (
                <button
                  type="button"
                  onClick={handleBack}
                  title={previousNavItem ? `Back to ${previousNavItem.label}` : 'Go back'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {previousNavItem ? `Back · ${previousNavItem.label}` : 'Back'}
                  </span>
                  <span className="sm:hidden">Back</span>
                </button>
              )}
              <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
                <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                  NEPSE
                </span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
                <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {currentNav.label}
                </h1>
                {dates.length > 0 && (
                  <span className="hidden md:inline text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    · EOD {dates[dates.length - 1]}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <GlobalSessionModeSwitch />
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">Jump ticker or screen…</span>
                <span className="sm:hidden">Jump</span>
                <span className="hidden md:inline font-mono text-[10px] text-slate-400">⌘K</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProCommandTab('alerts');
                  navigateTo('pro-command');
                }}
                title="Track Record, Smart Alerts & Presets"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
                  proUnreadAlerts > 0
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Alerts</span>
                {proUnreadAlerts > 0 && (
                  <span className="font-mono tabular-nums text-[10px] font-bold">
                    {proUnreadAlerts}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setWatchlistOpen(true)}
                title="Open Watchlist & Smart Alerts"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                <span className="hidden sm:inline">Watchlist</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {watchlist.length}
                  {watchlistAlertCount > 0 ? ` (${watchlistAlertCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                title="Compare 2 to 4 stocks side by side"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
                  compareSymbols.length >= 2
                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Compare</span>
                <span className="font-mono tabular-nums text-[11px]">{compareSymbols.length}</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((v) => !v)}
                aria-label="Toggle theme"
                className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleQuickPull}
                disabled={pulling}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
                <span>{pulling ? 'Pulling…' : 'Pull Latest'}</span>
              </button>
            </div>
          </header>

          <nav
            aria-label="Primary menu bar"
            className={`${
              focusMode ? 'flex' : 'flex lg:hidden'
            } items-center gap-1 px-4 sm:px-6 py-1.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/90 dark:bg-slate-950/70 overflow-x-auto`}
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.id === 'quarterly-reports'
                  ? activeTab === 'fundamentals-hub' && fundamentalsSubTab === 'quarterly-reports'
                  : item.id === 'fundamentals-hub'
                    ? activeTab === 'fundamentals-hub' && fundamentalsSubTab !== 'quarterly-reports'
                    : activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <MarketTrendCommandBar />

        <main
          className={`flex-1 min-w-0 p-4 sm:p-6 ${
            focusMode ? 'lg:p-5 max-w-[1620px]' : 'lg:p-8 max-w-[1440px]'
          } w-full mx-auto space-y-6`}
        >
          {toast && (
            <div
              className={`px-4 py-2.5 rounded-md border text-xs flex items-center justify-between gap-4 ${
                toast.kind === 'error'
                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-current opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {stock360View && resolved360Ticker && (
            <Stock360Bar
              symbol={resolved360Ticker}
              activeView={stock360View}
              row={masterRowMap.get(resolved360Ticker)}
              onSwitchView={handleStock360Switch}
              onOpenTerminal={inspectInTerminal}
              onOpenCompareDrawer={() => setCompareOpen(true)}
            />
          )}

          {loadingMeta ? (
            <div className="space-y-4">
              <div className="h-8 w-56 animate-pulse bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-64 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
            </div>
          ) : needsMarketData && dates.length === 0 ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 max-w-2xl mx-auto mt-8 space-y-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                No NEPSE trading data loaded yet
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Pull today&apos;s market table directly, backfill a multi-month
                range for technical scanners, or import local <code className="font-mono">YYYY-MM-DD.csv</code>{' '}
                files. The daily scheduler is active and will keep your dataset updated automatically.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleQuickPull}
                  disabled={pulling}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
                  <span>{pulling ? 'Pulling Latest…' : 'Pull Latest'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('scheduler')}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Open Scheduler &amp; Backfill
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('algorithms')}
                  className="px-4 py-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Browse Algorithm Methodology
                </button>
              </div>
            </div>
          ) : (
            <ViewErrorBoundary resetKey={activeTab} viewLabel={currentNav.label}>
              <Suspense
                fallback={
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-sm text-slate-500 dark:text-slate-400">
                    Loading view…
                  </div>
                }
              >
              {activeTab === 'today' && (
                <TodayBriefingView
                  daily={daily}
                  equityOnly={equityOnly}
                  masterData={masterData}
                  loadingMaster={loadingMaster}
                  onOpenMasterScreener={() => navigateTo('master-screener')}
                  onOpenTerminal={(sym) => (sym ? inspectInTerminal(sym) : navigateTo('stock-terminal'))}
                  onOpenProAlpha={() => navigateTo('pro-alpha')}
                  onOpenPatternFinder={(sym) => {
                    if (sym) setActiveTicker(sym.toUpperCase());
                    navigateTo('pattern-finder');
                  }}
                  onOpenPortfolioDesk={() => navigateTo('portfolio')}
                  onOpenValuation={inspectInValuation}
                  onInspectSymbol={inspectInTerminal}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onInspectInScreener={inspectInScreener}
                  onOpenAnnualReports={inspectInAnnualReports}
                  onOpenWatchlistDrawer={() => setWatchlistOpen(true)}
                  onOpenCompareDrawer={() => setCompareOpen(true)}
                  onOpenGuide={() => openGuide(0)}
                  onAskAiAgents={inspectInAiAgents}
                />
              )}
              {activeTab === 'watchlist' && (
                <WatchlistChartView
                  allSymbols={allSymbols}
                  darkMode={darkMode}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onInspectSymbol={inspectInTerminal}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                />
              )}
              {activeTab === 'stock-terminal' && (
                <StockTerminalView
                  equityOnly={equityOnly}
                  allSymbols={allSymbols}
                  masterData={masterData}
                  initialSymbol={activeTicker || explorerSymbol || valuationSymbol}
                  onSymbolChange={(sym) => {
                    setActiveTicker(sym);
                    setExplorerSymbol(sym);
                  }}
                  onOpenValuation={inspectInValuation}
                  onInspectInScreener={inspectInScreener}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onOpenAnnualReports={inspectInAnnualReports}
                  onOpenFinancialsVault={inspectInFinancialsVault}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                  onInspectBroker={inspectBroker}
                  onOpenCompareDrawer={handleOpenCompareDrawer}
                  onAskAiAgents={inspectInAiAgents}
                />
              )}
              {activeTab === 'pro-alpha' && (
                <ProAlphaDeskView
                  equityOnly={equityOnly}
                  onInspectInTerminal={inspectInTerminal}
                  onInspectBroker={inspectBroker}
                  onOpenPortfolioDesk={() => navigateTo('portfolio')}
                />
              )}
              {activeTab === 'pattern-finder' && (
                <PatternFinderView
                  equityOnly={equityOnly}
                  allSymbols={allSymbols}
                  masterData={masterData}
                  initialSymbol={activeTicker || explorerSymbol}
                  onSymbolChange={handleExplorerSymbolChange}
                  onDataSynced={async () => {
                    await Promise.all([loadMeta(), loadMasterData()]);
                  }}
                  onOpenTerminal={inspectInTerminal}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onInspectSymbol={inspectSymbol}
                  onOpenValuation={inspectInValuation}
                />
              )}
              {activeTab === 'portfolio' && (
                <PortfolioTradeDeskView
                  masterData={masterData}
                  loadingMaster={loadingMaster}
                  onInspectSymbol={inspectInTerminal}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onOpenValuation={inspectInValuation}
                  onInspectInScreener={inspectInScreener}
                />
              )}
              {activeTab === 'live-market' && (
                <LiveMarketView
                  onInspectSymbol={inspectInTerminal}
                  onOpenValuation={inspectInValuation}
                  onInspectInScreener={inspectInScreener}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onOpenCompareDrawer={handleOpenCompareDrawer}
                />
              )}
              {activeTab === 'screener-hub' && (
                <UnifiedScreenerHub
                  activeSubTab={screenerSubTab}
                  onSelectSubTab={setScreenerSubTab}
                  dates={dates}
                  equityOnly={equityOnly}
                  screenerTarget={screenerTarget}
                  screenerSubViewTarget={screenerSubViewTarget}
                  onInspectSymbol={inspectInTerminal}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onOpenValuation={inspectInValuation}
                  onInspectInScreener={inspectInScreener}
                  onInspectInQuant={inspectInQuant}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                  onScreenerSymbolChange={handleScreenerSymbolChange}
                  onSelectFundamentalMenu={handleSelectFundamentalMenu}
                />
              )}
              {activeTab === 'mutual-funds' && (
                <MutualFundHoldingsView
                  onInspectSymbol={inspectInTerminal}
                  onDataSynced={loadMasterData}
                  onAskAiAgents={inspectInAiAgents}
                />
              )}
              {activeTab === 'ai-agents' && (
                <AiAgentsView
                  allSymbols={allSymbols}
                  masterData={masterData}
                  initialSymbol={activeTicker || explorerSymbol || valuationSymbol}
                  onInspectSymbol={inspectInTerminal}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                />
              )}
              {activeTab === 'long-trend' && (
                <LongTrendRadarView
                  onInspectSymbol={inspectInTerminal}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                  onOpenPortfolio={() => navigateTo('portfolio')}
                />
              )}
              {activeTab === 'margin-trades' && (
                <MarginTradesView
                  onInspectSymbol={inspectInTerminal}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                  onOpenLongTrend={() => navigateTo('long-trend')}
                />
              )}
              {activeTab === 'learn-academy' && (
                <LearnAcademyView onNavigateTab={(tabId) => navigateTo(tabId as NavTab)} />
              )}
              {activeTab === 'edge-risk-lab' && (
                <EdgeRiskLabView onInspectSymbol={inspectInTerminal} />
              )}
              {activeTab === 'pro-command' && (
                <ProCommandCenterView
                  allSymbols={allSymbols}
                  initialTab={proCommandTab}
                  onInspectSymbol={inspectInTerminal}
                  onAlertsUpdated={setProUnreadAlerts}
                />
              )}
              {activeTab === 'market-flow-hub' && (
                <MarketFlowHub
                  activeSubTab={marketFlowSubTab}
                  onSelectSubTab={setMarketFlowSubTab}
                  dates={dates}
                  daily={daily}
                  equityOnly={equityOnly}
                  allSymbols={allSymbols}
                  explorerSymbol={explorerSymbol}
                  quantSymbol={quantSymbol}
                  quantNavTick={quantNavTick}
                  onInspectSymbol={inspectInTerminal}
                  onInspectInQuant={inspectInQuant}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onOpenScheduler={handleOpenScheduler}
                  onExplorerSymbolChange={handleExplorerSymbolChange}
                />
              )}
              {activeTab === 'floorsheet-hub' && (
                <FloorSheetHub
                  activeSubTab={floorSheetSubTab}
                  onSelectSubTab={setFloorSheetSubTab}
                  brokerFocusId={brokerFocusId}
                  floorSheetSymbol={floorSheetSymbol || activeTicker || explorerSymbol}
                  floorSheetDate={floorSheetDate}
                  onInspectStockFloorSheet={inspectStockFloorSheet}
                  onInspectBroker={inspectBroker}
                  onInspectSymbol={inspectInTerminal}
                />
              )}
              {activeTab === 'fundamentals-hub' && (
                <FundamentalsHub
                  activeSubTab={fundamentalsSubTab}
                  onSelectSubTab={setFundamentalsSubTab}
                  equityOnly={equityOnly}
                  allSymbols={allSymbols}
                  activeTicker={activeTicker}
                  valuationSymbol={valuationSymbol}
                  annualReportSymbol={annualReportSymbol}
                  vaultSymbol={vaultSymbol}
                  explorerSymbol={explorerSymbol}
                  onInspectSymbol={inspectInTerminal}
                  onInspectInAnalyzer={inspectInAnalyzer}
                  onInspectInScreener={inspectInScreener}
                  onOpenValuation={inspectInValuation}
                  onOpenAnnualReports={inspectInAnnualReports}
                  onValuationSymbolChange={handleValuationSymbolChange}
                  onAnnualReportSymbolChange={handleAnnualReportSymbolChange}
                  onStrategicOutlookSymbolChange={handleStrategicOutlookSymbolChange}
                  onVaultSymbolChange={handleVaultSymbolChange}
                  onSelectFundamentalMenu={handleSelectFundamentalMenu}
                />
              )}
              {activeTab === 'risk-hub' && (
                <RiskMacroHub
                  activeSubTab={riskSubTab}
                  onSelectSubTab={setRiskSubTab}
                  dates={dates}
                  equityOnly={equityOnly}
                  onInspectSymbol={inspectInTerminal}
                />
              )}
              {activeTab === 'algorithms' && (
                <AlgorithmsView
                  dates={dates}
                  equityOnly={equityOnly}
                  onInspectSymbol={inspectInTerminal}
                />
              )}
              {activeTab === 'settings' && <SettingsView />}
              {activeTab === 'scheduler' && <SchedulerView onDataChanged={loadMeta} />}
              </Suspense>
            </ViewErrorBoundary>
          )}
        </main>
      </div>

      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={paletteOpen}
            onClose={handleClosePalette}
            symbols={allSymbols}
            navItems={PALETTE_NAV_ITEMS}
            onNavigateTab={handleNavigateTabById}
            onOpenTerminal={inspectInTerminal}
            onOpenValuation={inspectInValuation}
            onInspectInScreener={inspectInScreener}
            onOpenAnnualReports={inspectInAnnualReports}
            onInspectSymbol={inspectSymbol}
            onInspectInAnalyzer={inspectInAnalyzer}
          />
        </Suspense>
      )}

      {watchlistOpen && (
        <Suspense fallback={null}>
          <WatchlistAlertsDrawer
            open={watchlistOpen}
            onClose={handleCloseWatchlist}
            rows={masterData?.rows ?? []}
            onOpenValuation={inspectInValuation}
            onInspectSymbol={inspectSymbol}
            onOpenCompareDrawer={handleOpenCompareDrawer}
          />
        </Suspense>
      )}

      {compareOpen && (
        <Suspense fallback={null}>
          <CompareStocksDrawer
            open={compareOpen}
            onClose={handleCloseCompare}
            rows={masterData?.rows ?? []}
            onOpenValuation={inspectInValuation}
            onInspectSymbol={inspectSymbol}
          />
        </Suspense>
      )}

      {guideOpen && !loadingMeta && (
        <Suspense fallback={null}>
          <OnboardingGuideModal
            open={guideOpen && !loadingMeta}
            initialStep={onboardingState.lastStep}
            visitedTabs={onboardingState.visitedTabs}
            completedSteps={onboardingState.completedSteps}
            onStepChange={setCurrentStep}
            onComplete={completeGuide}
            onSkip={skipGuide}
            onTryTarget={handleTryGuideTarget}
          />
        </Suspense>
      )}

      {pausedAtStep !== null && (
        <Suspense fallback={null}>
          <OnboardingResumeBar
            stepIndex={pausedAtStep}
            onResume={resumeGuide}
            onDismiss={dismissPausedBanner}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <NepseAnalystChatbox
          equityOnly={equityOnly}
          activeSymbol={activeTicker || explorerSymbol || valuationSymbol || null}
          onInspectSymbol={inspectInTerminal}
        />
      </Suspense>
    </div>
  );
}
