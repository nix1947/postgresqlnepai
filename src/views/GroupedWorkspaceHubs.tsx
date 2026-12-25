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
}: {
  title: string;
  subtitle: string;
  tabs: HubTabItem<T>[];
  activeTab: T;
  onSelect: (id: T) => void;
}) {
  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelect(tab.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const HubLoader = () => (
  <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-6 text-xs text-slate-500 dark:text-slate-400">
    Loading workspace module…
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
    <div className="space-y-4">
      <HubTabBar
        title="Unified Screening & Setup Discovery"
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
    <div className="space-y-4">
      <HubTabBar
        title="Market Flow, Sectors & Technical Workbench"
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
    <div className="space-y-4">
      <HubTabBar
        title="Floor Sheet & Institutional Broker Intelligence"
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
    { id: 'valuation', label: 'Pricing & Valuation', icon: Scale },
    { id: 'quarterly-reports', label: 'Quarterly Reports', icon: FileBarChart2 },
    { id: 'financials-vault', label: 'Quarterly Vault', icon: Database },
    { id: 'annual-reports', label: 'Annual Reports', icon: FileText },
    { id: 'strategic-outlook', label: 'Strategic Heat Map', icon: LayoutGrid },
    { id: 'catalyst-calendar', label: 'Catalysts & Lock-Ins', icon: CalendarClock },
    { id: 'regulatory-intelligence', label: 'Regulatory Intel', icon: Landmark },
    { id: 'archive-monitor', label: 'Company Intel Archive', icon: Database },
  ];

  return (
    <div className="space-y-4">
      <HubTabBar
        title="Fundamentals, Valuation & Regulatory Filings"
        subtitle="Intrinsic valuation, quarterly statements, annual reports, dividends/AGMs, and NRB/SEBON/CDSC feeds"
        tabs={tabs}
        activeTab={activeSubTab}
        onSelect={onSelectSubTab}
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
    <div className="space-y-4">
      <HubTabBar
        title="Risk Shield, Macro & Capital Protection"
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
