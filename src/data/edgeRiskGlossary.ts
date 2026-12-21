export type GlossaryCategory =
  | 'Risk & Sizing'
  | 'Market Timing'
  | 'Performance Math'
  | 'NEPSE Costs & Rules';

export interface EdgeRiskGlossaryEntry {
  key: string;
  term: string;
  shortLabel: string;
  category: GlossaryCategory;
  body: string;
  example: string;
  actionRule: string;
}

export const EDGE_RISK_GLOSSARY: Record<string, EdgeRiskGlossaryEntry> = {
  rMultiple: {
    key: 'rMultiple',
    term: 'R-Multiple (Risk Unit)',
    shortLabel: 'Profit or loss measured in units of your planned risk.',
    category: 'Performance Math',
    body: 'Before you buy, decide how much money you are willing to lose if the trade goes wrong. That dollar/NPR amount is called "1R". If you win twice that amount, you made +2R. If you lose your planned risk, you lost -1R.',
    example: 'You risk NPR 5,000 on NABIL (buy at 550, stop loss at 525, 200 shares). If you sell at 600 and make NPR 10,000, that is a +2R win. Losing NPR 5,000 is -1R.',
    actionRule: 'Always keep losses near -1R or smaller. Never let a losing trade turn into -3R or -5R.',
  },
  expectancy: {
    key: 'expectancy',
    term: 'Expectancy (in R)',
    shortLabel: 'Average profit or loss you expect to earn per trade over time.',
    category: 'Performance Math',
    body: 'Expectancy combines how often you win with how big your wins are compared to your losses. Formula: (Win Rate × Avg Win R) − (Loss Rate × Avg Loss R). Positive expectancy means your rules make money over many trades.',
    example: 'If you win 40% of trades for +3R and lose 60% for -1R: (0.40 × 3) − (0.60 × 1) = +0.60R per trade. Over 50 trades that is +30R.',
    actionRule: 'Do not chase high win rate alone. A positive expectancy above +0.25R with disciplined sizing builds real wealth.',
  },
  winRate: {
    key: 'winRate',
    term: 'Win Rate',
    shortLabel: 'Percentage of closed trades that ended in a profit.',
    category: 'Performance Math',
    body: 'Out of every 100 trades you close, how many made money after fees. Beginners obsess over win rate, but professionals know a 40% win rate beats a 75% win rate if the wins are much bigger than the losses.',
    example: 'Winning 4 out of 10 trades gives a 40% win rate. If each win makes +3R (+12R) and each loss loses -1R (-6R), you are up +6R overall.',
    actionRule: 'Pair win rate with Reward-to-Risk. Never judge a strategy by win rate alone.',
  },
  profitFactor: {
    key: 'profitFactor',
    term: 'Profit Factor',
    shortLabel: 'Total money won divided by total money lost.',
    category: 'Performance Math',
    body: 'Profit Factor tells you how many rupees (or R) your winning trades earn for every 1 rupee your losing trades give back. Below 1.0 loses money. Above 1.5 is solid. Above 2.0 is strong.',
    example: 'If your winning trades total +18R and your losing trades total -9R, your Profit Factor is 18 ÷ 9 = 2.00.',
    actionRule: 'Aim for a Profit Factor of at least 1.5 across 20+ closed trades before increasing trade size.',
  },
  portfolioHeat: {
    key: 'portfolioHeat',
    term: 'Portfolio Heat',
    shortLabel: 'Total % of your account at risk if every open stop-loss hits at once.',
    category: 'Risk & Sizing',
    body: 'Portfolio heat measures your worst-case combined loss across all stocks you currently hold (assuming every single stop-loss triggers together). It protects you when the whole NEPSE market drops unexpectedly.',
    example: 'If you own 4 stocks and each risks 1.5% of your account, your Portfolio Heat is 6%. If a market crash triggers all 4 stops, you still keep 94% of your capital.',
    actionRule: 'Cap total Portfolio Heat at 6% in normal markets and 8% max in strong confirmed uptrends. Drop toward 0%–2% in downtrends.',
  },
  atr: {
    key: 'atr',
    term: 'ATR (Average True Range, 14-day)',
    shortLabel: 'How much a stock normally moves up and down each day.',
    category: 'Risk & Sizing',
    body: 'ATR measures a stock’s typical daily price swing over the last 14 trading sessions. Fast, jumpy stocks have a high ATR; calm stocks have a low ATR. Using ATR helps you avoid putting your stop-loss too tight.',
    example: 'If a stock trades at NPR 500 with ATR14 of NPR 15, it normally swings NPR 15 per day. A stop just NPR 5 below entry will get hit by normal noise; 1.5× ATR (NPR 22.5 below, at 477.5) gives it breathing room.',
    actionRule: 'Set initial stops around 1.5× to 2× ATR below entry so normal daily wobbles do not shake you out.',
  },
  sma20_50: {
    key: 'sma20_50',
    term: 'SMA20 & SMA50 (Moving Averages)',
    shortLabel: 'Average closing price over the last 20 or 50 trading days.',
    category: 'Market Timing',
    body: 'Simple Moving Averages smooth out daily price noise to show the real trend. SMA20 tracks the short-term (~1 month) trend, and SMA50 tracks the medium-term (~2.5 months) trend.',
    example: 'When a stock closes above both SMA20 and SMA50, buyers are in control. When it trades below both, sellers have the upper hand.',
    actionRule: 'Prefer buying stocks trading above rising SMA20 and SMA50 lines rather than trying to catch falling knives.',
  },
  marketRegime: {
    key: 'marketRegime',
    term: 'Market Regime Gate',
    shortLabel: 'A traffic-light check telling you whether to buy aggressively or stay in cash.',
    category: 'Market Timing',
    body: 'About 3 out of 4 stocks follow the overall market direction. Fighting a falling market destroys good setups. The Market Regime Gate checks how many stocks are healthy, whether buyers are active, and sets a safe maximum cash/equity limit.',
    example: 'Green (Confirmed Uptrend): up to 75%–100% invested. Yellow (Selective/Chop): 20%–65% invested. Red (Downtrend): 0%–25% invested, mostly cash.',
    actionRule: 'Let the market regime control how much money you put to work. Cash is a real trading position.',
  },
  breadth: {
    key: 'breadth',
    term: 'Market Breadth',
    shortLabel: 'How many stocks are rising together versus falling.',
    category: 'Market Timing',
    body: 'Breadth checks whether a rally is genuinely healthy across the whole market or just pushed up by a few big banks/hydros. Strong breadth means more advancers than decliners and most stocks holding above SMA20 and SMA50.',
    example: 'If 180 stocks go up and only 60 fall, breadth is strong (3-to-1). If index is green only because 2 large stocks surged while 170 fell, breadth is weak.',
    actionRule: 'Trust breakouts when >55% of liquid stocks are above SMA20 and advancing turnover dominates.',
  },
  liquidityExitDays: {
    key: 'liquidityExitDays',
    term: 'Liquidity Exit Days',
    shortLabel: 'How many trading days it would take to sell your shares smoothly.',
    category: 'Risk & Sizing',
    body: 'In NEPSE, thin stocks can trap you because there are not enough daily buyers to absorb your shares without pushing the price down. Assuming you limit selling to 20% of average daily volume (avgVol20 × 0.20), this tells you how many days an exit takes.',
    example: 'If you buy 5,000 shares of a stock that only trades 2,000 shares a day, 20% of daily volume is 400 shares/day — it would take 12.5 days to sell safely.',
    actionRule: 'Stick to positions you can exit in 1 to 2 trading days (ideally under 1 day for active swing trades).',
  },
  drawdown: {
    key: 'drawdown',
    term: 'Max Drawdown',
    shortLabel: 'Biggest peak-to-bottom drop your account or R-curve has suffered.',
    category: 'Performance Math',
    body: 'Drawdown measures how painful a losing streak feels from your highest point down to your lowest point before recovering. Small losses recover easily; huge losses require massive gains just to break even.',
    example: 'A 10% loss only needs an 11% gain to recover. A 50% loss needs a 100% gain just to get back to zero.',
    actionRule: 'If your account hits a 6%–8% drawdown, cut your risk-per-trade in half until you rebuild confidence.',
  },
  maxConsecutiveLosses: {
    key: 'maxConsecutiveLosses',
    term: 'Max Consecutive Losses',
    shortLabel: 'Longest streak of losing trades in a row.',
    category: 'Performance Math',
    body: 'Even great traders lose 5 to 8 times in a row purely by chance. Knowing your losing streak keeps you calm and explains why risking too much per trade (like 10%) blows up accounts.',
    example: 'At 1% risk per trade, 6 losses in a row leaves you with 94% of your capital. At 10% risk per trade, 6 losses destroys nearly half your account.',
    actionRule: 'Size every trade so you can calmly survive 8 losing trades in a row without stress.',
  },
  riskOfRuin: {
    key: 'riskOfRuin',
    term: 'Risk of Ruin',
    shortLabel: 'Chance that a bad streak shrinks your account too badly to keep trading.',
    category: 'Risk & Sizing',
    body: 'Risk of Ruin shoots up rapidly when you risk too much per trade or use a strategy with negative expectancy. Small per-trade risk (0.5% to 1.5%) keeps you in the game long enough for your edge to pay off.',
    example: 'Risking 1% per trade on a positive-expectancy plan gives you near-zero chance of blowing up. Risking 5%–10% per trade turns normal streaks into disasters.',
    actionRule: 'Keep risk per trade between 0.5% and 1.5% while learning; never exceed 2%.',
  },
  rewardToRisk: {
    key: 'rewardToRisk',
    term: 'Reward-to-Risk Ratio (R:R)',
    shortLabel: 'How much you stand to make divided by how much you could lose.',
    category: 'Risk & Sizing',
    body: 'Before clicking buy, compare your target profit (above entry) to your stop-loss distance (below entry). A 2:1 or 3:1 R:R means you can be wrong more than half the time and still profit.',
    example: 'Entry 500, Stop 480 (risk = 20), Target 560 (reward = 60). Your R:R is 60 ÷ 20 = 3.0R.',
    actionRule: 'Skip trades with Reward-to-Risk below 2.0R after NEPSE fees and taxes.',
  },
  pyramiding: {
    key: 'pyramiding',
    term: 'Pyramiding (Scaling In)',
    shortLabel: 'Adding to winning trades instead of averaging down on losers.',
    category: 'Risk & Sizing',
    body: 'Beginners buy more when a stock drops ("averaging down"). Professionals do the opposite: start with a half-size position, and only add more shares AFTER the stock proves you right by moving up.',
    example: 'Start with 50% of your planned shares. If the stock reaches +1R, add 25%. At +2R, add the final 25% and move your stop to breakeven so the trade is protected.',
    actionRule: 'Never average down into a losing swing trade. Only add to winners with raised stop-losses.',
  },
  cgt: {
    key: 'cgt',
    term: 'CGT (Capital Gains Tax in Nepal)',
    shortLabel: 'Government tax paid only on net profit when you sell shares.',
    category: 'NEPSE Costs & Rules',
    body: 'For individual investors in NEPSE, short-term holdings (under 365 days) pay 7.5% CGT on net profit, and long-term holdings (365+ days) pay 5% CGT. Losing trades pay zero CGT.',
    example: 'If you earn NPR 10,000 net profit before tax on a swing trade held 3 weeks, 7.5% CGT = NPR 750. You keep NPR 9,250.',
    actionRule: 'Always check net profit AFTER broker commission, 0.015% SEBON fee, NPR 25 DP fee, and CGT.',
  },
  breakEven: {
    key: 'breakEven',
    term: 'True Breakeven Price',
    shortLabel: 'Minimum selling price where you lose zero rupees after all fees.',
    category: 'NEPSE Costs & Rules',
    body: 'If you buy a stock at NPR 500 and sell at NPR 500, you actually lose money because of buy fees, sell fees, and DP charges. True Breakeven solves the exact price needed to walk away flat.',
    example: 'Buying 100 shares at NPR 500 (NPR 50,000) incurs broker + SEBON + DP fees on both buy and sell sides, pushing true breakeven slightly above NPR 504.',
    actionRule: 'Move your protective stop above True Breakeven (not just your entry price) when locking in a risk-free trade.',
  },
  positionSizing: {
    key: 'positionSizing',
    term: 'Volatility Position Sizing',
    shortLabel: 'Calculating exact share count so every trade loses the same % if stopped out.',
    category: 'Risk & Sizing',
    body: 'Instead of guessing "let me buy NPR 1 lakh of this stock", calculate shares from your risk budget: Max NPR Risk ÷ Risk Per Share. Volatile stocks automatically get fewer shares; calm stocks get more.',
    example: 'Capital NPR 500,000, Risk 1% = NPR 5,000 max loss. If entry is 500 and stop is 475 (risk = NPR 25/share), buy 5,000 ÷ 25 = 200 shares.',
    actionRule: 'Size every trade with the calculator before placing your TMS order.',
  },
  rsi14: {
    key: 'rsi14',
    term: 'RSI (Relative Strength Index, 14)',
    shortLabel: 'Momentum gauge from 0 to 100 showing if buyers or sellers are exhausted.',
    category: 'Market Timing',
    body: 'RSI compares recent up-days to recent down-days. Between 50 and 70 shows healthy upward momentum. Above 75 can be stretched ("overbought" short term). Below 35 shows heavy selling.',
    example: 'A breakout stock rising with RSI around 58–68 often has room to run without being overheated.',
    actionRule: 'Do not buy solely because RSI is low (<30); wait for price to curl back up above SMA20.',
  },
  lotSize: {
    key: 'lotSize',
    term: '10-Share Odd/Regular Lot',
    shortLabel: 'Rounding shares down to multiples of 10 for smoother NEPSE execution.',
    category: 'NEPSE Costs & Rules',
    body: 'In NEPSE, regular board orders execute in multiples of 10 shares (odd-lot orders can trade below 10 shares with wider spreads and lower liquidity). Rounding DOWN guarantees you never exceed your max risk limit.',
    example: 'If the math suggests 237 shares, rounding down to a 10-share lot gives 230 shares — keeping your risk safely under 1%.',
    actionRule: 'Always round DOWN (never up) so fees and lot rounding never push risk above your cap.',
  },
};

export const EDGE_RISK_GLOSSARY_LIST: EdgeRiskGlossaryEntry[] = Object.values(EDGE_RISK_GLOSSARY);

export const GLOSSARY_CATEGORIES: Array<'All' | GlossaryCategory> = [
  'All',
  'Risk & Sizing',
  'Market Timing',
  'Performance Math',
  'NEPSE Costs & Rules',
];

export interface DailyRoutineStep {
  id: string;
  order: number;
  title: string;
  minutes: string;
  plainEnglishWhy: string;
  whereInApp: string;
}

export const DAILY_ROUTINE_STEPS: DailyRoutineStep[] = [
  {
    id: 'check-regime',
    order: 1,
    title: 'Check the Market Regime Gate first',
    minutes: '2 min',
    plainEnglishWhy: 'Decide if today is a "green light" (normal buying), "yellow light" (small selective trades), or "red light" (protect cash). Never force trades in a red market.',
    whereInApp: 'Edge & Risk Lab → Market Regime Dial',
  },
  {
    id: 'check-portfolio-heat',
    order: 2,
    title: 'Review open positions & Portfolio Heat',
    minutes: '3 min',
    plainEnglishWhy: 'Check if any stock hit your stop-loss or reached +1R/+2R where you can trail your stop up to True Breakeven. Ensure total Portfolio Heat stays under 6%–8%.',
    whereInApp: 'Portfolio & Trade Desk + R-Multiple Journal',
  },
  {
    id: 'scan-leaders',
    order: 3,
    title: 'Find 2–3 strong stocks in strong sectors',
    minutes: '4 min',
    plainEnglishWhy: 'Look for liquid stocks trading above SMA20 and SMA50 with healthy turnover (not sleepy stocks that take days to exit).',
    whereInApp: 'Bull-Run & Trend Catcher / Unified Screener Hub',
  },
  {
    id: 'verify-broker-flow',
    order: 4,
    title: 'Confirm smart-money & broker flow',
    minutes: '2 min',
    plainEnglishWhy: 'Check floor sheet accumulation so you know big buyers are supporting the move rather than dumping into retail excitement.',
    whereInApp: 'Floor Sheet & Brokers',
  },
  {
    id: 'size-trade',
    order: 5,
    title: 'Calculate exact share count & R:R before buying',
    minutes: '2 min',
    plainEnglishWhy: 'Plug Entry, Stop (1.5× ATR), and Target (≥2R) into the Position Sizer. Check Liquidity Exit Days (<2 days) and NEPSE fees before placing your order.',
    whereInApp: 'Edge & Risk Lab → Position Sizer',
  },
  {
    id: 'log-review',
    order: 6,
    title: 'Log every trade & learn from your R-Multiple',
    minutes: '2 min',
    plainEnglishWhy: 'Write down whether you followed your plan. Over 20–30 trades, your Expectancy and Profit Factor tell you the honest truth about your edge.',
    whereInApp: 'Edge & Risk Lab → R-Multiple Journal',
  },
];

export interface ExpectancyPreset {
  id: string;
  label: string;
  description: string;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  riskPct: number;
}

export const EXPECTANCY_PRESETS: ExpectancyPreset[] = [
  {
    id: 'trend-pro',
    label: '40% Win Rate / 3R Winners',
    description: 'Classic swing/trend trader: wrong often, small losses, big winners.',
    winRatePct: 40,
    avgWinR: 3.0,
    avgLossR: 1.0,
    riskPct: 1.0,
  },
  {
    id: 'high-wr-trap',
    label: '70% Win Rate / Small Wins (Trap)',
    description: 'Feels good winning often, but one big -3R loss wipes out 6 wins!',
    winRatePct: 70,
    avgWinR: 0.5,
    avgLossR: 3.0,
    riskPct: 2.0,
  },
  {
    id: 'balanced-swing',
    label: '50% Win Rate / 2R Balanced',
    description: 'Steady swing trading goal: 1 win pays for 2 losses.',
    winRatePct: 50,
    avgWinR: 2.0,
    avgLossR: 1.0,
    riskPct: 1.0,
  },
];
