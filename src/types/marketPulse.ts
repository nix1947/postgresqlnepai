export type MarketTrafficLight = 'RISK_ON' | 'SELECTIVE' | 'CHOP' | 'DEFENSIVE';

export type SectorQuadrant = 'Leading' | 'Improving' | 'Weakening' | 'Lagging';

export type MacroLiquidityStatus = 'SUPPORTIVE' | 'NEUTRAL' | 'TIGHT' | 'NO_DATA';

export interface SectorRotationRow {
  sector: string;
  stockCount: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  breadthPct: number;
  avgChangePct: number;
  turnoverCr: number;
  turnoverSharePct: number;
  avg20dTurnoverSharePct: number | null;
  turnoverSurgeRatio: number | null;
  rs5dPct: number | null;
  rs20dPct: number | null;
  quadrant: SectorQuadrant;
  isHotSector: boolean;
}

export interface MacroLiquidityRead {
  status: MacroLiquidityStatus;
  cdRatioPct: number | null;
  interbankRatePct: number | null;
  asOfDate: string | null;
  source: string | null;
  summary: string;
}

export interface MarketTurnSignals {
  distributionDays25d: number | null;
  distributionAlertLevel: 'NONE' | 'WATCH' | 'HIGH' | 'NO_DATA';
  ftdDetected: boolean;
  ftdDate: string | null;
  ftdNote: string | null;
  topWarning: string | null;
}

export interface MarketPulseResponse {
  generatedAt: string;
  tradingDate: string | null;
  activeSessionMode: 'LIVE' | 'EOD';
  requestedSessionMode: 'AUTO' | 'LIVE' | 'EOD';
  isMarketOpenNow: boolean;
  sessionElapsedPct: number | null;
  volumeProjectionFactor: number | null;
  historySessions: number;
  trafficLight: MarketTrafficLight;
  trafficLightLabel: string;
  recommendedDeployPctRange: string;
  recommendedCashPctRange: string;
  actionHeadline: string;
  score: number; // 0..100 composite market health
  index: {
    value: number | null;
    changePct: number | null;
    marketAvgChangePct: number | null;
    return5dPct: number | null;
    return20dPct: number | null;
    aboveEma20Pct: number | null;
    aboveEma50Pct: number | null;
  };
  breadth: {
    totalStocks: number;
    advancers: number;
    decliners: number;
    unchanged: number;
    breadthPct: number;
    adRatio: number | null;
    new20dHighs: number | null;
    new20dLows: number | null;
  };
  liquidity: {
    turnoverCr: number;
    projectedTurnoverCr: number;
    avg20dTurnoverCr: number | null;
    turnoverRatioVs20d: number | null;
    label: string;
  };
  macro: MacroLiquidityRead;
  turnSignals: MarketTurnSignals;
  hotSectors: SectorRotationRow[];
  sectors: SectorRotationRow[];
  caveat: string | null;
}
