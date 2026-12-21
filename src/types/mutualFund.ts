export type MutualFundFlowDirection =
  | 'Top #1 Bought'
  | 'Month Fav'
  | 'Strong Accumulation'
  | 'Accumulating'
  | 'Distribution'
  | 'Top #1 Sold'
  | 'Steady';

export type MutualFundConfluenceLabel =
  | 'Strong Bullish'
  | 'MF + Broker Align'
  | 'Divergence (Broker Selling)'
  | 'Broker Accumulating'
  | 'Neutral'
  | 'No Floor Sheet';

export type MutualFundCostSource = 'imported' | 'est_delta_avg' | 'unavailable';

export interface StockMutualFundSignal {
  symbol: string;
  latestMonthKey: string | null;
  latestMonthLabel: string | null;
  fundsHoldingCount: number;
  totalSchemesInMonth: number;
  totalShares: number;
  totalValueCr: number | null;
  holdingRank: number | null; // rank by fund count (breadth)
  holdRankByCount: number | null;
  holdRankByValue: number | null;
  holdRankByQty: number | null;
  isTopHolding: boolean;
  isTopHoldingByValue: boolean;
  isTopHoldingByQty: boolean;
  topHoldingLabel: string | null; // e.g. "MF #1 Value", "MF Top Holding"
  valueTopLabel: string | null; // e.g. "MF #1 Value"
  qtyTopLabel: string | null; // e.g. "MF #1 Qty"
  countTopLabel: string | null; // e.g. "MF #1 Breadth"
  netFlowShares: number | null; // 1M or latest available delta
  netFlowValueCr: number | null;
  flowDirection: MutualFundFlowDirection;
  monthFavScore: number | null; // 0..100 weighted on qty + Rs value bought/sold
  isMonthFav: boolean;
  isTop1Bought: boolean;
  isTop1Sold: boolean;
  monthFavLabel: string | null; // e.g. "MF Month Fav" / "MF Top #1 Buy"
  avgCostPrice: number | null;
  costPriceSource: MutualFundCostSource;
  unrealizedPnlPct: number | null;
  brokerVwap: number | null;
  brokerAvgNas: number | null;
  brokerNetTop5FlowCr: number | null;
  confluenceLabel: MutualFundConfluenceLabel;
  confluenceScore: number | null;
  topHolderSchemes: Array<{
    schemeSymbol: string;
    schemeName: string;
    shares: number;
    valueCr: number | null;
    avgCostPrice: number | null;
  }>;
}

export interface MutualFundSchemeSummary {
  schemeSymbol: string;
  schemeName: string;
  fundType: string | null;
  totalPaidUpCr: number | null;
  expenseRatio: number | null;
  peRatio: number | null;
  dateOfMaturity: string | null;
  latestMonthKey: string | null;
  latestMonthLabel: string | null;
  monthlyNav: number | null;
  weeklyNav: number | null;
  marketPrice: number | null;
  discountPremiumPct: number | null;
  assetStockMarketPct: number | null;
  assetCashPct: number | null;
  assetFixedIncomePct: number | null;
  assetStockMarketAmtCr: number | null;
  expectedDividend: string | null;
  monthlyNavDate: string | null;
  holdingsCount: number;
  equityPortfolioValueCr: number | null;
  monthsStoredCount: number;
  top3Holdings: Array<{
    stockSymbol: string;
    shares: number;
    weightPct: number | null;
  }>;
}

export interface MutualFundCommonStockAgg {
  stockSymbol: string;
  stockName: string;
  sector: string | null;
  ltp: number | null;
  holdRank: number | null; // rank by fund count (backward-compatible)
  holdRankByCount: number | null;
  holdRankByValue: number | null;
  holdRankByQty: number | null;
  isTopHolding: boolean;
  isTopHoldingByValue: boolean;
  isTopHoldingByQty: boolean;
  topHoldingLabel: string | null;
  valueTopLabel: string | null;
  qtyTopLabel: string | null;
  countTopLabel: string | null;
  fundsHoldingCount: number;
  fundsTotalCount: number;
  fundBreadthPct: number;
  totalShares: number;
  prevShares: number | null;
  netSharesDelta: number | null;
  netSharesDeltaPct: number | null;
  totalValueCr: number | null;
  netValueCr: number | null;
  grossBoughtShares: number;
  grossSoldShares: number;
  fundsBuyingCount: number;
  fundsSellingCount: number;
  fundsNewEntryCount: number;
  fundsExitedCount: number;
  avgWeightPct: number | null;
  // Cost & entry benchmark
  avgCostPrice: number | null;
  costPriceSource: MutualFundCostSource;
  unrealizedPnlPct: number | null;
  // Floor sheet broker confluence
  brokerVwap: number | null;
  brokerAvgNas: number | null;
  brokerAvgBsi: number | null;
  brokerAvgDrs: number | null;
  brokerNetTop5FlowCr: number | null;
  brokerSessionsCount: number;
  confluenceLabel: MutualFundConfluenceLabel;
  confluenceScore: number | null;
  // Weighted Month Fav / Top Buy / Top Sell (qty + Rs value)
  monthFavScore: number | null;
  buyWeightScore: number | null;
  sellWeightScore: number | null;
  isMonthFav: boolean;
  topHolderSchemes: Array<{
    schemeSymbol: string;
    schemeName: string;
    shares: number;
    weightPct: number | null;
    avgCostPrice: number | null;
    costPriceSource: MutualFundCostSource;
  }>;
  topBuyerScheme: {
    schemeSymbol: string;
    deltaShares: number;
  } | null;
  topSellerScheme: {
    schemeSymbol: string;
    deltaShares: number;
  } | null;
  buyRank: number | null;
  sellRank: number | null;
  isTop1Bought: boolean;
  isTop1Sold: boolean;
}

export type MutualFundHoldingAction =
  | 'New Entry'
  | 'Increased'
  | 'Unchanged'
  | 'Reduced'
  | 'Full Exit'
  | 'Baseline';

export interface MutualFundSchemeHoldingRow {
  schemeSymbol: string;
  schemeName: string;
  stockSymbol: string;
  stockName: string;
  sector: string | null;
  ltp: number | null;
  shares: number;
  prevShares: number | null;
  deltaShares: number | null;
  deltaPct: number | null;
  marketValueCr: number | null;
  deltaValueCr: number | null;
  portfolioWeightPct: number | null;
  avgCostPrice: number | null;
  costPriceSource: MutualFundCostSource;
  unrealizedPnlPct: number | null;
  brokerVwap: number | null;
  brokerAvgNas: number | null;
  brokerNetTop5FlowCr: number | null;
  confluenceLabel: MutualFundConfluenceLabel;
  action: MutualFundHoldingAction;
  monthKey: string;
  monthLabel: string;
  compareBaseMonthKey: string | null;
  compareBaseMonthLabel: string | null;
}

export interface MutualFundSectorAgg {
  sector: string;
  equityValueCr: number;
  portfolioWeightPct: number;
  totalShares: number;
  scriptsCount: number;
  avgFundsPerScript: number;
  netFlowValueCr: number | null;
  netFlowShares: number | null;
  topScriptSymbol: string;
  topScriptValueCr: number;
  brokerAvgNas: number | null;
  brokerNetTop5FlowCr: number | null;
}

export interface MutualFundMonthTimelineItem {
  monthKey: string;
  monthLabel: string;
  fiscalYear: string;
  bsYear: number;
  bsMonth: number;
  bsOrdinal: number;
  schemesCount: number;
  holdingsRowsCount: number;
  uniqueStocksCount: number;
  totalEquityValueCr: number | null;
  top1Holding: { stockSymbol: string; fundsCount: number; totalShares: number } | null;
  top1HoldingByValue: { stockSymbol: string; valueCr: number; fundsCount: number } | null;
  top1Bought: { stockSymbol: string; netShares: number; fundsBuyingCount: number } | null;
  top1Sold: { stockSymbol: string; netShares: number; fundsSellingCount: number } | null;
}

export interface MutualFundFiscalYearSummary {
  fiscalYear: string;
  monthsCount: number;
  startMonthLabel: string;
  endMonthLabel: string;
  avgEquityValueCr: number | null;
  top1Holding: { stockSymbol: string; fundsCount: number } | null;
  top1NetBought: { stockSymbol: string; netShares: number; fundsBuyingCount: number } | null;
  top1NetSold: { stockSymbol: string; netShares: number; fundsSellingCount: number } | null;
}

export interface MutualFundScrapeRunInfo {
  runId: string;
  triggeredBy: string;
  status: string;
  schemesTotal: number;
  schemesSucceeded: number;
  holdingsUpserted: number;
  monthsDetected: string[];
  errors: string[];
  startedAt: string;
  finishedAt: string | null;
}

export interface MutualFundBrokerWindow {
  startDate: string | null;
  endDate: string | null;
  sessionsCount: number;
}

export interface MutualFundAnalyticsResponse {
  generatedAt: string;
  sourceUrl: string;
  targetMonthKey: string | null;
  targetMonthLabel: string | null;
  compareBaseMonthKey: string | null;
  compareBaseMonthLabel: string | null;
  horizonMonths: number;
  hasHistoricalComparison: boolean;
  brokerWindow: MutualFundBrokerWindow;
  availableMonths: Array<{
    monthKey: string;
    monthLabel: string;
    fiscalYear: string;
    bsOrdinal: number;
    schemesCount: number;
  }>;
  summary: {
    schemesTracked: number;
    monthsArchived: number;
    totalHoldingsRows: number;
    uniqueScriptsHeld: number;
    totalEquityValueCr: number | null;
    top1Holding: MutualFundCommonStockAgg | null; // by fund count
    top1HoldingByValue: MutualFundCommonStockAgg | null; // by Rs Cr deployed
    top1HoldingByQty: MutualFundCommonStockAgg | null; // by share qty
    top1Bought: MutualFundCommonStockAgg | null; // Month Fav (weighted qty + value)
    top1Sold: MutualFundCommonStockAgg | null; // Month Top Sell (weighted qty + value)
    confluenceAlignedCount: number;
    comparedSchemesCount: number;
  };
  schemes: MutualFundSchemeSummary[];
  topHoldings: MutualFundCommonStockAgg[];
  topBoughtStocks: MutualFundCommonStockAgg[];
  topSoldStocks: MutualFundCommonStockAgg[];
  sectorBreakdown: MutualFundSectorAgg[];
  selectedScheme: {
    scheme: MutualFundSchemeSummary;
    bought: MutualFundSchemeHoldingRow[];
    sold: MutualFundSchemeHoldingRow[];
    holdings: MutualFundSchemeHoldingRow[];
  } | null;
  monthlyTimeline: MutualFundMonthTimelineItem[];
  fiscalYearSummaries: MutualFundFiscalYearSummary[];
  lastScrapeRun: MutualFundScrapeRunInfo | null;
}

export interface MutualFundStockDetailResponse {
  symbol: string;
  signal: StockMutualFundSignal | null;
  targetMonthKey: string | null;
  targetMonthLabel: string | null;
  monthHistory: Array<{
    monthKey: string;
    monthLabel: string;
    fiscalYear: string;
    fundsCount: number;
    totalShares: number;
    totalValueCr: number | null;
    deltaSharesFromPrev: number | null;
  }>;
  schemeHolders: Array<{
    schemeSymbol: string;
    schemeName: string;
    shares: number;
    prevShares: number | null;
    deltaShares: number | null;
    valueCr: number | null;
    avgCostPrice: number | null;
    costPriceSource: MutualFundCostSource;
    unrealizedPnlPct: number | null;
    action: MutualFundHoldingAction;
    monthLabel: string;
  }>;
}
