export type MarketRegimeId = 'PRESERVATION' | 'SELECTIVE_ROTATION' | 'EXPANSION';

export interface MarketRegimeGovernor {
  asOfDate: string;
  floorsheetDate: string | null;
  floorsheetSessionsCount: number;
  priceSessionsCount: number;
  regimeId: MarketRegimeId;
  regimeLabel: string;
  recommendedMaxExposurePct: number;
  recommendedRiskPerTradePct: number;
  maxOpenPositions: number;
  totalActiveStocks: number;
  aboveSma20Count: number;
  aboveSma20Pct: number;
  aboveSma50Count: number;
  aboveSma50Pct: number;
  oversoldRsi35Count: number;
  oversoldRsi35Pct: number;
  momentumRsi60Count: number;
  near52wHighCount: number;
  latestTurnoverCr: number;
  avg20dTurnoverCr: number;
  turnoverVs20dPct: number;
  advancers: number;
  decliners: number;
  tacticalDirectives: string[];
}

export interface BrokerSkillStat {
  brokerId: string;
  tier: 'Alpha Leader' | 'Neutral' | 'Crowd / Lagging';
  evaluatedPositions: number;
  netWinRatePct: number;
  avgForwardReturnPct: number;
  totalDeployedCr: number;
  bestSymbol: string | null;
  bestReturnPct: number | null;
  latestDayNetCr: number;
  latestTopAccumSymbols: string[];
}

export interface WashRiskAlert {
  symbol: string;
  name: string;
  sector: string;
  tradingDate: string;
  close: number;
  changePct: number;
  totalTurnoverCr: number;
  selfCrossPct: number;
  selfCrossTurnoverCr: number;
  reciprocalPairPct: number;
  topPairLabel: string | null;
  riskVerdict: 'Severe Artificial Churn' | 'Elevated Crossing' | 'Watch';
  explanation: string;
}

export interface StealthMicrostructureSignal {
  symbol: string;
  name: string;
  sector: string;
  close: number;
  changePct: number;
  totalTurnoverCr: number;
  stealthBurstCount: number;
  stealthBrokers: string[];
  stealthVolumeCr: number;
  lateSweepTurnoverCr: number;
  lateSweepSharePct: number;
  lateSweepVwap: number | null;
  closedAboveLateVwap: boolean;
  lateBuyersCount: number;
  avgCrPerLateBuyer: number;
  selfCrossPct: number;
  alphaNetFlowCr: number;
  crowdNetFlowCr: number;
  smartVsCrowdSpreadCr: number;
  microstructureScore: number;
  tapeSignature: string;
}

export interface ProAlphaSetup {
  symbol: string;
  name: string;
  sector: string;
  archetype:
    | 'RS Institutional Leader'
    | 'Stealth Pullback Absorption'
    | 'Alpha Broker Divergence'
    | 'Value + Flow Confluence';
  proScore: number;
  volumeConvictionScore: number;
  close: number;
  changePct: number;
  turnoverCr: number;
  turnoverThrustMult: number;
  closePosPct: number;
  ret5dPct: number;
  ret20dPct: number;
  pctOf52wHigh: number;
  rsi14: number;
  atr14: number;
  atrPct: number;
  upDownVol20: number;
  aboveSma20: boolean;
  aboveSma50: boolean;
  // Microstructure overlay
  stealthBurstCount: number;
  lateSweepSharePct: number;
  closedAboveLateVwap: boolean;
  selfCrossPct: number;
  alphaBrokerBuyers: string[];
  smartVsCrowdSpreadCr: number;
  // Fundamental overlay (optional when master screener has coverage)
  masterScore: number | null;
  marginOfSafetyPct: number | null;
  roePct: number | null;
  pe: number | null;
  lockInOverhangFlag: boolean;
  volumeGatePassed: boolean;
  catalystNote: string | null;
  // Volatility-Parity Risk & Execution Plan
  entryPrice: number;
  stopLoss: number;
  breakevenFeePrice: number;
  target1: number;
  target2: number;
  netRrT1: number;
  netRrT2: number;
  recommendedShares: number;
  recommendedCostNpr: number;
  riskAmountNpr: number;
  allocationPctOfCapital: number;
  reasons: string[];
  cautions: string[];
}

export type ConcentrationStyle = 'concentrated' | 'regime_capped';

export interface PyramidTranche {
  trancheNumber: 1 | 2 | 3;
  label: string;
  portionPct: number;
  shares: number;
  triggerPrice: number;
  stopAfterFill: number;
  stopNote: string;
  trancheCostNpr: number;
  cumulativeAllocationPct: number;
}

export interface ConcentratedCorePick {
  rank: number;
  setup: ProAlphaSetup;
  convictionWeightPct: number;
  fullTargetShares: number;
  fullTargetCostNpr: number;
  pilotShares: number;
  pilotCostNpr: number;
  pilotRiskNpr: number;
  pilotRiskPctOfCapital: number;
  fullProfitAtT1Npr: number;
  fullProfitAtT2Npr: number;
  rewardToPilotRiskRatio: number;
  tranches: PyramidTranche[];
  concentrationEdgeSummary: string;
}

export interface ConcentrationPlanSummary {
  slotsRequested: number;
  allocationStyle: ConcentrationStyle;
  targetTotalEquityPct: number;
  cashBufferPct: number;
  pilotTotalDeployedNpr: number;
  pilotTotalDeployedPct: number;
  fullPyramidedCostNpr: number;
  fullPyramidedPct: number;
  pilotCombinedRiskNpr: number;
  pilotCombinedRiskPct: number;
  projectedT2ProfitNpr: number;
  topSectorFocus: Array<{
    sector: string;
    weightPct: number;
    picksCount: number;
  }>;
  volumeGateActive: boolean;
  quietLeadersDeferredCount: number;
  sectorCapApplied: boolean;
  maxPerSectorCount: number;
  picks: ConcentratedCorePick[];
}

export interface HeldPositionActionAdvice {
  posId: string;
  symbol: string;
  sector: string;
  shares: number;
  entryPrice: number;
  currentPrice: number;
  unrealizedPnlNpr: number;
  unrealizedPnlPct: number;
  currentStopLoss: number;
  recommendedNewStopLoss: number;
  verdict: 'PYRAMID ADD' | 'HOLD & TRAIL' | 'CUT / ROTATE TO LEADER';
  suggestedAddShares: number;
  suggestedAddCostNpr: number;
  turnoverThrustMult: number;
  upDownVol20: number;
  selfCrossPct: number;
  rationale: string;
  rotateCandidateSymbol: string | null;
}

export interface SectorRegimeRow {
  sector: string;
  stockCount: number;
  aboveSma20Pct: number;
  avgRet5dPct: number;
  avgRet20dPct: number;
  turnoverCr: number;
  cleanNetSmartCr: number;
  avgSelfCrossPct: number;
  topLeaderSymbol: string | null;
  topLeaderRet20dPct: number | null;
  posture: 'Leading' | 'Rotating In' | 'Defensive' | 'Weak / Avoid';
}

export interface LivePositionProximityRow {
  posId: string;
  symbol: string;
  currentPrice: number;
  stopLoss: number;
  distanceToStopPct: number;
  nextTrancheNumber: 2 | 3 | null;
  nextTriggerPrice: number | null;
  distanceToTriggerPct: number | null;
  armedTranchesCount: number;
  filledTranchesCount: number;
  liveRto: number | null;
  statusLabel: string;
}

export interface WalkForwardStrategyMetrics {
  label: string;
  totalReturnPct: number;
  endingEquityNpr: number;
  tradesCount: number;
  winRatePct: number;
  profitFactor: number | null;
  expectancyPct: number;
  maxDrawdownPct: number;
  avgHoldDays: number;
  pyramidedWinnersCount: number;
}

export interface ConcentrationWalkForwardSummary {
  sessionsEvaluated: number;
  dateRange: string;
  rebalanceStepDays: number;
  concentratedPyramid: WalkForwardStrategyMetrics;
  equalWeightBaseline: WalkForwardStrategyMetrics;
  alphaSpreadPct: number;
  equityCurve: Array<{
    date: string;
    concentratedEquity: number;
    baselineEquity: number;
  }>;
}

export interface ProAlphaOverviewResponse {
  generatedAt: string;
  capitalNpr: number;
  riskPerTradePct: number;
  concentrationSlots: number;
  allocationStyle: ConcentrationStyle;
  regime: MarketRegimeGovernor;
  concentrationPlan: ConcentrationPlanSummary;
  positionActions: HeldPositionActionAdvice[];
  livePositionProximity: LivePositionProximityRow[];
  walkForwardBacktest: ConcentrationWalkForwardSummary | null;
  setups: ProAlphaSetup[];
  stealthSignals: StealthMicrostructureSignal[];
  alphaBrokers: BrokerSkillStat[];
  crowdBrokers: BrokerSkillStat[];
  washAlerts: WashRiskAlert[];
  sectorMatrix: SectorRegimeRow[];
  dataFootprint: {
    priceRowsCount: number;
    floorsheetContractsCount: number;
    floorsheetDateRange: string;
    priceDateRange: string;
  };
}
