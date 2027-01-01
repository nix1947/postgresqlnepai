import type { AcademyTrack } from './academyTypes';

/**
 * Complete step-by-step teaching track for all 8 institutional desks
 * implemented in Quant Formulas Lab (DipperPol/quant-formulas-trading port),
 * tailored to NEPSE equities in clear Nepali-English.
 */
export const ACADEMY_TRACK_QUANT_FORMULAS: AcademyTrack = {
  id: 'y4-quant-formulas',
  year: 4,
  yearTitle: 'Year 4 · Pro Trading, Quant & Flow',
  title: 'Quant Formulas Lab — 8 Institutional Desks (Step by Step)',
  subtitle:
    'Kelly sizing, Options BSM/CRR, Risk/PSR/DSR, GARCH(1,1), Avellaneda-Stoikov, Almgren-Chriss, Kalman Pairs & Black-Litterman — NEPSE data sanga step-by-step sika.',
  level: 'Pro',
  color: 'amber',
  lessons: [
    {
      id: 'qf-01-sizing',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '01 · Position Sizing — Kelly Criterion & Vol Targeting',
      readMinutes: 9,
      summary:
        'Kati kitta kinne? Ramro stock bhanera sabai paisa ekai choti halda account blow huna sakcha. Kelly ra Volatility Targeting le capital survive garaudai compounding maximize garcha.',
      objectives: [
        'Binary ra Continuous Kelly fraction calculate garna sikne',
        'Full Kelly bhanda Half-Kelly kina safe cha bhanne bujhne',
        'Volatility Targeting bata high-vol hydro vs low-vol bank ko sizing balance garne',
      ],
      sections: [
        {
          heading: 'Step 1 — Kina Position Sizing sabbhanda important cha?',
          body: 'Entry signal ramro bhae pani galat sizing le account wipeout garcha. Kelly formula le tapai ko win rate (p) ra win/loss ratio (b) herera mathematically optimal capital fraction nikalcha.',
          formula: {
            label: 'Binary Kelly Criterion',
            expression: 'f* = p − (1 − p) / b',
            note: 'p = winning probability (0–1), b = average win ÷ average loss. Result negative aye trade skip garne!',
          },
        },
        {
          heading: 'Step 2 — Continuous Kelly ra Growth Curve (0× dekhi 2× Kelly)',
          body: 'Stock returns binary matra hudaina, continuous huncha. Excess return (μ − r) lai variance (σ²) le bhag garda continuous Kelly aaucha. Peak growth f* ma huncha — tara 2× Kelly ma pugda excess growth ZERO (0%) huncha ra tyo bhanda mathi capital shrink huncha!',
          formula: {
            label: 'Continuous Kelly & Log-Growth',
            expression: 'f* = (μ − r) / σ²    |    g(f) = r + f(μ − r) − ½ f²σ²',
            note: 'Half-Kelly (0.5 × f*) le ~75% growth dincha tara drawdown/variance 4× le ghatuncha.',
          },
        },
        {
          heading: 'Step 3 — Volatility Targeting (Bank vs Hydro)',
          body: 'Commercial bank ko annual volatility 18% cha ra hydro stock ko 45% cha bhane dubai ma barabar paisa halda risk barabar hudaina. Vol Targeting le risk equal banaucha.',
          formula: {
            label: 'Volatility Target Scalar',
            expression: 'Weight Scalar = Target Vol ÷ Realized Vol',
            note: 'Target 20% cha bhane: 18% vol bank = 1.11×, 45% vol hydro = 0.44× (size ghatayera risk control).',
          },
          example: {
            title: 'Worked NEPSE Example (Rs 10,00,000 Capital)',
            detail:
              'Maanau tapai ko trade setup ma win rate p = 55%, avg win = +9%, avg loss = -6% (so b = 1.5). Step A: f* = 0.55 − (0.45 / 1.5) = 0.55 − 0.30 = 0.25 (25%). Step B: Half-Kelly = 12.5% = Rs 1,25,000. Step C: NABIL LTP Rs 560 cha bhane → 1,25,000 ÷ 560 ≈ 220 kitta (round lot 10).',
          },
        },
      ],
      doAndDont: {
        do: [
          'Real trading ma hamesha Half-Kelly (0.5×) ya Quarter-Kelly (0.25×) use garnu.',
          'Single stock exposure cap (e.g., max 20–25% of portfolio) lagayera rakhnu.',
        ],
        dont: [
          'Small sample (<20 trades) ko high win rate ma Full Kelly lagayera over-bet nagarnu.',
          'Kelly negative (−) aako stock ma "hope" le position nathapnu.',
        ],
      },
      takeaways: [
        'Kelly = edge ÷ variance: edge sano cha ya volatility dherai cha bhane size sano hunu parcha.',
        'Half-Kelly gives ~75% of optimal growth with much smoother drawdowns.',
        'Vol targeting equalizes rupee risk across quiet banks and volatile hydros.',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 01 Sizing tab kholera NABIL ra SAHAS ko Half-Kelly % ra Vol-Target scalar compare garnuhos.',
      relatedTool: { label: '01 Sizing in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf01-q1',
          question: 'Win rate p = 0.50 ra avg win/loss ratio b = 2.0 cha bhane Full Kelly (f*) kati huncha?',
          options: ['10%', '25%', '50%', '75%'],
          correctIndex: 1,
          explanation: 'f* = 0.50 − (1 − 0.50)/2.0 = 0.50 − 0.25 = 0.25 (25%). Half-Kelly = 12.5%.',
        },
        {
          id: 'qf01-q2',
          question: '2× Full Kelly position size ma expected excess log-growth kati huncha?',
          options: ['Double (+200%)', 'Optimal (+100%)', 'Zero (0%)', 'Hamesha positive'],
          correctIndex: 2,
          explanation: 'Quadratic drag −½f²σ² le 2× Kelly ma expected excess growth lai exact zero ma puryaucha.',
        },
      ],
    },
    {
      id: 'qf-02-options',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '02 · Options & Fair Value — Black-Scholes, Greeks & CRR Tree',
      readMinutes: 10,
      summary:
        'NEPSE ma options chain ahile live nabhaye pani Black-Scholes, Greeks ra Put-Call Parity le volatility pricing, downside insurance cost ra rights/warrant valuation bujhna madat garcha.',
      objectives: [
        'Black-Scholes inputs (S, K, T, r, σ, q) ra Call/Put price intuition bujhne',
        'Delta, Gamma, Vega ra Theta Greeks kasari risk measure garcha sikne',
        'Cox-Ross-Rubinstein (CRR) Binomial Tree bata American early exercise premium herne',
      ],
      sections: [
        {
          heading: 'Step 1 — Black-Scholes-Merton (1973) Formula',
          body: 'Call option bhaneko future ma stock K price ma kinne right ho; Put bhaneko K price ma bechne insurance ho. Price mainly 5 kura ma depend garcha: Spot (S), Strike (K), Time (T), Risk-free rate (r), ra Volatility (σ).',
          formula: {
            label: 'Black-Scholes Call',
            expression: 'C = S·e⁻qT·N(d₁) − K·e⁻rT·N(d₂)',
            note: 'd₁ = [ln(S/K) + (r − q + ½σ²)T] / (σ√T),   d₂ = d₁ − σ√T.',
          },
        },
        {
          heading: 'Step 2 — 4 Core Greeks (Risk Dials)',
          bullets: [
            'Delta (Δ): Stock Rs 1 le chalda option price kati Rs le chalcha (Call: 0 to +1, Put: −1 to 0).',
            'Gamma (Γ): Stock move huda Delta kati chado badhcha (acceleration).',
            'Vega (ν): Volatility (σ) 1% le badhda option price kati Rs badhcha.',
            'Theta (Θ): Time decay — harek din expiry najik aunda option value kati ghatxa.',
          ],
        },
        {
          heading: 'Step 3 — Put-Call Parity & CRR Binomial Tree',
          body: 'European options ma arbitrage nahuna Call − Put ko value forward price sanga exact match hunu parcha. American option (expiry agadi exercise milne) ko lagi CRR Binomial Tree use garincha — high dividend ya deep ITM put ma early exercise extra premium dincha.',
          formula: {
            label: 'Put-Call Parity',
            expression: 'C − P = S·e⁻qT − K·e⁻rT',
            note: 'Gap ≈ 0 huda mispricing chaina. Quant Lab le strike grid ra CRR EU/US difference turuntai dekhaucha.',
          },
          example: {
            title: 'Worked NEPSE Intuition (NABIL Rs 560, σ = 30%, 30 days)',
            detail:
              'ATM Call/Put (K = 560, r = 6.5% FD rate) ma Call ≈ Rs 20 ra Put ≈ Rs 17 aaucha. Yani 1 mahina ko upside/downside insurance cost lagbhag 3–3.5% ho. Volatility 30% bata 50% gayo bhane Vega ko karan price lagbhag double huncha!',
          },
        },
      ],
      takeaways: [
        'Higher volatility (σ) ra longer time (T) le dubai Call ra Put mahango banaucha.',
        'Theta decay seller ko friend ho ra option buyer ko daily rent.',
        'CRR American Put ≥ European Put because early exercise adds optionality.',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 02 Options ma Vol σ% lai 20% bata 50% gari Vega ra Call/Put price ko change observe garnuhos.',
      relatedTool: { label: '02 Options in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf02-q1',
          question: 'Arko sabai kura constant huda volatility (σ) badhyo bhane Call option ko price k huncha?',
          options: ['Ghatxa', 'Badhcha', 'Same rahancha', 'Zero huncha'],
          correctIndex: 1,
          explanation: 'Call ko Vega positive huncha — higher volatility means bigger upside tail payoff while downside stays capped at 0.',
        },
        {
          id: 'qf02-q2',
          question: 'Kun Greek le daily time decay measure garcha?',
          options: ['Delta', 'Gamma', 'Vega', 'Theta'],
          correctIndex: 3,
          explanation: 'Theta (Θ) le 1 din bitda option ko time value kati Rs le ghatxa bhanera dekhaucha.',
        },
      ],
    },
    {
      id: 'qf-03-risk',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '03 · Risk & Overfitting Audit — VaR, CVaR, PSR & Deflated Sharpe',
      readMinutes: 10,
      summary:
        'Backtest ma Sharpe 2.0 dekhinu ra real market ma paisa banunu farak kura ho. Yo desk le tail-loss (VaR/CVaR) ra overfitting trap (PSR/DSR) pakadcha.',
      objectives: [
        'Sharpe, Sortino, Max Drawdown ra Calmar ko practical difference bujhne',
        'VaR 95% vs CVaR (Expected Shortfall) bata worst-day loss plan garne',
        'PSR ra Deflated Sharpe Ratio (DSR) bata lucky backtest vs real edge chhuttaune',
      ],
      sections: [
        {
          heading: 'Step 1 — Risk-Adjusted Return Metrics',
          bullets: [
            'Sharpe = (Return − RiskFree) ÷ Total Volatility (good ≥ 1.0).',
            'Sortino = Downside volatility matra penalize garcha — upside spike lai punishment didaina!',
            'Calmar = Annual Return ÷ |Max Drawdown| (drawdown pain against return).',
          ],
        },
        {
          heading: 'Step 2 — VaR 95% vs CVaR (Expected Shortfall)',
          body: 'VaR 95% le "95% din ma loss yo bhanda badhi hudaina" bhancha. Tara badhi bhako 5% crash din ma avg loss kati huncha? Tyo CVaR (Expected Shortfall) le dekhaucha — crash risk ko true number!',
          formula: {
            label: 'Probabilistic Sharpe Ratio (Bailey & López de Prado 2012)',
            expression: 'PSR = Φ( (SR − SR*)√(n−1) / √(1 − γ₃·SR + (γ₄−1)/4 · SR²) )',
            note: 'Skewness (γ₃) ra fat-tail Kurtosis (γ₄) adjust garera real edge probability dincha (normal = γ₄ = 3).',
          },
        },
        {
          heading: 'Step 3 — Deflated Sharpe Ratio (DSR) — Multiple Testing Haircut',
          body: 'Yadi tapai le 50 ota indicator try garera sabbhanda ramro Sharpe pick garnu bhayo bhane, luck le pani high Sharpe dincha! DSR le N trials ko expected max random Sharpe (E[max SR]) lai benchmark rakhcha.',
          example: {
            title: 'NEPSE Crash Check Example',
            detail:
              'Maanau stock ko VaR 95% = 3.2% ra CVaR 95% = 4.9% cha. Rs 10,00,000 position ma worst 1-in-20 day ma Rs 32,000 loss expected cha; tara circuit/panic week ma average tail loss Rs 49,000 huna sakcha!',
          },
        },
      ],
      takeaways: [
        'Hamesha VaR sangai CVaR pani hernu — NEPSE circuits ra panic sell fat tails banaucha.',
        'PSR ≥ 80–90% bhae return skill ko chance high huncha; DSR le curve-fitting expose garcha.',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 03 Risk ma DSR Trials lai 10 bata 100 banayera hernu — backtest overfitting kasari DSR ghatayera warning dincha!',
      relatedTool: { label: '03 Risk in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf03-q1',
          question: 'VaR 95% bhanda CVaR 95% kina badhi reliable crash metric ho?',
          options: [
            'Yo hamesha sano huncha',
            'Yo tail (worst 5% days) bhitra ko average loss dekhaucha',
            'Yo volatility ignore garcha',
            'Yo profit matra count garcha',
          ],
          correctIndex: 1,
          explanation: 'VaR threshold matra ho; CVaR tyo threshold cross huda average ma kati dubincha bhanera measure garcha.',
        },
        {
          id: 'qf03-q2',
          question: 'Dherai parameters try (N trials badhauda) garda Deflated Sharpe Ratio (DSR) ma k asar parcha?',
          options: ['Badhcha', 'Ghatxa (stricter haircut)', 'Change hudaina', 'Infinite huncha'],
          correctIndex: 1,
          explanation: 'Multiple testing le E[max SR] badhaucha, tesaile luck filter garna DSR stricter huncha.',
        },
      ],
    },
    {
      id: 'qf-04-volatility',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '04 · Volatility Lab — Parkinson, Garman-Klass & GARCH(1,1)',
      readMinutes: 9,
      summary:
        'Closing price matra herda din bhari ko swing miss huncha. Parkinson/Garman-Klass le intraday High-Low range use garcha ra GARCH(1,1) le vol clustering forecast garcha.',
      objectives: [
        'Close-to-Close vs Parkinson (H-L) vs Garman-Klass (OHLC) volatility difference bujhne',
        'GARCH(1,1) ko ω, α, β parameters ra α+β persistence bujhne',
        'Volatility cone/forecast herera stop-loss buffer adjust garne',
      ],
      sections: [
        {
          heading: 'Step 1 — Range-Based Estimators (Parkinson & Garman-Klass)',
          body: 'Stock open 500, high 535, low 490, close 502 bhayo bhane Close-to-Close vol le "shanta din" dekhauncha! Tara Parkinson ra Garman-Klass le real intraday swing capture garcha (up to 5× statistically more efficient).',
          formula: {
            label: 'Parkinson (1980)',
            expression: 'σ²_P = (1 / 4·ln2) · mean( ln(H/L)² ) × 252',
            note: 'Garman-Klass adds Open-Close body term so range + drift dubai capture huncha.',
          },
        },
        {
          heading: 'Step 2 — GARCH(1,1) Volatility Clustering',
          body: 'Market ma "calm days follow calm days, volatile panic follows panic." GARCH(1,1) le aajako shock (α·r²_t) ra hijoko variance (β·h_t) mix garera bholi ko risk forecast garcha.',
          formula: {
            label: 'GARCH(1,1) Recursion',
            expression: 'h_(t+1) = ω + α·r²_t + β·h_t',
            note: 'Stationarity: α + β < 1. α+β ≈ 0.95+ means shock lamo samaya samma stay garcha (mean reversion slow)!',
          },
          example: {
            title: 'NEPSE Stop-Loss Tip',
            detail:
              'GARCH next-day vol 3.5% cha ra long-run vol 2.0% cha bhane market heated regime ma cha — tighter position size + slightly wider ATR stop-loss use garnu parcha so whipsaw stop hunt nabhos.',
          },
        },
      ],
      takeaways: [
        'Parkinson > Close-to-Close huda stock ma heavy intraday wick/swing chalirako cha.',
        'GARCH persistence (α+β) najik 1.0 huda panic spike bistarai matra cool huncha.',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 04 Volatility ma 20-Day Forecast line ra Long-Run dashed mean hernu.',
      relatedTool: { label: '04 Volatility in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf04-q1',
          question: 'Kun condition ma GARCH(1,1) model stationary (long-run mean ma farkine) huncha?',
          options: ['α + β > 1', 'α + β < 1', 'ω < 0', 'α = β = 1'],
          correctIndex: 1,
          explanation: 'α + β < 1 bhaye matra variance long-run level V_L = ω / (1 − α − β) ma revert huncha.',
        },
      ],
    },
    {
      id: 'qf-05-market-making',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '05 · Market Making & Microstructure — Avellaneda-Stoikov, Roll & Kyle λ',
      readMinutes: 9,
      summary:
        'Limit order kaha rakhne? Avellaneda-Stoikov le inventory risk anusar optimal bid/ask quote shift garcha; Roll Spread ra Kyle λ le liquidity cost measure garcha.',
      objectives: [
        'Reservation price ra optimal spread ko inventory skew bujhne',
        'Roll autocovariance spread estimator ra Kyle lambda price impact interpret garne',
        'Microprice ra Order Book Imbalance (OBI) bata short-term pressure padhne',
      ],
      sections: [
        {
          heading: 'Step 1 — Avellaneda-Stoikov (2008) Inventory Skew',
          body: 'Tapai sanga pahilai dherai shares (q > 0) cha bhane, market maker le price talako tira skew garcha (reservation price < mid) — sell chado fill hos ra buy mahango nahos!',
          formula: {
            label: 'Reservation Price',
            expression: 'r = s − q · γ · σ² · (T − t)',
            note: 'q = inventory (+ long / − short), γ = risk aversion, σ = daily NPR vol.',
          },
        },
        {
          heading: 'Step 2 — Roll Spread, Kyle λ & Microprice',
          bullets: [
            'Roll Spread = 2√(−cov(ΔP_t, ΔP_{t−1})): Bid-ask bounce bata effective spread estimate.',
            "Kyle's λ = cov(ΔP, signedVol) / var(signedVol): 10,000 kitta market buy le price kati Rs push garcha.",
            'Microprice = (Bid·AskSize + Ask·BidSize) ÷ (BidSize + AskSize): Mid bhanda smart fair price.',
            'OBI = (BidSize − AskSize) ÷ (BidSize + AskSize): +1 = pure buy wall, −1 = pure sell wall.',
          ],
        },
      ],
      takeaways: [
        'Inventory badhda quote skew garnu inventory blow-up bata bachne core trick ho.',
        "High Kyle's λ = thin orderbook (slippage high — limit orders only!).",
      ],
      exercisePrompt:
        'Quant Formulas Lab → 05 Market Making ma Inventory q slider lai −50 bata +50 samma sarera Bid/Ask quote kasari skew huncha hernu.',
      relatedTool: { label: '05 Market Making in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf05-q1',
          question: 'Tapai ko inventory positive (+30 shares long) huda Avellaneda-Stoikov reservation price mid-price ko tulana ma kata huncha?',
          options: ['Mid bhanda mathi', 'Mid bhanda tala', 'Exact mid ma', 'Zero'],
          correctIndex: 1,
          explanation: 'Long inventory reduce garna ask najik lyayera sell garna reservation price mid bhanda tala shift huncha.',
        },
      ],
    },
    {
      id: 'qf-06-execution',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '06 · Smart Execution — Almgren-Chriss, Sqrt Impact & VWAP',
      readMinutes: 9,
      summary:
        'Thulo order ekai choti market ma halda afno price afai mathi jancha (slippage). Almgren-Chriss ra Square-Root Impact law le slice schedule optimize garcha.',
      objectives: [
        'Square-root market impact law bata kitta thulo huda slippage estimate garne',
        'Almgren-Chriss optimal trajectory vs naive TWAP comparison bujhne',
        'VWAP benchmark ra Perold Implementation Shortfall (bps) measure garne',
      ],
      sections: [
        {
          heading: 'Step 1 — Square-Root Market Impact Law',
          body: 'Institution ko golden rule: slippage order size sanga linear haina, square-root of ADV participation rate sanga badhcha!',
          formula: {
            label: 'Square-Root Impact',
            expression: 'Impact (bps) ≈ Y · σ_daily · √(Q / ADV) × 10,000',
            note: 'Q = order shares, ADV = 20-day avg daily volume. Y ≈ 1.0 typical equity.',
          },
          example: {
            title: 'Worked NEPSE Example (Order 5,000 kitta vs ADV 50,000)',
            detail:
              'Participation Q/ADV = 10%, √0.10 = 0.316. Daily vol 2.5% cha bhane expected impact = 0.025 × 0.316 ≈ 79 bps (0.79%)! Order 2–3 din split garyo bhane cost drastically ghatxa.',
          },
        },
        {
          heading: 'Step 2 — Almgren-Chriss Trajectory (Front-Load vs TWAP)',
          body: 'Risk aversion high cha (price bhagcha bhanne dar) bhane Almgren-Chriss le shuru ma dherai slice execute garcha (higher κ). Shanta stock ma TWAP jastai flat slice best huncha.',
          formula: {
            label: 'Remaining Inventory',
            expression: 'x(t) = X · sinh(κ(T − t)) / sinh(κT)',
            note: 'Implementation Shortfall = (Avg Fill Price − Decision Price) / Decision Price (bps).',
          },
        },
      ],
      takeaways: [
        'Order ADV ko >10–15% cha bhane ekai din market order nahalnu — split over sessions!',
        'Compare your average fill price against VWAP (20d) & Decision Price (IS bps).',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 06 Execution ma Order Qty lai 500 kitta bata 20,000 kitta garera Impact bps ra AC curve hernu.',
      relatedTool: { label: '06 Execution in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf06-q1',
          question: 'Square-root impact law anusar order size 4× thulo banayo bhane market impact kati guna badhcha?',
          options: ['1× (same)', '2× (√4)', '4×', '16×'],
          correctIndex: 1,
          explanation: 'Impact √(Q/ADV) sanga scale garcha, tesaile 4× order size = √4 = 2× impact.',
        },
      ],
    },
    {
      id: 'qf-07-stat-arb',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '07 · Stat Arb & Pairs — OLS, Kalman β, Z-Score, OU Half-Life & Hurst',
      readMinutes: 11,
      summary:
        'Eutai sector ko 2 strong stock (e.g. NABIL vs SCB) bistarai sangai chalchan. Spread ±2σ stretched huda relative rotation garne scientific framework.',
      objectives: [
        'OLS vs Dynamic Kalman Filter hedge ratio (β) ko difference bujhne',
        'Spread Z-score, OU Half-Life ra mean-reversion trigger read garne',
        'Hurst Exponent (H < 0.45 Mean-Rev vs H > 0.55 Trending) ra TSMOM signal bujhne',
      ],
      sections: [
        {
          heading: 'Step 1 — Dynamic Kalman Filter Hedge Ratio',
          body: 'Fixed OLS beta purano relationship ma adkincha. Kalman Filter le harek naya trading day sangai β_t update garcha — regime change chado catch garcha.',
          formula: {
            label: 'Spread & Z-Score',
            expression: 'Spread_t = Y_t − (α + β·X_t)    |    Z_t = (Spread_t − μ) / σ',
            note: 'Z ≥ +2.0: Y relatively expensive (rotate Y → X). Z ≤ −2.0: Y relatively cheap (rotate X → Y).',
          },
        },
        {
          heading: 'Step 2 — OU Half-Life & Hurst Exponent',
          bullets: [
            'OU Half-Life = −ln(2) / ln(1 + b): Spread half close huna kati trading days lagcha (<20d = ideal!).',
            'Hurst H < 0.45: Mean-reverting (pair trading / buy dip friendly).',
            'Hurst H ≈ 0.50: Random walk (no structural edge).',
            'Hurst H > 0.55: Trending (breakout / TSMOM momentum friendly!).',
          ],
          example: {
            title: 'NEPSE Rotation Practical Use (No Shorting Needed!)',
            detail:
              'NEPSE ma direct shorting nabhaye pani held stock rotate garna sakinchha: NABIL vs EBL ko Z-score +2.3 pugyo bhane mahal NABIL trim garera sasto EBL switch garne, Z ≈ 0 ma rebalance!',
          },
        },
      ],
      takeaways: [
        'Rotate only when correlation high + OU Half-Life reasonable + Hurst(Spread) < 0.50.',
        'Hurst > 0.55 stocks ma trend-following (TSMOM) use garnu, mean-reversion haina!',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 07 Stat Arb ma NABIL vs same-sector banks (SCB, EBL, SANIMA) select garera Z-Score ra Kalman β chart compare garnuhos.',
      relatedTool: { label: '07 Stat Arb in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf07-q1',
          question: 'Hurst Exponent H = 0.35 bhako price/spread series kasto behavior dekhaucha?',
          options: ['Strong Trending', 'Mean-Reverting', 'Guaranteed Crash', 'Constant Price'],
          correctIndex: 1,
          explanation: 'H < 0.5 (specially < 0.45) le mean-reverting behavior indicate garcha.',
        },
        {
          id: 'qf07-q2',
          question: 'NEPSE long-only investor le Pair Z-score = +2.4 dekhda k garnu thik huncha?',
          options: ['Expensive Y ma double buy', 'Relatively expensive Y trim/rotate to cheaper X', 'Panic sell everything', 'Ignore correlation'],
          correctIndex: 1,
          explanation: 'Z ≥ +2 indicates Y stretched high relative to X — rotate profit from Y into X.',
        },
      ],
    },
    {
      id: 'qf-08-portfolio',
      trackId: 'y4-quant-formulas',
      year: 4,
      level: 'Pro',
      title: '08 · Portfolio Optimization — Min-Var, Risk Parity (ERC) & Black-Litterman',
      readMinutes: 11,
      summary:
        'Equal Weight (5 stocks × 20%) ma risk equal hudaina! Euta volatile hydro le 60% portfolio risk lincha. Risk Parity ra Black-Litterman le balanced institutional allocation banaucha.',
      objectives: [
        'Min-Variance, Max-Sharpe, Risk Parity (ERC) weights compare garne',
        'Risk Contribution % (RC) bata hidden concentration detect garne',
        'Black-Litterman ma afno fundamental conviction view (Q) equilibrium sanga blend garne',
      ],
      sections: [
        {
          heading: 'Step 1 — Equal Capital ≠ Equal Risk',
          body: 'Equal weight basket ma high-vol stock le maximum drawdown dominate garcha. Equal Risk Contribution (Risk Parity / ERC) le harek stock le exact barabar % risk contribute garne gari weights adjust garcha!',
          formula: {
            label: 'Risk Contribution of Asset i',
            expression: 'RC_i = w_i · (Σw)_i / (wᵀΣw)',
            note: 'ERC Target: 5 stocks ma sabai ko RC_i ≈ 20.0% — true diversification!',
          },
        },
        {
          heading: 'Step 2 — Black-Litterman Model (Equilibrium + Your View)',
          body: 'Traditional Max-Sharpe optimizer noisy return estimate ma extreme 90%/0% bets dincha. Black-Litterman le market equilibrium return (Π = δ·Σw) lai prior rakhera tapai ko specific research view (e.g., "NABIL returns +18% next year") smoothly blend garcha.',
          example: {
            title: 'Worked NEPSE Basket (NABIL, SCB, SAHAS, HDL, CHDC)',
            detail:
              '08 Portfolio tab ma basket type gari BL View ma afno conviction stock ra expected % halnu. Output table ma Equal% vs RiskParity% vs BL% ra sabai ko RC% sidhai comparison dekhincha!',
          },
        },
      ],
      takeaways: [
        'Always inspect Risk Contribution (RC%) — not just rupee allocation %!',
        'Black-Litterman avoids unstable 100%-in-one-stock Max-Sharpe corner solutions.',
      ],
      exercisePrompt:
        'Quant Formulas Lab → 08 Portfolio ma afno actual holdings symbols halera Risk Parity vs Equal Weight ko RC% compare garnuhos.',
      relatedTool: { label: '08 Portfolio in Quant Lab', tabId: 'quant-formulas' },
      quiz: [
        {
          id: 'qf08-q1',
          question: '5-stock Risk Parity (ERC) portfolio ma ideal Risk Contribution (RC%) pratyek stock ko kati huncha?',
          options: ['100% euta stock ma', 'Lagbhag 20% pratyek stock ma', '0%', 'Volatile stock ma 80%'],
          correctIndex: 1,
          explanation: 'Equal Risk Contribution (ERC) aims to equalize each asset’s marginal risk contribution (100% / 5 = 20%).',
        },
      ],
    },
  ],
};
