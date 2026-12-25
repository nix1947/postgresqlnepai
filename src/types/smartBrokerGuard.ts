export type BrokerAlphaTier = 'Smart Alpha' | 'Neutral' | 'Retail Herd';

export type WashRiskLevel = 'Low' | 'Elevated' | 'High';

export type BrokerFlowDivergenceLabel =
  | 'Smart Accumulation'
  | 'Smart Distribution'
  | 'Herd Chasing'
  | 'Mixed Flow'
  | 'Thin Data';

export type SmartBrokerScoringMode = 'multi_session_realized' | 'single_session_proxy';

export type SupportCostBasisMode = 'exact_swing_low' | 'partial_window' | 'no_data';

export interface BrokerTierProfile {
  brokerId: string;
  tier: BrokerAlphaTier;
  alphaScore: number; // 0..100
  scoringMode: SmartBrokerScoringMode;
  sessionsActive: number;
  totalTurnoverCr: number;
  netValueCr: number;
  selfMatchPct: number;
  avgTicketRs: number;
  uniqueStocksTraded: number;
  winRatePct: number | null; // only populated when multi_session_realized has forward outcomes
  avgForwardRoiPct: number | null;
  topNetBuySymbol: string | null;
  reason: string;
}

export interface CircularRingDetail {
  kind: 'self' | 'pair' | 'triad';
  brokers: string[];
  label: string; // e.g. "#42 ↔ #53" or "#12 → #45 → #28 → #12"
  matchedValueCr: number;
  shareOfTurnoverPct: number;
  contractCount: number;
}

export interface SymbolBrokerGuardRow {
  brokerId: string;
  tier: BrokerAlphaTier;
  alphaScore: number;
  buyQty: number;
  sellQty: number;
  netQty: number;
  netValueCr: number;
  avgBuyRate: number | null;
  avgSellRate: number | null;
  unrealizedPnlPct: number | null;
  shareOfTurnoverPct: number;
}

export interface SmartBrokerSymbolGuard {
  symbol: string;
  asOfDate: string | null;
  latestPriceDate: string | null;
  ltp: number | null;
  sessionMode?: 'LIVE' | 'EOD';
  isLiveLtp?: boolean;
  sessionsAnalyzed: number;
  scoringMode: SmartBrokerScoringMode;
  totalTurnoverCr: number;
  totalContracts: number;
  activeBuyBrokers: number;
  activeSellBrokers: number;

  // 1) Circular / Syndicate Ring Wash Detection
  selfCrossPct: number;
  pairPingPongPct: number;
  triadCyclePct: number;
  totalCircularPct: number;
  washRiskLevel: WashRiskLevel;
  washRiskFlag: boolean;
  rings: CircularRingDetail[];

  // 2) Live Cost-Basis & Unrealized PnL Meter
  top5BuyerAvgCost: number | null;
  top5UnrealizedPnlPct: number | null;
  smartAlphaAvgCost: number | null;
  smartAlphaUnrealizedPnlPct: number | null;
  costZoneLabel: 'Profit Cushion' | 'Near Cost Basis' | 'Trapped Underwater' | 'No Data';

  // 2b) Support-Low-to-LTP Anchored Broker Avg Cost
  supportLowDate: string | null;
  supportLowPrice: number | null;
  supportToLtpFromDate: string | null;
  supportToLtpSessions: number;
  supportToLtpBasis: SupportCostBasisMode;
  supportToLtpTop5AvgCost: number | null;
  supportToLtpTop5PnlPct: number | null;
  supportToLtpSmartAvgCost: number | null;
  supportToLtpSmartPnlPct: number | null;
  supportToLtpAllAvgCost: number | null;
  supportToLtpAllPnlPct: number | null;

  // 3) Smart vs Herd Net Flow Divergence
  smartNetValueCr: number;
  neutralNetValueCr: number;
  herdNetValueCr: number;
  smartBuySharePct: number; // 0..100 share of positive net flow led by Smart Alpha
  divergenceLabel: BrokerFlowDivergenceLabel;

  // 4) Per-Broker Breakdown
  topAccumulators: SymbolBrokerGuardRow[];
  topDistributors: SymbolBrokerGuardRow[];
  notes: string[];
}

export interface SmartBrokerLeaderboardResponse {
  asOfDate: string | null;
  sessionMode?: 'LIVE' | 'EOD';
  isLiveLtp?: boolean;
  sessionsAnalyzed: number;
  scoringMode: SmartBrokerScoringMode;
  totalSymbolsAnalyzed: number;
  totalContractsAnalyzed: number;
  tierCounts: {
    smartAlpha: number;
    neutral: number;
    retailHerd: number;
  };
  brokers: BrokerTierProfile[];
  topWashRiskSymbols: Array<{
    symbol: string;
    totalTurnoverCr: number;
    totalContracts: number;
    selfCrossPct: number;
    pairPingPongPct: number;
    triadCyclePct: number;
    totalCircularPct: number;
    washRiskLevel: WashRiskLevel;
    topRingLabel: string | null;
  }>;
  topSmartAccumSymbols: Array<{
    symbol: string;
    ltp: number | null;
    totalTurnoverCr: number;
    smartNetValueCr: number;
    herdNetValueCr: number;
    top5BuyerAvgCost: number | null;
    top5UnrealizedPnlPct: number | null;
    supportLowPrice: number | null;
    supportLowDate: string | null;
    supportToLtpTop5AvgCost: number | null;
    supportToLtpTop5PnlPct: number | null;
    supportToLtpBasis: SupportCostBasisMode;
    divergenceLabel: BrokerFlowDivergenceLabel;
    washRiskLevel: WashRiskLevel;
  }>;
  caveat: string;
}
