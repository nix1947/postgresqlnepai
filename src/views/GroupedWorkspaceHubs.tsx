import React, { Suspense, lazy } from 'react';
import {
  Activity,
  AlertOctagon,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  CalendarClock,
  CandlestickChart,
  Compass,
  Crosshair,
  Database,
  FileBarChart2,
  FileText,
  FileWarning,
  Gauge,
  Gem,
  Globe,
  Landmark,
  Layers,
  LayoutGrid,
  Radar,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { FundamentalMenuId } from '../components/FundamentalMenuBar';
import type { DailyAggregate, SymbolInfo } from '../types/market';

const MasterScreenerView = lazy(() =>
  import('./MasterScreenerView').then((m) => ({ default: m.MasterScreenerView }))
);
const FundamentalScreenerView = lazy(() =>
  import('./FundamentalScreenerView').then((m) => ({ default: m.FundamentalScreenerView }))
);
const OpportunityRadarView = lazy(() =>
  import('./OpportunityRadarView').then((m) => ({ default: m.OpportunityRadarView }))
);
const KnowledgeFusionSetupsView = lazy(() =>
  import('./KnowledgeFusionSetupsView').then((m) => ({ default: m.KnowledgeFusionSetupsView }))
);
const SignalScorecardView = lazy(() =>
  import('./SignalScorecardView').then((m) => ({ default: m.SignalScorecardView }))
);

const OverviewView = lazy(() =>
  import('./OverviewView').then((m) => ({ default: m.OverviewView }))
);
const MarketPulseView = lazy(() =>
  import('./MarketPulseView').then((m) => ({ default: m.MarketPulseView }))
);
const TopTurnoverView = lazy(() =>
  import('./TopTurnoverView').then((m) => ({ default: m.TopTurnoverView }))
);
const SectorRotationView = lazy(() =>
  import('./SectorRotationView').then((m) => ({ default: m.SectorRotationView }))
);
const TurnoverDirectionView = lazy(() =>
  import('./TurnoverDirectionView').then((m) => ({ default: m.TurnoverDirectionView }))
);
const ScannersView = lazy(() =>
  import('./ScannersView').then((m) => ({ default: m.ScannersView }))
);
const StockExplorerView = lazy(() =>
  import('./StockExplorerView').then((m) => ({ default: m.StockExplorerView }))
);
const AnalyzerView = lazy(() =>
  import('./AnalyzerView').then((m) => ({ default: m.AnalyzerView }))
);

const FloorSheetDashboardView = lazy(() =>
  import('./FloorSheetDashboardView').then((m) => ({ default: m.FloorSheetDashboardView }))
);
const BrokerIntelligenceView = lazy(() =>
  import('./BrokerIntelligenceView').then((m) => ({ default: m.BrokerIntelligenceView }))
);
const StockFloorSheetView = lazy(() =>
  import('./StockFloorSheetView').then((m) => ({ default: m.StockFloorSheetView }))
);
const TradingIntelligenceView = lazy(() =>
  import('./TradingIntelligenceView').then((m) => ({ default: m.TradingIntelligenceView }))
);
const TradeOpportunityRadarView = lazy(() =>
  import('./TradeOpportunityRadarView').then((m) => ({ default: m.TradeOpportunityRadarView }))
);
const MarketMemoryAndDnaView = lazy(() =>
  import('./MarketMemoryAndDnaView').then((m) => ({ default: m.MarketMemoryAndDnaView }))
);
const MarketWidePhase2View = lazy(() =>
  import('./MarketWidePhase2View').then((m) => ({ default: m.MarketWidePhase2View }))
);

const ValuationView = lazy(() =>
  import('./ValuationView').then((m) => ({ default: m.ValuationView }))
);
const FinancialsVaultView = lazy(() =>
  import('./FinancialsVaultView').then((m) => ({ default: m.FinancialsVaultView }))
);
const QuarterlyReportsView = lazy(() =>
  import('./QuarterlyReportsView').then((m) => ({ default: m.QuarterlyReportsView }))
);
const AnnualReportView = lazy(() =>
  import('./AnnualReportView').then((m) => ({ default: m.AnnualReportView }))
);
const StrategicOutlookView = lazy(() =>
  import('./StrategicOutlookView').then((m) => ({ default: m.StrategicOutlookView }))
);
const CatalystCalendarView = lazy(() =>
  import('./CatalystCalendarView').then((m) => ({ default: m.CatalystCalendarView }))
);
const RegulatoryIntelligenceView = lazy(() =>
  import('./RegulatoryIntelligenceView').then((m) => ({ default: m.RegulatoryIntelligenceView }))
);
const CompanyArchiveDashboardView = lazy(() =>
  import('./CompanyArchiveDashboardView').then((m) => ({ default: m.CompanyArchiveDashboardView }))
);

const MacroRisksView = lazy(() =>
  import('./MacroRisksView').then((m) => ({ default: m.MacroRisksView }))
);
const FundamentallyRiskyView = lazy(() =>
  import('./RiskIntelligenceViews').then((m) => ({ default: m.FundamentallyRiskyView }))
);
const TechnicallyRiskyView = lazy(() =>
  import('./RiskIntelligenceViews').then((m) => ({ default: m.TechnicallyRiskyView }))
);
const CompositeDoNotBuyView = lazy(() =>
  import('./RiskIntelligenceViews').then((m) => ({ default: m.CompositeDoNotBuyView }))
);
const MarketOpportunityVsRiskView = lazy(() =>
  import('./RiskIntelligenceViews').then((m) => ({ default: m.MarketOpportunityVsRiskView }))
);

interface HubTabItem<T extends string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

function HubTabBar<T extends string>({
  title,
  subtitle,
  tabs,
  activeTab,
  onSelect,
  trailing,
}: {
  title: string;
  subtitle: string;
  tabs: HubTabItem<T>[];
  activeTab: T;
  onSelect: (id: T) => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div
      title={subtitle}
      className="border border-slate-300 dark:border-[#243044] rounded-sm bg-white dark:bg-[#000000] px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 font-mono"
    >
      <div className="flex flex-wrap items-center gap-1 min-w-0">
        <span className="bbg-fn-tag mr-1">
          {title}
        </span>
        <div className="flex flex-wrap items-center gap-0.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelect(tab.id)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-[10px] font-bold uppercase tracking-wide transition-colors whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'border-amber-500 bg-amber-500 text-black'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-[#2c3a52] hover:bg-slate-100 dark:hover:bg-[#0b111c] hover:text-slate-900 dark:hover:text-amber-300'
                }`}
              >
                <Icon className="w-2.5 h-2.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      {trailing && <div className="flex flex-wrap items-center gap-1 shrink-0">{trailing}</div>}
    </div>
  );
}

const HubLoader = () => (
  <div className="border border-slate-200 dark:border-[#1f293b] rounded-sm bg-white dark:bg-[#06090f] p-4 text-[10.5px] font-mono text-amber-500 uppercase tracking-wider">
    LOADING TERMINAL MODULE…
  </div>
);

export type ScreenerHubSubTab =
  | 'master-screener'
  | 'screener'
  | 'radar'
  | 'knowledge-alpha-setups'
  | 'signal-scorecard';

export interface UnifiedScreenerHubProps {
  activeSubTab: ScreenerHubSubTab;
  onSelectSubTab: (tab: ScreenerHubSubTab) => void;
  dates: string[];
  equityOnly: boolean;
  screenerTarget: { symbol: string; tick: number } | null;
  screenerSubViewTarget: { view: 'screener' | 'gems' | 'monitor'; tick: number } | null;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol?: string) => void;
  onInspectInScreener: (symbol: string) => void;
  onInspectInQuant: (symbol: string) => void;
  onInspectStockFloorSheet: (symbol: string, date?: string) => void;
  onScreenerSymbolChange: (symbol: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

export const UnifiedScreenerHub: React.FC<UnifiedScreenerHubProps> = ({
  activeSubTab,
  onSelectSubTab,
  dates,
  equityOnly,
  screenerTarget,
  screenerSubViewTarget,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onInspectInScreener,
  onInspectInQuant,
  onInspectStockFloorSheet,
  onScreenerSymbolChange,
  onSelectFundamentalMenu,
}) => {
  const tabs: HubTabItem<ScreenerHubSubTab>[] = [
    { id: 'master-screener', label: 'Master Confluence Screener', icon: SlidersHorizontal },
    { id: 'screener', label: '9-Investor & Hidden Gems', icon: Award },
    { id: 'radar', label: 'Opportunity Radar', icon: Sparkles },
    { id: 'knowledge-alpha-setups', label: 'Knowledge Alpha Setups', icon: BookOpen },
    { id: 'signal-scorecard', label: 'Signal Scorecard', icon: Gauge },
  ];

  return (
    <div className="space-y-2">
      <HubTabBar
        title="Screener"
        subtitle="Multi-factor confluence, 9-investor dossiers, knowledge-base setups & signal scorecards"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
      />
      <Suspense fallback={<HubLoader />}>
        {activeSubTab === 'master-screener' && (
          <MasterScreenerView
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInAnalyzer={onInspectInAnalyzer}
            onOpenValuation={onOpenValuation}
            onInspectInScreener={onInspectInScreener}
          />
        )}
        {activeSubTab === 'screener' && (
          <FundamentalScreenerView
            equityOnly={equityOnly}
            initialTarget={screenerTarget}
            initialSubView={screenerSubViewTarget}
            onInspectSymbol={onInspectSymbol}
            onInspectInAnalyzer={onInspectInAnalyzer}
            onOpenValuation={onOpenValuation}
            onSymbolChange={onScreenerSymbolChange}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'radar' && (
          <OpportunityRadarView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInQuant={onInspectInQuant}
            onInspectInAnalyzer={onInspectInAnalyzer}
          />
        )}
        {activeSubTab === 'knowledge-alpha-setups' && (
          <KnowledgeFusionSetupsView
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInScreener={onInspectInScreener}
            onInspectFloorSheet={onInspectStockFloorSheet}
          />
        )}
        {activeSubTab === 'signal-scorecard' && (
          <SignalScorecardView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
      </Suspense>
    </div>
  );
};

export type MarketFlowHubSubTab =
  | 'overview'
  | 'pulse'
  | 'turnover'
  | 'sector-rotation'
  | 'direction'
  | 'scanners'
  | 'explorer'
  | 'analyzer';

export interface MarketFlowHubProps {
  activeSubTab: MarketFlowHubSubTab;
  onSelectSubTab: (tab: MarketFlowHubSubTab) => void;
  dates: string[];
  daily: DailyAggregate[];
  equityOnly: boolean;
  allSymbols: SymbolInfo[];
  explorerSymbol: string | null;
  quantSymbol: string | null;
  quantNavTick: number;
  onInspectSymbol: (symbol: string) => void;
  onInspectInQuant: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenScheduler: () => void;
  onExplorerSymbolChange: (symbol: string) => void;
}

export const MarketFlowHub: React.FC<MarketFlowHubProps> = ({
  activeSubTab,
  onSelectSubTab,
  dates,
  daily,
  equityOnly,
  allSymbols,
  explorerSymbol,
  quantSymbol,
  quantNavTick,
  onInspectSymbol,
  onInspectInQuant,
  onInspectInAnalyzer,
  onOpenScheduler,
  onExplorerSymbolChange,
}) => {
  const tabs: HubTabItem<MarketFlowHubSubTab>[] = [
    { id: 'overview', label: 'Market Overview', icon: BarChart3 },
    { id: 'pulse', label: 'Market Pulse', icon: Gauge },
    { id: 'turnover', label: 'Top Turnover', icon: TrendingUp },
    { id: 'sector-rotation', label: 'Sector Rotation', icon: Layers },
    { id: 'direction', label: 'Turnover × Direction', icon: Activity },
    { id: 'scanners', label: 'Quant Scanners', icon: Radar },
    { id: 'explorer', label: 'Stock Explorer', icon: CandlestickChart },
    { id: 'analyzer', label: 'ICT/SMC Analyzer', icon: Crosshair },
  ];

  return (
    <div className="space-y-2">
      <HubTabBar
        title="Market Flow"
        subtitle="Breadth, sector rotation, unusual turnover, quant scanners, and ICT/SMC charts"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
      />
      <Suspense fallback={<HubLoader />}>
        {activeSubTab === 'overview' && (
          <OverviewView
            dates={dates}
            daily={daily}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInQuant={onInspectInQuant}
            onInspectInAnalyzer={onInspectInAnalyzer}
            onOpenScheduler={onOpenScheduler}
          />
        )}
        {activeSubTab === 'pulse' && (
          <MarketPulseView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'turnover' && (
          <TopTurnoverView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'sector-rotation' && (
          <SectorRotationView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'direction' && (
          <TurnoverDirectionView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInQuant={onInspectInQuant}
            onInspectInAnalyzer={onInspectInAnalyzer}
          />
        )}
        {activeSubTab === 'scanners' && (
          <ScannersView
            dates={dates}
            equityOnly={equityOnly}
            initialQuantSymbol={quantSymbol}
            initialQuantTick={quantNavTick}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'explorer' && (
          <StockExplorerView
            dates={dates}
            equityOnly={equityOnly}
            initialSymbol={explorerSymbol}
            onInspectInQuant={onInspectInQuant}
            onSymbolChange={onExplorerSymbolChange}
          />
        )}
        {activeSubTab === 'analyzer' && (
          <AnalyzerView
            dates={dates}
            equityOnly={equityOnly}
            allSymbols={allSymbols}
            initialSymbol={explorerSymbol}
            onSymbolChange={onExplorerSymbolChange}
          />
        )}
      </Suspense>
    </div>
  );
};

export type FloorSheetHubSubTab =
  | 'floor-sheet-dashboard'
  | 'broker-intelligence'
  | 'stock-floor-sheet'
  | 'trading-intelligence'
  | 'trade-opportunity-radar'
  | 'market-memory-dna'
  | 'market-wide-phase2';

export interface FloorSheetHubProps {
  activeSubTab: FloorSheetHubSubTab;
  onSelectSubTab: (tab: FloorSheetHubSubTab) => void;
  brokerFocusId: string | null;
  floorSheetSymbol: string | null;
  floorSheetDate: string | null;
  onInspectStockFloorSheet: (symbol: string, date?: string) => void;
  onInspectBroker: (brokerId: string, date?: string) => void;
  onInspectSymbol: (symbol: string) => void;
}

export const FloorSheetHub: React.FC<FloorSheetHubProps> = ({
  activeSubTab,
  onSelectSubTab,
  brokerFocusId,
  floorSheetSymbol,
  floorSheetDate,
  onInspectStockFloorSheet,
  onInspectBroker,
  onInspectSymbol,
}) => {
  const tabs: HubTabItem<FloorSheetHubSubTab>[] = [
    { id: 'floor-sheet-dashboard', label: 'Session Dashboard', icon: Layers },
    { id: 'broker-intelligence', label: 'Broker Intelligence', icon: Compass },
    { id: 'stock-floor-sheet', label: 'Stock Floor Sheet', icon: BarChart3 },
    { id: 'trading-intelligence', label: 'Trading Intelligence', icon: Crosshair },
    { id: 'trade-opportunity-radar', label: 'Early Radar', icon: Radar },
    { id: 'market-memory-dna', label: 'Pattern DNA & Memory', icon: Brain },
    { id: 'market-wide-phase2', label: 'Rotation & Alerts', icon: Bell },
  ];

  return (
    <div className="space-y-2">
      <HubTabBar
        title="Floor Sheet"
        subtitle="Broker accumulation/distribution, concentration HHI, trade-size footprints & DNA memory"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
      />
      <Suspense fallback={<HubLoader />}>
        {activeSubTab === 'floor-sheet-dashboard' && (
          <FloorSheetDashboardView
            onInspectStockFloorSheet={onInspectStockFloorSheet}
            onInspectBroker={onInspectBroker}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'broker-intelligence' && (
          <BrokerIntelligenceView
            initialBrokerId={brokerFocusId}
            initialDate={floorSheetDate}
            onInspectStockFloorSheet={onInspectStockFloorSheet}
          />
        )}
        {activeSubTab === 'stock-floor-sheet' && (
          <StockFloorSheetView
            initialSymbol={floorSheetSymbol}
            initialDate={floorSheetDate}
            onInspectBroker={onInspectBroker}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'trading-intelligence' && (
          <TradingIntelligenceView
            onInspectStockFloorSheet={onInspectStockFloorSheet}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'trade-opportunity-radar' && (
          <TradeOpportunityRadarView
            onInspectStockFloorSheet={onInspectStockFloorSheet}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'market-memory-dna' && (
          <MarketMemoryAndDnaView onInspectStockFloorSheet={onInspectStockFloorSheet} />
        )}
        {activeSubTab === 'market-wide-phase2' && (
          <MarketWidePhase2View
            onInspectStockFloorSheet={onInspectStockFloorSheet}
            onInspectBroker={onInspectBroker}
          />
        )}
      </Suspense>
    </div>
  );
};

export type FundamentalsHubSubTab =
  | 'valuation'
  | 'quarterly-reports'
  | 'financials-vault'
  | 'annual-reports'
  | 'strategic-outlook'
  | 'catalyst-calendar'
  | 'regulatory-intelligence'
  | 'archive-monitor';

export interface FundamentalsHubProps {
  activeSubTab: FundamentalsHubSubTab;
  onSelectSubTab: (tab: FundamentalsHubSubTab) => void;
  equityOnly: boolean;
  allSymbols: SymbolInfo[];
  activeTicker: string | null;
  valuationSymbol: string | null;
  annualReportSymbol: string | null;
  vaultSymbol: string | null;
  explorerSymbol: string | null;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onInspectInScreener: (symbol: string) => void;
  onOpenValuation: (symbol?: string) => void;
  onOpenAnnualReports: (symbol?: string) => void;
  onValuationSymbolChange: (symbol: string) => void;
  onAnnualReportSymbolChange: (symbol: string) => void;
  onStrategicOutlookSymbolChange: (symbol: string) => void;
  onVaultSymbolChange: (symbol: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

export const FundamentalsHub: React.FC<FundamentalsHubProps> = ({
  activeSubTab,
  onSelectSubTab,
  equityOnly,
  allSymbols,
  activeTicker,
  valuationSymbol,
  annualReportSymbol,
  vaultSymbol,
  explorerSymbol,
  onInspectSymbol,
  onInspectInAnalyzer,
  onInspectInScreener,
  onOpenValuation,
  onOpenAnnualReports,
  onValuationSymbolChange,
  onAnnualReportSymbolChange,
  onStrategicOutlookSymbolChange,
  onVaultSymbolChange,
  onSelectFundamentalMenu,
}) => {
  const tabs: HubTabItem<FundamentalsHubSubTab>[] = [
    { id: 'valuation', label: 'Valuation', icon: Scale },
    { id: 'quarterly-reports', label: 'Q-Reports', icon: FileBarChart2 },
    { id: 'financials-vault', label: 'Q-Vault', icon: Database },
    { id: 'annual-reports', label: 'Annual', icon: FileText },
    { id: 'strategic-outlook', label: 'Heat Map', icon: LayoutGrid },
    { id: 'catalyst-calendar', label: 'Catalysts', icon: CalendarClock },
    { id: 'regulatory-intelligence', label: 'Regulatory', icon: Landmark },
    { id: 'archive-monitor', label: 'Archive', icon: Database },
  ];

  const activeSym = activeTicker || valuationSymbol || annualReportSymbol || vaultSymbol || explorerSymbol;

  return (
    <div className="hub-embed space-y-2">
      <HubTabBar
        title="Fundamentals"
        subtitle="Intrinsic valuation, quarterly statements, annual reports, dividends/AGMs, and NRB/SEBON/CDSC feeds"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
        trailing={
          <>
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('screener', activeSym)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-slate-200 dark:border-[#1c2638] text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 hover:text-amber-500 dark:hover:text-amber-300 hover:border-amber-500/40 whitespace-nowrap"
            >
              <Award className="w-2.5 h-2.5" />
              <span>9-Investor</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('gems', activeSym)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-slate-200 dark:border-[#1c2638] text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-500 dark:hover:text-emerald-300 hover:border-emerald-500/40 whitespace-nowrap"
            >
              <Gem className="w-2.5 h-2.5" />
              <span>Gems &amp; KB</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('monitor', activeSym)}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-slate-200 dark:border-[#1c2638] text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 hover:text-sky-500 dark:hover:text-sky-300 hover:border-sky-500/40 whitespace-nowrap"
            >
              <CalendarClock className="w-2.5 h-2.5" />
              <span>Q-Monitor</span>
            </button>
          </>
        }
      />
      <Suspense fallback={<HubLoader />}>
        {activeSubTab === 'valuation' && (
          <ValuationView
            equityOnly={equityOnly}
            initialSymbol={valuationSymbol || activeTicker || explorerSymbol}
            onInspectSymbol={onInspectSymbol}
            onInspectInAnalyzer={onInspectInAnalyzer}
            onInspectInScreener={onInspectInScreener}
            onSymbolChange={onValuationSymbolChange}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'quarterly-reports' && (
          <QuarterlyReportsView
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onInspectInAnalyzer={onInspectInAnalyzer}
            onOpenValuation={onOpenValuation}
            onOpenAnnualReports={onOpenAnnualReports}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'financials-vault' && (
          <FinancialsVaultView
            allSymbols={allSymbols}
            initialSymbol={
              vaultSymbol || activeTicker || valuationSymbol || annualReportSymbol || explorerSymbol
            }
            onSymbolChange={onVaultSymbolChange}
            onInspectChart={onInspectSymbol}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'annual-reports' && (
          <AnnualReportView
            equityOnly={equityOnly}
            initialSymbol={annualReportSymbol || activeTicker || valuationSymbol || explorerSymbol}
            onSymbolChange={onAnnualReportSymbolChange}
            onOpenValuation={onOpenValuation}
            onInspectInScreener={onInspectInScreener}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'strategic-outlook' && (
          <StrategicOutlookView
            equityOnly={equityOnly}
            initialSymbol={
              activeTicker || annualReportSymbol || valuationSymbol || explorerSymbol
            }
            onSymbolChange={onStrategicOutlookSymbolChange}
            onOpenAnnualReports={onOpenAnnualReports}
            onOpenValuation={onOpenValuation}
            onInspectSymbol={onInspectSymbol}
            onInspectInScreener={onInspectInScreener}
            onSelectFundamentalMenu={onSelectFundamentalMenu}
          />
        )}
        {activeSubTab === 'catalyst-calendar' && (
          <CatalystCalendarView
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
            onOpenValuation={onOpenValuation}
          />
        )}
        {activeSubTab === 'regulatory-intelligence' && (
          <RegulatoryIntelligenceView
            onInspectSymbol={onInspectSymbol}
            onOpenValuation={onOpenValuation}
          />
        )}
        {activeSubTab === 'archive-monitor' && (
          <CompanyArchiveDashboardView
            onInspectSymbol={onInspectSymbol}
            onInspectInScreener={onInspectInScreener}
          />
        )}
      </Suspense>
    </div>
  );
};

export type RiskMacroHubSubTab =
  | 'macro'
  | 'do-not-buy'
  | 'fundamentally-risky'
  | 'technically-risky'
  | 'opportunity-vs-risk';

export interface RiskMacroHubProps {
  activeSubTab: RiskMacroHubSubTab;
  onSelectSubTab: (tab: RiskMacroHubSubTab) => void;
  dates: string[];
  equityOnly: boolean;
  onInspectSymbol: (symbol: string) => void;
}

export const RiskMacroHub: React.FC<RiskMacroHubProps> = ({
  activeSubTab,
  onSelectSubTab,
  dates,
  equityOnly,
  onInspectSymbol,
}) => {
  const tabs: HubTabItem<RiskMacroHubSubTab>[] = [
    { id: 'macro', label: 'Macro & Policy Risks', icon: Globe },
    { id: 'do-not-buy', label: 'DO NOT BUY Shield', icon: AlertOctagon },
    { id: 'fundamentally-risky', label: 'Fundamentally Risky', icon: FileWarning },
    { id: 'technically-risky', label: 'Technically Risky', icon: ShieldAlert },
    { id: 'opportunity-vs-risk', label: 'Opportunity vs Risk', icon: Scale },
  ];

  return (
    <div className="space-y-2">
      <HubTabBar
        title="Risk Shield"
        subtitle="NRB/SEBON macro conditions, composite exclusion lists, and risk-adjusted universe mapping"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
      />
      <Suspense fallback={<HubLoader />}>
        {activeSubTab === 'macro' && (
          <MacroRisksView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'do-not-buy' && (
          <CompositeDoNotBuyView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'fundamentally-risky' && (
          <FundamentallyRiskyView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'technically-risky' && (
          <TechnicallyRiskyView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
        {activeSubTab === 'opportunity-vs-risk' && (
          <MarketOpportunityVsRiskView
            dates={dates}
            equityOnly={equityOnly}
            onInspectSymbol={onInspectSymbol}
          />
        )}
      </Suspense>
    </div>
  );
};
