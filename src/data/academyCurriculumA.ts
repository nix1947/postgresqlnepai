import type { AcademyTrack } from './academyTypes';

export const ACADEMY_TRACKS_YEAR_1_2: AcademyTrack[] = [
  // ========================================================= YEAR 1 · TRACK 1
  {
    id: 'mindset-patience',
    year: 1,
    yearTitle: 'Year 1 · Foundations: Mindset, Patience & Accounting',
    title: 'Investing Mindset, Patience & Behavioral Finance',
    subtitle: 'Master compounding, emotional discipline, circle of competence, and the psychology that beats 90% of market participants.',
    level: 'Beginner',
    color: 'emerald',
    lessons: [
      {
        id: 'y1-compounding-patience',
        trackId: 'mindset-patience',
        year: 1,
        level: 'Beginner',
        title: 'The Mathematics of Patience & Compounding',
        readMinutes: 7,
        summary: 'Why time in quality assets beats frantic market timing, and how asymmetric drawdowns punish impatience.',
        objectives: [
          'Calculate doubling time using the Rule of 72.',
          'Explain why a 50% loss requires a 100% gain just to break even.',
          'Design a realistic multi-year compounding horizon instead of chasing daily noise.',
        ],
        sections: [
          {
            heading: 'Why Compounding Feels Boring Before It Becomes Explosive',
            body: 'Exponential growth is deceptively slow in early years and astonishing in later years. Warren Buffett earned over 95% of his net worth after age 50—not because his strategy suddenly changed, but because the base capital kept multiplying. Most retail investors interrupt compounding by selling quality winners after a 15% gain or panicking during a 20% cyclical pullback.',
            formula: {
              label: 'Compound Growth & Rule of 72',
              expression: 'FV = PV × (1 + r)^n   |   Doubling Years ≈ 72 / Annual Return (%)',
              note: 'At 15% annual return, money doubles roughly every 4.8 years (4x in ~10 years, 16x in ~19 years).',
            },
            example: {
              title: 'NEPSE Reality Check',
              detail: 'NPR 200,000 invested at 14% compounded annually becomes NPR 741,444 in 10 years and NPR 2.75 million in 20 years—before adding a single extra monthly SIP contribution. Fees, taxes, and emotional switching destroy more compounding than picking the second-best bank.',
            },
          },
          {
            heading: 'The Asymmetry of Losses (Why Patience Needs Capital Preservation)',
            body: 'Losses hurt mathematically more than equal-percentage gains help. A 10% drop needs +11.1% to recover; -25% needs +33.3%; -50% needs +100%; -80% needs +400%. Patient investors do not blindly hold falling garbage—they practice patience in high-quality businesses and ruthless discipline against permanent capital impairment.',
            bullets: [
              'Separate price volatility (temporary, normal) from business deterioration (permanent, dangerous).',
              'Demand a Margin of Safety before entering so waiting works in your favor.',
              'Track your opportunity cost against Nepal Fixed Deposit (FD) rates—never take equity risk for less than FD + risk premium.',
            ],
          },
          {
            heading: 'Mr. Market & Strategic Inactivity',
            body: 'Benjamin Graham imagined the stock market as an emotional business partner named Mr. Market who quotes a price every single day. On euphoric days he begs to buy at absurd valuations; on fearful days he dumps prime assets at deep discounts. You are never forced to trade—Mr. Market exists to serve you, not instruct you.',
          },
        ],
        doAndDont: {
          do: [
            'Define your holding thesis and invalidation trigger before buying.',
            'Measure investment results over full market cycles (3–5+ years).',
            'Keep cash reserves during euphoria so you can buy when others panic.',
          ],
          dont: [
            'Check intraday tickers every 10 minutes on a multi-year investment.',
            'Confuse stubbornness in a deteriorating company with patience.',
            'Interrupt strong compounding winners just to feel active.',
          ],
        },
        takeaways: [
          'Rule of 72 estimates doubling speed: 72 ÷ annual return %.',
          'Avoiding big permanent losses is Rule #1 of compounding.',
          'Patience is an active edge: wait for fat pitches, then hold great businesses.',
        ],
        exercisePrompt: 'Open the Practice Lab → Compounding Simulator. Compare NPR 10,000/month invested for 10 years vs 20 years at 15%. Notice how the second decade creates far more wealth than the first.',
        relatedTool: { label: 'Track Record & Alerts', tabId: 'pro-command' },
        quiz: [
          {
            id: 'q-y1-1a',
            question: 'If a stock drops by 50%, what percentage gain is required just to return to your original buy price?',
            options: ['50%', '75%', '100%', '150%'],
            correctIndex: 2,
            explanation: 'If Rs 100 falls 50% to Rs 50, you must gain Rs 50 on a Rs 50 base: 50 ÷ 50 = 100%.',
          },
          {
            id: 'q-y1-1b',
            question: 'Using the Rule of 72, roughly how long does money take to double at 12% per year?',
            options: ['4 years', '6 years', '8 years', '12 years'],
            correctIndex: 1,
            explanation: '72 ÷ 12 = 6 years.',
          },
        ],
      },
      {
        id: 'y1-behavioral-biases',
        trackId: 'mindset-patience',
        year: 1,
        level: 'Beginner',
        title: 'Behavioral Finance: 7 Biases That Steal Returns',
        readMinutes: 8,
        summary: 'Recognize and neutralize loss aversion, anchoring, FOMO, confirmation bias, and recency bias before they hit your P&L.',
        objectives: [
          'Identify the behavioral bias behind common retail mistakes.',
          'Build pre-commitment checklists and written investment journals.',
        ],
        sections: [
          {
            heading: 'Why Smart People Lose Money in Markets',
            body: 'The human brain evolved to survive immediate physical threats—not probabilistic markets. In investing, herd instinct causes us to buy after prices have already soared (social proof) and sell after crashes (fight-or-flight).',
            bullets: [
              'Loss Aversion & Disposition Effect: selling winners too early to "lock in pride" while holding losers too long hoping to "get back to even."',
              'Anchoring Bias: fixating on an old peak price ("it was Rs 1,200 last year so Rs 600 must be cheap!") instead of intrinsic value.',
              'Confirmation Bias: reading only bullish Viber/Telegram chats or news that agrees with your existing holding.',
              'Recency Bias: assuming the last 2 weeks of bull/bear action will continue forever.',
              'Overconfidence & Sunk Cost: refusing to exit a broken thesis because you already invested time and money.',
            ],
            example: {
              title: 'NEPSE Anchoring Trap',
              detail: 'A hydropower stock spikes from Rs 200 to Rs 900 on low-float hype, then falls to Rs 450. Anchoring screams "50% discount!" Fundamental valuation asks: if EPS is Rs 8 and fair value is Rs 180, Rs 450 is still 2.5× overpriced.',
            },
          },
          {
            heading: 'Institutional Defenses Against Yourself',
            body: 'You cannot willpower away biases in the heat of a green or red circuit day. Professionals rely on written rules created when markets are calm.',
            bullets: [
              'Pre-Mortem Rule: before every trade, write 2 sentences on "how could this thesis fail?"',
              'Devil’s Advocate Check: actively read the bear case / Value Investor Agent warnings before clicking buy.',
              'Cooling-Off Timer: wait 24 hours before buying any stock that jumped >7% today.',
            ],
          },
        ],
        takeaways: [
          'Price paid is irrelevant to the market—judge every holding by forward value & trend today.',
          'Selling winners early and holding losers is the #1 retail profit killer.',
          'Checklists and written journals convert emotion into repeatable process.',
        ],
        exercisePrompt: 'Recall your last losing trade or missed opportunity. Write down which single bias (anchoring, FOMO, confirmation, recency, or loss aversion) drove the decision and one rule to stop it next time.',
        relatedTool: { label: 'AI Trader & Value Agents', tabId: 'ai-agents' },
        quiz: [
          {
            id: 'q-y1-2a',
            question: 'Refusing to sell a fundamentally broken stock only because "it used to trade at Rs 1,000" is an example of:',
            options: ['Circle of Competence', 'Anchoring Bias', 'Mean Reversion', 'Arbitrage'],
            correctIndex: 1,
            explanation: 'Anchoring fixates on an irrelevant historical price instead of current earning power and risk.',
          },
        ],
      },
      {
        id: 'y1-circle-of-competence',
        trackId: 'mindset-patience',
        year: 1,
        level: 'Beginner',
        title: 'Circle of Competence & Investment Thesis Design',
        readMinutes: 6,
        summary: 'Define what you truly understand, distinguish investing from speculation, and write crisp 1-page theses.',
        objectives: [
          'Separate genuine business investing from price speculation.',
          'Write a testable thesis with bull, base, and bear cases plus explicit invalidation.',
        ],
        sections: [
          {
            heading: 'Know the Edge—and Stay Inside It',
            body: 'What matters is not how large your circle of competence is, but knowing precisely where its boundary lies. If you understand Nepali commercial banks (CD ratio, NPL, NIM, CAR) better than complex insurance actuarial statements, concentrate your research where your edge is real.',
            example: {
              title: 'The 1-Page Thesis Template',
              detail: '1) Business & Moat (how it makes money) · 2) Valuation (fair value vs price, MoS %) · 3) Key Catalyst (earnings growth, rate cut, capacity launch) · 4) Biggest Risk (NPL spike, lock-in unlock, debt) · 5) Invalidation (what specific fact proves me wrong).',
            },
          },
        ],
        takeaways: [
          'Saying "I don’t understand this — pass" is a superpower.',
          'Every serious position fits on one page with clear kill criteria.',
        ],
        exercisePrompt: 'Pick one NEPSE stock you know well and write a 5-line thesis including its exact invalidation condition.',
        relatedTool: { label: 'Stock 360 Terminal', tabId: 'stock-terminal' },
        quiz: [
          {
            id: 'q-y1-3a',
            question: 'Which element makes an investment thesis truly testable and professional?',
            options: ['A guaranteed price target from a friend', 'Explicit invalidation criteria that prove you wrong', 'Buying before reading the annual report', 'Holding forever regardless of earnings'],
            correctIndex: 1,
            explanation: 'Professionals define in advance what business or price evidence invalidates their thesis.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 1 · TRACK 2
  {
    id: 'financial-accounting',
    year: 1,
    yearTitle: 'Year 1 · Foundations: Mindset, Patience & Accounting',
    title: 'Financial Accounting & Reading Statements',
    subtitle: 'Learn the language of business: Income Statement, Balance Sheet, Cash Flow Statement, accrual pitfalls, and NEPSE sector nuances.',
    level: 'Beginner',
    color: 'blue',
    lessons: [
      {
        id: 'y1-three-statements',
        trackId: 'financial-accounting',
        year: 1,
        level: 'Beginner',
        title: 'The Three Financial Statements & How They Link',
        readMinutes: 9,
        summary: 'Understand how revenue flows from Income Statement → Net Income → Cash Flow Statement → Retained Earnings on the Balance Sheet.',
        objectives: [
          'Read the Income Statement, Balance Sheet, and Cash Flow Statement as one connected system.',
          'Compute basic profitability margins and balance-sheet solvency ratios.',
        ],
        sections: [
          {
            heading: '1. Income Statement (The Movie of Performance)',
            body: 'Shows revenues, expenses, and profits over a period (quarter or fiscal year). Watch Gross Profit Margin (pricing power), Operating Profit / EBIT (core business strength), and Net Income (bottom line after interest & tax).',
            formula: {
              label: 'Core Accounting Identity & Margins',
              expression: 'Assets = Liabilities + Equity   |   Net Margin = Net Income ÷ Revenue',
            },
          },
          {
            heading: '2. Balance Sheet (The Snapshot of Financial Health)',
            body: 'Shows what the company owns (Assets), owes (Liabilities), and belongs to shareholders (Equity) on one exact date. Always check cash vs short-term debt, receivables piling up, and reserves relative to paid-up capital.',
            bullets: [
              'Current Ratio = Current Assets ÷ Current Liabilities (healthy non-bank typically ≥ 1.5x).',
              'Book Value Per Share (BVPS) = Total Equity ÷ Shares Outstanding.',
              'Debt-to-Equity = Total Debt ÷ Shareholders’ Equity (watch high leverage in rising rate cycles).',
            ],
          },
          {
            heading: '3. Cash Flow Statement (The Truth Detector)',
            body: 'Earnings can be massaged by accounting assumptions; cash is much harder to fake. Operating Cash Flow (CFO) shows real cash generated by operations. Free Cash Flow (FCF) = CFO − Capital Expenditures (CapEx) is what actually enriches owners.',
            example: {
              title: 'Why Profit ≠ Cash',
              detail: 'If a company books NPR 50 Cr in revenue on credit (Accounts Receivable) and collects nothing yet, Net Income looks strong while Operating Cash Flow may be negative. Persistent CFO < Net Income is an early warning signal.',
            },
          },
        ],
        doAndDont: {
          do: [
            'Always compare Net Income against Operating Cash Flow (CFO / Net Income ≥ 0.8–1.0x for non-banks).',
            'Track 3–5 years of statements to spot trends instead of reading one quarter in isolation.',
          ],
          dont: [
            'Value a bank using Inventory or Current Ratio (banks’ "inventory" is money/deposits!).',
            'Celebrate a one-time asset sale profit as recurring operating earnings.',
          ],
        },
        takeaways: [
          'Income Statement = profitability; Balance Sheet = durability; Cash Flow = reality.',
          'Free Cash Flow (CFO − CapEx) funds real dividends, debt paydown, and growth.',
        ],
        exercisePrompt: 'Use the Practice Lab → Quality of Earnings Lab. Test a company with NPR 100 Cr Net Income but only NPR 35 Cr Operating Cash Flow and see the red flag trigger.',
        relatedTool: { label: 'Fundamentals & Filings', tabId: 'fundamentals-hub' },
        quiz: [
          {
            id: 'q-y1-acc1',
            question: 'Which formula correctly defines Free Cash Flow (FCF)?',
            options: ['Revenue − Taxes', 'Operating Cash Flow − Capital Expenditures', 'Net Income + Depreciation only', 'Total Assets − Total Debt'],
            correctIndex: 1,
            explanation: 'FCF is the cash remaining after funding operations and required capital reinvestment (CapEx).',
          },
          {
            id: 'q-y1-acc2',
            question: 'On the Balance Sheet, Assets must always equal:',
            options: ['Revenue − Expenses', 'Liabilities + Shareholders’ Equity', 'Operating Cash Flow + Debt', 'Market Cap + Cash'],
            correctIndex: 1,
            explanation: 'The fundamental accounting equation is Assets = Liabilities + Equity.',
          },
        ],
      },
      {
        id: 'y1-nepse-sector-accounting',
        trackId: 'financial-accounting',
        year: 1,
        level: 'Intermediate',
        title: 'NEPSE Sector Accounting: Banks, Hydropower & Insurance',
        readMinutes: 8,
        summary: 'Stop applying the wrong metrics! Master NPL, CD Ratio, CAR, NIM for banks, PPA/COD/debt for hydro, and combined ratios for insurance.',
        objectives: [
          'Interpret banking health metrics mandated by Nepal Rastra Bank (NRB).',
          'Evaluate hydropower project economics, depreciation, and debt-paydown inflection.',
        ],
        sections: [
          {
            heading: 'Commercial Banks & Development Banks',
            body: 'Banks earn the spread between lending interest and deposit interest (Net Interest Margin). Their biggest threat is bad loans eroding equity.',
            bullets: [
              'NPL (Non-Performing Loan) %: lower is safer; rising NPL forces higher impairment provisions that crush EPS.',
              'CAR (Capital Adequacy Ratio): regulatory cushion against losses; low CAR restricts cash/bonus dividend payout!',
              'CD Ratio (Credit-to-Deposit): near NRB cap (~90%) means limited room to grow lending.',
              'Distributable Profit & Reserve: determines real dividend capacity, NOT just headline Net Profit.',
            ],
          },
          {
            heading: 'Hydropower Companies',
            body: 'Hydro plants are capital-intensive upfront with near-zero fuel cost after COD (Commercial Operation Date). Early years carry heavy interest & depreciation; later years show explosive debt-paydown cash flow.',
            bullets: [
              'Check MW capacity, dry-season vs wet-season PPA rates, and loan interest rate sensitivity.',
              'Watch Remaining License Period and promoter lock-in expiry dates.',
              'Compare Debt/MW and EV/MW against peer projects before paying hype multiples.',
            ],
          },
        ],
        takeaways: [
          'In banks, NPL, CAR, and Distributable Profit matter more than raw EPS.',
          'In hydro, watch interest burden, COD execution, license life, and promoter lock-in supply.',
        ],
        exercisePrompt: 'Open the Unified Screener Hub and compare 3 Commercial Banks on ROE, P/B, NPL, and CAR.',
        relatedTool: { label: 'Unified Screener Hub', tabId: 'screener-hub' },
        quiz: [
          {
            id: 'q-y1-sec1',
            question: 'What is the most important factor determining a Nepali bank’s legal capacity to pay cash dividends?',
            options: ['Share price today', 'Distributable profit and adequate CAR / regulatory reserves', 'Daily trading turnover', 'Number of branches'],
            correctIndex: 1,
            explanation: 'NRB rules require sufficient Distributable Profit and Capital Adequacy (CAR) after provisioning.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 2 · TRACK 3
  {
    id: 'corporate-finance',
    year: 2,
    yearTitle: 'Year 2 · Core MBA: Corporate Finance, Valuation & Startups',
    title: 'Corporate Finance & Capital Allocation',
    subtitle: 'Think like a CFO: Time Value of Money, NPV, IRR, WACC, ROIC vs Cost of Capital, debt strategy, and bonus/right shares.',
    level: 'Intermediate',
    color: 'indigo',
    lessons: [
      {
        id: 'y2-tvm-npv-wacc',
        trackId: 'corporate-finance',
        year: 2,
        level: 'Intermediate',
        title: 'Time Value of Money, NPV, IRR & WACC',
        readMinutes: 9,
        summary: 'Why NPR 100 today is worth more than NPR 100 in 3 years, and how world-class CFOs decide which projects create value.',
        objectives: [
          'Discount future cash flows into Present Value (PV).',
          'Apply the NPV > 0 and ROIC > WACC value-creation rules.',
        ],
        sections: [
          {
            heading: 'NPV & Discounting Future Cash Flows',
            body: 'Money today can earn a risk-free return (like Nepal T-Bills or FD) and faces inflation. Discounting translates future cash flows into today’s rupees so you can compare projects honestly.',
            formula: {
              label: 'Present Value & Net Present Value (NPV)',
              expression: 'PV = CF_t ÷ (1 + r)^t    |    NPV = Σ [CF_t ÷ (1 + WACC)^t] − Initial Investment',
              note: 'Accept projects when NPV > 0 (they earn more than the cost of capital). IRR is the discount rate where NPV = 0.',
            },
          },
          {
            heading: 'WACC & The Golden Law of Value Creation: ROIC > WACC',
            body: 'Weighted Average Cost of Capital (WACC) blends the cost of equity (CAPM) and after-tax cost of debt. Growth only creates shareholder value when Return on Invested Capital (ROIC) exceeds WACC. A company growing revenues 30%/yr at ROIC 6% when WACC is 11% is actively destroying value!',
            formula: {
              label: 'WACC & CAPM Cost of Equity',
              expression: 'Ke = Rf + β × (ERP)   |   WACC = (E/V)×Ke + (D/V)×Kd×(1 − Tax)',
            },
            example: {
              title: 'Nepal Context',
              detail: 'If Nepal risk-free rate (Rf) is ~6%–7% and equity risk premium (ERP) is ~6%, Cost of Equity (Ke) for an average stock (β=1) is ~12%–13%. Any business delivering persistent ROE/ROIC below ~12% struggles to justify trading far above 1.0× Book Value.',
            },
          },
        ],
        takeaways: [
          'Growth without ROIC > WACC destroys shareholder wealth.',
          'Higher interest rates raise WACC and compress fair valuation multiples (especially for high-growth/high-debt stocks).',
        ],
        exercisePrompt: 'If a project costs NPR 100 Cr today and returns NPR 135 Cr in 3 years, compute its PV at 10% vs 14% discount rate to see how interest rates flip a "yes" into a "no".',
        quiz: [
          {
            id: 'q-y2-cf1',
            question: 'A company rapidly expands revenue, yet its ROIC is 7% while its WACC is 12%. What is happening?',
            options: ['Massive value creation', 'Value destruction—each new rupee invested loses economic spread', 'Automatic share buyback', 'Lower risk'],
            correctIndex: 1,
            explanation: 'Value is created only when ROIC exceeds WACC; otherwise expansion shrinks intrinsic value per share.',
          },
        ],
      },
      {
        id: 'y2-bonus-right-dilution',
        trackId: 'corporate-finance',
        year: 2,
        level: 'Intermediate',
        title: 'Capital Allocation: Cash Dividends, Bonus Shares & Right Shares',
        readMinutes: 7,
        summary: 'Understand why bonus shares are just slicing the same pizza into more pieces, while right shares are a capital call—not "free money."',
        objectives: [
          'Compute book-closure price adjustment for bonus & right shares.',
          'Judge when retained earnings outperform paying dividends.',
        ],
        sections: [
          {
            heading: 'Bonus Shares vs Right Shares vs Cash Dividends',
            body: 'In NEPSE, retail traders often bid up stocks solely because of "20% bonus" or "1:1 right share." A great CFO thinks from first principles:',
            bullets: [
              'Cash Dividend: real money leaves the company into your bank account (taxed at 5%). Best when company cannot reinvest at high ROIC.',
              'Bonus Share: transfers reserves into paid-up share capital. Total pie is identical—price adjusts down by 1/(1 + bonus%). Value grows only if future ROE stays high on the bigger equity base!',
              'Right Share: asks YOU to inject fresh cash at par (usually Rs 100). Good if invested into high-ROIC expansion or NRB capital compliance; bad if plugging losses or destroying EPS.',
            ],
            formula: {
              label: 'Price Adjustment on Book Closure',
              expression: 'Adj Price (Bonus) = Price ÷ (1 + b)    |    Adj Price (Right) = (Price + r × 100) ÷ (1 + r)',
            },
          },
        ],
        takeaways: [
          'Bonus shares never create value by themselves—earnings growth per share does.',
          'Always evaluate whether management earns high ROE on newly raised right-share capital.',
        ],
        exercisePrompt: 'A stock trades at Rs 500 and announces a 25% bonus share. Compute the adjusted ex-bonus price (500 ÷ 1.25 = Rs 400). Verify total holding value stayed identical.',
        quiz: [
          {
            id: 'q-y2-cf2',
            question: 'A stock at Rs 600 declares a 1:1 (100%) right share at par Rs 100. What is the theoretical ex-right price?',
            options: ['Rs 600', 'Rs 350', 'Rs 300', 'Rs 500'],
            correctIndex: 1,
            explanation: '(600 + 1 × 100) ÷ (1 + 1) = 700 ÷ 2 = Rs 350.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 2 · TRACK 4
  {
    id: 'valuation-mastery',
    year: 2,
    yearTitle: 'Year 2 · Core MBA: Corporate Finance, Valuation & Startups',
    title: 'Valuation Mastery & Margin of Safety',
    subtitle: 'Price is what you pay; value is what you get. Master P/E, P/B, EV/EBITDA, PEG, Graham Number, DDM, and DCF.',
    level: 'Intermediate',
    color: 'blue',
    lessons: [
      {
        id: 'y2-multiples-toolkit',
        trackId: 'valuation-mastery',
        year: 2,
        level: 'Intermediate',
        title: 'Valuation Multiples: P/E, P/B, EV/EBITDA & PEG',
        readMinutes: 9,
        summary: 'Pick the exact right valuation tool for each industry and never get fooled by peak-cycle "cheap P/E" traps.',
        objectives: [
          'Choose the correct valuation multiple for banks, manufacturers, hydro, and growth firms.',
          'Calculate PEG Ratio and spot cyclically misleading P/E multiples.',
        ],
        sections: [
          {
            heading: 'Matching the Multiple to the Business',
            bullets: [
              'P/E (Price ÷ EPS): best for stable profitable firms. Compare against BOTH 5-year history and sector median.',
              'P/B (Price ÷ BVPS): gold standard for Banks & Insurance. Rule of thumb: P/B ≈ (ROE − g) ÷ (Ke − g). A bank earning 18% ROE deserves higher P/B than one earning 7%!',
              'EV/EBITDA: capital-structure neutral; best for debt-heavy firms like Hydropower, Telecom, and Cement.',
              'PEG (P/E ÷ EPS Growth %): adjusts P/E for growth. PEG < 1.0 often signals undervalued growth (if sustainable).',
            ],
            formula: {
              label: 'Enterprise Value & Graham Number',
              expression: 'EV = Market Cap + Total Debt − Cash    |    Graham # = √(22.5 × EPS × BVPS)',
            },
            example: {
              title: 'Peak-Cycle P/E Trap',
              detail: 'In cyclical industries (steel, cement, commodities), P/E looks lowest right at the TOP of the boom (when profits temporarily surge) and highest at the bottom. Always normalize earnings over a cycle!',
            },
          },
        ],
        takeaways: [
          'Never compare a bank’s P/E to a high-growth tech company—compare apples to apples.',
          'Enterprise Value exposes hidden debt that P/E ignores completely.',
        ],
        exercisePrompt: 'Open Practice Lab → Intrinsic Valuation Lab and test how lowering EPS growth from 18% to 10% slashes fair value and Margin of Safety.',
        relatedTool: { label: 'Master Screener', tabId: 'screener-hub' },
        quiz: [
          {
            id: 'q-y2-val1',
            question: 'Which valuation metric is generally best for comparing two hydropower companies with very different debt loads?',
            options: ['P/S ratio only', 'EV/EBITDA (or EV/MW)', 'Dividend yield alone', 'Share price per kitta'],
            correctIndex: 1,
            explanation: 'Enterprise Value includes debt minus cash, making EV/EBITDA debt-neutral.',
          },
        ],
      },
      {
        id: 'y2-dcf-mos',
        trackId: 'valuation-mastery',
        year: 2,
        level: 'Advanced',
        title: 'DCF Valuation & Margin of Safety',
        readMinutes: 10,
        summary: 'Value any business from first principles using projected cash flows, terminal value, sensitivity tables, and a conservative Margin of Safety.',
        objectives: [
          'Build the 4 inputs of a Discounted Cash Flow (DCF) model.',
          'Apply sensitivity analysis and Margin of Safety (20–40%) before buying.',
        ],
        sections: [
          {
            heading: 'The 4 Building Blocks of DCF',
            bullets: [
              '1. Free Cash Flow projections (Years 1–5 or 1–10) anchored to realistic revenue & margin assumptions.',
              '2. Discount Rate (WACC or your required hurdle rate, e.g. 12–15% in Nepal).',
              '3. Terminal Value (TV): value beyond the forecast window using Gordon Growth: FCF_(n+1) ÷ (WACC − g), keeping g ≤ long-run GDP growth (3–5%).',
              '4. Equity Value Bridge: subtract Total Debt, add Cash, then divide by diluted share count.',
            ],
            formula: {
              label: 'Margin of Safety (MoS)',
              expression: 'MoS (%) = (Intrinsic Fair Value − Market Price) ÷ Intrinsic Fair Value × 100',
              note: 'Seek ≥ 20% MoS for high-quality compounders, ≥ 35–40% for cyclical or uncertain businesses.',
            },
          },
          {
            heading: 'Garbage In, Garbage Out: Always Run a Range',
            body: 'Intrinsic value is never a single pinpoint rupee like Rs 412.63—it is a range across Bear, Base, and Bull cases. If a stock is only cheap under your wildest Bull assumptions, pass.',
          },
        ],
        takeaways: [
          'Small changes in WACC or terminal growth dramatically swing DCF output—always run Bear/Base/Bull.',
          'Margin of Safety protects you when reality inevitably falls slightly short of your forecast.',
        ],
        exercisePrompt: 'Run the Practice Lab → Intrinsic Valuation Lab for your favorite NEPSE stock using conservative inputs.',
        quiz: [
          {
            id: 'q-y2-val2',
            question: 'If your Bear-Base intrinsic fair value is Rs 500 and the stock trades at Rs 375, what is the Margin of Safety?',
            options: ['15%', '25%', '33.3%', '40%'],
            correctIndex: 1,
            explanation: '(500 − 375) ÷ 500 = 125 ÷ 500 = 25%.',
          },
        ],
      },
    ],
  },

  // ========================================================= YEAR 2 · TRACK 5
  {
    id: 'startup-strategy',
    year: 2,
    yearTitle: 'Year 2 · Core MBA: Corporate Finance, Valuation & Startups',
    title: 'Startup Business, Strategy & Unit Economics',
    subtitle: 'Master economic moats, Porter’s Five Forces, LTV:CAC, burn rate, runway, TAM/SAM/SOM, and startup fundraising & dilution.',
    level: 'Intermediate',
    color: 'violet',
    lessons: [
      {
        id: 'y2-unit-economics',
        trackId: 'startup-strategy',
        year: 2,
        level: 'Intermediate',
        title: 'Startup Unit Economics, Burn Rate & Runway',
        readMinutes: 8,
        summary: 'Know instantly whether a startup has a scalable engine or is burning investor cash to buy unprofitable revenue.',
        objectives: [
          'Calculate Customer Lifetime Value (LTV), CAC, Payback Period, and Runway.',
          'Distinguish Gross Margin from Contribution Margin.',
        ],
        sections: [
          {
            heading: 'The Vital Signs of a Healthy Business',
            formula: {
              label: 'LTV, LTV:CAC & Runway',
              expression: 'LTV = (ARPU × Gross Margin %) ÷ Monthly Churn %   |   Runway = Cash ÷ Net Monthly Burn',
              note: 'World-class SaaS/tech benchmarks: LTV:CAC ≥ 3.0×, CAC Payback ≤ 12 months, Runway ≥ 18 months before raising.',
            },
            example: {
              title: 'The "Subsidized Growth" Illusion',
              detail: 'A delivery startup grows revenue 5× by giving Rs 100 promo coupons on every Rs 250 order. Without positive contribution margin per order, scaling just multiplies losses faster!',
            },
          },
          {
            heading: 'Cap Tables, Pre-Money vs Post-Money & Dilution',
            body: 'If you raise $1M at a $4M pre-money valuation, your post-money valuation is $5M and new investors own 20% ($1M ÷ $5M). Protect founder equity by raising only what unlocks the next major milestone (revenue inflection or profitability).',
          },
        ],
        takeaways: [
          'Fix unit economics BEFORE spending heavily on marketing.',
          'Default alive > default dead: always know your exact cash runway in months.',
        ],
        exercisePrompt: 'Test the Practice Lab → Startup Unit Economics Lab. Double monthly churn from 3% to 6% and watch LTV collapse by 50%.',
        quiz: [
          {
            id: 'q-y2-st1',
            question: 'A startup has $900,000 cash, $180,000 monthly revenue, and $270,000 monthly costs. What is its cash runway?',
            options: ['3.3 months', '5 months', '10 months', '18 months'],
            correctIndex: 2,
            explanation: 'Net monthly burn = $270k − $180k = $90k. Runway = $900k ÷ $90k = 10 months.',
          },
        ],
      },
      {
        id: 'y2-moats-strategy',
        trackId: 'startup-strategy',
        year: 2,
        level: 'Intermediate',
        title: 'Economic Moats & Porter’s Five Forces',
        readMinutes: 7,
        summary: 'Why some businesses earn 25% ROE for decades while competitors watch profits evaporate.',
        objectives: [
          'Identify the 5 classic durable economic moats.',
          'Assess industry attractiveness with Porter’s Five Forces.',
        ],
        sections: [
          {
            heading: 'The 5 Sources of Durable Competitive Advantage',
            bullets: [
              'Switching Costs (banks’ corporate payroll systems, ERP software).',
              'Network Effects (payment wallets, exchanges like NEPSE, marketplaces).',
              'Cost Advantage (prime hydro location, scale manufacturing, distribution density).',
              'Intangible Assets (trusted brands, exclusive licenses, regulatory approvals).',
              'Efficient Scale (regional utilities or niche markets too small for a second entrant).',
            ],
          },
          {
            heading: 'Porter’s Five Forces (Quick Industry Filter)',
            body: 'Before buying a stock or launching a startup, rate: (1) Threat of New Entrants, (2) Bargaining Power of Buyers, (3) Bargaining Power of Suppliers, (4) Threat of Substitutes, and (5) Rivalry Among Competitors. Great founders pick markets where competition is structurally weak.',
          },
        ],
        takeaways: [
          'High profit margins without a moat always attract ruthless competition.',
          'A widening moat + honest management is the ultimate long-term compounder.',
        ],
        exercisePrompt: 'Score one Nepali business (e.g., a payment wallet, bank, or cement plant) against all 5 moat sources.',
        quiz: [
          {
            id: 'q-y2-st2',
            question: 'A stock exchange or digital wallet becoming more valuable as every new user joins is an example of:',
            options: ['Network Effects', 'Cost Liquidation', 'Dilution', 'Tax Shield'],
            correctIndex: 0,
            explanation: 'Network effects create self-reinforcing moats as user density rises.',
          },
        ],
      },
    ],
  },
];
