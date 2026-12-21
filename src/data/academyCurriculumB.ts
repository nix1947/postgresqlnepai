import type { AcademyTrack } from './academyTypes';

export const ACADEMY_TRACKS_YEAR_3_4: AcademyTrack[] = [
  // ========================================================= YEAR 3 · TRACK 6
  {
    id: 'audit-forensics',
    year: 3,
    yearTitle: 'Year 3 · Mastery: Audit, Forensics, Risk & Portfolio Science',
    title: 'Audit, Forensic Accounting & Governance',
    subtitle: 'Spot cooked books, related-party siphoning, auditor red flags, earnings manipulation, and promoter lock-in traps before the crowd.',
    level: 'Advanced',
    color: 'amber',
    lessons: [
      {
        id: 'y3-audit-red-flags',
        trackId: 'audit-forensics',
        year: 3,
        level: 'Advanced',
        title: 'Auditor Reports, Assertions & Forensic Red Flags',
        readMinutes: 9,
        summary: 'Read the footnotes and auditor opinion like a short-seller: find trouble before it hits the headline.',
        objectives: [
          'Distinguish Unqualified, Qualified, Adverse, and Disclaimer audit opinions.',
          'Screen for cash-conversion gaps, receivable stuffing, and related-party risk.',
        ],
        sections: [
          {
            heading: 'What the Auditor’s Opinion Really Tells You',
            bullets: [
              'Unqualified ("Clean"): financial statements fairly represent reality under NFRS/GAAP.',
              'Emphasis of Matter: still clean, BUT the auditor is flashing a spotlight on a major uncertainty (litigation, going concern, overdue recovery).',
              'Qualified Opinion: "except for" one material disagreement or scope limitation—read that exact note immediately!',
              'Adverse / Disclaimer: severe red alert—financials are unreliable or auditor could not verify records. Automatic pass for disciplined investors.',
            ],
          },
          {
            heading: 'The 6 Classic Earnings-Manipulation Signals',
            bullets: [
              'Net Income climbing steadily while Operating Cash Flow lags or turns negative.',
              'Accounts Receivable or Inventory growing far faster than Revenue (channel stuffing).',
              'Sudden changes in depreciation schedules or accounting policies boosting EPS.',
              'Heavy "Related-Party Transactions" with promoter-owned private entities.',
              'Frequent auditor resignations or delayed annual general meetings (AGM) / filings.',
              'High promoter pledging or expiring lock-in period with zero insider buying.',
            ],
            formula: {
              label: 'Cash Conversion & Beneish Concept',
              expression: 'Cash Conversion = Operating Cash Flow ÷ Net Income   (Healthy ≥ 0.85x for non-banks)',
            },
          },
        ],
        doAndDont: {
          do: [
            'Read the Auditor Report, Contingent Liabilities, and Related-Party footnotes first—before the glossy CEO letter.',
            'Track Receivables Days (DSO) year-over-year.',
          ],
          dont: [
            'Ignore an "Emphasis of Matter" paragraph simply because EPS looks high.',
            'Assume high share price guarantees clean corporate governance.',
          ],
        },
        takeaways: [
          'Most blowups leave footprints in footnotes and cash flows 1–2 years before the price crash.',
          'If you cannot explain how cash arrives in the bank, treat reported profit as guilty until proven innocent.',
        ],
        exercisePrompt: 'Run the Practice Lab → Quality of Earnings Lab and experiment with DSO/CFO warnings.',
        relatedTool: { label: 'Fundamentals & Filings', tabId: 'fundamentals-hub' },
        quiz: [
          {
            id: 'q-y3-aud1',
            question: 'Which auditor opinion signals the most severe reliability problem with financial statements?',
            options: ['Unqualified Opinion', 'Adverse Opinion', 'Interim Review', 'Tax Filing'],
            correctIndex: 1,
            explanation: 'An Adverse Opinion means the auditor concludes the statements materially misrepresent the company.',
          },
        ],
      },
      {
        id: 'y3-governance-nepse',
        trackId: 'audit-forensics',
        year: 3,
        level: 'Advanced',
        title: 'Corporate Governance, Lock-In Overhang & Minority Protection',
        readMinutes: 7,
        summary: 'Evaluate management integrity, capital stewardship, and supply shocks unique to NEPSE.',
        objectives: [
          'Assess promoter alignment, lock-in expiry supply, and regulatory standing.',
        ],
        sections: [
          {
            heading: 'Why Governance Trumps Cheap Multiples',
            body: 'A cheap business run by dishonest insiders is a value trap—they can dilute minority shareholders with poor right issues, overpay for related-party assets, or issue bonuses while starving cash flow. Always check: (1) Promoter lock-in expiry window (massive supply can hit within months of unlock), (2) Regulatory actions from SEBON/NRB/Beema, and (3) Historical consistency between guidance and delivery.',
          },
        ],
        takeaways: [
          'Never partner with promoters who treat public shareholders as an ATM.',
          'Always check promoter lock-in expiry before taking a multi-month swing position.',
        ],
        relatedTool: { label: 'Long-Trend Catcher', tabId: 'long-trend' },
        exercisePrompt: 'In the Long-Trend Catcher, toggle "Hide lock-in / illiquid / loss" off and on to see which trending stocks carry overhang risk.',
        quiz: [
          {
            id: 'q-y3-gov1',
            question: 'Why does an upcoming promoter lock-in expiry often pressure a stock’s price?',
            options: ['It doubles company EPS', 'It unlocks a large pool of shares that insiders can suddenly sell into the market', 'It reduces brokerage fees', 'It increases ROE'],
            correctIndex: 1,
            explanation: 'Lock-in expiry creates potential supply overhang, especially if early investors sit on large gains.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 3 · TRACK 7
  {
    id: 'risk-portfolio',
    year: 3,
    yearTitle: 'Year 3 · Mastery: Audit, Forensics, Risk & Portfolio Science',
    title: 'Risk Management & Portfolio Construction',
    subtitle: 'Position sizing, R-multiples, drawdown control, Sharpe/Sortino, Kelly math, diversification, and NEPSE liquidity/T+2 rules.',
    level: 'Advanced',
    color: 'rose',
    lessons: [
      {
        id: 'y3-position-sizing-r',
        trackId: 'risk-portfolio',
        year: 3,
        level: 'Advanced',
        title: 'Position Sizing, Risk-% Rules & R-Multiples',
        readMinutes: 8,
        summary: 'How professionals survive losing streaks effortlessly while amateurs blow up on one bad conviction bet.',
        objectives: [
          'Calculate exact 10-kitta NEPSE position size from account equity, risk %, entry, and stop-loss.',
          'Think in R-multiples instead of raw rupee P&L.',
        ],
        sections: [
          {
            heading: 'The Fixed-Fractional Risk Formula',
            body: 'Never ask "how much should I buy?" Ask "how many rupees am I willing to lose if I am completely wrong?" Institutional swing traders risk 0.5%–1.5% of total account equity per trade (and cap total open portfolio risk at 5%–6%).',
            formula: {
              label: 'NEPSE Position Sizing Formula',
              expression: 'Shares = ⌊ (Account Equity × Risk %) ÷ (Entry Price − Stop Loss) ÷ 10 ⌋ × 10',
              note: 'Floor to multiples of 10 kitta for NEPSE standard odd-lot-free execution, and always add brokerage + SEBON + NPR 25 DP fees.',
            },
            example: {
              title: '1% Risk Example',
              detail: 'Account = NPR 1,000,000 → 1% risk budget = NPR 10,000. Entry = Rs 500, Stop = Rs 450 (risk/share = Rs 50). Max shares = 10,000 ÷ 50 = 200 kitta (capital deployed = NPR 100,000, or 10% of portfolio). Even 5 straight stop-outs only cost ~5%!',
            },
          },
          {
            heading: 'Thinking in R-Multiples',
            body: '1R equals your initial planned risk. Losing at your stop is −1R. Making double your risk is +2R. A trader who wins only 40% of trades with +3R winners and −1R losers makes strong money: (0.40 × 3) − (0.60 × 1) = +0.60R per trade expectancy!',
          },
        ],
        takeaways: [
          'Position size—not entry magic—determines long-term survival.',
          'Cap single-stock exposure (15–20%) and sector correlation (30–35%) to prevent correlated wipeouts.',
        ],
        exercisePrompt: 'Practice in Portfolio & Trade Desk: open the Smart Order Ticket, choose 1% risk, enter any SL, and hit Auto to see NEPSE fees and exact 10-kitta sizing.',
        relatedTool: { label: 'Portfolio & Trade Desk', tabId: 'portfolio' },
        quiz: [
          {
            id: 'q-y3-rm1',
            question: 'Account equity is NPR 10,00,000. Risk is 1%. Entry is Rs 400 and Stop-Loss is Rs 360. Ignoring fees, how many kitta should you buy?',
            options: ['100 kitta', '250 kitta', '400 kitta', '1,000 kitta'],
            correctIndex: 1,
            explanation: 'Risk budget = Rs 10,000. Risk per share = Rs 40. 10,000 ÷ 40 = 250 kitta.',
          },
        ],
      },
      {
        id: 'y3-portfolio-metrics',
        trackId: 'risk-portfolio',
        year: 3,
        level: 'Advanced',
        title: 'Sharpe, Sortino, Max Drawdown & Correlation',
        readMinutes: 7,
        summary: 'Judge portfolio quality by risk-adjusted return—not just lucky raw returns during a bull wave.',
        objectives: [
          'Evaluate risk-adjusted returns using Sharpe, Sortino, and Calmar ratios.',
          'Understand why owning 5 commercial banks is NOT diversification.',
        ],
        sections: [
          {
            heading: 'True Diversification vs Fake Diversification',
            body: 'Owning 6 Nepali hydropower stocks feels diversified, yet during a liquidity squeeze or monsoon/interest shock they can fall 0.85+ correlated together. True diversification spreads risk across drivers (Banks, Hydro, Manufacturing, Cash/FD).',
            formula: {
              label: 'Key Risk-Adjusted Ratios',
              expression: 'Sharpe = (Rp − Rf) ÷ σ_total   |   Sortino = (Rp − Rf) ÷ σ_downside   |   Calmar = CAGR ÷ |Max Drawdown|',
            },
          },
        ],
        takeaways: [
          'Sortino is superior for traders because upside volatility is your friend, not your enemy.',
          'Check your equity curve and max drawdown inside Paper Trading—aim for smooth, repeatable progress.',
        ],
        exercisePrompt: 'Open Portfolio & Trade Desk and inspect your current sector exposure and open risk at stop to verify you are not secretly concentrated in one sector.',
        relatedTool: { label: 'Portfolio & Trade Desk', tabId: 'portfolio' },
        quiz: [
          {
            id: 'q-y3-rm2',
            question: 'Which ratio specifically penalizes only downside volatility instead of upside spikes?',
            options: ['Sharpe Ratio', 'Sortino Ratio', 'P/E Ratio', 'Current Ratio'],
            correctIndex: 1,
            explanation: 'Sortino uses downside deviation only in the denominator.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 4 · TRACK 8
  {
    id: 'technical-trend',
    year: 4,
    yearTitle: 'Year 4 · Pro Trading: Trends, Flow & Systematic Execution',
    title: 'Technical Analysis & Catching Long Trends',
    subtitle: 'Master Weinstein 4-Stage Analysis, Minervini alignment, Relative Strength, VCP coils, ADX, and Chandelier trailing exits.',
    level: 'Pro',
    color: 'teal',
    lessons: [
      {
        id: 'y4-weinstein-stages',
        trackId: 'technical-trend',
        year: 4,
        level: 'Pro',
        title: 'Weinstein’s 4 Market Stages & Trend Alignment',
        readMinutes: 9,
        summary: 'Stop fighting gravity. Buy only Stage 2 uptrends, watch Stage 1 bases, refuse to chase extended peaks, and avoid Stage 4 completely.',
        objectives: [
          'Classify any stock into Stage 1 (Basing), 2 (Advancing), 3 (Topping), or 4 (Declining).',
          'Apply EMA20 > SMA50 > Long MA alignment with rising slope.',
        ],
        sections: [
          {
            heading: 'The Cycle Every Stock Repeats',
            bullets: [
              'Stage 1 (Coiling Base): smart money quietly absorbs supply; volatility tightens (low VCP ratio).',
              'Stage 2A (Early Breakout): price bursts out of the base on expanding volume—the prime low-risk launch!',
              'Stage 2B (Trend Leader): higher highs & higher lows, rising SMA50, top-quartile Relative Strength (RS ≥ 75).',
              'Stage 2C (Support Pullback): healthy pullback to rising EMA20/SMA50 on drying volume—best add/re-entry zone.',
              'Stage 2D (Extended): >16% above EMA20—DO NOT CHASE; wait for digestion.',
              'Stage 3 (Topping): wide choppy swings, failing rallies, distribution volume.',
              'Stage 4 (Downtrend): price below declining SMA50/Long MA—preserve cash!',
            ],
          },
          {
            heading: 'Relative Strength (RS) & Volatility Contraction (VCP)',
            body: 'Stocks that hold up best and make new RS Line highs while the broad NEPSE index drops are almost always the first explosive leaders of the next bull wave. Tight VCP (ATR10 ÷ ATR30 < 0.85) proves sellers have dried up right before demand breaks the pivot.',
          },
        ],
        takeaways: [
          'Never average down in a Stage 4 downtrend.',
          'The biggest multi-month winners almost always come from RS ≥ 80 leaders emerging from tight bases.',
        ],
        exercisePrompt: 'Open Long-Trend Catcher right now. Compare Stage 2A/2C names against Stage 4 names and notice how RS Rank and U/D Volume separate institutional leaders from laggards.',
        relatedTool: { label: 'Long-Trend Catcher', tabId: 'long-trend' },
        quiz: [
          {
            id: 'q-y4-ta1',
            question: 'Which Weinstein stage offers the highest-probability, lowest-risk entry to catch a major multi-month trend?',
            options: ['Stage 4 deep downtrend', 'Stage 2A early breakout from tight base or Stage 2C support pullback', 'Stage 2D parabolic spike', 'Stage 3 wide choppy top'],
            correctIndex: 1,
            explanation: 'Stage 2A and 2C align trend momentum with tight, definable invalidation stops.',
          },
        ],
      },
      {
        id: 'y4-riding-trends-exits',
        trackId: 'technical-trend',
        year: 4,
        level: 'Pro',
        title: 'How to Ride Long Trends: Chandelier Stops & Exit Mastery',
        readMinutes: 7,
        summary: 'Entries get you in the game; exits determine whether you make +8% or +120%.',
        objectives: [
          'Apply Chandelier Trailing Exits (HH22 − 3×ATR14) and SMA50 close rules.',
          'Eliminate premature profit-taking on true market leaders.',
        ],
        sections: [
          {
            heading: 'Letting Winners Run Without Giving Back Everything',
            formula: {
              label: 'Chandelier Trailing Stop',
              expression: 'Trail Stop = Highest High (22 sessions) − 3 × ATR(14)',
              note: 'ATR widens automatically in volatile leaders so normal noise does not shake you out prematurely.',
            },
            bullets: [
              'Phase 1 (Entry): protect capital with tight Initial SL (~4–8% risk).',
              'Phase 2 (+1.5R gain): ratchet SL to breakeven so the trade becomes "risk-free" (use SL→BE button in Paper Desk!).',
              'Phase 3 (Trending): switch to Chandelier Trail or confirmed close below rising SMA50.',
            ],
          },
        ],
        takeaways: [
          'Selling a +10% winner because you got nervous destroys asymmetric trend expectancy.',
          'Trail stops only UP—never lower a stop-loss once placed.',
        ],
        relatedTool: { label: 'Portfolio & Trade Desk', tabId: 'portfolio' },
        exercisePrompt: 'Inspect the top 3 Stage 2 leaders in Long-Trend Catcher and compare their Initial Stop vs Chandelier Trail.',
        quiz: [
          {
            id: 'q-y4-ta2',
            question: 'Why does the Chandelier Exit subtract a multiple of ATR(14) from the 22-day high?',
            options: ['To guarantee profits on day 1', 'To adapt stop distance to the stock’s normal volatility and avoid noise shakeouts', 'To replace brokerage fees', 'To lower tax rates'],
            correctIndex: 1,
            explanation: 'ATR-based trailing gives volatile winners room to breathe while exiting genuine trend breakdowns.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 4 · TRACK 9
  {
    id: 'smart-money-flow',
    year: 4,
    yearTitle: 'Year 4 · Pro Trading: Trends, Flow & Systematic Execution',
    title: 'Smart Money, Floor Sheet & Institutional Flow',
    subtitle: 'Decode NEPSE’s unique transparency edge: broker accumulation (NAS), VWAP, Mutual Fund cost price, and wash-trade traps.',
    level: 'Pro',
    color: 'cyan',
    lessons: [
      {
        id: 'y4-floorsheet-mf',
        trackId: 'smart-money-flow',
        year: 4,
        level: 'Pro',
        title: 'NEPSE Floor Sheet Confluence & Mutual Fund Footprint',
        readMinutes: 8,
        summary: 'Leverage NEPSE’s public broker-level trade data—an advantage most global retail traders don’t even have.',
        objectives: [
          'Read Broker Net Accumulation Score (NAS), Broker VWAP, and self-match %.',
          'Combine Mutual Fund monthly holdings & avg cost price with technical trends.',
        ],
        sections: [
          {
            heading: 'What Institutional Accumulation Looks Like',
            bullets: [
              'Strong Top-5 Net Buyer concentration over multiple sessions (high NAS) while price stays flat in a tight base.',
              'LTP hovering near or slightly above institutional Broker VWAP (big players defend their cost basis).',
              'Low self-match % (clean organic demand—high self-match signals suspicious wash/cornering activity!).',
              'Mutual Fund Confluence: multiple MF schemes adding both share quantity AND rupee value simultaneously.',
            ],
            example: {
              title: 'Divergence Warning',
              detail: 'If price rises sharply while top brokers heavily distribute (negative NAS) and MFs sell down, treat the rally as suspect—tighten trailing stops immediately.',
            },
          },
        ],
        takeaways: [
          'Price shows what happened; Floor Sheet + MF data hints at WHO is positioning and at WHAT cost.',
          'Always reject suspiciously high self-match / low-liquidity spikes.',
        ],
        relatedTool: { label: 'Floor Sheet & Brokers', tabId: 'floorsheet-hub' },
        exercisePrompt: 'Cross-check one top pick from Long-Trend Catcher inside Floor Sheet & Brokers and Mutual Fund Holdings.',
        quiz: [
          {
            id: 'q-y4-sm1',
            question: 'High self-match percentage (same broker on both buy and sell sides) on a low-float spike usually warns of:',
            options: ['Genuine blue-chip dividend safety', 'Artificial volume / wash-trade risk', 'Guaranteed Stage 2A breakout', 'NRB rate cut'],
            correctIndex: 1,
            explanation: 'Heavy self-matching can create illusory volume rather than broad institutional demand.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 4 · TRACK 10
  {
    id: 'systems-execution',
    year: 4,
    yearTitle: 'Year 4 · Pro Trading: Trends, Flow & Systematic Execution',
    title: 'Trading Systems, Expectancy & Backtesting Discipline',
    subtitle: 'Turn ideas into audited edge: expectancy math, profit factor, overfitting defense, walk-forward tests, and journaling loops.',
    level: 'Pro',
    color: 'slate',
    lessons: [
      {
        id: 'y4-expectancy-backtest',
        trackId: 'systems-execution',
        year: 4,
        level: 'Pro',
        title: 'Expectancy, Profit Factor & Avoiding Overfitting',
        readMinutes: 8,
        summary: 'Stop chasing 90% win-rate fantasies. Build robust, fee-adjusted positive expectancy systems and prove them on out-of-sample data.',
        objectives: [
          'Compute Trading Expectancy and Profit Factor accurately.',
          'Avoid curve-fitting, look-ahead bias, and survivorship bias.',
        ],
        sections: [
          {
            heading: 'The One Equation Every Pro Trader Lives By',
            formula: {
              label: 'Trading Expectancy & Profit Factor',
              expression: 'Expectancy = (Win% × Avg Win) − (Loss% × Avg Loss)   |   PF = Gross Wins ÷ |Gross Losses|',
              note: 'Always deduct NEPSE brokerage slabs, SEBON 0.015%, NPR 25 DP, slippage, and 7.5%/5% CGT!',
            },
          },
          {
            heading: 'The 3 Silent Killers of Backtests',
            bullets: [
              'Look-Ahead Bias: accidentally using today’s high/close or future restated financials before they were published.',
              'Overfitting (Curve Fitting): tuning 12 indicators until historical profit looks magical, only to fail live.',
              'Sample Size Illusion: judging a system after 4 lucky trades instead of 30–100+ across different market regimes.',
            ],
          },
        ],
        takeaways: [
          'Simple, robust rules outperform hyper-optimized formulas in live markets.',
          'Journal every paper and real trade—compare your realized Profit Factor against your plan every month.',
        ],
        relatedTool: { label: 'Track Record & Alerts', tabId: 'pro-command' },
        exercisePrompt: 'Log 5 paper trades in Portfolio & Trade Desk, then inspect your live Expectancy, Payoff Ratio, and Fees/CGT drag.',
        quiz: [
          {
            id: 'q-y4-sys1',
            question: 'A system wins 45% of trades with an average win of NPR 6,000 and an average loss of NPR 3,000. What is its Expectancy per trade?',
            options: ['NPR 0', 'NPR 1,050', 'NPR 2,700', 'NPR 3,000'],
            correctIndex: 1,
            explanation: '(0.45 × 6,000) − (0.55 × 3,000) = 2,700 − 1,650 = NPR 1,050 per trade.',
          },
        ],
      },
    ],
  },
];
