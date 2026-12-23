import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Flame,
  HelpCircle,
  Layers,
  Plus,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_POSITIONAL_ALGO,
  STRATEGY_SCANNER_META,
  TRADE_DESK_METHOD_LABELS,
  type CustomPositionalAlgoConfig,
  type PositionalAlgoPresetId,
  type PositionalStopStyle,
  type ProfitLockAdvisory,
  type StrategyScannerId,
  type TradeDeskMethodId,
  type TradeDeskRecommendation,
  type TradeDeskResponse,
  type TradeDeskSellItem,
  type TradingStyleTag,
  type TrendDailyBar,
} from '../../types/tradeDesk';
import { PatternSetupCardVisual } from './PatternSetupCardVisual';
import { StockDecisionDashboardSection } from './StockDecisionDashboardSection';
import { StrategyAutoLabPanel } from './StrategyAutoLabPanel';
import { CoachPicksPanel } from './CoachPicksPanel';
import { WatchlistStarButton } from '../common/WatchlistStarButton';
import type { AutoLabPlanId, AutoLabReportResponse } from '../../types/strategyAutoLab';

interface TodayTradeScriptsPanelProps {
  data: TradeDeskResponse | null;
  loading: boolean;
  error: string | null;
  lookbackDays: number;
  onLookbackChange: (days: number) => void;
  deployBudget: number;
  onDeployBudgetChange: (val: number) => void;
  deployingConcentrated?: boolean;
  onDeployConcentratedBasket: (overrideBasket?: TradeDeskRecommendation[]) => Promise<void>;
  positionalAlgoConfig?: CustomPositionalAlgoConfig;
  onPositionalAlgoConfigChange?: (config: CustomPositionalAlgoConfig) => void;
  onRefresh: (refreshLive: boolean) => void;
  onPaperBuy: (rec: TradeDeskRecommendation, overrideShares?: number) => Promise<void>;
  onClosePaperPosition: (id: string, exitPrice?: number, lessonNotes?: string) => Promise<void>;
  onUpdatePaperStopLoss?: (id: string, stopLoss: number, symbol: string) => Promise<void>;
  onAddHolding: (rec: TradeDeskRecommendation, overrideShares?: number) => void;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
  onOpenRiskModal?: (symbol: string) => void;
  sessionMode?: 'AUTO' | 'LIVE' | 'EOD';
  onSessionModeChange?: (mode: 'AUTO' | 'LIVE' | 'EOD') => void;
}

type DeskFocusMode = 'focus' | 'auto_lab' | 'full';
type ActionViewMode = 'all' | 'strategy_scanners' | 'trend_radar' | 'concentrated' | 'buy' | 'sell';
type StyleFilter = 'ALL' | TradingStyleTag | 'STEALTH';
type MethodFilter = 'all' | Exclude<TradeDeskMethodId, 'manual' | 'smart_deployer'>;
type AlphaPlaybookFilter = 'ALL' | 'VCP' | 'VWAP_PULLBACK' | 'CATALYST';
type BuySortMode = 'confidence' | 'confluence' | 'profit_efficiency' | 'net_rr' | 'net_t1' | 'broker_flow';

const STRATEGY_SCANNER_ORDER: StrategyScannerId[] = [
  'accum_explosive',
  'downtrend_reversal',
  'todays_hc_price_action',
  'momentum_trading',
  'positional_trading',
  'price_action_trading',
  'swing_trading',
  'concentrated_price_action',
  'concentrated_positional',
  'concentrated_swing',
];

const HORIZON_PRESETS: Array<{ days: number; label: string }> = [
  { days: 1, label: '1D' },
  { days: 2, label: '2D' },
  { days: 3, label: '3D' },
  { days: 4, label: '4D' },
  { days: 5, label: '5D' },
  { days: 6, label: '6D' },
  { days: 7, label: '1W' },
  { days: 10, label: '10D' },
  { days: 20, label: '20D' },
  { days: 30, label: '30D' },
];

function fmtNpr(val: number | null | undefined, decimals = 0): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const abs = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return val < 0 ? `-Rs ${abs}` : `Rs ${abs}`;
}

function fmtPct(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function fmtFlowCr(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(2)} Cr`;
}

const DailyTrendHeatmap: React.FC<{ bars?: TrendDailyBar[] }> = ({ bars }) => {
  if (!bars || bars.length === 0) return null;
  const maxTurn = Math.max(0.05, ...bars.map((b) => b.turnoverCr));
  return (
    <div className="flex items-end gap-0.5 h-5 pt-0.5" title="Recent session daily trend & turnover staircase">
      {bars.map((b) => {
        const hPct = Math.max(25, Math.min(100, Math.round((b.turnoverCr / maxTurn) * 100)));
        const colorCls =
          b.changePct >= 1.5
            ? 'bg-emerald-500 dark:bg-emerald-400'
            : b.changePct > 0.1
              ? 'bg-emerald-300 dark:bg-emerald-600'
              : b.changePct <= -1.5
                ? 'bg-rose-500 dark:bg-rose-400'
                : b.changePct < -0.1
                  ? 'bg-rose-300 dark:bg-rose-600'
                  : 'bg-slate-300 dark:bg-slate-600';
        return (
          <div
            key={b.date}
            className="w-2.5 h-full flex items-end"
            title={`${b.date}: ${fmtPct(b.changePct)} · Rs ${b.turnoverCr.toFixed(2)} Cr${
              b.fsVwap ? ` · FS VWAP Rs ${b.fsVwap.toFixed(1)}` : ''
            }${b.netFlowCr !== null ? ` · Net ${fmtFlowCr(b.netFlowCr)}` : ''}`}
          >
            <div className={`w-full rounded-t-[1px] ${colorCls}`} style={{ height: `${hPct}%` }} />
          </div>
        );
      })}
    </div>
  );
};

const POSITIONAL_PRESET_TABS: Array<{
  id: PositionalAlgoPresetId;
  label: string;
  hint: string;
}> = [
  { id: 'adaptive_pro', label: 'Pro Adaptive', hint: 'Auto-tunes to live NEPSE gate & sector trend' },
  { id: 'consolidated_2_3', label: '2–3% Coil', hint: 'Tight base + high RVOL + 2–3% N-day move' },
  { id: 'stage2_momentum_trend', label: 'Stage-2 Trend', hint: 'EMA20>EMA50 higher-low trend leaders' },
  { id: 'stealth_smart_money', label: 'Smart Money', hint: 'Floor sheet Net Acc / CAI accumulation coils' },
  { id: 'vwap_ema_pullback', label: 'VWAP Pullback', hint: 'Retests & demand bounces with R:R >= 2.0' },
  { id: 'custom', label: 'Custom Algo', hint: 'Your custom rules, factor weights & stop engine' },
];

type HighWinFocusTabId =
  | 'profit_10plus'
  | 'vcp_squeeze'
  | 'smart_money_base'
  | 'connors_rsi2'
  | 'avwap_pullback'
  | 'bb_squeeze_bounce'
  | 'wyckoff_spring'
  | 'downtrend_vol_reversal'
  | 'steady_staircase_vol'
  | 'support_shelf_ignition'
  | 'avwap_swing_reclaim'
  | 'breakout_quiet_retest'
  | 'stage2_tier2_breakout'
  | 'support_line'
  | 'triple_lock'
  | 'sniper_5'
  | 'accum_explosive'
  | 'downtrend_reversal'
  | 'bottom_base'
  | 'algo_picks'
  | 'all_tight';

const HIGH_WIN_TAB_HELP: Record<
  HighWinFocusTabId,
  {
    title: string;
    howItWorks: string;
    entryRule: string;
    idealFor: string;
  }
> = {
  profit_10plus: {
    title: '10%+ Net Profit Swing Engine',
    howItWorks:
      'Scans all non-lagging stocks with constructive trend or support structure whose measured base-height/resistance headroom genuinely supports >= +10% NET profit at T1 (after 0.85% NEPSE fees + 7.5% CGT) with capped stop loss and Net R:R >= 1.55.',
    entryRule: 'Enter inside Entry Zone on expanding volume; trail stops once price clears +6% to lock the 10–24%+ wave.',
    idealFor: 'Targeting >10% net swing returns instead of small 3–6% scalps',
  },
  vcp_squeeze: {
    title: 'VCP Tight-Coil Squeeze Ignition (>10%)',
    howItWorks:
      'Detects tight N-day consolidation coils (narrow box range <= 18.5% or VCP contraction) showing fresh ignition volume / accumulation flow and >= +10% net measured breakout upside.',
    entryRule: 'Best entered as price presses the upper half of the N-day coil on >=1.1x RVOL with SL below the coil floor.',
    idealFor: 'Catching explosive multi-week breakouts right before the crowd chases',
  },
  smart_money_base: {
    title: 'Smart-Money Broker Base (>10% Early Mover)',
    howItWorks:
      'Finds early movers sitting inside an N-day accumulation base (within -2% to +7.5% of broker/support avg) with confirmed Floor Sheet buying (NAS >= 52, CAI >= 53, or net accumulation) and >= +10% net upside.',
    entryRule: 'Accumulate close to the Top-3/N-day broker average while risk below support stays tight.',
    idealFor: 'Riding institutional accumulation bases early for 10–25%+ moves',
  },
  connors_rsi2: {
    title: 'Connors RSI-2 Dip (Larry Connors)',
    howItWorks:
      'Classic mean-reversion edge: buys sharp 2-day oversold pullbacks (RSI(2) <= 18, 3D <= -1.2%) strictly inside a rising SMA50 uptrend while skipping circuit-down crashes.',
    entryRule: 'Buy the quiet panic dip in an intact uptrend; take +8.5% gross snap-back or exit after 10 sessions.',
    idealFor: 'Higher win-rate dip-buying inside healthy uptrends (modern mean reversion)',
  },
  avwap_pullback: {
    title: 'EMA20 / VWAP Pullback (Shannon / Minervini)',
    howItWorks:
      'Enters trending stocks (EMA20 >= SMA50) pulling back quietly within -2.5% to +2.8% of EMA20 with positive Up/Down volume ratio (>= 1.02x) and strong closing conviction.',
    entryRule: 'Buy green reclaim or dry-up retest near EMA20 with tight -5.5% stop loss.',
    idealFor: 'High-accuracy trend continuation without chasing extended breakouts',
  },
  bb_squeeze_bounce: {
    title: 'Bollinger Squeeze Release (John Bollinger)',
    howItWorks:
      'Detects 20D Bollinger Band width compressed into the bottom 40% of its 60D range (or <= 11.5% tight) firing a green mid-band release or lower-band bounce candle.',
    entryRule: 'Enter on green expansion candle out of the squeeze with stop tucked below band floor.',
    idealFor: 'Low-volatility-to-high-volatility expansion swings (+12.5% T1)',
  },
  wyckoff_spring: {
    title: 'Wyckoff Spring / Turtle Soup (Wyckoff / Raschke)',
    howItWorks:
      'Catches institutional stop-hunts: price briefly undercuts the prior 20D low to shake out weak hands, then snaps back above support closing in the upper half on >= 0.95x RVOL.',
    entryRule: 'Enter on reclaim of the 20D low with tight stop just below the spring wick.',
    idealFor: 'High-reward failed-breakdown reversals where retail panic turns into fuel',
  },
  downtrend_vol_reversal: {
    title: 'Downtrend Reversal + Volume Breakout',
    howItWorks:
      'Finds stocks recovering after a >=10% pullback (or recent dip below SMA50) that hold a higher low and reclaim either the prior 5D high or EMA20 on >=1.35x RVOL with upper-half green close.',
    entryRule: 'Wait for closing confirmation above 5D high/EMA20 on volume; stop tucked just below the 10D swing low.',
    idealFor: 'Confirmed bottom reversals (avoiding falling knives)',
  },
  steady_staircase_vol: {
    title: 'Steady Climb + Volume (0.5–3% × 2–5D)',
    howItWorks:
      'Avoids 1-day fake spikes by requiring 2–5 consecutive controlled green days (+0.4% to +3.3% each, +1.5% to +11.5% cumulative) backed by expanding volume (>=1.15x baseline or >=1.20x RVOL + U/D Vol >=1.15).',
    entryRule: 'Enter near close or mild pullback after day 2–3 of the staircase; stop below the climb base.',
    idealFor: 'Quiet institutional accumulation climbs instead of volatile circuit pumps',
  },
  support_shelf_ignition: {
    title: 'Support Shelf + Volume Dry-Up Ignition',
    howItWorks:
      'Finds real multi-touch horizontal support shelves (2+ separated swing lows within ±1.8% over 25–55D), checks volume dry-up near support, then triggers on >=1.55x RVOL launch closing top 38%.',
    entryRule: 'Enter on green launch off support; sell 50% at +12–14%, trail 50% below EMA20 / support shelf.',
    idealFor: 'Catching fresh trend starts right off institutional demand shelves',
  },
  avwap_swing_reclaim: {
    title: '60D Peak Anchored VWAP Reclaim',
    howItWorks:
      'Computes the true volume-weighted average price anchored from the major 20–60D swing high and triggers when price reclaims it on >=1.45x RVOL — clearing trapped sellers.',
    entryRule: 'Enter on high-volume close above peak AVWAP; sell 50% at +13%, trail 50% below AVWAP / EMA20.',
    idealFor: 'Riding clean post-recovery trend ignition with clear cost basis support',
  },
  breakout_quiet_retest: {
    title: 'Support-Flip Quiet Retest (Throwback)',
    howItWorks:
      'Avoids Day-1 breakout whipsaws: finds stocks that broke 20D resistance on >=1.4x vol (3–12D ago), pulled back quietly (<0.85x vol) into flipped support, and print a green reclaim candle.',
    entryRule: 'Tight stop (2.8–5.2%) just below flipped support; sell 50% at +12%, trail 50% below EMA20.',
    idealFor: 'High win-rate continuation entries with tight risk/reward',
  },
  stage2_tier2_breakout: {
    title: 'Stage-2 / Tier-2 Base Breakout (VCP + RS Line)',
    howItWorks:
      'Finds Base 1–3 tight consolidation breakouts (<=16.5% box) above rising SMA50 on >=1.45x RVOL, boosts RS-Line new-high leaders, and blocks exhausted late-stage Base 4+ breakouts.',
    entryRule: 'Sell 50% at +15% T1, trail remaining 50% below EMA20 / rising swing low to ride +25–40% runners.',
    idealFor: 'Catching sustained institutional Stage-2 / Tier-2 uptrend leaders',
  },
  triple_lock: {
    title: 'Triple-Lock WinMax (+50% T1 Ratchet)',
    howItWorks:
      'Selects Stage-2 EMA20 > EMA50 leaders in healthy sectors with Rs 1 Cr+ 20D avg turnover, RS20 >= +2%, Up/Down volume >= 1.25x, and low daily noise, then locks win rate mechanically via a 50% T1 (+4.5%) partial exit and +2.0% net-green breakeven stop ratchet.',
    entryRule:
      'Buy inside Entry Zone -> Sell 50% at +4.5% T1 (locks ~+3.3% net) and immediately ratchet remaining stop-loss to Entry + 2.0%.',
    idealFor: 'Maximum historical win rate (72.5% vs 38.1% single-exit) & NEPSE bear-drift defense',
  },
  sniper_5: {
    title: 'Max 5 Sniper',
    howItWorks:
      'Strictest filter: finds stocks in a tight N-day consolidation box or clean support breakout, backed by a Leading Sector, large Top-3 broker accumulation, and LTP right in the 2–3% sweet spot above accumulation cost.',
    entryRule: 'Enter inside Entry Zone when RVOL >= 1.35x and LTP stays within 1–4% of Top-3 Broker Avg.',
    idealFor: 'High win-rate concentrated swing & positional entries',
  },
  accum_explosive: {
    title: 'Accum → Explosive (Pattern 1)',
    howItWorks:
      'Scans historical price & volume for sideways accumulation boxes with gradually rising support lows, high green-candle density, rising OBV, and expanding volume before the major upward breakout.',
    entryRule: 'Prioritize "Pre-Surge Coil" & "Early Ignition" stages before price stretches >5% past BO Confirm.',
    idealFor: 'Catching explosive breakouts before the crowd chases',
  },
  downtrend_reversal: {
    title: 'Downtrend Reversal (Pattern 2)',
    howItWorks:
      'Detects stocks recovering after >=17% drawdowns from peak/52W high that stabilized at a floor, formed higher lows with green volume accumulation clusters, and are curling toward neckline breakout (rejects falling knives).',
    entryRule: 'Enter on Higher-Low curl near support or neckline break with stop just below the recent swing bottom.',
    idealFor: 'Bottom-reversal swings with 2.2R–3.6R upside',
  },
  bottom_base: {
    title: 'Bottom Base',
    howItWorks:
      'Finds stocks sitting in the bottom half (<=54%) of their 52W/macro range that built a flat multi-week floor box with repeated support touches and fresh green volume clusters turning Stage-2 bullish above EMA20.',
    entryRule: 'Best when 52W Position is <45% and LTP is breaking just above the multi-week base ceiling.',
    idealFor: 'Low-risk early trend starts from deep value zones',
  },
  support_line: {
    title: 'Support Line',
    howItWorks:
      'Captures stocks that tested a validated S/R floor, Demand Zone, S/R Flip, or EMA20 base and are bouncing cleanly 0.7%–5.5% above support on >=1.35x RVOL and strong bullish candle closes.',
    entryRule: 'Confirm LTP holds above N-Day Support Avg & Top-3 Broker Support Avg with SL tucked below support.',
    idealFor: 'Clean risk-defined bounces right off support',
  },
  algo_picks: {
    title: 'Trend Algo',
    howItWorks:
      'Runs your selected Quantitative Positional Algorithm (Pro Adaptive, 2–3% Coil, Stage-2 Trend, Smart Money, VWAP Pullback, or Custom Algo) scoring trend structure, RVOL, broker flow, sector tailwind & fundamentals.',
    entryRule: 'Click "Rules" to customize min RVOL, consolidation %, N-day move window, stop style & factor weights.',
    idealFor: 'Systematic rule-based positional screening',
  },
  all_tight: {
    title: 'Tight Base',
    howItWorks:
      'Broad fallback showing top multi-week tight-consolidation setups ranked by Gate Confidence when strict Sniper filters yield fewer picks during choppy or defensive market gates.',
    entryRule: 'Wait for Gate Open / Selective Rotation and verify Top-3 broker flow before sizing up.',
    idealFor: 'Watchlist building & market-open readiness',
  },
};

export const TodayTradeScriptsPanel: React.FC<TodayTradeScriptsPanelProps> = ({
  data,
  loading,
  error,
  lookbackDays,
  onLookbackChange,
  deployBudget,
  onDeployBudgetChange,
  deployingConcentrated = false,
  onDeployConcentratedBasket,
  positionalAlgoConfig,
  onPositionalAlgoConfigChange,
  onRefresh,
  onPaperBuy,
  onClosePaperPosition,
  onUpdatePaperStopLoss,
  onAddHolding,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onOpenRiskModal,
  sessionMode = 'AUTO',
  onSessionModeChange,
}) => {
  const [deskFocusMode, setDeskFocusMode] = useState<DeskFocusMode>('focus');
  const [autoLabSummary, setAutoLabSummary] = useState<AutoLabReportResponse | null>(null);
  const [syncAlertInfo, setSyncAlertInfo] = useState<{
    status: string;
    tradingDate: string | null;
    nextRunIso: string | null;
    message: string;
  } | null>(null);
  const [focusBreakoutFilter, setFocusBreakoutFilter] = useState<HighWinFocusTabId>('triple_lock');
  const [focusSortBy, setFocusSortBy] = useState<'confidence' | 'edge' | 'score'>('confidence');
  const [showMoreFocusScanners, setShowMoreFocusScanners] = useState<boolean>(false);
  const [showBenchmarksAndCoach, setShowBenchmarksAndCoach] = useState<boolean>(false);
  const [min10PctOnly, setMin10PctOnly] = useState<boolean>(false);
  const [preSurgeOnly, setPreSurgeOnly] = useState<boolean>(false);
  const [showScannerHelpGuide, setShowScannerHelpGuide] = useState<boolean>(false);
  const [showCustomAlgoStudio, setShowCustomAlgoStudio] = useState<boolean>(false);
  const [showPositionAlerts, setShowPositionAlerts] = useState<boolean>(false);
  const [expandedFocusSymbol, setExpandedFocusSymbol] = useState<string | null>(null);
  const [expandedScannerChartSymbol, setExpandedScannerChartSymbol] = useState<string | null>(null);
  const [actionView, setActionView] = useState<ActionViewMode>('all');
  const [activeScannerId, setActiveScannerId] = useState<StrategyScannerId>('concentrated_positional');
  const [styleFilter, setStyleFilter] = useState<StyleFilter>('ALL');
  const [methodFilter, setMethodFilter] = useState<MethodFilter>('all');
  const [alphaFilter, setAlphaFilter] = useState<AlphaPlaybookFilter>('ALL');
  const [buySortMode, setBuySortMode] = useState<BuySortMode>('confidence');
  const [minConfluence, setMinConfluence] = useState<number>(30);
  const [breakoutOnly, setBreakoutOnly] = useState<boolean>(false);
  const [sellFilterMode, setSellFilterMode] = useState<'all' | 'held_only'>('all');
  const [customDaysInput, setCustomDaysInput] = useState<string>(String(lookbackDays));
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);
  const [expandedSellSymbol, setExpandedSellSymbol] = useState<string | null>(null);
  const [buyingSymbol, setBuyingSymbol] = useState<string | null>(null);
  const [closingPaperId, setClosingPaperId] = useState<string | null>(null);
  const [lockingPositionKey, setLockingPositionKey] = useState<string | null>(null);

  useEffect(() => {
    setCustomDaysInput(String(lookbackDays));
  }, [lookbackDays]);

  useEffect(() => {
    let active = true;
    fetch('/api/trade-desk/auto-lab?horizon=weekly')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (active && j && j.recommendation) setAutoLabSummary(j as AutoLabReportResponse);
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, [data?.tradingDate]);

  useEffect(() => {
    let active = true;
    fetch('/api/scheduler/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!active || !j) return;
        setSyncAlertInfo({
          status: j.lastRun?.status ?? 'idle',
          tradingDate: j.lastRun?.tradingDate ?? null,
          nextRunIso: j.nextRunIso ?? null,
          message: j.lastRun?.message ?? '',
        });
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, [data?.generatedAt]);

  const handleJumpToPlanTab = (planId: AutoLabPlanId) => {
    setDeskFocusMode('focus');
    setFocusBreakoutFilter(planId);
    if (!['triple_lock', 'avwap_pullback', 'connors_rsi2'].includes(planId)) {
      setShowMoreFocusScanners(true);
    }
  };

  const buyScripts = useMemo(() => {
    if (!data) return [];
    const baseList =
      methodFilter === 'all'
        ? data.todaysTradingScripts
        : data.methodBreakdowns[methodFilter] ?? [];
    const filtered = baseList.filter((item) => {
      if (item.confluenceScore < minConfluence) return false;
      if (
        breakoutOnly &&
        !item.historyN.breakoutCleared &&
        (item.historyN.distToNHighPct ?? -99) < -2.5
      ) {
        return false;
      }
      if (alphaFilter === 'VCP') {
        const isVcp =
          item.historyN.vcpTightnessNote !== null ||
          item.phase2?.earlyBreakoutStage === 'Breakout Ready';
        if (!isVcp) return false;
      } else if (alphaFilter === 'VWAP_PULLBACK') {
        const sp = item.trendSignals?.vwapSpreadPct ?? item.live.vwapSpreadPct;
        if (sp === null || sp < -0.9 || sp > 1.6 || !item.technical.aboveEma20) return false;
      } else if (alphaFilter === 'CATALYST') {
        const isCat =
          item.fundamental.comingQuarterDirection === 'Blow Up' ||
          Boolean(item.phase5Intel?.corporateActionNote);
        if (!isCat) return false;
      }
      if (styleFilter === 'STEALTH') {
        return item.trendSignals?.trendArchetype === 'Stealth Accumulation';
      }
      if (styleFilter !== 'ALL') {
        const st = item.trendSignals?.tradingStyle;
        if (styleFilter === 'BOTH') return st === 'BOTH';
        if (styleFilter === 'MOMENTUM') return st === 'MOMENTUM' || st === 'BOTH';
        if (styleFilter === 'POSITION') return st === 'POSITION' || st === 'BOTH';
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (buySortMode === 'confidence') {
        return (
          (b.confidencePct ?? 0) - (a.confidencePct ?? 0) ||
          b.confluenceScore - a.confluenceScore
        );
      }
      if (buySortMode === 'profit_efficiency') {
        return (
          (b.profitEdge?.profitEfficiencyScore ?? 0) -
            (a.profitEdge?.profitEfficiencyScore ?? 0) ||
          b.confluenceScore - a.confluenceScore
        );
      }
      if (buySortMode === 'net_rr') {
        return (b.plan.netRr ?? 0) - (a.plan.netRr ?? 0) || b.confluenceScore - a.confluenceScore;
      }
      if (buySortMode === 'net_t1') {
        return (
          (b.profitEdge?.netT1Pct ?? 0) - (a.profitEdge?.netT1Pct ?? 0) ||
          b.confluenceScore - a.confluenceScore
        );
      }
      if (buySortMode === 'broker_flow') {
        return (
          (b.trendSignals?.windowNetAccCr ?? b.floorSheetEdge.netTop5FlowCr ?? 0) -
            (a.trendSignals?.windowNetAccCr ?? a.floorSheetEdge.netTop5FlowCr ?? 0) ||
          (b.phase2?.cai ?? 0) - (a.phase2?.cai ?? 0)
        );
      }
      return b.confluenceScore - a.confluenceScore;
    });
  }, [data, methodFilter, alphaFilter, buySortMode, minConfluence, breakoutOnly, styleFilter]);

  const concentratedList = useMemo(
    () =>
      [...(data?.concentratedVolumeBuys ?? [])].sort(
        (a, b) =>
          (b.confidencePct ?? 0) - (a.confidencePct ?? 0) ||
          b.confluenceScore - a.confluenceScore
      ),
    [data?.concentratedVolumeBuys]
  );

  const sellList = useMemo(() => {
    const raw = data?.todaysSellScripts ?? [];
    return raw.filter((s) => {
      if (sellFilterMode === 'held_only' && !s.isUserHolding && !s.isPaperOpen) return false;
      if (styleFilter === 'MOMENTUM') {
        return s.trendSignals?.tradingStyle === 'MOMENTUM' || s.trendSignals?.tradingStyle === 'BOTH';
      }
      if (styleFilter === 'POSITION') {
        return s.trendSignals?.tradingStyle === 'POSITION' || s.trendSignals?.tradingStyle === 'BOTH';
      }
      if (styleFilter === 'BOTH') {
        return s.trendSignals?.tradingStyle === 'BOTH';
      }
      return true;
    });
  }, [data, sellFilterMode, styleFilter]);

  // Multi-Horizon Trend Intelligence Radar (Surprise Features)
  const trendRadar = useMemo(() => {
    const buys = data?.todaysTradingScripts ?? [];
    const sells = data?.todaysSellScripts ?? [];
    if (buys.length === 0 && sells.length === 0) return null;

    const stealthLeader =
      buys.find((b) => b.trendSignals?.trendArchetype === 'Stealth Accumulation') ??
      [...buys]
        .filter((b) => (b.trendSignals?.windowNetAccCr ?? 0) > 0 || (b.phase2?.cai ?? 0) >= 56)
        .sort(
          (a, b) =>
            (b.trendSignals?.windowNetAccCr ?? b.phase2?.cai ?? 0) -
            (a.trendSignals?.windowNetAccCr ?? a.phase2?.cai ?? 0)
        )[0] ??
      null;

    const incrementalClimber =
      [...buys].sort(
        (a, b) =>
          (b.trendSignals?.priceUpStreak ?? 0) * 15 +
          (b.trendSignals?.turnoverTrendPct ?? 0) -
          ((a.trendSignals?.priceUpStreak ?? 0) * 15 + (a.trendSignals?.turnoverTrendPct ?? 0))
      )[0] ?? null;

    const vwapMagnet =
      [...buys]
        .filter((b) => b.trendSignals?.effectiveVwap !== null && (b.trendSignals?.vwapSpreadPct ?? -99) >= -0.4)
        .sort(
          (a, b) =>
            Math.abs(a.trendSignals?.vwapSpreadPct ?? 9) -
            Math.abs(b.trendSignals?.vwapSpreadPct ?? 9)
        )[0] ?? null;

    const topSellDistribution = sells[0] ?? null;

    return { stealthLeader, incrementalClimber, vwapMagnet, topSellDistribution };
  }, [data]);

  const handleSelectHorizon = (d: number) => {
    const clamped = Math.max(1, Math.min(90, Math.round(d)));
    setCustomDaysInput(String(clamped));
    if (clamped !== lookbackDays) {
      onLookbackChange(clamped);
    }
  };

  const commitCustomDaysInput = () => {
    const parsed = Number(customDaysInput.trim());
    if (Number.isFinite(parsed) && parsed >= 1) {
      handleSelectHorizon(parsed);
    } else {
      setCustomDaysInput(String(lookbackDays));
    }
  };

  const handleCustomDaysApply = (e: React.FormEvent) => {
    e.preventDefault();
    commitCustomDaysInput();
  };

  const handleOneClickPaperBuy = async (rec: TradeDeskRecommendation) => {
    setBuyingSymbol(rec.symbol);
    try {
      await onPaperBuy(rec);
    } finally {
      setBuyingSymbol(null);
    }
  };

  const handleClosePaper = async (item: TradeDeskSellItem) => {
    if (!item.paperPositionId) return;
    setClosingPaperId(item.paperPositionId);
    try {
      await onClosePaperPosition(
        item.paperPositionId,
        item.live.ltp,
        `Market-Open Sell Signal (${item.actionLabel}): ${item.sellReasons[0] ?? ''}`
      );
      onRefresh(false);
    } finally {
      setClosingPaperId(null);
    }
  };

  const handleLockProfitTrailingStop = async (adv: ProfitLockAdvisory) => {
    if (!adv.paperPositionId || !onUpdatePaperStopLoss) return;
    const key = `${adv.sourceType}-${adv.paperPositionId}`;
    setLockingPositionKey(key);
    try {
      await onUpdatePaperStopLoss(adv.paperPositionId, adv.suggestedTrailingStop, adv.symbol);
    } finally {
      setLockingPositionKey(null);
    }
  };

  const handleBookPartialOrFullPaper = async (adv: ProfitLockAdvisory) => {
    if (!adv.paperPositionId) return;
    setClosingPaperId(adv.paperPositionId);
    try {
      await onClosePaperPosition(
        adv.paperPositionId,
        adv.ltp,
        `Profit-Lock Exit (${adv.stance}): ${adv.rationale}`
      );
      onRefresh(false);
    } finally {
      setClosingPaperId(null);
    }
  };

  const activeAlgoConfig = positionalAlgoConfig ?? DEFAULT_CUSTOM_POSITIONAL_ALGO;
  const effectiveAppliedAlgo = data?.positionalAlgoSummary?.appliedConfig ?? activeAlgoConfig;

  const selectPositionalPreset = (presetId: PositionalAlgoPresetId) => {
    setFocusBreakoutFilter('algo_picks');
    if (presetId === 'custom') {
      setShowCustomAlgoStudio(true);
      onPositionalAlgoConfigChange?.({
        ...effectiveAppliedAlgo,
        presetId: 'custom',
      });
      return;
    }
    onPositionalAlgoConfigChange?.({
      ...activeAlgoConfig,
      presetId,
    });
  };

  const patchCustomAlgo = (patch: Partial<CustomPositionalAlgoConfig>) => {
    setFocusBreakoutFilter('algo_picks');
    const base =
      activeAlgoConfig.presetId === 'custom' ? activeAlgoConfig : effectiveAppliedAlgo;
    onPositionalAlgoConfigChange?.({
      ...base,
      ...patch,
      presetId: 'custom',
      weights: {
        ...base.weights,
        ...(patch.weights ?? {}),
      },
    });
  };

  const patchCustomWeight = (
    key: keyof CustomPositionalAlgoConfig['weights'],
    val: number
  ) => {
    setFocusBreakoutFilter('algo_picks');
    const base =
      activeAlgoConfig.presetId === 'custom' ? activeAlgoConfig : effectiveAppliedAlgo;
    onPositionalAlgoConfigChange?.({
      ...base,
      presetId: 'custom',
      weights: {
        ...base.weights,
        [key]: Math.max(0, Math.min(100, Math.round(val))),
      },
    });
  };

  const profitLockList = data?.profitLockAdvisories ?? [];
  const marketGate = data?.marketGate;
  const sortByConfDesc = (list: TradeDeskRecommendation[]) =>
    [...list].sort(
      (a, b) =>
        (b.confidencePct ?? 0) - (a.confidencePct ?? 0) ||
        b.confluenceScore - a.confluenceScore
    );
  const highConviction90Plus = useMemo(
    () => sortByConfDesc(data?.highConviction90Plus ?? []),
    [data?.highConviction90Plus]
  );
  const activeScannerList = useMemo(
    () => sortByConfDesc(data?.strategyScanners?.[activeScannerId] ?? []),
    [data?.strategyScanners, activeScannerId]
  );
  const focusedBreakouts =
    data?.focusedPositionBreakouts ??
    data?.strategyScanners?.concentrated_positional ??
    [];
  const fresh2To3Breakouts = data?.fresh2To3Breakouts ?? [];
  const precisionTop5Breakouts =
    data?.precisionTop5Breakouts ?? fresh2To3Breakouts.slice(0, 5);
  const supportLineTop5Breakouts = data?.supportLineTop5Breakouts ?? [];
  const bottomBaseTop5Breakouts = data?.bottomBaseTop5Breakouts ?? [];
  const profit10PlusTop5Breakouts = data?.profit10PlusTop5Breakouts ?? [];
  const vcpSqueezeTop5Breakouts = data?.vcpSqueezeTop5Breakouts ?? [];
  const smartMoneyBaseTop5Breakouts = data?.smartMoneyBaseTop5Breakouts ?? [];
  const connorsRsi2Top5 = data?.connorsRsi2Top5 ?? [];
  const avwapPullbackTop5 = data?.avwapPullbackTop5 ?? [];
  const bbSqueezeTop5 = data?.bbSqueezeTop5 ?? [];
  const wyckoffSpringTop5 = data?.wyckoffSpringTop5 ?? [];
  const downtrendVolReversalTop5 = data?.downtrendVolReversalTop5 ?? [];
  const steadyStaircaseTop5 = data?.steadyStaircaseTop5 ?? [];
  const supportShelfIgnitionTop5 = data?.supportShelfIgnitionTop5 ?? [];
  const avwapSwingReclaimTop5 = data?.avwapSwingReclaimTop5 ?? [];
  const breakoutQuietRetestTop5 = data?.breakoutQuietRetestTop5 ?? [];
  const stage2Tier2BreakoutTop5 = data?.stage2Tier2BreakoutTop5 ?? [];
  const highWinAlgosReport = data?.highWinAlgosReport ?? [];
  const recentRetestWatch = data?.recentRetestWatch ?? [];
  const tripleLockTop5Breakouts = data?.tripleLockTop5Breakouts ?? [];
  const winRateBoostSummary = data?.winRateBoostSummary;
  const accumExplosiveBreakouts = data?.accumToExplosiveBreakouts ?? [];
  const downtrendReversalBreakouts = data?.downtrendReversalBreakouts ?? [];
  const positionalTrendPicks = data?.positionalTrendPicks ?? focusedBreakouts;
  const isPatternFocusTab =
    focusBreakoutFilter === 'accum_explosive' || focusBreakoutFilter === 'downtrend_reversal';

  const displayedFocusedBreakouts = useMemo(() => {
    let raw: TradeDeskRecommendation[];
    if (focusBreakoutFilter === 'profit_10plus') raw = profit10PlusTop5Breakouts;
    else if (focusBreakoutFilter === 'vcp_squeeze') raw = vcpSqueezeTop5Breakouts;
    else if (focusBreakoutFilter === 'smart_money_base') raw = smartMoneyBaseTop5Breakouts;
    else if (focusBreakoutFilter === 'connors_rsi2') raw = connorsRsi2Top5;
    else if (focusBreakoutFilter === 'avwap_pullback') raw = avwapPullbackTop5;
    else if (focusBreakoutFilter === 'bb_squeeze_bounce') raw = bbSqueezeTop5;
    else if (focusBreakoutFilter === 'wyckoff_spring') raw = wyckoffSpringTop5;
    else if (focusBreakoutFilter === 'downtrend_vol_reversal') raw = downtrendVolReversalTop5;
    else if (focusBreakoutFilter === 'steady_staircase_vol') raw = steadyStaircaseTop5;
    else if (focusBreakoutFilter === 'support_shelf_ignition') raw = supportShelfIgnitionTop5;
    else if (focusBreakoutFilter === 'avwap_swing_reclaim') raw = avwapSwingReclaimTop5;
    else if (focusBreakoutFilter === 'breakout_quiet_retest') raw = breakoutQuietRetestTop5;
    else if (focusBreakoutFilter === 'stage2_tier2_breakout') raw = stage2Tier2BreakoutTop5;
    else if (focusBreakoutFilter === 'triple_lock') raw = tripleLockTop5Breakouts;
    else if (focusBreakoutFilter === 'accum_explosive') {
      raw = preSurgeOnly
        ? accumExplosiveBreakouts.filter((c) => c.bullishPatterns?.accumExplosive?.isPreSurge)
        : accumExplosiveBreakouts;
    } else if (focusBreakoutFilter === 'downtrend_reversal') {
      raw = preSurgeOnly
        ? downtrendReversalBreakouts.filter(
            (c) => c.bullishPatterns?.downtrendReversal?.isPreSurge
          )
        : downtrendReversalBreakouts;
    } else if (focusBreakoutFilter === 'sniper_5') raw = precisionTop5Breakouts;
    else if (focusBreakoutFilter === 'bottom_base') raw = bottomBaseTop5Breakouts;
    else if (focusBreakoutFilter === 'support_line') raw = supportLineTop5Breakouts;
    else if (focusBreakoutFilter === 'algo_picks') raw = positionalTrendPicks;
    else raw = focusedBreakouts;

    if (min10PctOnly) {
      raw = raw.filter(
        (c) => (c.profitEdge?.netT1Pct ?? 0) >= 10 || (c.profitEdge?.netT2Pct ?? 0) >= 18
      );
    }
    const sorted = [...raw].sort((a, b) => {
      if (focusSortBy === 'edge') {
        return (
          (b.freshBreakoutEdge?.winProbabilityScore ?? 0) -
            (a.freshBreakoutEdge?.winProbabilityScore ?? 0) ||
          (b.confidencePct ?? 0) - (a.confidencePct ?? 0)
        );
      }
      if (focusSortBy === 'score') {
        return (
          b.confluenceScore - a.confluenceScore ||
          (b.confidencePct ?? 0) - (a.confidencePct ?? 0)
        );
      }
      return (
        (b.confidencePct ?? 0) - (a.confidencePct ?? 0) ||
        b.confluenceScore - a.confluenceScore
      );
    });
    return sorted.slice(0, isPatternFocusTab ? 8 : 5);
  }, [
    focusBreakoutFilter,
    focusSortBy,
    profit10PlusTop5Breakouts,
    vcpSqueezeTop5Breakouts,
    smartMoneyBaseTop5Breakouts,
    connorsRsi2Top5,
    avwapPullbackTop5,
    bbSqueezeTop5,
    wyckoffSpringTop5,
    downtrendVolReversalTop5,
    steadyStaircaseTop5,
    supportShelfIgnitionTop5,
    avwapSwingReclaimTop5,
    breakoutQuietRetestTop5,
    stage2Tier2BreakoutTop5,
    tripleLockTop5Breakouts,
    preSurgeOnly,
    min10PctOnly,
    isPatternFocusTab,
    accumExplosiveBreakouts,
    downtrendReversalBreakouts,
    precisionTop5Breakouts,
    bottomBaseTop5Breakouts,
    supportLineTop5Breakouts,
    positionalTrendPicks,
    focusedBreakouts,
  ]);

  // Rank winner algorithms dynamically from real NEPSE backtest stats (using Ratchet if available)
  const rankedHighWinAlgos = useMemo(() => {
    const score = (stat: (typeof highWinAlgosReport)[number]): number => {
      const wr = stat.ratchetStats?.winRatePct ?? stat.winRatePct ?? 0;
      const pfRaw = stat.ratchetStats?.profitFactor ?? stat.profitFactor;
      const pf = pfRaw !== null && pfRaw !== undefined ? Math.min(pfRaw, 3) : 0;
      const avg = stat.ratchetStats?.avgNetReturnPct ?? stat.avgNetReturnPct ?? 0;
      if (!stat.trades || stat.trades < 3) return -999;
      return wr * 0.65 + pf * 18 + avg * 4;
    };
    return [...highWinAlgosReport].sort((a, b) => score(b) - score(a) || b.trades - a.trades);
  }, [highWinAlgosReport]);

  // One-screen Action Sheet: deduplicated top 3 highest-Conf setups across all winner algos + Triple-Lock
  const actionSheetTopPicks = useMemo(() => {
    const bySymbol = new Map<string, TradeDeskRecommendation>();
    const pools = [
      tripleLockTop5Breakouts,
      stage2Tier2BreakoutTop5,
      supportShelfIgnitionTop5,
      avwapSwingReclaimTop5,
      breakoutQuietRetestTop5,
      connorsRsi2Top5,
      avwapPullbackTop5,
      steadyStaircaseTop5,
      downtrendVolReversalTop5,
      bbSqueezeTop5,
      wyckoffSpringTop5,
    ];
    for (const pool of pools) {
      for (const rec of pool) {
        const existing = bySymbol.get(rec.symbol);
        if (
          !existing ||
          (rec.confidencePct ?? 0) > (existing.confidencePct ?? 0) ||
          ((rec.confidencePct ?? 0) === (existing.confidencePct ?? 0) &&
            (rec.freshBreakoutEdge?.winProbabilityScore ?? 0) >
              (existing.freshBreakoutEdge?.winProbabilityScore ?? 0))
        ) {
          bySymbol.set(rec.symbol, rec);
        }
      }
    }
    return [...bySymbol.values()]
      .sort(
        (a, b) =>
          (b.confidencePct ?? 0) - (a.confidencePct ?? 0) ||
          (b.freshBreakoutEdge?.winProbabilityScore ?? 0) -
            (a.freshBreakoutEdge?.winProbabilityScore ?? 0)
      )
      .slice(0, 3);
  }, [
    tripleLockTop5Breakouts,
    connorsRsi2Top5,
    avwapPullbackTop5,
    steadyStaircaseTop5,
    supportShelfIgnitionTop5,
    avwapSwingReclaimTop5,
    breakoutQuietRetestTop5,
    stage2Tier2BreakoutTop5,
    downtrendVolReversalTop5,
    bbSqueezeTop5,
    wyckoffSpringTop5,
  ]);

  const rankedPrimaryScannerTabs = useMemo(() => {
    const items: Array<{
      id: HighWinFocusTabId;
      label: string;
      countText: string;
      activeClass: string;
      rankScore: number;
      trades: number;
      wrPct: number | null;
    }> = [];

    const tlWr = winRateBoostSummary?.tripleLockWinRatePct ?? null;
    const tlPf = winRateBoostSummary?.tripleLockProfitFactor ?? null;
    const tlTrades = winRateBoostSummary?.tripleLockTrades ?? 0;
    const tlScore =
      tlTrades >= 3 && tlWr !== null
        ? tlWr * 0.65 + (tlPf !== null ? Math.min(tlPf, 3) * 18 : 0)
        : 55; // default anchor when sample is collecting
    items.push({
      id: 'triple_lock',
      label: 'Triple-Lock WinMax',
      countText: `${winRateBoostSummary?.tripleLockQualifiedCount ?? 0} ready / ${tripleLockTop5Breakouts.length}`,
      activeClass: 'text-emerald-700 dark:text-emerald-400',
      rankScore: tlScore,
      trades: tlTrades,
      wrPct: tlWr,
    });

    const algoMeta: Record<
      string,
      { id: HighWinFocusTabId; label: string; count: number; activeClass: string }
    > = {
      avwap_pullback: {
        id: 'avwap_pullback',
        label: 'EMA20 Pullback',
        count: avwapPullbackTop5.length,
        activeClass: 'text-blue-700 dark:text-blue-400',
      },
      connors_rsi2: {
        id: 'connors_rsi2',
        label: 'Connors RSI-2',
        count: connorsRsi2Top5.length,
        activeClass: 'text-amber-700 dark:text-amber-400',
      },
      bb_squeeze_bounce: {
        id: 'bb_squeeze_bounce',
        label: 'BB Squeeze',
        count: bbSqueezeTop5.length,
        activeClass: 'text-violet-700 dark:text-violet-400',
      },
      wyckoff_spring: {
        id: 'wyckoff_spring',
        label: 'Wyckoff Spring',
        count: wyckoffSpringTop5.length,
        activeClass: 'text-cyan-700 dark:text-cyan-400',
      },
      downtrend_vol_reversal: {
        id: 'downtrend_vol_reversal',
        label: 'Reversal + Vol',
        count: downtrendVolReversalTop5.length,
        activeClass: 'text-rose-700 dark:text-rose-400',
      },
      steady_staircase_vol: {
        id: 'steady_staircase_vol',
        label: 'Steady Climb',
        count: steadyStaircaseTop5.length,
        activeClass: 'text-teal-700 dark:text-teal-400',
      },
      support_shelf_ignition: {
        id: 'support_shelf_ignition',
        label: 'Support Shelf',
        count: supportShelfIgnitionTop5.length,
        activeClass: 'text-emerald-700 dark:text-emerald-400',
      },
      avwap_swing_reclaim: {
        id: 'avwap_swing_reclaim',
        label: 'AVWAP Reclaim',
        count: avwapSwingReclaimTop5.length,
        activeClass: 'text-indigo-700 dark:text-indigo-400',
      },
      breakout_quiet_retest: {
        id: 'breakout_quiet_retest',
        label: 'Quiet Retest',
        count: breakoutQuietRetestTop5.length,
        activeClass: 'text-sky-700 dark:text-sky-400',
      },
      stage2_tier2_breakout: {
        id: 'stage2_tier2_breakout',
        label: 'Stage-2 Base',
        count: stage2Tier2BreakoutTop5.length,
        activeClass: 'text-blue-700 dark:text-blue-400',
      },
    };

    for (const stat of rankedHighWinAlgos) {
      const m = algoMeta[stat.algoId];
      if (!m) continue;
      const sc =
        stat.trades >= 3
          ? (stat.winRatePct ?? 0) * 0.65 +
            (stat.profitFactor !== null ? Math.min(stat.profitFactor, 3) * 18 : 0) +
            (stat.avgNetReturnPct ?? 0) * 4
          : -999;
      items.push({
        id: m.id,
        label: m.label,
        countText: `${m.count}`,
        activeClass: m.activeClass,
        rankScore: sc,
        trades: stat.trades,
        wrPct: stat.winRatePct,
      });
    }

    items.sort((a, b) => b.rankScore - a.rankScore || b.trades - a.trades);
    return items.slice(0, 3);
  }, [
    winRateBoostSummary,
    tripleLockTop5Breakouts.length,
    rankedHighWinAlgos,
    avwapPullbackTop5.length,
    connorsRsi2Top5.length,
    bbSqueezeTop5.length,
    wyckoffSpringTop5.length,
    downtrendVolReversalTop5.length,
    steadyStaircaseTop5.length,
    supportShelfIgnitionTop5.length,
    avwapSwingReclaimTop5.length,
    breakoutQuietRetestTop5.length,
    stage2Tier2BreakoutTop5.length,
  ]);

  const computeCardVerdict = (
    rec: TradeDeskRecommendation,
    defensive: boolean
  ): {
    label: 'BUY NOW' | 'WAIT' | 'SKIP';
    toneClass: string;
    reason: string;
  } => {
    const btVerdict = rec.decisionDashboard?.backtestCheck?.verdict;
    const fundStrong = Boolean(rec.fundamental.fundamentalStrong);
    const rvol = rec.live.rvolN;
    const conf = rec.confidencePct;
    const isWeakBt = btVerdict === 'Weak Historical Edge';

    if (
      !defensive &&
      conf >= 70 &&
      !isWeakBt &&
      (rec.tripleLockEdge?.qualified || (rec.technical.aboveEma20 && rvol >= 1.0))
    ) {
      return {
        label: 'BUY NOW',
        toneClass: 'text-emerald-700 dark:text-emerald-400',
        reason: `Conf ${conf.toFixed(0)}%${rec.tripleLockEdge?.qualified ? ' · Triple-Lock passed' : ''}`,
      };
    }

    if (isWeakBt && !fundStrong && conf < 50) {
      return {
        label: 'SKIP',
        toneClass: 'text-rose-700 dark:text-rose-400',
        reason: `Weak backtest · Low conf (${conf.toFixed(0)}%) · Weak fundamental`,
      };
    }

    const waitReasons: string[] = [];
    if (defensive) waitReasons.push('Defensive market');
    if (conf < 70) waitReasons.push(`Low conf ${conf.toFixed(0)}%`);
    if (rvol < 1.0) waitReasons.push(`Low vol ${rvol.toFixed(2)}x`);
    if (isWeakBt) waitReasons.push('Weak backtest');
    if (!rec.tripleLockEdge?.qualified && focusBreakoutFilter === 'triple_lock') {
      waitReasons.push('Setup not ready');
    }
    return {
      label: 'WAIT',
      toneClass: 'text-amber-700 dark:text-amber-400',
      reason: waitReasons.slice(0, 2).join(' · ') || 'Wait for confirmation',
    };
  };

  const focusVerdictSummary = useMemo(() => {
    const defensive = marketGate?.gateStatus === 'DEFENSIVE_HALT';
    let buy = 0;
    let wait = 0;
    let skip = 0;
    for (const rec of displayedFocusedBreakouts) {
      const v = computeCardVerdict(rec, defensive).label;
      if (v === 'BUY NOW') buy++;
      else if (v === 'SKIP') skip++;
      else wait++;
    }
    return { buy, wait, skip };
  }, [displayedFocusedBreakouts, marketGate?.gateStatus, focusBreakoutFilter]);

  const urgentPortfolioEvals = (data?.portfolioEvaluations ?? []).filter(
    (ev) => ev.action === 'EXIT' || ev.action === 'PARTIAL SELL' || ev.action === 'BUY MORE'
  );

  const showScanners = actionView === 'all' || actionView === 'strategy_scanners';
  const showRadar = actionView === 'all' || actionView === 'trend_radar';
  const showConcentrated = actionView === 'all' || actionView === 'concentrated';
  const showBuy = actionView === 'all' || actionView === 'trend_radar' || actionView === 'buy';
  const showSell = actionView === 'all' || actionView === 'trend_radar' || actionView === 'sell';

  const horizonLabel = lookbackDays === 7 ? '1W (7D)' : `${lookbackDays}D`;

  return (
    <div className="space-y-5">
      {/* CLEAN WORKSPACE SWITCHER BAR */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setDeskFocusMode('focus')}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                deskFocusMode === 'focus'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Clean Desk · Max 5 Picks
            </button>
            <button
              type="button"
              onClick={() => setDeskFocusMode('auto_lab')}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                deskFocusMode === 'auto_lab'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Auto-Lab &amp; Win-Rate Coach
              {autoLabSummary && autoLabSummary.totalOpenTrades > 0
                ? ` (${autoLabSummary.totalOpenTrades})`
                : ''}
            </button>
            <button
              type="button"
              onClick={() => setDeskFocusMode('full')}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                deskFocusMode === 'full'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Full Terminal
            </button>
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
            Consolidation &amp; Support-Line Breakouts · Leading Sector · Broker 2–3% Zone ({horizonLabel})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
            {[10, 20, 30, 45, 60].map((d) => (
              <button
                key={`fwin-${d}`}
                type="button"
                onClick={() => handleSelectHorizon(d)}
                className={`px-2 py-1 rounded text-[11px] font-mono font-medium transition-colors ${
                  lookbackDays === d
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-bold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {d}D
              </button>
            ))}
            <form onSubmit={handleCustomDaysApply} className="inline-flex items-center pl-1.5 pr-0.5 border-l border-slate-200 dark:border-slate-800 gap-1">
              <span className="text-[10px] font-mono text-slate-400">N=</span>
              <input
                type="number"
                min={5}
                max={90}
                value={customDaysInput}
                onChange={(e) => setCustomDaysInput(e.target.value)}
                onBlur={commitCustomDaysInput}
                aria-label="Consolidation N days"
                title="Custom N-day consolidation window (5–90 sessions). Press Enter or click Set."
                className="w-11 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-[11px] font-mono text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 tabular-nums"
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold whitespace-nowrap"
              >
                Set
              </button>
            </form>
          </div>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="whitespace-nowrap">Budget</span>
            <input
              type="number"
              min={10000}
              step={10000}
              value={deployBudget}
              onChange={(e) => onDeployBudgetChange(Math.max(10000, Number(e.target.value) || 10000))}
              className="w-24 bg-transparent font-mono font-semibold text-right text-slate-900 dark:text-slate-100 focus:outline-none tabular-nums"
            />
          </label>

          <button
            type="button"
            onClick={() => onRefresh(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Scanning…' : 'Sync Live'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {deskFocusMode === 'auto_lab' && (
        <StrategyAutoLabPanel
          onSelectPlanTab={handleJumpToPlanTab}
          onReportLoaded={setAutoLabSummary}
        />
      )}

      {/* ===================================================================== */}
      {/* NON-DISTRACTED CLEAN FOCUS DESK (DEFAULT — MAX 5 HIGH-WIN PICKS)      */}
      {/* ===================================================================== */}
      {deskFocusMode === 'focus' && (
        <div className="space-y-4">
          {/* SINGLE CALM STATUS & DISCIPLINE BAR (replaces 5 stacked boxes) */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
              {marketGate ? (
                <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap">
                  <span
                    className={`font-semibold ${
                      marketGate.gateStatus === 'RISK_ON_OPEN'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : marketGate.gateStatus === 'DEFENSIVE_HALT'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {marketGate.gateStatus === 'RISK_ON_OPEN'
                      ? 'Market Open'
                      : marketGate.gateStatus === 'DEFENSIVE_HALT'
                        ? 'Defensive · Wait'
                        : 'Selective'}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-600 dark:text-slate-300">
                    {marketGate.advancers}↑/{marketGate.decliners}↓ · Rs {marketGate.dailyMarketTurnoverCr.toFixed(1)} Cr
                  </span>
                </div>
              ) : (
                <span className="text-slate-500">
                  {loading ? 'Scanning market…' : 'Sync market data to begin'}
                </span>
              )}

              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>

              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className={`font-semibold ${
                    (winRateBoostSummary?.tripleLockQualifiedCount ?? 0) > 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {(winRateBoostSummary?.tripleLockQualifiedCount ?? 0) > 0
                    ? `${winRateBoostSummary?.tripleLockQualifiedCount} Triple-Lock Ready`
                    : '0 Qualified (Hold Cash)'}
                </span>
              </div>

              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>

              <div className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
                1% Max Risk · 50% @ +4.5% → SL +2%
              </div>

              {syncAlertInfo && (syncAlertInfo.status === 'error' || syncAlertInfo.status === 'failed') ? (
                <span className="text-rose-600 dark:text-rose-400 font-semibold whitespace-nowrap inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Sync {syncAlertInfo.status}
                </span>
              ) : syncAlertInfo?.tradingDate ? (
                <span className="text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums whitespace-nowrap">
                  Synced {syncAlertInfo.tradingDate}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowBenchmarksAndCoach((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap transition-colors"
              >
                <span>{showBenchmarksAndCoach ? 'Hide Coach & Stats' : 'Coach & Backtests'}</span>
                {showBenchmarksAndCoach ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setDeskFocusMode('auto_lab')}
                className="px-3 py-1.5 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 font-medium whitespace-nowrap transition-colors"
              >
                Auto-Lab
              </button>
            </div>
          </div>

          {/* COLLAPSIBLE COACH, PROOF & BACKTEST BENCHMARKS (kept intact, hidden by default so eyes rest) */}
          {showBenchmarksAndCoach && (
            <div className="space-y-4">
              {marketGate?.leadingSectors && marketGate.leadingSectors.length > 0 && (
                <div className="px-1 text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400 mr-1.5">Leading Sectors:</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {marketGate.leadingSectors
                      .slice(0, 3)
                      .map((s) => `${s.sector} (${fmtPct(s.avgChangePct, 1)})`)
                      .join(' · ')}
                  </span>
                </div>
              )}

              <CoachPicksPanel
                onSelectPlanTab={handleJumpToPlanTab}
                onOpenAutoLab={() => setDeskFocusMode('auto_lab')}
                onInspectSymbol={onInspectSymbol}
                refreshSignal={autoLabSummary?.lastRunSummary?.runAt ?? data?.generatedAt}
              />

              <div className="rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-[260px] flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {autoLabSummary
                        ? autoLabSummary.recommendation.headline
                        : 'Win-Rate Tip: Prefer "Triple-Lock WinMax" First in Choppy Markets'}
                    </span>
                    {autoLabSummary?.recommendation.winRatePct !== null &&
                      autoLabSummary?.recommendation.winRatePct !== undefined && (
                        <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          ({autoLabSummary.recommendation.winRatePct.toFixed(1)}% WR · {autoLabSummary.recommendation.sampleSize} closed)
                        </span>
                      )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    {autoLabSummary
                      ? autoLabSummary.recommendation.rationale
                      : 'Use Triple-Lock (+50% T1 @ +4.5% & +2% BE ratchet) for highest accuracy; use 10%+ Profit or VCP Squeeze when NEPSE Gate is OPEN for bigger swings.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleJumpToPlanTab(autoLabSummary?.recommendation.planId ?? 'triple_lock')
                  }
                  className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
                >
                  Use Recommended
                </button>
              </div>

          {/* WIN-RATE MAXIMIZER ENGINE EMPIRICAL PROOF STRIP */}
          {winRateBoostSummary && winRateBoostSummary.tripleLockTrades > 0 && (
            <div className="border border-emerald-200 dark:border-emerald-900/70 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-[260px]">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Win-Rate Maximizer · Triple-Lock + 50% T1 Breakeven Ratchet
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    ({winRateBoostSummary.sessionsAnalyzed} causal NEPSE sessions · {winRateBoostSummary.tripleLockTrades} trades)
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {winRateBoostSummary.ruleSummary}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Single-Exit WR
                  </div>
                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                    {winRateBoostSummary.baselineWinRatePct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Triple-Lock WR
                  </div>
                  <div className="font-bold text-emerald-700 dark:text-emerald-400">
                    {winRateBoostSummary.tripleLockWinRatePct.toFixed(1)}%{' '}
                    <span className="text-[11px]">
                      ({winRateBoostSummary.winRateLiftPp >= 0 ? '+' : ''}
                      {winRateBoostSummary.winRateLiftPp.toFixed(1)} pp)
                    </span>
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Beat-NEPSE (IS / OOS)
                  </div>
                  <div className="font-semibold text-blue-700 dark:text-blue-400">
                    {winRateBoostSummary.tripleLockBeatNepsePct.toFixed(1)}% /{' '}
                    {winRateBoostSummary.tripleLockOosBeatNepsePct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Profit Factor
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {winRateBoostSummary.tripleLockProfitFactor !== null
                      ? winRateBoostSummary.tripleLockProfitFactor.toFixed(2)
                      : '—'}
                  </div>
                </div>
                {focusBreakoutFilter !== 'triple_lock' && (
                  <button
                    type="button"
                    onClick={() => setFocusBreakoutFilter('triple_lock')}
                    className="font-sans px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium whitespace-nowrap"
                  >
                    View {tripleLockTop5Breakouts.length} Triple-Lock Picks
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1-SCREEN ACTION SHEET: "Aaja K Garne?" + Recent Breakout Retest Watch */}
          {(actionSheetTopPicks.length > 0 || recentRetestWatch.length > 0) && (() => {
            const gateStatus = marketGate?.gateStatus ?? 'SELECTIVE_CAUTION';
            const isDef = gateStatus === 'DEFENSIVE_HALT';
            const cashTarget = isDef
              ? '70%+ Cash'
              : gateStatus === 'RISK_ON_OPEN'
                ? '10–20% Cash'
                : '35–50% Cash';
            const bestAlgo = rankedHighWinAlgos[0] ?? null;
            const actionEvaluated = actionSheetTopPicks.map((rec) => ({
              rec,
              verdict: computeCardVerdict(rec, isDef),
            }));
            const readyBuys = actionEvaluated.filter((x) => x.verdict.label === 'BUY NOW').length;
            return (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
                {/* Summary Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Today&apos;s Action Sheet (Aaja K Garne?)
                      </h4>
                      {data && (() => {
                        const isLiveFlag =
                          (data.activeSessionMode ??
                            (data.dataMode === 'HISTORICAL_EOD' ? 'EOD' : 'LIVE')) === 'LIVE';
                        return (
                          <>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold border ${
                                isLiveFlag
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                              title={data.sessionModeReason ?? ''}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isLiveFlag ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                                }`}
                              />
                              {isLiveFlag
                                ? `LIVE · LTP (${data.tradingDate})`
                                : `EOD · Close (${data.tradingDate})`}
                            </span>
                            {data.volumeProjectionFactor && data.volumeProjectionFactor > 1.05 && (
                              <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400">
                                ~{data.sessionElapsedPct ?? '—'}% day · Vol ×{data.volumeProjectionFactor.toFixed(1)} proj
                              </span>
                            )}
                          </>
                        );
                      })()}
                      <span
                        className={`text-[11px] font-mono font-semibold ${
                          isDef
                            ? 'text-rose-600 dark:text-rose-400'
                            : gateStatus === 'RISK_ON_OPEN'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {gateStatus.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        · Target Reserve <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{cashTarget}</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {readyBuys === 0
                        ? '0 BUY NOW setups meet full confidence & volume gates — hold cash and monitor top retests below.'
                        : `${readyBuys} high-conviction setup${readyBuys > 1 ? 's' : ''} ready — use 50% T1 (+4.5%) + BE stop ratchet.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {bestAlgo && (
                      <div className="text-right text-[11px] font-mono tabular-nums">
                        <div className="font-sans text-[10px] text-slate-400">Best Backtest Edge</div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {bestAlgo.name}
                        </div>
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          {bestAlgo.ratchetStats?.winRatePct ?? bestAlgo.winRatePct ?? '—'}% WR (Ratchet)
                          {bestAlgo.tightStopRsStats?.profitFactor !== null &&
                          bestAlgo.tightStopRsStats?.profitFactor !== undefined
                            ? ` · PF ${bestAlgo.tightStopRsStats.profitFactor.toFixed(2)} (-3.2%+RS)`
                            : ''}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Top 3 Highest-Conf Setups Across All Winner Scanners */}
                {actionEvaluated.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {actionEvaluated.map(({ rec, verdict }) => {
                      const fundStrong = Boolean(rec.fundamental.fundamentalStrong);
                      const t1Ratchet = rec.tripleLockEdge?.scaleOutT1Price ?? Math.round(rec.plan.idealEntry * 1.045);
                      return (
                        <div
                          key={`action-${rec.symbol}`}
                          className="rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 flex flex-col justify-between gap-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <WatchlistStarButton symbol={rec.symbol} size="xs" />
                                <button
                                  type="button"
                                  onClick={() => onInspectSymbol(rec.symbol)}
                                  className="text-xs font-bold text-blue-700 dark:text-blue-400 hover:underline"
                                >
                                  {rec.symbol}
                                </button>
                                <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                  Rs {rec.live.ltp.toFixed(1)}
                                </span>
                                <span className={`font-sans text-[10px] font-bold ${verdict.toneClass}`}>
                                  · {verdict.label}
                                </span>
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                Conf <strong className="text-slate-800 dark:text-slate-200">{rec.confidencePct.toFixed(0)}%</strong>
                                {' · '}Edge {rec.freshBreakoutEdge?.winProbabilityScore.toFixed(0) ?? '—'}
                                {' · '}RVOL {rec.live.rvolN.toFixed(2)}x
                                {' · '}Fund{' '}
                                <span className={fundStrong ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-rose-600 dark:text-rose-400'}>
                                  {fundStrong ? 'YES' : 'NO'}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300 border-t border-slate-200/60 dark:border-slate-800/80 pt-1">
                            E {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)}
                            {' · '}SL <span className="text-rose-600 dark:text-rose-400">{rec.plan.stopLoss.toFixed(0)}</span>
                            {' · '}T1 <span className="text-emerald-600 dark:text-emerald-400">{t1Ratchet.toFixed(0)}</span>
                            {' · '}{rec.plan.suggestedShares.toLocaleString()} kitta
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Recent Breakout Retest Watch (1–5D Ago) — catches tight holds like CKHL */}
                {recentRetestWatch.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Recent Breakout Retest Watch (Triggered 1–5D Ago · Holding Tight)
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Catches pause / retest holds after volume breakout (click symbol for chart)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                      {recentRetestWatch.slice(0, 4).map((w) => (
                        <div
                          key={`retest-${w.symbol}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => onInspectSymbol(w.symbol)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onInspectSymbol(w.symbol);
                            }
                          }}
                          className="cursor-pointer text-left rounded border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-500 px-2.5 py-1.5 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-0.5 font-sans font-bold text-slate-900 dark:text-slate-100">
                              <WatchlistStarButton symbol={w.symbol} size="xs" />
                              {w.symbol}
                            </span>
                            <span className="font-sans text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                              {w.holdStatus}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {w.sessionsAgo}D ago ({w.triggerDate.slice(5)}) · +{w.triggerChangePct.toFixed(1)}% · {w.triggerRvol.toFixed(1)}x
                          </div>
                          <div className="text-[10px] text-slate-700 dark:text-slate-300">
                            Rs {w.currentClose.toFixed(1)} · {w.distFromHighPct.toFixed(1)}% vs hi
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* WORLD-PROVEN HIGH-WIN-RATE ALGOS (REAL NEPSE WALK-FORWARD BACKTEST) */}
          {highWinAlgosReport.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-semibold tracking-wide text-slate-600 dark:text-slate-400">
                  Winner Algorithms Ranked (Real NEPSE Backtest · {rankedHighWinAlgos[0]?.sessionsAnalyzed ?? 0} sessions, net of 0.85% fees)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  1st &amp; 2nd winners appear first — click any card to view setups
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {rankedHighWinAlgos.map((stat, algoIdx) => {
                  const liveCount =
                    stat.algoId === 'connors_rsi2'
                      ? connorsRsi2Top5.length
                      : stat.algoId === 'avwap_pullback'
                        ? avwapPullbackTop5.length
                        : stat.algoId === 'bb_squeeze_bounce'
                          ? bbSqueezeTop5.length
                          : stat.algoId === 'downtrend_vol_reversal'
                            ? downtrendVolReversalTop5.length
                            : stat.algoId === 'steady_staircase_vol'
                              ? steadyStaircaseTop5.length
                              : stat.algoId === 'support_shelf_ignition'
                                ? supportShelfIgnitionTop5.length
                                : stat.algoId === 'avwap_swing_reclaim'
                                  ? avwapSwingReclaimTop5.length
                                  : stat.algoId === 'breakout_quiet_retest'
                                    ? breakoutQuietRetestTop5.length
                                    : stat.algoId === 'stage2_tier2_breakout'
                                      ? stage2Tier2BreakoutTop5.length
                                      : wyckoffSpringTop5.length;
                  const active = focusBreakoutFilter === stat.algoId;
                  const rankLabel =
                    algoIdx === 0
                      ? '1st Winner'
                      : algoIdx === 1
                        ? '2nd Winner'
                        : `#${algoIdx + 1}`;
                  const rankColor =
                    algoIdx === 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : algoIdx === 1
                        ? 'text-blue-700 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500';
                  const wrColor =
                    stat.winRatePct === null
                      ? 'text-slate-500'
                      : stat.winRatePct >= 55
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : stat.winRatePct >= 45
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400';
                  const netColor =
                    stat.avgNetReturnPct === null
                      ? 'text-slate-500'
                      : stat.avgNetReturnPct > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400';
                  return (
                    <button
                      key={stat.algoId}
                      type="button"
                      onClick={() => setFocusBreakoutFilter(stat.algoId)}
                      className={`text-left rounded-lg border px-3.5 py-2.5 transition-colors ${
                        active
                          ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500/70 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className={`text-[10px] font-semibold tracking-wide ${rankColor}`}>
                            {rankLabel}
                          </div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {stat.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {stat.author} · {stat.edgeType}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap tabular-nums">
                          {liveCount} live
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono tabular-nums text-[11px] border-t border-slate-100 dark:border-slate-800 pt-2">
                        <div>
                          <div className="font-sans text-[9px] uppercase text-slate-400">Win Rate</div>
                          <div className={`font-bold ${wrColor}`}>
                            {stat.winRatePct !== null ? `${stat.winRatePct.toFixed(1)}%` : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[9px] uppercase text-slate-400">Avg Net</div>
                          <div className={`font-semibold ${netColor}`}>
                            {stat.avgNetReturnPct !== null
                              ? `${stat.avgNetReturnPct >= 0 ? '+' : ''}${stat.avgNetReturnPct.toFixed(2)}%`
                              : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="font-sans text-[9px] uppercase text-slate-400">PF · N</div>
                          <div className="font-semibold text-slate-700 dark:text-slate-200">
                            {stat.profitFactor !== null ? stat.profitFactor.toFixed(2) : '—'} · {stat.trades}
                          </div>
                        </div>
                      </div>
                      {stat.ratchetStats && stat.ratchetStats.trades > 0 && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 text-[10px] font-mono tabular-nums space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-sans text-slate-500 dark:text-slate-400">+4.5% Ratchet</span>
                            <span className="text-slate-800 dark:text-slate-200">
                              <strong className={
                                (stat.ratchetStats.winRatePct ?? 0) >= 50
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : (stat.ratchetStats.winRatePct ?? 0) >= 42
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                              }>
                                {stat.ratchetStats.winRatePct?.toFixed(1)}%
                              </strong>
                              {' · '}
                              <span className={(stat.ratchetStats.avgNetReturnPct ?? 0) > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                {(stat.ratchetStats.avgNetReturnPct ?? 0) >= 0 ? '+' : ''}
                                {stat.ratchetStats.avgNetReturnPct?.toFixed(2)}%
                              </span>
                            </span>
                          </div>
                          {stat.regimeRatchetStats && stat.regimeRatchetStats.trades >= 10 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-sans text-slate-500 dark:text-slate-400">Breadth ≥35%</span>
                              <span className="text-slate-700 dark:text-slate-300">
                                <strong className={
                                  (stat.regimeRatchetStats.winRatePct ?? 0) >= 50
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-700 dark:text-slate-200'
                                }>
                                  {stat.regimeRatchetStats.winRatePct?.toFixed(1)}%
                                </strong>
                                {' · '}
                                {(stat.regimeRatchetStats.avgNetReturnPct ?? 0) >= 0 ? '+' : ''}
                                {stat.regimeRatchetStats.avgNetReturnPct?.toFixed(2)}%
                                {' · '}PF {stat.regimeRatchetStats.profitFactor?.toFixed(2)}
                              </span>
                            </div>
                          )}
                          {stat.tightStopRsStats && stat.tightStopRsStats.trades >= 10 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-sans text-slate-500 dark:text-slate-400">Tight -3.2%+RS</span>
                              <span className="text-slate-800 dark:text-slate-200">
                                <strong className={
                                  (stat.tightStopRsStats.profitFactor ?? 0) >= 0.72
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-700 dark:text-slate-200'
                                }>
                                  {stat.tightStopRsStats.winRatePct?.toFixed(1)}%
                                </strong>
                                {' · '}
                                {(stat.tightStopRsStats.avgNetReturnPct ?? 0) >= 0 ? '+' : ''}
                                {stat.tightStopRsStats.avgNetReturnPct?.toFixed(2)}%
                                {' · '}PF {stat.tightStopRsStats.profitFactor?.toFixed(2)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
            </div>
          )}

          {/* PRECISION MAX 5 BREAKOUT PICKS */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {focusBreakoutFilter === 'profit_10plus'
                    ? `10%+ Net Profit Swing Engine (${displayedFocusedBreakouts.length} / 5 Max)`
                    : focusBreakoutFilter === 'vcp_squeeze'
                      ? `VCP Tight-Coil Squeeze Ignition >10% (${displayedFocusedBreakouts.length} / 5 Max)`
                      : focusBreakoutFilter === 'smart_money_base'
                        ? `Smart-Money Broker Base >10% (${displayedFocusedBreakouts.length} / 5 Max)`
                        : focusBreakoutFilter === 'connors_rsi2'
                          ? `Connors RSI-2 Uptrend Dip (${displayedFocusedBreakouts.length} / 5 Max)`
                          : focusBreakoutFilter === 'avwap_pullback'
                            ? `EMA20 / VWAP Trend Pullback (${displayedFocusedBreakouts.length} / 5 Max)`
                            : focusBreakoutFilter === 'bb_squeeze_bounce'
                              ? `Bollinger Squeeze Release (${displayedFocusedBreakouts.length} / 5 Max)`
                              : focusBreakoutFilter === 'wyckoff_spring'
                                ? `Wyckoff Spring / Turtle Soup (${displayedFocusedBreakouts.length} / 5 Max)`
                                : focusBreakoutFilter === 'downtrend_vol_reversal'
                                  ? `Downtrend Reversal + Volume Breakout (${displayedFocusedBreakouts.length} / 5 Max)`
                                  : focusBreakoutFilter === 'steady_staircase_vol'
                                    ? `Steady Climb + Volume · 0.5–3% × 2–5D (${displayedFocusedBreakouts.length} / 5 Max)`
                                    : focusBreakoutFilter === 'support_shelf_ignition'
                                      ? `Support Shelf + Vol Ignition (${displayedFocusedBreakouts.length} / 5 Max)`
                                      : focusBreakoutFilter === 'avwap_swing_reclaim'
                                        ? `60D Peak AVWAP Reclaim (${displayedFocusedBreakouts.length} / 5 Max)`
                                        : focusBreakoutFilter === 'breakout_quiet_retest'
                                          ? `Support-Flip Quiet Retest (${displayedFocusedBreakouts.length} / 5 Max)`
                                          : focusBreakoutFilter === 'stage2_tier2_breakout'
                                            ? `Stage-2 / Tier-2 Base Breakout (${displayedFocusedBreakouts.length} / 5 Max)`
                                            : focusBreakoutFilter === 'support_line'
                                   ? `Support-Line Long Base (${lookbackDays}D) Volume Breakouts (${displayedFocusedBreakouts.length} / 5 Max)`
                                   : focusBreakoutFilter === 'triple_lock'
                                     ? `Win-Rate Triple-Lock + 50% T1 Ratchet (${displayedFocusedBreakouts.length} / 5 Max)`
                                     : focusBreakoutFilter === 'accum_explosive'
                                       ? `Pattern 1 · Accumulation → Explosive Breakout (${displayedFocusedBreakouts.length})`
                                       : focusBreakoutFilter === 'downtrend_reversal'
                                         ? `Pattern 2 · Downtrend → Bullish Reversal (${displayedFocusedBreakouts.length})`
                                         : `High-Win Breakouts (${displayedFocusedBreakouts.length} / 5 Max)`}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {focusBreakoutFilter === 'profit_10plus'
                    ? 'Filters strictly for realistic >= +10% NET profit potential at Target 1 after NEPSE fees & 7.5% CGT, with capped stop risk and Net R:R >= 1.55.'
                    : focusBreakoutFilter === 'vcp_squeeze'
                      ? `Tight ${lookbackDays}D VCP consolidation coils firing early volume expansion with measured upside >= +10% net.`
                      : focusBreakoutFilter === 'smart_money_base'
                        ? `Early movers inside ${lookbackDays}D broker accumulation bases with positive Floor Sheet flow and >= +10% net profit headroom.`
                        : focusBreakoutFilter === 'connors_rsi2'
                          ? 'Larry Connors mean-reversion rule: sharp RSI(2) <= 18 pullback strictly inside a rising SMA50 uptrend (excludes circuit-down crashes).'
                          : focusBreakoutFilter === 'avwap_pullback'
                            ? 'Brian Shannon / Mark Minervini pullback: quiet retest or green reclaim near EMA20 inside EMA20 >= SMA50 uptrend with positive Up/Down volume.'
                            : focusBreakoutFilter === 'bb_squeeze_bounce'
                              ? 'John Bollinger volatility compression: bottom-40% bandwidth squeeze firing a green mid-band release or lower-band bounce.'
                              : focusBreakoutFilter === 'wyckoff_spring'
                                ? 'Wyckoff / Linda Raschke Turtle Soup: brief sweep below prior 20D low immediately reclaimed on strong close location and RVOL.'
                                : focusBreakoutFilter === 'downtrend_vol_reversal'
                                  ? '10%+ prior pullback stabilizes with a higher low, then reclaims 5D high or EMA20 on >=1.35x RVOL with strong close.'
                                  : focusBreakoutFilter === 'steady_staircase_vol'
                                    ? '2–5 consecutive controlled +0.4% to +3.3% green days (+1.5% to +11.5% total) backed by rising volume (avoids 1-day fake spikes).'
                                    : focusBreakoutFilter === 'support_shelf_ignition'
                                      ? '2+ prior swing-low touches (±1.8%), volume dry-up near support, then >=1.55x RVOL launch closing top 38%. Trail 50% below EMA20 / shelf.'
                                      : focusBreakoutFilter === 'avwap_swing_reclaim'
                                        ? 'Reclaims real volume-weighted average price anchored from 20–60D peak on >=1.45x RVOL — trapped sellers cleared.'
                                        : focusBreakoutFilter === 'breakout_quiet_retest'
                                          ? 'Broke 20D resistance on >=1.4x vol (3–12D ago), pulled back quietly (<0.85x vol) into flipped support, then reclaimed green.'
                                          : focusBreakoutFilter === 'stage2_tier2_breakout'
                                            ? 'Base 1–3 tight coil (<=16.5% range) above rising SMA50 on >=1.45x RVOL + RS-Line lead (late Base 4+ blocked). Sell 50% @ +15%, trail 50%.'
                                            : focusBreakoutFilter === 'support_line'
                                  ? `Early movers bouncing off the support line of a ${lookbackDays}D consolidation with volume breakout and >10% measured targets.`
                                  : focusBreakoutFilter === 'triple_lock'
                                    ? 'Institutional Stage-2 leaders (Rs 1 Cr+ avg turnover, RS20 >= +2%, Up/Down Vol >= 1.25x, quiet coil) paired with 50% T1 (+4.5%) partial take-profit and +2.0% breakeven stop ratchet.'
                                    : focusBreakoutFilter === 'accum_explosive'
                                      ? 'Long-term sideways base with rising support lows, green candle accumulation, and early volume expansion before the explosive surge.'
                                      : focusBreakoutFilter === 'downtrend_reversal'
                                        ? 'Prolonged downtrend recovery forming a stable bottom, higher lows, and volume-backed breakout toward neckline confirmation.'
                                        : 'Long consolidation or support-line volume breakout + leading sector + large broker accumulation with LTP 2–3% above accumulation/support.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="text-xs font-mono tabular-nums px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 whitespace-nowrap">
                  <span className="font-sans text-slate-500 dark:text-slate-400 mr-1.5">Today:</span>
                  <span className={focusVerdictSummary.buy > 0 ? 'font-bold text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                    {focusVerdictSummary.buy} Buy
                  </span>
                  <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                  <span className={focusVerdictSummary.wait > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}>
                    {focusVerdictSummary.wait} Wait
                  </span>
                  {focusVerdictSummary.skip > 0 && (
                    <>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                      <span className="font-semibold text-rose-700 dark:text-rose-400">
                        {focusVerdictSummary.skip} Skip
                      </span>
                    </>
                  )}
                  {focusVerdictSummary.buy === 0 && (
                    <span className="ml-1.5 font-sans font-semibold text-amber-700 dark:text-amber-400">
                      (Hold Cash)
                    </span>
                  )}
                  <span className="ml-2 inline-flex items-center gap-0.5 border-l border-slate-300 dark:border-slate-600 pl-2 font-sans text-[10px]">
                    {(
                      [
                        { id: 'confidence', label: 'Conf ↓' },
                        { id: 'edge', label: 'Edge ↓' },
                        { id: 'score', label: 'Score ↓' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFocusSortBy(opt.id)}
                        className={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                          focusSortBy === opt.id
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </span>
                </div>

                <div className="inline-flex flex-wrap p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
                  {/* All Core User Algos Unified Together in One Clean Bar */}
                  {rankedPrimaryScannerTabs.map((tab, tIdx) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFocusBreakoutFilter(tab.id)}
                      className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                        focusBreakoutFilter === tab.id
                          ? `bg-white dark:bg-slate-900 ${tab.activeClass} shadow-xs font-semibold`
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                      title={
                        tab.wrPct !== null
                          ? `Real backtest win rate: ${tab.wrPct.toFixed(1)}% (${tab.trades} trades)`
                          : 'Active scanner'
                      }
                    >
                      {tIdx === 0 ? '#1 ' : tIdx === 1 ? '#2 ' : '#3 '}
                      {tab.label} ({tab.countText})
                    </button>
                  ))}
                  {(
                    [
                      { id: 'bb_squeeze_bounce' as HighWinFocusTabId, label: 'BB Squeeze', count: bbSqueezeTop5.length, cls: 'text-violet-700 dark:text-violet-400' },
                      { id: 'wyckoff_spring' as HighWinFocusTabId, label: 'Wyckoff Spring', count: wyckoffSpringTop5.length, cls: 'text-sky-700 dark:text-sky-400' },
                      { id: 'downtrend_vol_reversal' as HighWinFocusTabId, label: 'Reversal + Vol', count: downtrendVolReversalTop5.length, cls: 'text-emerald-700 dark:text-emerald-400' },
                      { id: 'steady_staircase_vol' as HighWinFocusTabId, label: 'Steady Climb', count: steadyStaircaseTop5.length, cls: 'text-teal-700 dark:text-teal-400' },
                      { id: 'support_shelf_ignition' as HighWinFocusTabId, label: 'Support Shelf', count: supportShelfIgnitionTop5.length, cls: 'text-emerald-700 dark:text-emerald-400' },
                      { id: 'avwap_swing_reclaim' as HighWinFocusTabId, label: 'AVWAP Reclaim', count: avwapSwingReclaimTop5.length, cls: 'text-indigo-700 dark:text-indigo-400' },
                      { id: 'breakout_quiet_retest' as HighWinFocusTabId, label: 'Quiet Retest', count: breakoutQuietRetestTop5.length, cls: 'text-sky-700 dark:text-sky-400' },
                      { id: 'stage2_tier2_breakout' as HighWinFocusTabId, label: 'Stage-2 Base', count: stage2Tier2BreakoutTop5.length, cls: 'text-blue-700 dark:text-blue-400' },
                    ]
                  )
                    .filter((item) => !rankedPrimaryScannerTabs.some((t) => t.id === item.id))
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setFocusBreakoutFilter(item.id)}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === item.id
                            ? `bg-white dark:bg-slate-900 ${item.cls} shadow-xs font-semibold`
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {item.label} ({item.count})
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => setShowMoreFocusScanners((v) => !v)}
                    className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-colors ${
                      showMoreFocusScanners
                        ? 'bg-slate-200/80 dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{showMoreFocusScanners ? 'Hide Legacy' : 'More Scanners'}</span>
                    {showMoreFocusScanners ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  {showMoreFocusScanners && (
                    <>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('profit_10plus')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'profit_10plus'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        10%+ Profit ({profit10PlusTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('vcp_squeeze')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'vcp_squeeze'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        VCP Squeeze ({vcpSqueezeTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('smart_money_base')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'smart_money_base'
                            ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Broker Base ({smartMoneyBaseTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('sniper_5')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'sniper_5'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Max 5 Sniper ({precisionTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('accum_explosive')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'accum_explosive'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Accum → Explosive ({accumExplosiveBreakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('downtrend_reversal')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'downtrend_reversal'
                            ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Downtrend Reversal ({downtrendReversalBreakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('bottom_base')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'bottom_base'
                            ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Bottom Base ({bottomBaseTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('support_line')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'support_line'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Support Line ({supportLineTop5Breakouts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('algo_picks')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'algo_picks'
                            ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Trend Algo ({Math.min(5, positionalTrendPicks.length)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFocusBreakoutFilter('all_tight')}
                        className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          focusBreakoutFilter === 'all_tight'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Tight Base ({Math.min(5, focusedBreakouts.length)})
                      </button>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMin10PctOnly((v) => !v)}
                  title="Filter active tab to setups with >= +10% net T1 or >= +18% net T2 profit"
                  className={`px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                    min10PctOnly
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {min10PctOnly ? '>10% Only ✓' : '>10% Only'}
                </button>

                {isPatternFocusTab && (
                  <button
                    type="button"
                    onClick={() => setPreSurgeOnly((v) => !v)}
                    className={`px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                      preSurgeOnly
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preSurgeOnly ? 'Pre-Surge Only ✓' : 'Pre-Surge Only'}
                  </button>
                )}

                {focusBreakoutFilter === 'algo_picks' && (
                  <button
                    type="button"
                    onClick={() => setShowCustomAlgoStudio((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                      showCustomAlgoStudio || activeAlgoConfig.presetId === 'custom'
                        ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Rules</span>
                  </button>
                )}

                {marketGate?.gateStatus !== 'DEFENSIVE_HALT' && displayedFocusedBreakouts.length > 0 && (
                  <button
                    type="button"
                    disabled={deployingConcentrated}
                    onClick={() => void onDeployConcentratedBasket(displayedFocusedBreakouts)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    <span>{deployingConcentrated ? 'Deploying…' : 'Paper Deploy Top 5'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowScannerHelpGuide((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                    showScannerHelpGuide
                      ? 'border-blue-500/60 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{showScannerHelpGuide ? 'Hide Guide' : 'How It Works'}</span>
                </button>
              </div>
            </div>

            {/* ACTIVE TAB HOW-IT-WORKS HELP STRIP */}
            <div className="px-5 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <span className="font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                  How {HIGH_WIN_TAB_HELP[focusBreakoutFilter].title} Works:
                </span>
                <span>{HIGH_WIN_TAB_HELP[focusBreakoutFilter].howItWorks}</span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="text-blue-700 dark:text-blue-300 font-medium">
                  {HIGH_WIN_TAB_HELP[focusBreakoutFilter].entryRule}
                </span>
              </div>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Window N = {lookbackDays}D
              </span>
            </div>

            {/* EXPANDABLE FULL 7-SCANNER & DECISION CHECKLIST GUIDE */}
            {showScannerHelpGuide && (
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/80 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    High-Win Breakout Scanners Guide &amp; 4-Step Entry Checklist (N = {lookbackDays} Days)
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use the N-day window selector above (10D / 15D / 20D / 30D / custom) to adjust Consolidation &amp; Support averages.
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {(Object.keys(HIGH_WIN_TAB_HELP) as HighWinFocusTabId[]).map((tabId) => {
                    const info = HIGH_WIN_TAB_HELP[tabId];
                    const isCurrent = focusBreakoutFilter === tabId;
                    return (
                      <div
                        key={`help-${tabId}`}
                        className={`rounded-md border p-2.5 space-y-1 ${
                          isCurrent
                            ? 'border-blue-400 dark:border-blue-700 bg-white dark:bg-slate-900'
                            : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 text-[11px]">
                            {info.title}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {info.idealFor}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                          {info.howItWorks}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">1. {lookbackDays}D Consol &amp; Support Avg:</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      Best entries sit 0–4% above {lookbackDays}D Support Avg without chasing extended candles.
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">2. Top-3 Broker Support Avg:</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      Tracks weighted avg buy price of top 3 accumulating brokers near support—acts as smart-money floor.
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">3. Fundamental Strong (Yes/No):</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      Yes = verified filing, score &ge; 60 or BUY verdict, no lock-in overhang or regulatory alert.
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">4. 52W Low / 1Y High Position:</span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">
                      0–45% shows early bottom recovery room; &gt;75% requires strong RVOL breakout confirmation.
                    </span>
                  </div>
                </div>
              </div>
            )}

            {focusBreakoutFilter === 'algo_picks' && (
              <div className="px-5 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="inline-flex flex-wrap items-center gap-1">
                  {POSITIONAL_PRESET_TABS.map((preset) => {
                    const active = activeAlgoConfig.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.hint}
                        onClick={() => selectPositionalPreset(preset.id)}
                        className={`px-2 py-0.5 rounded font-medium whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {data?.positionalAlgoSummary && (
                  <span className="font-mono tabular-nums text-slate-500">
                    Stop {data.positionalAlgoSummary.appliedConfig.stopStyle.replace('_', ' ')} · Target{' '}
                    {data.positionalAlgoSummary.appliedConfig.targetRrMultiplier.toFixed(1)}R
                  </span>
                )}
              </div>
            )}

            {/* COLLAPSIBLE CUSTOM POSITIONAL ALGORITHM STUDIO */}
            {showCustomAlgoStudio && (
              <div className="px-5 py-4 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Custom Positional Trend &amp; Profit-Taking Algorithm Builder
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Any rule, weight, stop-loss mode, or target multiplier adjustment automatically switches to Custom Algo, saves locally, and re-ranks live NEPSE stocks.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusBreakoutFilter('algo_picks');
                      onPositionalAlgoConfigChange?.(DEFAULT_CUSTOM_POSITIONAL_ALGO);
                    }}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Reset to Pro Adaptive
                  </button>
                </div>

                {/* Hard Filter Inputs & Stop/Target Rules */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Min RVOL (x)</span>
                    <input
                      type="number"
                      step="0.05"
                      min={0.3}
                      max={5}
                      value={effectiveAppliedAlgo.minRvol}
                      onChange={(e) => patchCustomAlgo({ minRvol: Number(e.target.value) || 0.8 })}
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Max Base %</span>
                    <input
                      type="number"
                      step="0.5"
                      min={3}
                      max={45}
                      value={effectiveAppliedAlgo.maxConsolidationRangePct}
                      onChange={(e) =>
                        patchCustomAlgo({ maxConsolidationRangePct: Number(e.target.value) || 14 })
                      }
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">{lookbackDays}D Move Min %</span>
                    <input
                      type="number"
                      step="0.5"
                      min={-20}
                      max={25}
                      value={effectiveAppliedAlgo.nDayMoveMinPct}
                      onChange={(e) =>
                        patchCustomAlgo({ nDayMoveMinPct: Number(e.target.value) })
                      }
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">{lookbackDays}D Move Max %</span>
                    <input
                      type="number"
                      step="0.5"
                      min={-15}
                      max={60}
                      value={effectiveAppliedAlgo.nDayMoveMaxPct}
                      onChange={(e) =>
                        patchCustomAlgo({ nDayMoveMaxPct: Number(e.target.value) })
                      }
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Min Net R:R</span>
                    <input
                      type="number"
                      step="0.1"
                      min={1}
                      max={5}
                      value={effectiveAppliedAlgo.minNetRr}
                      onChange={(e) => patchCustomAlgo({ minNetRr: Number(e.target.value) || 1.5 })}
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Stop-Loss Rule</span>
                    <select
                      value={effectiveAppliedAlgo.stopStyle}
                      onChange={(e) =>
                        patchCustomAlgo({ stopStyle: e.target.value as PositionalStopStyle })
                      }
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="support_swing">Support Swing</option>
                      <option value="tight_atr">Tight ATR</option>
                      <option value="trailing_ema">Trailing EMA20</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">Target R:R Mult</span>
                    <input
                      type="number"
                      step="0.15"
                      min={1.8}
                      max={5}
                      value={effectiveAppliedAlgo.targetRrMultiplier}
                      onChange={(e) =>
                        patchCustomAlgo({ targetRrMultiplier: Number(e.target.value) || 2.85 })
                      }
                      className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>

                {/* Boolean Guardrails */}
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                  {(
                    [
                      { key: 'requireAboveEma20', label: 'Require Above EMA20' },
                      { key: 'requireEmaAligned', label: 'Require EMA20 > EMA50' },
                      { key: 'requireLeadingOrNeutralSector', label: 'Exclude Lagging Sector' },
                      { key: 'requireFloorSheetAccum', label: 'Require Floor Sheet Accum.' },
                      { key: 'avoidOverboughtRsi72', label: 'Avoid Overbought RSI >= 72' },
                    ] as const
                  ).map((rule) => (
                    <label key={rule.key} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(effectiveAppliedAlgo[rule.key])}
                        onChange={(e) => patchCustomAlgo({ [rule.key]: e.target.checked })}
                        className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                      />
                      <span>{rule.label}</span>
                    </label>
                  ))}
                </div>

                {/* Factor Scoring Weights */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                    Algorithm Factor Weights (0–100 relative importance)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                    {(
                      [
                        { key: 'trendStructure', label: 'Trend Structure' },
                        { key: 'volumeBreakout', label: 'Volume & Breakout' },
                        { key: 'smartMoneyFlow', label: 'Smart Money Flow' },
                        { key: 'sectorTailwind', label: 'Sector Tailwind' },
                        { key: 'priceActionPullback', label: 'PA & VWAP Pullback' },
                        { key: 'fundamentalSafety', label: 'Fundamental Safety' },
                      ] as const
                    ).map((wf) => (
                      <label key={wf.key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                          <span>{wf.label}</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {effectiveAppliedAlgo.weights[wf.key]}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={50}
                          step={2}
                          value={effectiveAppliedAlgo.weights[wf.key]}
                          onChange={(e) => patchCustomWeight(wf.key, Number(e.target.value))}
                          className="w-full accent-blue-600"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {displayedFocusedBreakouts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <div>
                  No scripts currently meet all high-probability filters (long consolidation or support-line volume breakout + leading sector + large broker accumulation + 2–3% above accumulation/support). Protect cash and avoid forcing weak setups.
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {min10PctOnly && (
                    <button
                      type="button"
                      onClick={() => setMin10PctOnly(false)}
                      className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                    >
                      Clear &gt;10% Only filter
                    </button>
                  )}
                  {focusBreakoutFilter !== 'profit_10plus' && profit10PlusTop5Breakouts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFocusBreakoutFilter('profit_10plus')}
                      className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                    >
                      View {profit10PlusTop5Breakouts.length} setups in 10%+ Profit Engine
                    </button>
                  )}
                  {focusBreakoutFilter !== 'all_tight' && focusedBreakouts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFocusBreakoutFilter('all_tight')}
                      className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                    >
                      Inspect {Math.min(5, focusedBreakouts.length)} broader tight-base setups
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayedFocusedBreakouts.map((rec, idx) => {
                  const isOpen = expandedFocusSymbol === rec.symbol;
                  const rng = rec.classicalVolumeBreakout?.consolidationRangePct;
                  const fe = rec.freshBreakoutEdge;
                  const matchedPat =
                    focusBreakoutFilter === 'accum_explosive'
                      ? rec.bullishPatterns?.accumExplosive ?? null
                      : focusBreakoutFilter === 'downtrend_reversal'
                        ? rec.bullishPatterns?.downtrendReversal ?? null
                        : rec.bullishPatterns?.primaryPattern === 'accum_explosive'
                          ? rec.bullishPatterns.accumExplosive
                          : rec.bullishPatterns?.primaryPattern === 'downtrend_reversal'
                            ? rec.bullishPatterns.downtrendReversal
                            : null;
                  const accumPx = fe?.brokerAccumPrice ?? fe?.nDayRefPrice ?? rec.historyN.nDayRefPrice;
                  const accumMove = fe?.distFromAccumPct ?? fe?.nDayMovePct ?? rec.historyN.nDayMovePct;
                  const accumSource = fe?.brokerAccumSource ?? `${lookbackDays}D Anchor`;
                  const isDefensive = marketGate?.gateStatus === 'DEFENSIVE_HALT';
                  const verdict = computeCardVerdict(rec, isDefensive);
                  const vbCard = rec.decisionDashboard?.volumeBrokerAnalysis;
                  const netCollectedShares = vbCard?.netAccumulatedShares ?? rec.floorSheetEdge.brokerAccumTotalShares ?? null;
                  const brokerAvgPrice = fe?.top3BrokersAvgBuyPrice ?? fe?.top3SupportBuyAvgPrice ?? accumPx ?? null;
                  const brokerSpreadPct =
                    brokerAvgPrice && brokerAvgPrice > 0
                      ? ((rec.live.ltp - brokerAvgPrice) / brokerAvgPrice) * 100
                      : accumMove;
                  return (
                    <div key={`focus-${rec.symbol}`} className="px-5 py-4 space-y-3 hover:bg-slate-50/40 dark:hover:bg-slate-800/20 transition-colors">
                      {/* Row 1: Symbol + Clear BUY/WAIT/SKIP Verdict (Left) · Position Sizing & Actions (Right, zero overlap) */}
                      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span className="font-mono text-xs text-slate-400">0{idx + 1}.</span>
                            <WatchlistStarButton symbol={rec.symbol} size="sm" />
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(rec.symbol)}
                              className="font-mono font-bold text-base text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {rec.symbol}
                            </button>
                            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              Rs {rec.live.ltp.toFixed(1)}{' '}
                              <span className={rec.live.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}>
                                {fmtPct(rec.live.changePct)}
                              </span>
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                            <span className={`font-sans text-xs font-bold tracking-wide ${verdict.toneClass}`}>
                              {verdict.label}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              ({verdict.reason})
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                            <span
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                rec.confidencePct >= 75
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : isDefensive || rec.confidencePct < 55
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              Conf {rec.confidencePct.toFixed(0)}%
                            </span>
                            {fe && (
                              <>
                                <span className="text-xs text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                                <span
                                  className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums"
                                  title="High-Win-Probability Consolidation + Breakout Score"
                                >
                                  Edge {fe.winProbabilityScore.toFixed(0)}%
                                </span>
                              </>
                            )}
                          </div>

                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            {(fe?.setupArchetype || rec.positionalPlaybookTag) && (
                              <>
                                <span className="font-medium text-slate-900 dark:text-slate-100">
                                  {fe?.setupArchetype ?? rec.positionalPlaybookTag}
                                </span>
                                <span className="mx-1.5 text-slate-400">·</span>
                              </>
                            )}
                            <span>{rec.sector}</span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span
                              className={
                                rec.sectorAlignmentTag === 'Leading Sector'
                                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                  : rec.sectorAlignmentTag === 'Lagging Sector'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-600 dark:text-slate-300'
                              }
                            >
                              {rec.sectorAlignmentTag ?? 'Sector Watch'}
                            </span>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span className="font-mono">{rec.expectedHoldingPeriod ?? '3–8 Weeks'}</span>
                          </div>
                          {matchedPat && matchedPat.category === 'downtrend_reversal' && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-blue-700 dark:text-blue-300">
                              <span>
                                Vol Cluster {matchedPat.recentVolExpansionRatio.toFixed(1)}x
                              </span>
                              <span className="text-slate-400">·</span>
                              <span>
                                Up/Down Vol {matchedPat.upDownVolRatio.toFixed(2)}x
                              </span>
                              {matchedPat.drawdownFromPeakPct !== null && (
                                <>
                                  <span className="text-slate-400">·</span>
                                  <span>
                                    DD -{matchedPat.drawdownFromPeakPct.toFixed(1)}%
                                  </span>
                                </>
                              )}
                              <span className="text-slate-400">·</span>
                              <span className="font-sans font-semibold">{matchedPat.stage}</span>
                            </div>
                          )}
                          {rec.riskNotes?.filter((n) => n.startsWith('Risk Flag:') || n.startsWith('Chart Reversal Caution:')).map((note, rIdx) => (
                            <div key={rIdx} className="text-[11px] font-medium text-amber-700 dark:text-amber-400 leading-snug">
                              {note}
                            </div>
                          ))}
                          {rec.riskNotes?.filter((n) => n.startsWith('Info:')).map((note, iIdx) => (
                            <div key={`info-${iIdx}`} className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              {note}
                            </div>
                          ))}
                        </div>

                        {/* Right Zone: Position Sizing + Actions (cleanly separated so text never overlaps) */}
                        <div className="flex flex-wrap items-center gap-2 shrink-0 lg:justify-end">
                          <div className="text-left lg:text-right font-mono tabular-nums mr-2">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {rec.plan.suggestedShares} kitta · {fmtNpr(rec.plan.allocatedCapitalNpr)}
                            </div>
                            {deployBudget > 0 && rec.plan.maxRiskAtSlNpr > 0 && (
                              <div
                                className={`text-[11px] font-semibold whitespace-nowrap ${
                                  (rec.plan.maxRiskAtSlNpr / deployBudget) * 100 <= 1.05
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                Risk {fmtNpr(rec.plan.maxRiskAtSlNpr)} ({((rec.plan.maxRiskAtSlNpr / deployBudget) * 100).toFixed(2)}%)
                              </div>
                            )}
                          </div>

                          {isDefensive || verdict.label !== 'BUY NOW' ? (
                            <button
                              type="button"
                              onClick={() => onInspectInAnalyzer(rec.symbol)}
                              className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
                            >
                              Chart &amp; Wait
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={buyingSymbol === rec.symbol}
                              onClick={() => void handleOneClickPaperBuy(rec)}
                              className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
                            >
                              {buyingSymbol === rec.symbol ? 'Buying…' : 'Paper Buy'}
                            </button>
                          )}

                          {onOpenRiskModal && (
                            <button
                              type="button"
                              onClick={() => onOpenRiskModal(rec.symbol)}
                              className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs whitespace-nowrap shrink-0"
                              title="View company risk analysis and recent news"
                            >
                              Risk &amp; News
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedFocusSymbol(isOpen ? null : rec.symbol)}
                            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs whitespace-nowrap shrink-0"
                          >
                            {isOpen ? 'Less' : 'More'}
                          </button>
                        </div>
                      </div>

                      {/* Row 2: Collision-Free 4-Column Trade Plan & Broker Summary */}
                      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-2.5 text-xs font-mono tabular-nums">
                        <div className="min-w-0">
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Entry · Stop Loss · Targets</div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            E {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)} ·{' '}
                            <span className="text-rose-600 dark:text-rose-400">SL {rec.plan.stopLoss}</span>
                          </div>
                          <div className="text-[11px]">
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              T1 {rec.plan.target1} / T2 {rec.plan.target2}
                            </span>{' '}
                            <span className="text-slate-500">({rec.plan.netRr?.toFixed(2) ?? '—'}R)</span>
                          </div>
                          <div className="font-sans text-[11px] text-blue-700 dark:text-blue-400">
                            50% exit @ Rs {(rec.tripleLockEdge?.scaleOutT1Price ?? Math.round(rec.plan.idealEntry * 1.045)).toFixed(0)} → SL +2.0%
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            Broker Avg Buy Price → LTP
                          </div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {brokerAvgPrice !== null ? `Rs ${brokerAvgPrice.toFixed(1)}` : '—'} → Rs {rec.live.ltp.toFixed(1)}{' '}
                            {brokerSpreadPct !== null && (
                              <span
                                className={
                                  fe?.sweetSpotBand === 'EXACT_2_3_PCT'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                    : fe?.sweetSpotBand === 'NEAR_1_5_4_PCT'
                                      ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                      : 'text-slate-500'
                                }
                              >
                                ({fmtPct(brokerSpreadPct, 2)})
                              </span>
                            )}
                          </div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {accumSource} ·{' '}
                            {fe?.sweetSpotBand === 'EXACT_2_3_PCT'
                              ? 'In 2–3% sweet spot'
                              : fe?.sweetSpotBand === 'NEAR_1_5_4_PCT'
                                ? 'Near broker cost'
                                : (brokerSpreadPct ?? 0) > 4.8
                                  ? 'Above broker cost'
                                  : 'Pre-breakout coil'}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            Broker Net Collected Volume
                          </div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {netCollectedShares !== null
                              ? `${netCollectedShares >= 0 ? '+' : ''}${Math.round(netCollectedShares).toLocaleString()} sh`
                              : '—'}{' '}
                            <span
                              className={
                                (vbCard?.netAccumulatedCr ?? rec.trendSignals?.windowNetAccCr ?? 0) >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {rec.trendSignals?.windowNetAccCr !== null && rec.trendSignals?.windowNetAccCr !== undefined
                                ? `(${fmtFlowCr(rec.trendSignals.windowNetAccCr)})`
                                : vbCard
                                  ? `(${vbCard.netAccumulatedCr >= 0 ? '+' : ''}Rs ${vbCard.netAccumulatedCr.toFixed(2)} Cr)`
                                  : ''}
                            </span>
                          </div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {rec.floorSheetEdge.topAccumPctOfFloat !== null &&
                            rec.floorSheetEdge.topAccumPctOfFloat !== undefined
                              ? `${rec.floorSheetEdge.topAccumPctOfFloat.toFixed(2)}% Flt`
                              : `NAS ${rec.floorSheetEdge.nas ?? '—'}`}
                            {rec.floorSheetEdge.topAccumPctOfPaidUp !== null &&
                            rec.floorSheetEdge.topAccumPctOfPaidUp !== undefined
                              ? ` / ${rec.floorSheetEdge.topAccumPctOfPaidUp.toFixed(2)}% PU`
                              : ''}
                            {fe?.topAccumBrokersNote ? ` · ${fe.topAccumBrokersNote}` : ''}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Base · Volume (RVOL)</div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {fe?.isBottomBaseBreakout && fe.baseFloorPrice && fe.baseCeilingPrice ? (
                              <>
                                Base {fe.baseFloorPrice.toFixed(0)}–{fe.baseCeilingPrice.toFixed(0)} ·{' '}
                                <span className="text-amber-600 dark:text-amber-400">
                                  {(fe.volClusterSurgeRatio ?? rec.live.rvolN).toFixed(1)}x Vol
                                </span>
                              </>
                            ) : fe?.isSupportLineBreakout && fe.supportLinePrice ? (
                              <>
                                Sup Rs {fe.supportLinePrice.toFixed(0)} ({fmtPct(fe.distFromSupportPct, 1)}) ·{' '}
                                <span className="text-amber-600 dark:text-amber-400">{rec.live.rvolN.toFixed(2)}x RVOL</span>
                              </>
                            ) : (
                              <>
                                {fe?.consolidationDaysUsed ?? lookbackDays}D ({rng !== null && rng !== undefined ? `${rng.toFixed(1)}%` : 'Tight'}) ·{' '}
                                <span className={rec.live.rvolN >= 1.2 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                                  {rec.live.rvolN.toFixed(2)}x RVOL
                                </span>
                              </>
                            )}
                          </div>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                            {rec.live.rvolN >= 1.2
                              ? 'Volume breakout active'
                              : rec.live.rvolN >= 0.9
                                ? 'Normal volume'
                                : 'Low volume — wait for surge'}
                          </div>
                        </div>
                      </div>

                      {/* SPOTLIGHTED 360° STOCK DECISION DASHBOARD */}
                      <StockDecisionDashboardSection
                        recommendation={rec}
                        onInspectSymbol={onInspectSymbol}
                        lookbackDays={lookbackDays}
                      />

                      {isPatternFocusTab && matchedPat && (
                        <PatternSetupCardVisual symbol={rec.symbol} pattern={matchedPat} compact />
                      )}

                      {/* EXPANDABLE EXTRA DETAILS (moves dense N-day strip here to keep main view calm) */}
                      {isOpen && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      {(() => {
                        const consolAvg = rec.historyN.consolidationAvgPrice ?? accumPx ?? null;
                        const consolSpreadPct =
                          consolAvg && consolAvg > 0
                            ? ((rec.live.ltp - consolAvg) / consolAvg) * 100
                            : null;
                        const supportAvg = rec.historyN.nDaySupportAvgPrice ?? fe?.supportLinePrice ?? null;
                        const supportSpreadPct =
                          supportAvg && supportAvg > 0
                            ? ((rec.live.ltp - supportAvg) / supportAvg) * 100
                            : null;
                        const top3SupportAvg =
                          fe?.top3SupportBuyAvgPrice ?? fe?.top3BrokersAvgBuyPrice ?? null;
                        const top3OverallAvg = fe?.top3BrokersAvgBuyPrice ?? null;
                        const top3Spread =
                          top3SupportAvg && top3SupportAvg > 0
                            ? ((rec.live.ltp - top3SupportAvg) / top3SupportAvg) * 100
                            : null;
                        const top3IdsLabel =
                          fe?.top3AccumBrokers && fe.top3AccumBrokers.length > 0
                            ? fe.top3AccumBrokers.map((b) => `#${b.brokerId}`).join(' · ')
                            : null;
                        const w52Low = rec.historyN.week52Low ?? null;
                        const w52High = rec.historyN.week52High ?? null;
                        const w52Pos =
                          rec.historyN.week52PositionPct ??
                          (w52Low !== null && w52High !== null && w52High > w52Low
                            ? Math.max(0, Math.min(100, ((rec.live.ltp - w52Low) / (w52High - w52Low)) * 100))
                            : null);
                        const distFromW52LowPct =
                          w52Low && w52Low > 0 ? ((rec.live.ltp - w52Low) / w52Low) * 100 : null;
                        const distToW52HighPct =
                          w52High && w52High > 0 ? ((rec.live.ltp - w52High) / w52High) * 100 : null;
                        const fundStrong = Boolean(rec.fundamental.fundamentalStrong);
                        const actualNDays = rec.historyN.consolidationAvgDaysUsed ?? rec.historyN.samples;
                        const costEdgeLabel =
                          top3Spread === null
                            ? null
                            : top3Spread < -0.5
                              ? 'Below Top-3 Cost'
                              : top3Spread <= 3.5
                                ? 'Near Top-3 Cost'
                                : top3Spread <= 7.0
                                  ? 'Moderately Above Cost'
                                  : 'Chasing vs Top-3 Cost';

                        return (
                          <div className="rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-[11px] font-mono tabular-nums">
                              {/* 1. N-Day Consolidation Average Price */}
                              <div>
                                <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  {lookbackDays}D Consol Avg
                                  {actualNDays > 0 && actualNDays < lookbackDays ? ` (${actualNDays}d)` : ''}
                                </div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {consolAvg !== null ? `Rs ${consolAvg.toFixed(1)}` : '—'}
                                  {consolSpreadPct !== null && (
                                    <span
                                      className={`ml-1 ${
                                        consolSpreadPct >= 0 && consolSpreadPct <= 4.5
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : consolSpreadPct > 4.5
                                            ? 'text-amber-600 dark:text-amber-400'
                                            : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      ({fmtPct(consolSpreadPct, 1)})
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* 2. N-Day Support Average Price */}
                              <div>
                                <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  {lookbackDays}D Support Avg
                                </div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {supportAvg !== null ? `Rs ${supportAvg.toFixed(1)}` : '—'}
                                  {supportSpreadPct !== null && (
                                    <span
                                      className={`ml-1 ${
                                        supportSpreadPct >= 0 && supportSpreadPct <= 5.5
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      ({fmtPct(supportSpreadPct, 1)})
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* 3. Top 3 Brokers Support-Line Avg Buying Price */}
                              <div
                                title={
                                  top3OverallAvg !== null
                                    ? `Top 3 N-Day Accum Avg: Rs ${top3OverallAvg.toFixed(1)} · Support-Zone Avg: Rs ${(top3SupportAvg ?? top3OverallAvg).toFixed(1)}`
                                    : 'No recent floorsheet broker accumulation contracts found'
                                }
                              >
                                <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Top 3 Broker Support Avg
                                </div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {top3SupportAvg !== null ? (
                                    <>
                                      Rs {top3SupportAvg.toFixed(1)}
                                      {top3Spread !== null && (
                                        <span
                                          className={`ml-1 ${
                                            top3Spread >= -1 && top3Spread <= 3.5
                                              ? 'text-emerald-600 dark:text-emerald-400'
                                              : top3Spread < -1
                                                ? 'text-blue-600 dark:text-blue-400'
                                                : 'text-amber-600 dark:text-amber-400'
                                          }`}
                                        >
                                          ({fmtPct(top3Spread, 1)})
                                        </span>
                                      )}
                                      {top3IdsLabel && (
                                        <span className="block font-sans text-[10px] font-normal text-slate-500 dark:text-slate-400 truncate">
                                          Brokers {top3IdsLabel}
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="text-slate-400 font-normal">No FS data</span>
                                  )}
                                </div>
                              </div>

                              {/* 4. Fundamental Strong (Yes/No) */}
                              <div title={rec.fundamental.fundamentalStrongReason ?? ''}>
                                <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Fundamental Strong
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`font-bold ${
                                      fundStrong
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {fundStrong ? 'Yes' : 'No'}
                                  </span>
                                  <span className="font-sans text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {rec.fundamental.hasData
                                      ? `(${rec.fundamental.overallScore.toFixed(0)} · ${rec.fundamental.verdict})`
                                      : '(No Filing)'}
                                  </span>
                                </div>
                              </div>

                              {/* 5. 52W Low & 1Y High + Position Gauge */}
                              <div>
                                <div className="font-sans text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
                                  <span>52W Low / 1Y High</span>
                                  {w52Pos !== null && (
                                    <span className="font-mono text-slate-600 dark:text-slate-300">
                                      {w52Pos.toFixed(0)}%
                                    </span>
                                  )}
                                </div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {w52Low !== null && w52High !== null
                                    ? `Rs ${w52Low.toFixed(0)} – ${w52High.toFixed(0)}`
                                    : '—'}
                                </div>
                                {w52Pos !== null && (
                                  <div className="mt-1 space-y-0.5">
                                    <div className="relative h-1.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className={`h-full rounded-sm ${
                                          w52Pos <= 35
                                            ? 'bg-blue-500'
                                            : w52Pos <= 70
                                              ? 'bg-emerald-500'
                                              : 'bg-amber-500'
                                        }`}
                                        style={{ width: `${Math.max(4, Math.min(100, w52Pos))}%` }}
                                      />
                                    </div>
                                    <div className="flex items-center justify-between text-[9px] text-slate-500 dark:text-slate-400">
                                      <span>{distFromW52LowPct !== null ? `${fmtPct(distFromW52LowPct, 0)} low` : ''}</span>
                                      <span>{distToW52HighPct !== null ? `${fmtPct(distToW52HighPct, 0)} 1Y hi` : ''}</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Surprise Quick-Decision Edge Line */}
                            <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              <div className="flex flex-wrap items-center gap-2">
                                {rec.tripleLockEdge && (
                                  <span
                                    className={`font-semibold ${
                                      rec.tripleLockEdge.qualified
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    Triple-Lock {rec.tripleLockEdge.passedGates}/5 · Sell 50% @ T1 Rs {rec.tripleLockEdge.scaleOutT1Price.toFixed(1)} (+{rec.tripleLockEdge.scaleOutT1NetPct.toFixed(1)}%) → Ratchet SL Rs {rec.tripleLockEdge.breakevenRatchetStop.toFixed(1)} (+{rec.tripleLockEdge.breakevenProtectedGainPct.toFixed(1)}% locked)
                                  </span>
                                )}
                                {costEdgeLabel && (
                                  <span
                                    className={`font-sans font-medium ${
                                      top3Spread !== null && top3Spread <= 3.5
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    {costEdgeLabel} ({fmtPct(top3Spread, 1)})
                                  </span>
                                )}
                                {rec.profitEdge && (
                                  <span>
                                    Fee Break-even Rs {rec.profitEdge.breakevenExitPrice.toFixed(1)} (+{rec.profitEdge.feeHurdlePct.toFixed(2)}%)
                                  </span>
                                )}
                                {rec.fundamental.compositeFairValue !== null && (
                                  <span className="text-slate-700 dark:text-slate-300">
                                    FV Rs {rec.fundamental.compositeFairValue.toFixed(0)}
                                    {rec.fundamental.marginOfSafetyPct !== null
                                      ? ` (MoS ${fmtPct(rec.fundamental.marginOfSafetyPct, 0)})`
                                      : ''}
                                  </span>
                                )}
                              </div>
                              <div>
                                Turn Rs {rec.live.turnoverCr.toFixed(2)} Cr · ATR {rec.technical.atrPct?.toFixed(1) ?? '—'}% · RSI {rec.technical.rsi14?.toFixed(0) ?? '—'}
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                          {!isPatternFocusTab && matchedPat && (
                            <PatternSetupCardVisual symbol={rec.symbol} pattern={matchedPat} compact />
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                                Win-Rate Algorithm, Consolidation &amp; Price Action Evidence
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                                {(rec.matchedAlgoCriteria ?? []).map((mc, i) => (
                                  <li key={`mc-${i}`} className="text-blue-700 dark:text-blue-300 font-medium">
                                    {mc}
                                  </li>
                                ))}
                                {(fe?.edgeReasons ?? []).map((er, i) => (
                                  <li key={`er-${i}`} className="text-slate-800 dark:text-slate-200 font-medium">
                                    {er}
                                  </li>
                                ))}
                                {rec.reasons.slice(0, 4).map((r, i) => (
                                  <li key={i}>{r}</li>
                                ))}
                              </ul>
                            </div>
                            <div className="font-mono tabular-nums text-[11px] space-y-1">
                              <div className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                                Positional Risk &amp; Scale-Out Plan
                              </div>
                              <div>
                                Turnover Rs {rec.live.turnoverCr.toFixed(2)} Cr · {horizonLabel} {fmtPct(rec.trendSignals?.windowReturnPct)} · EMA20 {rec.technical.aboveEma20 ? 'Above' : 'Below'} · RSI {rec.technical.rsi14?.toFixed(0) ?? '—'}
                              </div>
                              {rec.priceAction?.demandZone && (
                                <div>
                                  Demand Zone: Rs {rec.priceAction.demandZone.low.toFixed(0)}–{rec.priceAction.demandZone.high.toFixed(0)} ({rec.priceAction.demandZone.freshness})
                                </div>
                              )}
                              {rec.profitEdge && (
                                <div className="text-emerald-700 dark:text-emerald-400">
                                  {rec.profitEdge.scaleOut.breakevenMoveNote}
                                </div>
                              )}
                              {rec.tripleLockEdge && (
                                <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-0.5">
                                  <div className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                                    Triple-Lock 5-Gate Checklist ({rec.tripleLockEdge.passedGates}/5 · Score {rec.tripleLockEdge.score.toFixed(0)})
                                  </div>
                                  {rec.tripleLockEdge.gateDetails.map((gd, gIdx) => (
                                    <div
                                      key={`gd-${gIdx}`}
                                      className={
                                        gd.startsWith('PASS')
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                      }
                                    >
                                      {gd}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. QUIET COLLAPSIBLE ALERT FOR HELD POSITIONS */}
          {urgentPortfolioEvals.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPositionAlerts((v) => !v)}
                className="w-full px-5 py-2.5 flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <span className="font-medium">
                  Open Position Alerts ({urgentPortfolioEvals.length})
                </span>
                <span className="text-[11px] text-blue-600 dark:text-blue-400">
                  {showPositionAlerts ? 'Hide' : 'Review'}
                </span>
              </button>
              {showPositionAlerts && (
                <div className="border-t border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {urgentPortfolioEvals.map((ev) => (
                    <div key={`fev-${ev.sourceType}-${ev.symbol}`} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mr-2">{ev.symbol}</span>
                        <span
                          className={`font-mono font-bold mr-2 ${
                            ev.action === 'EXIT'
                              ? 'text-rose-600 dark:text-rose-400'
                              : ev.action === 'PARTIAL SELL'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {ev.action}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">{ev.suggestedActionNote}</span>
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-500">
                        LTP Rs {ev.ltp.toFixed(1)} · Net {fmtPct(ev.netPnlPct)} · {ev.indexTrendAlignment}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* FULL TERMINAL MODE (ALL 8 SCANNERS + HORIZON CONTROLS + SELLS)        */}
      {/* ===================================================================== */}
      {deskFocusMode === 'full' && (
        <div className="space-y-5">
      {/* Horizon Control + Regime Header */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {horizonLabel} Multi-Trend Buy, Sell &amp; Concentrated Volume Desk
              </h3>
              {data && (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  · {data.marketRegime.label}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Switch across 1D–6D, 1W (7D), or custom N-day horizons to track Floor Sheet VWAP, cumulative Net Accumulation/Distribution, price &amp; turnover incremental streaks, and Position vs Momentum buy/sell scripts.
            </p>
          </div>
        </div>

        {/* 1D, 2D, 3D, 4D, 5D, 6D, 1W, 10D, 20D, 30D + Custom N-Day Trend Horizon Picker */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Trend Horizon:
            </span>
            <div className="inline-flex flex-wrap items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 gap-0.5">
              {HORIZON_PRESETS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => handleSelectHorizon(p.days)}
                  className={`px-2 py-1 rounded text-[11px] font-mono font-medium whitespace-nowrap transition-colors ${
                    lookbackDays === p.days
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleCustomDaysApply} className="inline-flex items-center gap-1">
              <input
                type="number"
                min={5}
                max={90}
                value={customDaysInput}
                onChange={(e) => setCustomDaysInput(e.target.value)}
                onBlur={commitCustomDaysInput}
                aria-label="Custom N days"
                className="w-14 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-center text-slate-900 dark:text-slate-100 tabular-nums"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
              >
                Set
              </button>
            </form>
          </div>

          {data && (
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                Mode{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {(data.activeSessionMode ?? (data.dataMode === 'HISTORICAL_EOD' ? 'EOD' : 'LIVE')) === 'LIVE'
                    ? 'LIVE · LTP'
                    : 'EOD · Close'}
                </strong>{' '}
                ({data.tradingDate})
                {data.volumeProjectionFactor && data.volumeProjectionFactor > 1.05
                  ? ` · Vol ×${data.volumeProjectionFactor.toFixed(1)} proj`
                  : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                FS Window{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {data.trendOverview?.floorSheetSessionsUsed ?? 0}d
                </strong>
              </span>
              {data.marketRegime.nepseIndexValue !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    NEPSE {data.marketRegime.nepseIndexValue.toFixed(2)}{' '}
                    <strong
                      className={
                        (data.marketRegime.nepseChangePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {fmtPct(data.marketRegime.nepseChangePct, 2)}
                    </strong>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-emerald-600 dark:text-emerald-400">{data.marketRegime.advancers}↑</strong>
                {' / '}
                <strong className="text-rose-600 dark:text-rose-400">{data.marketRegime.decliners}↓</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Action Lens + Position/Momentum Style Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 text-xs gap-0.5">
          {(
            [
              { id: 'all', label: 'All Signals + 8 Scanners' },
              {
                id: 'strategy_scanners',
                label: '8 Strategy Scanners',
              },
              { id: 'trend_radar', label: `${horizonLabel} Trend Radar` },
              {
                id: 'concentrated',
                label: `Concentrated Volume (${concentratedList.length})`,
              },
              {
                id: 'buy',
                label: `Buy — Aaja Kinnu Parne (${buyScripts.length})`,
              },
              {
                id: 'sell',
                label: `Sell — Aaja Bechnu Parne (${sellList.length})${
                  data && data.heldSellAlertsCount > 0 ? ` · ${data.heldSellAlertsCount} Held` : ''
                }`,
              },
            ] as Array<{ id: ActionViewMode; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActionView(tab.id)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                actionView === tab.id
                  ? tab.id === 'sell'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : tab.id === 'concentrated'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : tab.id === 'sell' && (data?.heldSellAlertsCount ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Interactive Trading Style Segmented Filter */}
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 text-[11px] gap-0.5">
          {(
            [
              { id: 'ALL', label: 'All Styles' },
              { id: 'BOTH', label: `Pos + Mom (${data?.trendOverview?.bothBuyCount ?? 0})` },
              { id: 'MOMENTUM', label: `Momentum (${data?.trendOverview?.momentumBuyCount ?? 0})` },
              { id: 'POSITION', label: `Position (${data?.trendOverview?.positionBuyCount ?? 0})` },
              { id: 'STEALTH', label: `Stealth Accum (${data?.trendOverview?.stealthAccumCount ?? 0})` },
            ] as Array<{ id: StyleFilter; label: string }>
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStyleFilter(st.id)}
              className={`px-2.5 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                styleFilter === st.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* MACRO MARKET GATE + >=90% HIGH-CONVICTION BUY ENGINE */}
      {marketGate && (
        <div
          className={`border rounded-lg p-4 space-y-3 ${
            marketGate.gateStatus === 'RISK_ON_OPEN'
              ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20'
              : marketGate.gateStatus === 'DEFENSIVE_HALT'
                ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20'
                : 'border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${
                    marketGate.gateStatus === 'RISK_ON_OPEN'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : marketGate.gateStatus === 'DEFENSIVE_HALT'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  NEPSE Macro Market Gate &amp; 90%+ BUY Qualification
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono font-bold ${
                    marketGate.gateStatus === 'RISK_ON_OPEN'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : marketGate.gateStatus === 'DEFENSIVE_HALT'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {marketGate.gateStatus === 'RISK_ON_OPEN'
                    ? 'OPEN (>=90% Allowed)'
                    : marketGate.gateStatus === 'DEFENSIVE_HALT'
                      ? `DEFENSIVE LOCK (Cap ${marketGate.maxAllowedConfidencePct}%)`
                      : `SELECTIVE (Cap ${marketGate.maxAllowedConfidencePct}%)`}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {marketGate.gateReasons.join(' · ')}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono tabular-nums">
              <div>
                <div className="text-slate-500">Index Trend</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {marketGate.nepseIndexTrend}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Market Turnover</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Rs {marketGate.dailyMarketTurnoverCr.toFixed(1)} Cr
                  {marketGate.turnoverVs5dPct !== null ? ` (${fmtPct(marketGate.turnoverVs5dPct, 0)} 5D)` : ''}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Breadth &amp; Flow Tilt</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {marketGate.breadthRatioPct.toFixed(0)}% ↑
                  {marketGate.netFlowTiltPct !== null ? ` · ${fmtPct(marketGate.netFlowTiltPct, 0)} Tilt` : ''}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Leading Sectors</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                  {marketGate.leadingSectors.length > 0
                    ? marketGate.leadingSectors.slice(0, 2).map((s) => s.sector).join(', ')
                    : 'Mixed / Defensive'}
                </div>
              </div>
            </div>
          </div>

          {/* 90%+ HIGH-CONVICTION BUY PANEL */}
          <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
            {highConviction90Plus.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-xs">
                <div className="flex items-center gap-2 font-mono font-bold text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>NO HIGH-CONVICTION BUY OPPORTUNITY</span>
                </div>
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  {data?.noHighConvictionReason ??
                    'Strict >=90% threshold enforced — no stock passes index, turnover, classical breakout, and algorithmic price action gates simultaneously.'}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    High-Conviction &ge;90% BUY Opportunities ({highConviction90Plus.length})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Index + Turnover + Classical Breakout + Algorithmic Price Action Aligned
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {highConviction90Plus.map((rec) => (
                    <div
                      key={`hc90-${rec.symbol}`}
                      className="border border-emerald-300/80 dark:border-emerald-800 rounded-md bg-white dark:bg-slate-900 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <WatchlistStarButton symbol={rec.symbol} size="xs" />
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(rec.symbol)}
                            className="font-mono font-bold text-sm text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {rec.symbol}
                          </button>
                          <span className="text-[10px] font-mono text-slate-500">
                            {rec.expectedHoldingPeriod}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {rec.confidencePct.toFixed(0)}% Conf
                        </span>
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-200">
                        Entry Rs {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)} · SL Rs {rec.plan.stopLoss} · T1 {rec.plan.target1} / T2 {rec.plan.target2} ({rec.plan.netRr?.toFixed(2) ?? '—'}R)
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {rec.classicalVolumeBreakout?.triggered
                          ? rec.classicalVolumeBreakout.summary
                          : rec.priceAction?.summary ?? rec.setupLabel}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-mono text-slate-500">
                          {rec.live.rvolN.toFixed(2)}x RVOL · PA {rec.priceAction?.score.toFixed(0) ?? '—'}
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={buyingSymbol === rec.symbol}
                            onClick={() => void handleOneClickPaperBuy(rec)}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-medium"
                          >
                            {buyingSymbol === rec.symbol ? 'Buying…' : 'Paper Buy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddHolding(rec)}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            Hold
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8 DEDICATED STRATEGY SCANNERS (Momentum, Positional, PA, Swing, Today's HC PA & 3 Concentrated Scanners) */}
      {showScanners && data?.strategyScanners && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Algorithmic Price Action, Classical Volume Breakout &amp; Concentrated Strategy Scanners
                </h4>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {STRATEGY_SCANNER_META[activeScannerId].isConcentrated
                  ? 'Concentrated Top 3–5 Priority Picks'
                  : 'Ranked by Index Alignment, Volume, Price Action & R:R'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {STRATEGY_SCANNER_ORDER.map((sid) => {
                const meta = STRATEGY_SCANNER_META[sid];
                const cnt = data.strategyScanners?.[sid]?.length ?? 0;
                const active = activeScannerId === sid;
                return (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => setActiveScannerId(sid)}
                    className={`px-2.5 py-1.5 rounded-md border font-medium whitespace-nowrap transition-colors ${
                      active
                        ? meta.isConcentrated
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {meta.shortLabel} ({cnt})
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              <strong className="text-slate-700 dark:text-slate-200">
                {STRATEGY_SCANNER_META[activeScannerId].label}:
              </strong>{' '}
              {STRATEGY_SCANNER_META[activeScannerId].description}
            </p>
          </div>

          {activeScannerList.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {marketGate?.gateStatus === 'DEFENSIVE_HALT' && STRATEGY_SCANNER_META[activeScannerId].isConcentrated
                ? 'Concentrated BUY deployment paused under Defensive NEPSE Market Gate — protect capital until index breadth and turnover recover.'
                : `No stocks currently qualify for ${STRATEGY_SCANNER_META[activeScannerId].label} under active market liquidity and price-action filters.`}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/60">
                    <th className="py-2 px-3 font-medium">Ticker &amp; Hold Window</th>
                    <th className="py-2 px-3 font-medium text-right">Conf% / Confluence</th>
                    <th className="py-2 px-3 font-medium">Classical Volume Breakout</th>
                    <th className="py-2 px-3 font-medium">Algorithmic Price Action</th>
                    <th className="py-2 px-3 font-medium text-right">Entry Zone / SL / T1 &amp; T2</th>
                    <th className="py-2 px-3 font-medium text-right">Size &amp; Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeScannerList.map((rec, idx) => {
                    const scannerPat =
                      activeScannerId === 'accum_explosive'
                        ? rec.bullishPatterns?.accumExplosive ?? null
                        : activeScannerId === 'downtrend_reversal'
                          ? rec.bullishPatterns?.downtrendReversal ?? null
                          : rec.bullishPatterns?.primaryPattern === 'accum_explosive'
                            ? rec.bullishPatterns.accumExplosive
                            : rec.bullishPatterns?.primaryPattern === 'downtrend_reversal'
                              ? rec.bullishPatterns.downtrendReversal
                              : null;
                    const chartExpanded = expandedScannerChartSymbol === rec.symbol;
                    return (
                      <React.Fragment key={`${activeScannerId}-${rec.symbol}`}>
                        <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-[10px] font-bold text-slate-400">#{idx + 1}</span>
                              <WatchlistStarButton symbol={rec.symbol} size="xs" />
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(rec.symbol)}
                                className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {rec.symbol}
                              </button>
                              <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                Rs {rec.live.ltp.toFixed(1)}
                              </span>
                              <span
                                className={`font-mono text-[10px] font-semibold ${
                                  rec.live.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                                }`}
                              >
                                {fmtPct(rec.live.changePct)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              {rec.sector} · <strong className="font-mono">{rec.expectedHoldingPeriod}</strong>
                              {scannerPat ? (
                                <span className="ml-1.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                                  · {scannerPat.stage} ({scannerPat.scores.compositeScore.toFixed(0)})
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {lookbackDays}D Avg {rec.historyN.consolidationAvgPrice ? `Rs ${rec.historyN.consolidationAvgPrice.toFixed(0)}` : '—'}
                              {' · '}
                              Sup {rec.historyN.nDaySupportAvgPrice ? `Rs ${rec.historyN.nDaySupportAvgPrice.toFixed(0)}` : '—'}
                              {rec.freshBreakoutEdge?.top3SupportBuyAvgPrice ? ` · Top3 Rs ${rec.freshBreakoutEdge.top3SupportBuyAvgPrice.toFixed(0)}` : ''}
                              {' · '}
                              <span className={rec.fundamental.fundamentalStrong ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                                FundStrong: {rec.fundamental.fundamentalStrong ? 'Yes' : 'No'}
                              </span>
                              {rec.historyN.week52Low && rec.historyN.week52High
                                ? ` · 52W ${rec.historyN.week52Low.toFixed(0)}–${rec.historyN.week52High.toFixed(0)}`
                                : ''}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div
                              className={`font-bold text-sm ${
                                rec.confidencePct >= 90
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : rec.confidencePct >= 75
                                    ? 'text-blue-600 dark:text-blue-400'
                                    : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {rec.confidencePct.toFixed(0)}%
                            </div>
                            <div className="text-[10px] text-slate-500">
                              4P {rec.confluenceScore.toFixed(0)} · {rec.live.rvolN.toFixed(2)}x RVOL
                            </div>
                          </td>

                          <td className="py-2.5 px-3 max-w-[230px]">
                            <div
                              className={`text-[11px] font-semibold ${
                                rec.classicalVolumeBreakout?.triggered || scannerPat?.isTriggered
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {scannerPat
                                ? `${scannerPat.patternTitle} · BO Rs ${scannerPat.breakoutConfirmLevel}`
                                : rec.classicalVolumeBreakout?.patternKind ?? 'Base Watch'}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {scannerPat?.highlights[0] ??
                                rec.classicalVolumeBreakout?.summary ??
                                `${rec.live.rvolN.toFixed(2)}x RVOL`}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 max-w-[240px]">
                            <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                              {rec.priceAction?.structureTrend ?? 'Ranging'}
                              {rec.priceAction?.lastBreak ? ` · ${rec.priceAction.lastBreak}` : ''}
                              {rec.priceAction?.isBreakoutRetest ? ' · Retest' : ''}
                              {rec.priceAction?.isDemandZoneBounce ? ' · Demand Bounce' : ''}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {rec.priceAction?.candlePattern ? `${rec.priceAction.candlePattern} · ` : ''}
                              {rec.priceAction?.demandZone
                                ? `DZ ${rec.priceAction.demandZone.low.toFixed(0)}–${rec.priceAction.demandZone.high.toFixed(0)} (${rec.priceAction.demandZone.freshness})`
                                : rec.priceAction?.summary ?? 'Structure scan'}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">
                              E {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)}
                            </div>
                            <div className="text-[11px]">
                              <span className="text-rose-600 dark:text-rose-400">SL {rec.plan.stopLoss}</span>
                              {' · '}
                              <span className="text-emerald-600 dark:text-emerald-400">T1 {rec.plan.target1}</span>
                            </div>
                            <div className="text-[10px] text-slate-500">
                              T2 {rec.plan.target2} · Net {rec.plan.netRr?.toFixed(2) ?? '—'}R
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            <div className="font-mono tabular-nums text-[10px] text-slate-500 mb-1">
                              {rec.plan.suggestedShares} kitta · {fmtNpr(rec.plan.allocatedCapitalNpr)}
                            </div>
                            <div className="inline-flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                disabled={buyingSymbol === rec.symbol}
                                onClick={() => void handleOneClickPaperBuy(rec)}
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[10px] font-medium whitespace-nowrap"
                              >
                                {buyingSymbol === rec.symbol ? 'Buying…' : 'Paper Buy'}
                              </button>
                              {scannerPat && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedScannerChartSymbol(chartExpanded ? null : rec.symbol)
                                  }
                                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  {chartExpanded ? 'Hide Chart' : 'Chart'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onInspectInAnalyzer(rec.symbol)}
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                                title="Inspect in Auto Analyzer"
                              >
                                <Crosshair className="w-3 h-3" />
                              </button>
                              {onOpenRiskModal && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRiskModal(rec.symbol)}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Risk Analysis & Recent News"
                                >
                                  <ShieldAlert className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {chartExpanded && scannerPat && (
                          <tr className="bg-slate-50/60 dark:bg-slate-950/40">
                            <td colSpan={6} className="p-3">
                              <PatternSetupCardVisual symbol={rec.symbol} pattern={scannerPat} compact />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {data && data.heldSellAlertsCount > 0 && (
        <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {data.heldSellAlertsCount} of your held MeroShare / open paper position{data.heldSellAlertsCount > 1 ? 's have' : ' has'} active {horizonLabel} Sell/Exit alerts below.
          </span>
        </div>
      )}

      {/* Multi-Horizon Trend Intelligence Radar (Surprise Features) */}
      {showRadar && trendRadar && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Stealth Floor Sheet Accum</span>
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            </div>
            {trendRadar.stealthLeader ? (
              <>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <WatchlistStarButton symbol={trendRadar.stealthLeader.symbol} size="xs" />
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(trendRadar.stealthLeader!.symbol)}
                      className="font-mono font-bold text-base text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {trendRadar.stealthLeader.symbol}
                    </button>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {trendRadar.stealthLeader.trendSignals?.windowNetAccCr !== null &&
                    trendRadar.stealthLeader.trendSignals?.windowNetAccCr !== undefined
                      ? fmtFlowCr(trendRadar.stealthLeader.trendSignals.windowNetAccCr)
                      : `CAI ${trendRadar.stealthLeader.phase2?.cai.toFixed(0) ?? '—'}`}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums truncate">
                  {horizonLabel} {fmtPct(trendRadar.stealthLeader.trendSignals?.windowReturnPct)} · FS VWAP Rs{' '}
                  {trendRadar.stealthLeader.trendSignals?.effectiveVwap?.toFixed(1) ?? '—'}
                </div>
              </>
            ) : (
              <div className="mt-2 text-[11px] text-slate-400">No stealth accumulation detected</div>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Incremental Price + Turn Climb</span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            {trendRadar.incrementalClimber ? (
              <>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <WatchlistStarButton symbol={trendRadar.incrementalClimber.symbol} size="xs" />
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(trendRadar.incrementalClimber!.symbol)}
                      className="font-mono font-bold text-base text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {trendRadar.incrementalClimber.symbol}
                    </button>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {trendRadar.incrementalClimber.trendSignals?.priceUpStreak ?? 0}D↑ · Turn{' '}
                    {fmtPct(trendRadar.incrementalClimber.trendSignals?.turnoverTrendPct, 0)}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums truncate">
                  1D {fmtPct(trendRadar.incrementalClimber.trendSignals?.ret1dPct)} · 3D{' '}
                  {fmtPct(trendRadar.incrementalClimber.trendSignals?.ret3dPct)} · 1W{' '}
                  {fmtPct(trendRadar.incrementalClimber.trendSignals?.ret7dPct)}
                </div>
              </>
            ) : (
              <div className="mt-2 text-[11px] text-slate-400">—</div>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>FS VWAP Institutional Magnet</span>
              <Layers className="w-3.5 h-3.5 text-amber-500" />
            </div>
            {trendRadar.vwapMagnet ? (
              <>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <WatchlistStarButton symbol={trendRadar.vwapMagnet.symbol} size="xs" />
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(trendRadar.vwapMagnet!.symbol)}
                      className="font-mono font-bold text-base text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {trendRadar.vwapMagnet.symbol}
                    </button>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    {fmtPct(trendRadar.vwapMagnet.trendSignals?.vwapSpreadPct)} vs VWAP
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums truncate">
                  LTP Rs {trendRadar.vwapMagnet.live.ltp.toFixed(1)} · VWAP Rs{' '}
                  {trendRadar.vwapMagnet.trendSignals?.effectiveVwap?.toFixed(1) ?? '—'}
                </div>
              </>
            ) : (
              <div className="mt-2 text-[11px] text-slate-400">Waiting for VWAP tape</div>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Sell / Below VWAP Breakdown</span>
              <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
            </div>
            {trendRadar.topSellDistribution ? (
              <>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0">
                    <WatchlistStarButton symbol={trendRadar.topSellDistribution.symbol} size="xs" />
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(trendRadar.topSellDistribution!.symbol)}
                      className="font-mono font-bold text-base text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      {trendRadar.topSellDistribution.symbol}
                    </button>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                    Sell {trendRadar.topSellDistribution.sellScore.toFixed(0)}/100
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums truncate">
                  {horizonLabel} {fmtPct(trendRadar.topSellDistribution.trendSignals?.windowReturnPct)} ·{' '}
                  {trendRadar.topSellDistribution.trendSignals?.tradingStyle ?? 'EXIT'}
                </div>
              </>
            ) : (
              <div className="mt-2 text-[11px] text-slate-400">No urgent sell signals active</div>
            )}
          </div>
        </div>
      )}

      {/* PROFIT-LOCK & TRAILING STOP ADVISOR FOR PROFITABLE HELD / PAPER WINNERS */}
      {showRadar && profitLockList.length > 0 && (
        <div className="border border-emerald-200 dark:border-emerald-900/60 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Profit-Lock &amp; Trailing Stop Advisor ({profitLockList.length} Winner{profitLockList.length > 1 ? 's' : ''})
              </h4>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Locks net profit above NEPSE breakeven using EMA20, ATR14 trail, and live Floor Sheet accumulation vs distribution
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {profitLockList.slice(0, 6).map((adv) => {
              const posKey = `${adv.sourceType}-${adv.paperPositionId ?? adv.symbol}`;
              const alreadyLocked =
                adv.currentStopLoss !== null &&
                adv.currentStopLoss >= adv.suggestedTrailingStop - 0.1;
              return (
                <div
                  key={posKey}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                >
                  <div className="min-w-[220px] space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <WatchlistStarButton symbol={adv.symbol} size="xs" />
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(adv.symbol)}
                        className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        {adv.symbol}
                      </button>
                      <span className="text-[10px] font-mono uppercase text-slate-500">
                        {adv.sourceType === 'paper' ? 'Paper' : 'MeroShare'} · {adv.shares} kitta
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold ${
                          adv.stance === 'BOOK 50% + TRAIL'
                            ? 'text-amber-600 dark:text-amber-400'
                            : adv.stance === 'TIGHTEN STOP'
                              ? 'text-orange-600 dark:text-orange-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {adv.stance}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {adv.rationale}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-[11px]">
                    <div className="text-right">
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        {fmtNpr(adv.unrealizedNetPnlNpr)} ({fmtPct(adv.unrealizedNetPnlPct)})
                      </div>
                      <div className="text-[10px] text-slate-500">
                        LTP Rs {adv.ltp.toFixed(1)} · BE Rs {adv.breakevenPrice.toFixed(1)}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Trail SL Rs {adv.suggestedTrailingStop.toFixed(1)}
                      </div>
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                        Locks {fmtNpr(adv.lockedProfitAtTrailNpr)} ({fmtPct(adv.lockedGainPct)})
                      </div>
                    </div>

                    {adv.paperPositionId && (
                      <div className="inline-flex items-center gap-1.5">
                        {onUpdatePaperStopLoss && !alreadyLocked && (
                          <button
                            type="button"
                            disabled={lockingPositionKey === posKey}
                            onClick={() => void handleLockProfitTrailingStop(adv)}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-medium whitespace-nowrap"
                          >
                            {lockingPositionKey === posKey
                              ? 'Saving…'
                              : `Lock SL Rs ${adv.suggestedTrailingStop.toFixed(1)}`}
                          </button>
                        )}
                        {adv.stance === 'BOOK 50% + TRAIL' && (
                          <button
                            type="button"
                            disabled={closingPaperId === adv.paperPositionId}
                            onClick={() => void handleBookPartialOrFullPaper(adv)}
                            className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-medium whitespace-nowrap"
                          >
                            {closingPaperId === adv.paperPositionId ? 'Closing…' : 'Book Profit Now'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 1: CONCENTRATED VOLUME ACCUMULATION BUYS */}
      {showConcentrated && (
        <div className="border border-amber-200 dark:border-amber-900/60 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Concentrated Volume Accumulation Buys ({horizonLabel})
                </h4>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Top {concentratedList.length} scripts concentrating Rs {deployBudget.toLocaleString()} into expanding volume, turnover, Floor Sheet VWAP + Net Acc, uptrend, and fundamentals.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              {data && data.concentratedSummary.stockCount > 0 && (
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    Deploy <strong className="text-slate-900 dark:text-slate-100">{fmtNpr(data.concentratedSummary.totalAllocatedNpr)}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Avg RVOL <strong className="text-amber-600 dark:text-amber-400">{data.concentratedSummary.avgRvolN.toFixed(2)}x</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    T1 Profit <strong className="text-emerald-600 dark:text-emerald-400">{fmtNpr(data.concentratedSummary.expectedProfitT1Npr)}</strong>
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={deployingConcentrated || concentratedList.length === 0}
                onClick={() => void onDeployConcentratedBasket()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white font-medium whitespace-nowrap"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>{deployingConcentrated ? 'Deploying…' : '1-Click Deploy Concentrated Basket'}</span>
              </button>
            </div>
          </div>

          {concentratedList.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              No scripts currently pass concentrated volume + uptrend + accumulation guardrails.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/60">
                    <th className="py-2 px-3 font-medium">Script &amp; Style</th>
                    <th className="py-2 px-3 font-medium">Score &amp; 7D Heat</th>
                    <th className="py-2 px-3 font-medium text-right">LTP / FS VWAP</th>
                    <th className="py-2 px-3 font-medium text-right">Volume &amp; Turn Trend</th>
                    <th className="py-2 px-3 font-medium text-right">Net Acc / Phase-2</th>
                    <th className="py-2 px-3 font-medium text-right">Entry / SL / Targets</th>
                    <th className="py-2 px-3 font-medium text-right">Concentrated Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {concentratedList.map((rec, idx) => (
                    <tr key={`conc-${rec.symbol}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] font-bold text-amber-600 dark:text-amber-400">
                            #{idx + 1}
                          </span>
                          <WatchlistStarButton symbol={rec.symbol} size="xs" />
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(rec.symbol)}
                            className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {rec.symbol}
                          </button>
                          <span className="font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                            {rec.plan.weightPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                          {rec.trendSignals?.tradingStyle === 'BOTH'
                            ? 'Position + Momentum'
                            : rec.trendSignals?.tradingStyle === 'MOMENTUM'
                              ? 'Momentum Trade'
                              : 'Position Swing'}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                          {rec.sector} · {rec.trendSignals?.trendArchetype ?? rec.setupLabel}
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {rec.confluenceScore.toFixed(0)}/100
                        </div>
                        <DailyTrendHeatmap bars={rec.trendSignals?.dailyBars} />
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          Rs {rec.live.ltp.toFixed(1)}{' '}
                          <span className={rec.live.changePct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}>
                            {fmtPct(rec.live.changePct)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          VWAP {rec.trendSignals?.effectiveVwap ? `Rs ${rec.trendSignals.effectiveVwap.toFixed(1)}` : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {rec.trendSignals?.vwapSpreadPct !== null && rec.trendSignals?.vwapSpreadPct !== undefined
                            ? `${fmtPct(rec.trendSignals.vwapSpreadPct)} vs ${rec.trendSignals.vwapSource === 'Live_Session' ? 'Session' : 'FS VWAP'}`
                            : `Cls ${rec.live.closePosPct.toFixed(0)}%`}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-amber-600 dark:text-amber-400">
                          {rec.live.rvolN.toFixed(2)}x RVOL · Rs {rec.live.turnoverCr.toFixed(2)} Cr
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {horizonLabel} {fmtPct(rec.trendSignals?.windowReturnPct)} · {rec.trendSignals?.priceUpStreak ?? 0}D↑
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Turn {fmtPct(rec.trendSignals?.turnoverTrendPct, 0)} · {rec.trendSignals?.turnoverIncrementalStreak ?? 0}D↑Vol
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {rec.trendSignals?.windowNetAccCr !== null && rec.trendSignals?.windowNetAccCr !== undefined ? (
                          <>
                            <div
                              className={`font-semibold ${
                                rec.trendSignals.windowNetAccCr >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              Net {fmtFlowCr(rec.trendSignals.windowNetAccCr)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              NAS {rec.trendSignals.windowAvgNas?.toFixed(0) ?? rec.floorSheetEdge.nas?.toFixed(0) ?? '—'}
                              {rec.phase2 ? ` · CAI ${rec.phase2.cai.toFixed(0)}` : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-[10px] text-slate-400">No FS Snapshot</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div>E {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)}</div>
                        <div className="text-[11px]">
                          <span className="text-rose-600 dark:text-rose-400">SL {rec.plan.stopLoss}</span>
                          {' · '}
                          <span className="text-emerald-600 dark:text-emerald-400">T1 {rec.plan.target1}</span>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          T2 {rec.plan.target2} · Net {rec.plan.netRr ?? '—'}R
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono tabular-nums text-[11px] font-semibold text-slate-900 dark:text-slate-100 mb-1">
                          {rec.plan.suggestedShares} kitta · {fmtNpr(rec.plan.allocatedCapitalNpr)}
                        </div>
                        <button
                          type="button"
                          disabled={buyingSymbol === rec.symbol}
                          onClick={() => void handleOneClickPaperBuy(rec)}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-medium whitespace-nowrap"
                        >
                          {buyingSymbol === rec.symbol ? 'Buying…' : 'Paper Buy'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: AAJA KINNU PARNE — 1D..ND POSITION & MOMENTUM BUY SCRIPTS */}
      {showBuy && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 mr-1 inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                Aaja Kinnu Parne — {horizonLabel} BUY ({buyScripts.length}):
              </span>
              {(
                [
                  { id: 'all', label: `All (${data?.todaysTradingScripts.length ?? 0})` },
                  {
                    id: 'breakout_momentum',
                    label: `${TRADE_DESK_METHOD_LABELS.breakout_momentum} (${data?.methodBreakdowns.breakout_momentum.length ?? 0})`,
                  },
                  {
                    id: 'concentrated_volume',
                    label: `${TRADE_DESK_METHOD_LABELS.concentrated_volume} (${data?.methodBreakdowns.concentrated_volume.length ?? 0})`,
                  },
                  {
                    id: 'fundamental_breakout',
                    label: `${TRADE_DESK_METHOD_LABELS.fundamental_breakout} (${data?.methodBreakdowns.fundamental_breakout.length ?? 0})`,
                  },
                  {
                    id: 'pullback_vwap',
                    label: `${TRADE_DESK_METHOD_LABELS.pullback_vwap} (${data?.methodBreakdowns.pullback_vwap.length ?? 0})`,
                  },
                  {
                    id: 'qtr_blowup_live',
                    label: `${TRADE_DESK_METHOD_LABELS.qtr_blowup_live} (${data?.methodBreakdowns.qtr_blowup_live.length ?? 0})`,
                  },
                ] as Array<{ id: MethodFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMethodFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium whitespace-nowrap transition-colors ${
                    methodFilter === f.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
              {data?.alphaHighlights && (
                <div className="hidden xl:inline-flex items-center gap-2 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Avg Net T1{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {fmtPct(data.alphaHighlights.avgNetT1Pct)}
                    </strong>
                  </span>
                  {data.alphaHighlights.topProfitEdgeSymbol && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Top EV{' '}
                        <strong className="text-blue-600 dark:text-blue-400">
                          {data.alphaHighlights.topProfitEdgeSymbol}
                        </strong>{' '}
                        ({data.alphaHighlights.topProfitEfficiencyScore?.toFixed(0)}/100)
                      </span>
                    </>
                  )}
                </div>
              )}
              <label className="inline-flex items-center gap-1.5">
                <span>Sort</span>
                <select
                  value={buySortMode}
                  onChange={(e) => setBuySortMode(e.target.value as BuySortMode)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium text-[11px]"
                >
                  <option value="confidence">Confidence % (Gated)</option>
                  <option value="confluence">Confluence Score</option>
                  <option value="profit_efficiency">Profit Efficiency</option>
                  <option value="net_rr">Best Net R:R</option>
                  <option value="net_t1">Highest Net T1 %</option>
                  <option value="broker_flow">Smart Broker + FS Flow</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span>Min Score</span>
                <select
                  value={minConfluence}
                  onChange={(e) => setMinConfluence(Number(e.target.value))}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                >
                  <option value={0}>All</option>
                  <option value={30}>&ge; 30</option>
                  <option value={45}>&ge; 45</option>
                  <option value={60}>&ge; 60</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={breakoutOnly}
                  onChange={(e) => setBreakoutOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Breakout / Near {horizonLabel} High</span>
              </label>
            </div>
          </div>

          {/* Alpha Playbook Precision Filter Strip */}
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Alpha Filters:</span>
            <div className="inline-flex flex-wrap p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 gap-0.5">
              {(
                [
                  { id: 'ALL', label: 'All Setups' },
                  {
                    id: 'VCP',
                    label: `VCP Tight Coils (${data?.alphaHighlights?.vcpCoilCount ?? 0})`,
                  },
                  {
                    id: 'VWAP_PULLBACK',
                    label: `VWAP Inst. Pullbacks (${data?.alphaHighlights?.vwapPullbackCount ?? 0})`,
                  },
                  {
                    id: 'CATALYST',
                    label: `Qtr Blow-Up + Corp Action (${data?.alphaHighlights?.catalystBlowUpCount ?? 0})`,
                  },
                ] as Array<{ id: AlphaPlaybookFilter; label: string }>
              ).map((af) => (
                <button
                  key={af.id}
                  type="button"
                  onClick={() => setAlphaFilter(af.id)}
                  className={`px-2.5 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                    alphaFilter === af.id
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {af.label}
                </button>
              ))}
            </div>
          </div>

          {loading && !data ? (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              Computing {horizonLabel} Floor Sheet VWAP, Net Accumulation, incremental trends, and multi-factor setups…
            </div>
          ) : buyScripts.length === 0 ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
              No BUY scripts match your active Style, Method, and Score filters. Try switching Style to &ldquo;All Styles&rdquo; or lowering Min Score.
            </div>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/60">
                      <th className="py-2.5 px-3 font-medium">Script &amp; Position/Momentum</th>
                      <th className="py-2.5 px-3 font-medium">Confluence &amp; 7D Staircase</th>
                      <th className="py-2.5 px-3 font-medium text-right">LTP / FS VWAP / Spread</th>
                      <th className="py-2.5 px-3 font-medium text-right">{horizonLabel} Trend, Turn &amp; Net Acc</th>
                      <th className="py-2.5 px-3 font-medium text-right">Tech &amp; Fundamental / P5</th>
                      <th className="py-2.5 px-3 font-medium text-right">Entry / SL / Targets</th>
                      <th className="py-2.5 px-3 font-medium text-right">Size &amp; Trade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {buyScripts.map((rec) => {
                      const isOpen = expandedSymbol === rec.symbol;
                      const isBuying = buyingSymbol === rec.symbol;
                      const tr = rec.trendSignals;
                      return (
                        <React.Fragment key={`${rec.methodId}-${rec.symbol}`}>
                          <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1">
                                <WatchlistStarButton symbol={rec.symbol} size="xs" />
                                <button
                                  type="button"
                                  onClick={() => onInspectSymbol(rec.symbol)}
                                  className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                  {rec.symbol}
                                </button>
                                <span
                                  className={`text-[10px] font-mono font-semibold ${
                                    tr?.tradingStyle === 'BOTH'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : tr?.tradingStyle === 'MOMENTUM'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-blue-600 dark:text-blue-400'
                                  }`}
                                >
                                  {tr?.tradingStyle === 'BOTH'
                                    ? 'POS+MOM'
                                    : tr?.tradingStyle === 'MOMENTUM'
                                      ? 'MOMENTUM'
                                      : 'POSITION'}
                                </span>
                              </div>
                              <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate max-w-[190px]">
                                {rec.classicalVolumeBreakout?.triggered
                                  ? rec.classicalVolumeBreakout.patternKind
                                  : tr?.trendArchetype ?? rec.methodLabel}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate max-w-[190px]">
                                {rec.sector} · {rec.expectedHoldingPeriod ?? '4–12 Sessions'} ·{' '}
                                <span
                                  className={`font-mono font-semibold ${
                                    rec.fundamental.hasData
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  Fund: {rec.fundamental.hasData ? 'Yes' : 'No'}
                                </span>
                              </div>
                            </td>

                            <td className="py-2.5 px-3 min-w-[175px]">
                              <div className="flex items-center justify-between font-mono tabular-nums">
                                <div className="flex items-baseline gap-1.5">
                                  <span
                                    className={`font-bold text-sm ${
                                      (rec.confidencePct ?? 0) >= 90
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : (rec.confidencePct ?? 0) >= 75
                                          ? 'text-blue-600 dark:text-blue-400'
                                          : 'text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    {(rec.confidencePct ?? rec.confluenceScore).toFixed(0)}% Conf
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    ({rec.confluenceScore.toFixed(0)})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setExpandedSymbol(isOpen ? null : rec.symbol)}
                                  className="text-[10px] text-slate-500 hover:text-blue-600 inline-flex items-center gap-0.5"
                                >
                                  <span>Intel</span>
                                  {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2">
                                <DailyTrendHeatmap bars={tr?.dailyBars} />
                                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                  PA {rec.priceAction?.score.toFixed(0) ?? '—'} · CB {rec.classicalVolumeBreakout?.score.toFixed(0) ?? '—'}
                                </span>
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                Rs {rec.live.ltp.toFixed(1)}{' '}
                                <span
                                  className={
                                    rec.live.changePct >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }
                                >
                                  {fmtPct(rec.live.changePct)}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                VWAP {tr?.effectiveVwap ? `Rs ${tr.effectiveVwap.toFixed(1)}` : '—'}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {tr?.vwapSpreadPct !== null && tr?.vwapSpreadPct !== undefined
                                  ? `${fmtPct(tr.vwapSpreadPct)} (${tr.vwapSource === 'FloorSheet_ND' ? `${lookbackDays}D FS` : tr.vwapSource === 'FloorSheet_1D' ? '1D FS' : 'Live'})`
                                  : `Cls ${rec.live.closePosPct.toFixed(0)}%`}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-amber-600 dark:text-amber-400">
                                {horizonLabel} {fmtPct(tr?.windowReturnPct)} · {rec.live.rvolN.toFixed(2)}x RVOL
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                {tr?.priceUpStreak ?? 0}D↑ Px · Turn {fmtPct(tr?.turnoverTrendPct, 0)} ({tr?.turnoverIncrementalStreak ?? 0}D↑)
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {tr?.windowNetAccCr !== null && tr?.windowNetAccCr !== undefined
                                  ? `Net ${fmtFlowCr(tr.windowNetAccCr)} · NAS ${tr.windowAvgNas?.toFixed(0) ?? '—'}`
                                  : `Rs ${rec.live.turnoverCr.toFixed(2)} Cr Turn`}
                                {rec.phase2 ? ` · CAI ${rec.phase2.cai.toFixed(0)}` : ''}
                              </div>
                              {rec.profitEdge && rec.profitEdge.topBuyerBrokers.length > 0 && (
                                <div className="text-[10px] text-blue-600 dark:text-blue-400">
                                  Top #{rec.profitEdge.topBuyerBrokers[0].brokerId} ({rec.profitEdge.topBuyerBrokers[0].sharePct.toFixed(0)}% @ {rec.profitEdge.topBuyerBrokers[0].avgRate.toFixed(0)})
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div>
                                RSI {rec.technical.rsi14 !== null ? rec.technical.rsi14.toFixed(0) : '—'}
                                {' · '}
                                {rec.technical.emaAligned ? 'EMA↑↑' : rec.technical.aboveEma20 ? '>EMA20' : '<EMA20'}
                              </div>
                              <div
                                className={`text-[11px] ${
                                  (rec.fundamental.marginOfSafetyPct ?? 0) >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {rec.fundamental.hasData
                                  ? `MOS ${fmtPct(rec.fundamental.marginOfSafetyPct, 0)} · ${rec.fundamental.comingQuarterDirection}`
                                  : 'Price/Flow Setup'}
                              </div>
                              {rec.decisionDashboard && (
                                <div className="text-[10px] text-slate-600 dark:text-slate-300">
                                  {rec.decisionDashboard.valuationInsights.valuationStatus}
                                  {rec.decisionDashboard.fundamentalPerformance.pegRatio !== null
                                    ? ` · PEG ${rec.decisionDashboard.fundamentalPerformance.pegRatio.toFixed(1)}x`
                                    : ''}
                                  {rec.decisionDashboard.industryBenchmark.rank !== null
                                    ? ` · #${rec.decisionDashboard.industryBenchmark.rank}/${rec.decisionDashboard.industryBenchmark.rankedCompaniesCount}`
                                    : ''}
                                </div>
                              )}
                              {rec.phase5Intel && (
                                <div className="text-[10px] text-blue-600 dark:text-blue-400">
                                  P5 +{rec.phase5Intel.bullFactsCount + rec.phase5Intel.positiveNewsCount} / -{rec.phase5Intel.bearFactsCount + rec.phase5Intel.negativeNewsCount}
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <div className="text-slate-900 dark:text-slate-100">
                                E {rec.plan.entryZoneLow.toFixed(0)}–{rec.plan.entryZoneHigh.toFixed(0)}
                              </div>
                              <div className="text-[11px]">
                                <span className="text-rose-600 dark:text-rose-400">SL {rec.plan.stopLoss}</span>
                                {' · '}
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  T1 {rec.plan.target1}
                                  {rec.profitEdge ? ` (${fmtPct(rec.profitEdge.netT1Pct)})` : ''}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500">
                                T2 {rec.plan.target2}
                                {rec.profitEdge ? ` (${fmtPct(rec.profitEdge.netT2Pct)})` : ''} · Net{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                  {rec.plan.netRr !== null ? `${rec.plan.netRr.toFixed(2)}R` : '—'}
                                </strong>
                              </div>
                              {rec.profitEdge && (
                                <div className="text-[10px] text-slate-400">
                                  BE Rs {rec.profitEdge.breakevenExitPrice.toFixed(1)} (+{rec.profitEdge.feeHurdlePct.toFixed(1)}% fee)
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 text-right">
                              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                                {rec.plan.suggestedShares} kitta · {fmtNpr(rec.plan.allocatedCapitalNpr)}
                              </div>
                              <div className="inline-flex items-center gap-1 justify-end">
                                <button
                                  type="button"
                                  disabled={isBuying}
                                  onClick={() => void handleOneClickPaperBuy(rec)}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-medium whitespace-nowrap"
                                  title={`1-Click Paper Buy tagged as ${rec.methodLabel}`}
                                >
                                  {isBuying ? 'Buying…' : 'Paper Buy'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onAddHolding(rec)}
                                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                  title="Add to MeroShare Holdings"
                                >
                                  <Plus className="w-3 h-3 inline mr-0.5" />
                                  Hold
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onInspectInAnalyzer(rec.symbol)}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                                  title="Open in Auto Analyzer"
                                >
                                  <Crosshair className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenValuation(rec.symbol)}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                                  title="Open Valuation Dossier"
                                >
                                  <CandlestickChart className="w-3.5 h-3.5" />
                                </button>
                                {onOpenRiskModal && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenRiskModal(rec.symbol)}
                                    className="p-1 rounded border border-slate-200 dark:border-slate-700 text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    title="Risk Analysis & Recent News"
                                  >
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {isOpen && (
                            <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                              <td colSpan={7} className="px-4 py-3 text-xs space-y-2">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div>
                                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                      Multi-Horizon &amp; All-Intelligence Evidence ({rec.symbol})
                                    </div>
                                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                                      {rec.reasons.map((r, i) => (
                                        <li key={i}>{r}</li>
                                      ))}
                                      {rec.phase5Intel?.corporateActionNote && (
                                        <li>Corporate Action: {rec.phase5Intel.corporateActionNote}</li>
                                      )}
                                      <li>
                                        Expected Profit @ T1: <strong className="font-mono">{fmtNpr(rec.plan.expectedProfitAtT1Npr)}</strong> · Max Risk @ SL: <strong className="font-mono">{fmtNpr(rec.plan.maxRiskAtSlNpr)}</strong>
                                      </li>
                                    </ul>
                                  </div>
                                  <div>
                                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                                      1D / 2D / 3D / 5D / 1W Returns, FS VWAP &amp; Levels
                                    </div>
                                    <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 space-y-0.5">
                                      {tr && (
                                        <div>
                                          1D {fmtPct(tr.ret1dPct)} · 2D {fmtPct(tr.ret2dPct)} · 3D {fmtPct(tr.ret3dPct)} · 5D {fmtPct(tr.ret5dPct)} · 1W {fmtPct(tr.ret7dPct)}
                                        </div>
                                      )}
                                      <div>
                                        {horizonLabel} High: Rs {rec.historyN.prevNDayHigh ?? '—'} · Support: Rs {rec.technical.nearestSupport ?? '—'} · Res: Rs {rec.technical.nearestResistance ?? '—'} · ATR {rec.technical.atr14 ?? '—'}
                                      </div>
                                      {rec.phase2 && (
                                        <div>
                                          Phase-2: {rec.phase2.earlyBreakoutStage} · CAI {rec.phase2.cai.toFixed(0)} · Readiness {rec.phase2.breakoutReadiness.toFixed(0)} · Absorption {rec.phase2.supplyAbsorption.toFixed(0)}
                                        </div>
                                      )}
                                      {rec.profitEdge && (
                                        <div className="pt-1 text-emerald-700 dark:text-emerald-300">
                                          3-Stage Scale-Out (50/30/20): {rec.profitEdge.scaleOut.breakevenMoveNote} Scaled T2 Total: {fmtNpr(rec.profitEdge.scaleOut.totalScaledProfitAtT2Npr)} · Trail Stop Rs {rec.profitEdge.scaleOut.trailingStopPrice.toFixed(1)} (Eff {rec.profitEdge.profitEfficiencyScore.toFixed(0)}/100)
                                        </div>
                                      )}
                                      {rec.profitEdge && rec.profitEdge.topBuyerBrokers.length > 0 && (
                                        <div className="text-blue-600 dark:text-blue-400">
                                          Top Buyer Brokers:{' '}
                                          {rec.profitEdge.topBuyerBrokers
                                            .map((b) => `#${b.brokerId} (${b.sharePct.toFixed(0)}% @ Rs ${b.avgRate.toFixed(1)})`)
                                            .join(' · ')}
                                        </div>
                                      )}
                                      {rec.riskNotes.length > 0 && (
                                        <div className="text-amber-600 dark:text-amber-400 font-sans pt-0.5">
                                          Watch: {rec.riskNotes.join(' ')}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <StockDecisionDashboardSection
                                  recommendation={rec}
                                  onInspectSymbol={onInspectSymbol}
                                  lookbackDays={lookbackDays}
                                  defaultExpanded
                                />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: AAJA BECHNU PARNE — 1D..ND SELL / PROFIT-BOOK / DISTRIBUTION SCRIPTS */}
      {showSell && (
        <div className="border border-rose-200 dark:border-rose-900/60 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-rose-200/80 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Aaja Bechnu Parne — {horizonLabel} SELL / Profit-Book / Distribution ({sellList.length})
                </h4>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Tracks {horizonLabel} momentum dumps, positional distribution, below-FS-VWAP weakness, negative Net Flow, rising red turnover, Phase-2 Dump Alerts, and your portfolio SL/Target triggers.
              </p>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setSellFilterMode('all')}
                className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                  sellFilterMode === 'all'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                All Sell Signals ({data?.todaysSellScripts.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setSellFilterMode('held_only')}
                className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                  sellFilterMode === 'held_only'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                My Held / Paper Only ({data?.heldSellAlertsCount ?? 0})
              </button>
            </div>
          </div>

          {sellList.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              {sellFilterMode === 'held_only'
                ? 'None of your MeroShare holdings or open paper positions triggered a sell/exit warning.'
                : 'No heavy distribution or sell alerts match the active style filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/60">
                    <th className="py-2.5 px-3 font-medium">Script &amp; Exit Style</th>
                    <th className="py-2.5 px-3 font-medium">Sell Score &amp; 7D Heat</th>
                    <th className="py-2.5 px-3 font-medium text-right">LTP / FS VWAP / Spread</th>
                    <th className="py-2.5 px-3 font-medium text-right">{horizonLabel} Trend &amp; Net Dist</th>
                    <th className="py-2.5 px-3 font-medium text-right">Tech &amp; Fundamental Risk</th>
                    <th className="py-2.5 px-3 font-medium text-right">Exit Zone &amp; Hard Stop</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sellList.map((item) => {
                    const isOpen = expandedSellSymbol === item.symbol;
                    const isClosing = item.paperPositionId && closingPaperId === item.paperPositionId;
                    const tr = item.trendSignals;
                    return (
                      <React.Fragment key={`sell-${item.symbol}`}>
                        <tr
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top ${
                            item.isUserHolding || item.isPaperOpen ? 'bg-rose-50/30 dark:bg-rose-950/10' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <WatchlistStarButton symbol={item.symbol} size="xs" />
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(item.symbol)}
                                className="font-mono font-bold text-rose-600 dark:text-rose-400 hover:underline"
                              >
                                {item.symbol}
                              </button>
                              <span className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                                {tr?.tradingStyle === 'BOTH'
                                  ? 'POS+MOM EXIT'
                                  : tr?.tradingStyle === 'MOMENTUM'
                                    ? 'MOM DUMP'
                                    : 'POS UNWIND'}
                              </span>
                              {item.isUserHolding && (
                                <span className="text-[10px] font-mono font-bold text-blue-600 dark:text-blue-400">
                                  · HELD {item.heldShares}
                                </span>
                              )}
                              {item.isPaperOpen && (
                                <span className="text-[10px] font-mono font-bold text-amber-600 dark:text-amber-400">
                                  · PAPER
                                </span>
                              )}
                            </div>
                            <div
                              className={`text-[11px] font-semibold ${
                                item.actionLabel === 'STRONG SELL / EXIT'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : item.actionLabel === 'PROFIT BOOK / TRIM'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              {item.actionLabel}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-[190px]">
                              {item.sector}
                              {item.heldAvgPrice ? ` · Avg Rs ${item.heldAvgPrice}` : ''}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 min-w-[160px]">
                            <div className="flex items-center justify-between font-mono tabular-nums">
                              <span className="font-bold text-sm text-rose-600 dark:text-rose-400">
                                {item.sellScore.toFixed(0)}/100
                              </span>
                              <button
                                type="button"
                                onClick={() => setExpandedSellSymbol(isOpen ? null : item.symbol)}
                                className="text-[10px] text-slate-500 hover:text-rose-600 inline-flex items-center gap-0.5"
                              >
                                <span>Intel</span>
                                {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            </div>
                            <DailyTrendHeatmap bars={tr?.dailyBars} />
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              Rs {item.live.ltp.toFixed(1)}{' '}
                              <span className={item.live.changePct >= 0 ? 'text-emerald-600' : 'text-rose-600 dark:text-rose-400'}>
                                {fmtPct(item.live.changePct)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              VWAP {tr?.effectiveVwap ? `Rs ${tr.effectiveVwap.toFixed(1)}` : '—'}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {tr?.vwapSpreadPct !== null && tr?.vwapSpreadPct !== undefined
                                ? `${fmtPct(tr.vwapSpreadPct)} vs VWAP · Cls ${item.live.closePosPct.toFixed(0)}%`
                                : `Cls ${item.live.closePosPct.toFixed(0)}%`}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-rose-600 dark:text-rose-400">
                              {horizonLabel} {fmtPct(tr?.windowReturnPct)} · {tr?.priceDownStreak ?? 0}D↓
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              Turn {fmtPct(tr?.turnoverTrendPct, 0)} · {item.live.rvolN.toFixed(2)}x RVOL
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {tr?.windowNetAccCr !== null && tr?.windowNetAccCr !== undefined
                                ? `Net ${fmtFlowCr(tr.windowNetAccCr)} · DRS ${item.floorSheetPhase2.drs?.toFixed(0) ?? '—'}`
                                : item.floorSheetPhase2.cdi !== null
                                  ? `CDI ${item.floorSheetPhase2.cdi.toFixed(0)} · Dump ${item.floorSheetPhase2.dumpProbability?.toFixed(0)}%`
                                  : `Rs ${item.live.turnoverCr.toFixed(2)} Cr Turn`}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div>
                              RSI {item.technical.rsi14?.toFixed(0) ?? '—'} · {item.technical.aboveEma20 ? '>EMA20' : '<EMA20'}
                            </div>
                            <div className="text-[11px] text-rose-600 dark:text-rose-400">
                              {item.fundamentalRisk.comingQuarterDirection} · MOS {fmtPct(item.fundamentalRisk.marginOfSafetyPct, 0)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {item.fundamentalRisk.lockInOverhangFlag
                                ? 'Lock-in Overhang'
                                : item.fundamentalRisk.regulatoryStanding === 'Alert'
                                  ? 'Regulatory Alert'
                                  : item.fundamentalRisk.verdict}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">
                              Exit {item.exitPlan.idealExitZoneLow.toFixed(0)}–{item.exitPlan.idealExitZoneHigh.toFixed(0)}
                            </div>
                            <div className="text-[11px] text-rose-600 dark:text-rose-400">
                              Hard Exit &le; {item.exitPlan.hardExitTrigger.toFixed(1)}
                            </div>
                            {item.exitPlan.estimatedNetPnlPct !== null && (
                              <div
                                className={`text-[10px] font-semibold ${
                                  item.exitPlan.estimatedNetPnlPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                Est P&amp;L {fmtPct(item.exitPlan.estimatedNetPnlPct)}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1 justify-end">
                              {item.isPaperOpen && item.paperPositionId && (
                                <button
                                  type="button"
                                  disabled={Boolean(isClosing)}
                                  onClick={() => void handleClosePaper(item)}
                                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-[11px] font-medium whitespace-nowrap"
                                >
                                  {isClosing ? 'Closing…' : 'Close Paper'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onInspectInAnalyzer(item.symbol)}
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                                title="Open in Auto Analyzer"
                              >
                                <Crosshair className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenValuation(item.symbol)}
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                                title="Open Valuation Dossier"
                              >
                                <CandlestickChart className="w-3.5 h-3.5" />
                              </button>
                              {onOpenRiskModal && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRiskModal(item.symbol)}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title="Risk Analysis & Recent News"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-rose-50/40 dark:bg-rose-950/20">
                            <td colSpan={7} className="px-4 py-3 text-xs space-y-1.5">
                              <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                                {horizonLabel} Sell / Exit Evidence ({item.symbol})
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                                {item.sellReasons.map((r, i) => (
                                  <li key={i}>{r}</li>
                                ))}
                                {tr && (
                                  <li className="font-mono">
                                    1D {fmtPct(tr.ret1dPct)} · 2D {fmtPct(tr.ret2dPct)} · 3D {fmtPct(tr.ret3dPct)} · 5D {fmtPct(tr.ret5dPct)} · 1W {fmtPct(tr.ret7dPct)}
                                  </li>
                                )}
                                {item.phase5BearishNote && (
                                  <li>Phase-5 Financial Archive Risk: {item.phase5BearishNote}</li>
                                )}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
        </div>
      )}

      {data && data.limitations.length > 0 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Note: {data.limitations.join(' ')}
        </p>
      )}
    </div>
  );
};
