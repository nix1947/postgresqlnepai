export type AutoLabCloseHorizon = 'weekly' | 'monthly';

export type AutoLabPlanId =
  | 'triple_lock'
  | 'profit_10plus'
  | 'vcp_squeeze'
  | 'smart_money_base'
  | 'support_line'
  | 'sniper_5'
  | 'connors_rsi2'
  | 'avwap_pullback'
  | 'bb_squeeze_bounce'
  | 'wyckoff_spring';

export type AutoLabPlanStatus = 'PRIMARY' | 'SECONDARY' | 'CAUTION' | 'PAUSED' | 'LEARNING';

export interface AutoLabTradeRow {
  id: number;
  planId: AutoLabPlanId;
  planLabel: string;
  symbol: string;
  source: 'live_auto' | 'db_replay';
  entryDate: string;
  entryPrice: number;
  stopLoss: number;
  activeStopLoss: number;
  target1: number;
  target2: number | null;
  closeHorizon: AutoLabCloseHorizon;
  maxHoldSessions: number;
  ratchetMode: boolean;
  partialT1Hit: boolean;
  partialExitPrice: number | null;
  partialExitDate: string | null;
  status: 'OPEN' | 'CLOSED';
  exitDate: string | null;
  exitPrice: number | null;
  exitReason: string | null;
  holdSessions: number;
  grossReturnPct: number | null;
  netReturnPct: number | null;
  latestPrice: number | null;
  unrealizedNetPct: number | null;
  confidencePct: number | null;
  setupNote: string | null;
}

export interface AutoLabPlanStat {
  planId: AutoLabPlanId;
  planLabel: string;
  shortLabel: string;
  styleTag: string;
  openCount: number;
  closedCount: number;
  liveClosedCount: number;
  wins: number;
  losses: number;
  winRatePct: number | null;
  avgNetReturnPct: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  totalNetReturnPct: number;
  profitFactor: number | null;
  avgHoldSessions: number | null;
  stopOutRatePct: number | null;
  ratchetSaveCount: number;
  weeklyClosed: number;
  weeklyWinRatePct: number | null;
  monthlyClosed: number;
  monthlyWinRatePct: number | null;
  adaptiveWeight: number;
  status: AutoLabPlanStatus;
  whenToUse: string;
  improvementNote: string;
  bestSymbol: string | null;
  worstSymbol: string | null;
}

export interface AutoLabPeriodBucket {
  periodKey: string; // e.g. '2026-W50' or '2026-11'
  label: string;
  closedTrades: number;
  wins: number;
  winRatePct: number;
  avgNetReturnPct: number;
  totalNetReturnPct: number;
  bestPlanId: AutoLabPlanId | null;
  bestPlanLabel: string | null;
  bestPlanWinRatePct: number | null;
}

export interface AutoLabRunLog {
  id: number;
  tradingDate: string;
  closeHorizon: AutoLabCloseHorizon;
  runType: string;
  openedCount: number;
  closedCount: number;
  updatedCount: number;
  recommendedPlanId: string | null;
  summaryNote: string | null;
  runAt: string;
}

export interface AutoLabRecommendation {
  planId: AutoLabPlanId;
  planLabel: string;
  headline: string;
  rationale: string;
  winRatePct: number | null;
  profitFactor: number | null;
  sampleSize: number;
  marketFit: 'HIGH' | 'MEDIUM' | 'DEFENSIVE';
  actionAdvice: string;
}

export type CoachMarketMode = 'RISK_ON_OPEN' | 'SELECTIVE' | 'DEFENSIVE';

export interface CoachLearnedProfile {
  minBuyConfidencePct: number;
  baseMinBuyConfidencePct: number;
  minRewardRiskRatio: number;
  maxDailyBuys: number;
  marketMode: CoachMarketMode;
  marketModeLabel: string;
  overallWinRatePct: number | null;
  overallExpectancyPct: number | null;
  stopOutRatePct: number | null;
  sampleClosedCount: number;
  preferredPlanIds: AutoLabPlanId[];
  avoidPlanIds: AutoLabPlanId[];
  preferredSymbols: string[];
  avoidSymbols: string[];
  selfReviewSummary: string;
  feedbackLessons: string[];
  ruleAdjustments: Array<{
    rule: string;
    before: string;
    after: string;
    why: string;
  }>;
}

export interface CoachPickCandidate {
  symbol: string;
  sector: string;
  planId: AutoLabPlanId;
  planLabel: string;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number | null;
  netRewardRisk: number | null;
  baseConfidencePct: number;
  adjustedConvictionPct: number;
  verdict: 'BUY_CANDIDATE' | 'WATCH_ONLY' | 'SKIP';
  planStatus: AutoLabPlanStatus;
  reasonsPassed: string[];
  reasonsBlocked: string[];
  plainEnglishWhy: string;
  setupNote: string;
}

export interface AutoLabCoachPicksReport {
  asOfDate: string;
  closeHorizon: AutoLabCloseHorizon;
  decision: 'SELECTIVE_BUY' | 'HOLD_CASH';
  headline: string;
  plainEnglishSummary: string;
  screenedCount: number;
  buyPicks: CoachPickCandidate[];
  watchList: CoachPickCandidate[];
  skippedCount: number;
  skippedExamples: CoachPickCandidate[];
  learnedProfile: CoachLearnedProfile;
}

export interface AutoLabReportResponse {
  asOfDate: string;
  closeHorizon: AutoLabCloseHorizon;
  totalOpenTrades: number;
  totalClosedTrades: number;
  liveAutoTrades: number;
  replayTrades: number;
  overallWinRatePct: number | null;
  overallAvgNetPct: number | null;
  overallProfitFactor: number | null;
  recommendation: AutoLabRecommendation;
  planStats: AutoLabPlanStat[];
  winRateHelpGuide: Array<{
    planId: AutoLabPlanId;
    title: string;
    bestCondition: string;
    avoidCondition: string;
    winRateBand: string;
    exitStyle: string;
  }>;
  weeklyBuckets: AutoLabPeriodBucket[];
  monthlyBuckets: AutoLabPeriodBucket[];
  openTrades: AutoLabTradeRow[];
  recentClosedTrades: AutoLabTradeRow[];
  recentRuns: AutoLabRunLog[];
  lastRunSummary: {
    openedCount: number;
    closedCount: number;
    updatedCount: number;
    runAt: string;
    summaryNote?: string | null;
  } | null;
  convictionGatedMode?: boolean;
  learnedProfile?: CoachLearnedProfile;
  coachPicks?: AutoLabCoachPicksReport;
}
