import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  BellRing,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  Download,
  FileBarChart2,
  FileText,
  Globe,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  FundamentalMenuBar,
  type FundamentalMenuId,
} from '../components/FundamentalMenuBar';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';
import { useSessionMode } from '../context/SessionModeContext';
import { usePortfolioDesk } from '../hooks/usePortfolioDesk';
import type {
  MarketCapCategory,
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlyVerdict,
  SniperWatchItem,
} from '../types/quarterlyReports';

interface QuarterlyReportsViewProps {
  equityOnly: boolean;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol?: string) => void;
  onOpenAnnualReports: (symbol?: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

type ColumnLens = 'overview' | 'growth' | 'pnl' | 'balance' | 'all';

type SortKey =
  | 'symbol'
  | 'periodLabel'
  | 'ltp'
  | 'marketCapCr'
  | 'paidUpCapitalCr'
  | 'verdict'
  | 'undervaluedScore'
  | 'revenueCr'
  | 'operatingProfitCr'
  | 'ebitCr'
  | 'depreciationCr'
  | 'interestExpenseCr'
  | 'netProfitCr'
  | 'operatingMarginPct'
  | 'netMarginPct'
  | 'eps'
  | 'roePct'
  | 'roaPct'
  | 'roicPct'
  | 'ocfCr'
  | 'capexCr'
  | 'fcfCr'
  | 'ownerEarningsCr'
  | 'dividendYieldPct'
  | 'payoutRatioPct'
  | 'netWorthCr'
  | 'totalAssetsCr'
  | 'totalLiabilitiesCr'
  | 'reservesCr'
  | 'retainedEarningsCr'
  | 'bvps'
  | 'totalDebtCr'
  | 'cashCr'
  | 'currentAssetsCr'
  | 'currentLiabilitiesCr'
  | 'currentRatio'
  | 'debtToEquity'
  | 'depositsCr'
  | 'loansCr'
  | 'cdRatioPct'
  | 'nplPct'
  | 'carPct'
  | 'netPremiumCr'
  | 'claimRatioPct'
  | 'solvencyRatio'
  | 'decision'
  | 'bsRiskFlag'
  | 'estDividendPct'
  | 'impliedYieldPct'
  | 'rePlusNpToCapPct'
  | 'retainedToCapPct'
  | 'growthMomentum'
  | 'revQoq'
  | 'revYoy'
  | 'opQoq'
  | 'opYoy'
  | 'npQoq'
  | 'npYoy'
  | 'epsQoq'
  | 'epsYoy'
  | 'resQoq'
  | 'resYoy'
  | 'retQoq'
  | 'retYoy'
  | 'bvpsQoq'
  | 'bvpsYoy'
  | 'roeQoqDelta'
  | 'nplQoqDelta'
  | 'coreFlag'
  | 'inflection'
  | 'reactionGapPct'
  | 'primaryArchetype'
  | 'earlySignalScore'
  | 'distanceToZonePct'
  | 'drawdown52wPct'
  | 'rsi14'
  | 'ebitdaCr'
  | 'interestCoverage'
  | 'priceToEbitda'
  | 'fcfYieldPct'
  | 'reserveToCapitalRatio'
  | 'netDebtCr'
  | 'pe'
  | 'sectorAvgPe'
  | 'pb'
  | 'marginOfSafetyPct';

type SortDir = 'asc' | 'desc';

type SignalFilter =
  | 'ALL'
  | 'SNIPER_BUY'
  | 'IN_BUY_ZONE'
  | 'NEAR_ZONE'
  | 'HIGH_DIV'
  | 'SECTOR_TOP_3'
  | 'MY_HOLDINGS'
  | 'TTM_ONLY'
  | 'LOW_PE_HIGH_DIV'
  | 'LOW_PE_15'
  | 'HIGH_RE_PAID'
  | 'LOW_PE_HIGH_RE'
  | 'HIGH_DIV_LOW_PB'
  | 'LOW_PE_GROWTH'
  | 'SNIPER_WATCH'
  | 'RISK_ONLY'
  | 'DEBT_RESERVE_RISK'
  | 'FALLING_KNIFE'
  | 'EARLY_ANY'
  | 'EARLY_MULTI'
  | 'ARCH_OP_LEV'
  | 'ARCH_RESERVE'
  | 'ARCH_QUALITY'
  | 'ARCH_CASH'
  | 'ARCH_DIVERGENCE'
  | 'UNCROWDED'
  | 'TURNAROUND'
  | 'CORE_ONLY'
  | 'AVOID_TRAPS'
  | 'BELOW_OWN_BAND';

const SIGNAL_FILTER_HELP: Record<SignalFilter, { tone: 'neutral' | 'buy' | 'risk' | 'info'; text: string }> = {
  ALL: { tone: 'neutral', text: 'Sabai reported companies — Green = Buy/Strong, Blue = Watch, Red = Risk / Avoid.' },
  SNIPER_BUY: { tone: 'buy', text: 'Ready to Buy (Low Risk): Fair value/support zone bhitra, clean BS (no neg. reserve/high debt), ra falling knife haina.' },
  IN_BUY_ZONE: { tone: 'buy', text: 'In Buy Zone: Price target buy band bhitra cha (trap & hard-risk stocks auto-blocked).' },
  NEAR_ZONE: { tone: 'info', text: 'Near Zone (≤8%): Buy zone bhanda 8% samma mathi — watchlist ma rakhna thik.' },
  HIGH_DIV: { tone: 'buy', text: 'Est. Dividend ≥10%: Retained earnings + baki FY net profit / Paid-Up Capital ko aadhar ma ≥10% estimated dividend capacity (neg. reserve blocked).' },
  SECTOR_TOP_3: { tone: 'buy', text: 'Sector Top 3: Harek sector ko top 3 clean stocks (score anusar; Data Anomaly / hard-risk block; sano sector ma ≤half matra) — portfolio diversification ko lagi.' },
  MY_HOLDINGS: { tone: 'info', text: 'My Holdings: Portfolio Trade Desk ma raheka aafno stocks matra — sector weight % ra ranking check garna.' },
  TTM_ONLY: { tone: 'buy', text: '4Q TTM Only: Full 4-quarter consistent EPS (reported/computed TTM or annual Q4) bhayeka stocks matra — 1Q annualized seasonal jump exclude garieko.' },
  LOW_PE_HIGH_DIV: { tone: 'buy', text: 'Lowest P/E + High Div: P/E 0–20x bhitra ra Est. Div ≥10% (wa RE/Paid ≥10%) bhayeka clean stocks — sasto P/E mathi sort garieko.' },
  LOW_PE_15: { tone: 'buy', text: 'Lowest P/E (≤15x): Positive P/E ≤15x ra no Data Anomaly / Negative Reserve / Severe Risk — sabai bhanda sasto P/E mathi.' },
  HIGH_RE_PAID: { tone: 'buy', text: 'High RE / Paid (≥15%): Actual NFRS Retained Earnings ÷ Paid-Up Capital ≥15% (zero NP double-count) — highest mathi.' },
  LOW_PE_HIGH_RE: { tone: 'buy', text: 'Low P/E + RE ≥10%: Sasto P/E (≤20x) ra majbut Retained Earnings buffer (≥10% of Paid-Up) bhayeka stocks.' },
  HIGH_DIV_LOW_PB: { tone: 'buy', text: 'High Div + Low P/B: Est. Div ≥10% ra P/B ≤2.5x — value + dividend combo.' },
  LOW_PE_GROWTH: { tone: 'buy', text: 'Low P/E + Profit↑: P/E ≤20x ra Net Profit YoY positive — cheap growth setups.' },
  SNIPER_WATCH: { tone: 'info', text: 'My Watchlist: Tapai le Crosshair click garera PostgreSQL ma save gareka target stocks.' },
  RISK_ONLY: { tone: 'risk', text: 'RISK — Avoid / Red Flags: Negative reserve, accumulated loss, high debt, weak interest coverage, one-off gain, cash-flow alert, or data anomaly!' },
  DEBT_RESERVE_RISK: { tone: 'risk', text: 'RISK — Neg. Reserve / High Debt: Reserves negative, equity eroded, D/E > 2.5x, or Int. Cov < 1.2x (e.g., UPPER-style solvency risk) — Buy bata block.' },
  FALLING_KNIFE: { tone: 'risk', text: 'RISK — Falling Knives: Price SMA20 & SMA50 tala ra 30d ma heavy drop — ahile najamnu, base baneko kurnu.' },
  AVOID_TRAPS: { tone: 'buy', text: 'Safe Only: Neg. reserve, high debt, one-off gain, cash-flow alert, dilution, ra missing data sabai lukaiyeko.' },
  EARLY_MULTI: { tone: 'info', text: 'Multi-Signal (≥2): Reserve, cash flow, quality, or operating leverage ma 2+ strong signals ekai saath milne clean stocks.' },
  EARLY_ANY: { tone: 'info', text: 'All Early Setups: Kamse kam 1 strong BS/PL undervalued signal bhayeka clean stocks.' },
  ARCH_OP_LEV: { tone: 'info', text: 'Op. Leverage: Depreciation high bhayera EPS sano dekhiyeko tara EBITDA ra interest coverage majbut bhayeka setups.' },
  ARCH_RESERVE: { tone: 'info', text: 'Rich Reserves: Paid-Up bhanda dherai reserve + positive retained earnings + BVPS growth (neg. reserve blocked).' },
  ARCH_QUALITY: { tone: 'info', text: 'Low-Band Quality: Strong ROE/CAR/low NPL leaders afno sasto valuation band ma.' },
  ARCH_CASH: { tone: 'info', text: 'Cash Fortress: High OCF conversion, positive FCF, ra FD rate bhanda ramro cash yield.' },
  ARCH_DIVERGENCE: { tone: 'info', text: 'Under-Reacted Value: Profit badhyo tara price 60d ma dherai badeko chaina + smart broker / MoS support.' },
  UNCROWDED: { tone: 'info', text: 'Uncrowded Gap: Earnings YoY ra 60d price return bich thulo positive gap.' },
  TURNAROUND: { tone: 'info', text: 'Turnaround: Loss bata profit ma aayeko ya lagatar 2+ quarters EPS/Revenue badheko.' },
  CORE_ONLY: { tone: 'info', text: 'Core-Driven: Non-core / one-off haina, real operating profit ra cash flow bata aayeko growth.' },
  BELOW_OWN_BAND: { tone: 'info', text: 'Below Own Band: Aafno pichhillo median P/E or P/B history bhanda sasto trade bhayeko.' },
};

const QUARTER_OPTIONS = ['ALL', 'Q4', 'Q3', 'Q2', 'Q1', 'Annual'] as const;
const CAP_OPTIONS: Array<'ALL' | MarketCapCategory> = ['ALL', 'Low Cap', 'Mid Cap', 'High Cap', 'Unknown'];
const VERDICT_OPTIONS: Array<'ALL' | QuarterlyVerdict> = [
  'ALL',
  'Undervalued & Improving',
  'Improving Watch',
  'Fair / Mixed',
  'Weak / Overvalued',
  'Insufficient Data',
];

function fmtOpt(v: number | null | undefined, suffix = '', digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

function fmtCr(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return `${v.toFixed(0)} Cr`;
  return `${v.toFixed(digits)} Cr`;
}

function fmtCapCr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (v >= 1000) return `${v.toFixed(0)} Cr`;
  return `${v.toFixed(1)} Cr`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function pctTone(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'text-slate-500 dark:text-slate-400';
  if (v >= 10) return 'text-emerald-700 dark:text-emerald-400';
  if (v > 0) return 'text-emerald-600/80 dark:text-emerald-400/80';
  if (v <= -10) return 'text-red-700 dark:text-red-400';
  if (v < 0) return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-600 dark:text-slate-300';
}

function verdictTone(verdict: QuarterlyVerdict): string {
  switch (verdict) {
    case 'Undervalued & Improving':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Improving Watch':
      return 'text-blue-700 dark:text-blue-400';
    case 'Fair / Mixed':
      return 'text-slate-700 dark:text-slate-300';
    case 'Weak / Overvalued':
      return 'text-red-700 dark:text-red-400';
    case 'Insufficient Data':
      return 'text-slate-500 dark:text-slate-400';
  }
}

function capCategoryTone(cat: MarketCapCategory): string {
  if (cat === 'High Cap') return 'text-blue-700 dark:text-blue-400';
  if (cat === 'Mid Cap') return 'text-slate-700 dark:text-slate-300';
  if (cat === 'Low Cap') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-400 dark:text-slate-500';
}

function coreFlagTone(flag: string): string {
  if (flag === 'Core-Driven') return 'text-emerald-700 dark:text-emerald-400';
  if (flag === 'One-Off Risk' || flag === 'Cash-Flow Alert' || flag === 'Data Anomaly') {
    return 'text-red-700 dark:text-red-400';
  }
  if (flag === 'Mixed') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

function archetypeStatusTone(status: string): string {
  if (status === 'Strong') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'Developing') return 'text-blue-700 dark:text-blue-400';
  if (status === 'Weak') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-400 dark:text-slate-500';
}

function isBfi(group: string): boolean {
  return group === 'Banking' || group === 'Microfinance';
}

function csvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getSortValue(r: QuarterlyReportRow, key: SortKey): string | number | null {
  switch (key) {
    case 'symbol':
      return r.symbol;
    case 'periodLabel':
      return r.periodLabel;
    case 'verdict':
      return r.verdict;
    case 'decision':
      return r.decision === 'BUY' ? 4 : r.decision === 'WATCH' ? 3 : r.decision === 'WAIT' ? 2 : 1;
    case 'bsRiskFlag':
      return r.balanceSheetRisk.flag === 'Healthy'
        ? 5
        : r.balanceSheetRisk.flag === 'Watch'
          ? 4
          : r.balanceSheetRisk.flag === 'Unavailable'
            ? 3
            : r.balanceSheetRisk.flag === 'Debt Stress' || r.balanceSheetRisk.flag === 'Negative Reserve'
              ? 2
              : 1;
    case 'estDividendPct':
      return r.dividendCapacity.estDividendPct;
    case 'impliedYieldPct':
      return r.dividendCapacity.impliedYieldPct;
    case 'rePlusNpToCapPct':
      return r.dividendCapacity.rePlusNpToCapPct;
    case 'retainedToCapPct':
      return r.dividendCapacity.retainedToCapPct;
    case 'growthMomentum': {
      const m = r.periodGrowth.momentum;
      return m === 'Turnaround' ? 6 : m === 'Accelerating' ? 5 : m === 'Recovering' ? 4 : m === 'Mixed' ? 3 : m === 'Slowing' ? 2 : m === 'Contracting' ? 1 : 0;
    }
    case 'revQoq':
      return r.periodGrowth.revenue.qoqPct;
    case 'revYoy':
      return r.periodGrowth.revenue.yoyPct;
    case 'opQoq':
      return r.periodGrowth.operatingProfit.qoqPct;
    case 'opYoy':
      return r.periodGrowth.operatingProfit.yoyPct;
    case 'npQoq':
      return r.periodGrowth.netProfit.qoqPct;
    case 'npYoy':
      return r.periodGrowth.netProfit.yoyPct;
    case 'epsQoq':
      return r.periodGrowth.eps.qoqPct;
    case 'epsYoy':
      return r.periodGrowth.eps.yoyPct;
    case 'resQoq':
      return r.periodGrowth.reserves.qoqPct;
    case 'resYoy':
      return r.periodGrowth.reserves.yoyPct;
    case 'retQoq':
      return r.periodGrowth.retainedEarnings.qoqPct;
    case 'retYoy':
      return r.periodGrowth.retainedEarnings.yoyPct;
    case 'bvpsQoq':
      return r.periodGrowth.bvps.qoqPct;
    case 'bvpsYoy':
      return r.periodGrowth.bvps.yoyPct;
    case 'roeQoqDelta':
      return r.periodGrowth.roePct.qoqDelta;
    case 'nplQoqDelta':
      return r.periodGrowth.nplPct.qoqDelta;
    case 'coreFlag':
      return r.coreQuality.flag;
    case 'inflection':
      return r.inflection.label;
    case 'reactionGapPct':
      return r.reactionBroker.reactionGapPct;
    case 'primaryArchetype':
      return r.primaryArchetype;
    case 'earlySignalScore':
      return r.earlySignalScore;
    case 'distanceToZonePct':
      return r.buyZone.distanceToZonePct;
    case 'drawdown52wPct':
      return r.buyZone.drawdown52wPct;
    case 'rsi14':
      return r.buyZone.rsi14;
    case 'ebitdaCr':
      return r.derivedRatios.ebitdaCr;
    case 'interestCoverage':
      return r.derivedRatios.interestCoverage;
    case 'priceToEbitda':
      return r.derivedRatios.priceToEbitda;
    case 'fcfYieldPct':
      return r.derivedRatios.fcfYieldPct;
    case 'reserveToCapitalRatio':
      return r.derivedRatios.reserveToCapitalRatio;
    case 'netDebtCr':
      return r.derivedRatios.netDebtCr;
    default:
      return r[key];
  }
}

function decisionBadgeCls(decision: string): string {
  if (decision === 'BUY') return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  if (decision === 'WATCH') return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';
  if (decision === 'AVOID') return 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800';
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

function bsRiskTone(flag: string): string {
  if (flag === 'Healthy') return 'text-emerald-700 dark:text-emerald-400';
  if (flag === 'Watch') return 'text-amber-700 dark:text-amber-400';
  if (flag === 'Negative Reserve' || flag === 'Debt Stress' || flag === 'Severe Risk') {
    return 'text-red-700 dark:text-red-400 font-semibold';
  }
  return 'text-slate-400 dark:text-slate-500';
}

function divStatusTone(status: string): string {
  if (status === 'Strong (≥15%)') return 'text-emerald-700 dark:text-emerald-400 font-semibold';
  if (status === 'Moderate (5–15%)') return 'text-blue-700 dark:text-blue-400';
  if (status === 'Blocked') return 'text-red-700 dark:text-red-400 font-semibold';
  return 'text-slate-500 dark:text-slate-400';
}

function growthMomentumCls(momentum: string): string {
  if (momentum === 'Accelerating') return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  if (momentum === 'Turnaround') return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700';
  if (momentum === 'Recovering') return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';
  if (momentum === 'Slowing') return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
  if (momentum === 'Contracting') return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800';
  return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

function fmtSignedPp(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}pp`;
}

function buyZoneTone(status: string, actionTag?: string): string {
  if (actionTag === 'SNIPER BUY ZONE') return 'text-emerald-700 dark:text-emerald-400 font-semibold';
  if (status === 'In Buy Zone') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'Near Buy Zone') return 'text-blue-700 dark:text-blue-400';
  if (status === 'Blocked (Trap)') return 'text-red-700 dark:text-red-400 font-semibold';
  if (status === 'Above Zone') return 'text-slate-600 dark:text-slate-400';
  return 'text-slate-400 dark:text-slate-500';
}

function trendTone(trend: string): string {
  if (trend === 'Base / Stabilizing') return 'text-emerald-700 dark:text-emerald-400';
  if (trend === 'Falling Knife') return 'text-red-700 dark:text-red-400 font-semibold';
  if (trend === 'Deep Oversold') return 'text-amber-700 dark:text-amber-400';
  if (trend === 'Extended') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const QuarterlyReportsView: React.FC<QuarterlyReportsViewProps> = ({
  equityOnly,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onOpenAnnualReports,
  onSelectFundamentalMenu,
}) => {
  const { sessionMode } = useSessionMode();
  const { holdings } = usePortfolioDesk();
  const [data, setData] = useState<QuarterlyReportsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingSnap, setSavingSnap] = useState<boolean>(false);
  const [backfilling, setBackfilling] = useState<boolean>(false);
  const [snapMessage, setSnapMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [lens, setLens] = useState<ColumnLens>('overview');
  const [fyFilter, setFyFilter] = useState<string>('ALL');
  const [quarterFilter, setQuarterFilter] = useState<(typeof QUARTER_OPTIONS)[number]>('ALL');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [verdictFilter, setVerdictFilter] = useState<'ALL' | QuarterlyVerdict>('ALL');
  const [capFilter, setCapFilter] = useState<'ALL' | MarketCapCategory>('ALL');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('ALL');
  const [search, setSearch] = useState<string>('');

  // Numeric filters
  const [minScore, setMinScore] = useState<string>('');
  const [maxPe, setMaxPe] = useState<string>('');
  const [maxPb, setMaxPb] = useState<string>('');
  const [minDiv, setMinDiv] = useState<string>('');
  const [minRePaid, setMinRePaid] = useState<string>('');
  const [minMos, setMinMos] = useState<string>('');
  const [minNpYoy, setMinNpYoy] = useState<string>('');
  const [minRoe, setMinRoe] = useState<string>('');

  const [sortKey, setSortKey] = useState<SortKey>('undervaluedScore');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [rankTooltip, setRankTooltip] = useState<{
    text: string;
    tone: 'top' | 'bottom' | 'neutral';
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!rankTooltip) return;
    const hide = () => setRankTooltip(null);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', hide, { capture: true });
  }, [rankTooltip]);

  const [sniperItems, setSniperItems] = useState<SniperWatchItem[]>([]);
  const [sniperTargetInput, setSniperTargetInput] = useState<string>('');
  const [sniperNoteInput, setSniperNoteInput] = useState<string>('');
  const [sniperSaving, setSniperSaving] = useState<boolean>(false);

  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const tableElRef = useRef<HTMLTableElement | null>(null);
  const syncingScrollRef = useRef<'top' | 'table' | null>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState<number>(0);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);

  const sniperMap = useMemo(() => {
    const map = new Map<string, SniperWatchItem>();
    for (const item of sniperItems) map.set(item.symbol.toUpperCase(), item);
    return map;
  }, [sniperItems]);

  const loadSniperWatchlist = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        equityOnly: String(equityOnly),
        sessionMode,
      });
      const res = await fetch(`/api/fundamental/quarterly-reports/sniper-watchlist?${params.toString()}`);
      if (!res.ok) return;
      const json = await res.json();
      if (Array.isArray(json?.items)) {
        setSniperItems(json.items as SniperWatchItem[]);
      }
    } catch {
      // Non-fatal
    }
  }, [equityOnly, sessionMode]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        equityOnly: String(equityOnly),
        sessionMode,
        fiscalYear: fyFilter,
      });
      const res = await fetch(`/api/fundamental/quarterly-reports?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to load quarterly reports analysis');
      const payload = json as QuarterlyReportsResponse;
      setData(payload);
      setSelectedSymbol((prev) => {
        if (prev && payload.rows.some((r) => r.symbol === prev)) return prev;
        return payload.rows[0]?.symbol ?? null;
      });
      void loadSniperWatchlist();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze quarterly reports');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, sessionMode, fyFilter, loadSniperWatchlist]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleSniperWatch = async (row: QuarterlyReportRow, customTarget?: number | null, customNote?: string | null) => {
    setSniperSaving(true);
    setError(null);
    try {
      const exists = sniperMap.has(row.symbol.toUpperCase());
      if (exists && customTarget === undefined && customNote === undefined) {
        const res = await fetch(`/api/fundamental/quarterly-reports/sniper-watchlist/${encodeURIComponent(row.symbol)}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Failed to remove from Sniper Watchlist');
        setSnapMessage(`Removed ${row.symbol} from Sniper Watchlist (PostgreSQL-synced).`);
      } else {
        const res = await fetch('/api/fundamental/quarterly-reports/sniper-watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: row.symbol,
            targetBuyPrice: customTarget !== undefined ? customTarget : row.buyZone.buyZoneHigh,
            thesisNote: customNote !== undefined ? customNote : row.primaryArchetype !== 'None' ? row.primaryArchetype : row.verdict,
            primaryArchetype: row.primaryArchetype,
            earlySignalScore: row.earlySignalScore,
            alertEnabled: true,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Failed to save Sniper Watchlist item');
        setSnapMessage(`Saved ${row.symbol} to Sniper Watchlist (PostgreSQL-synced).`);
      }
      await loadSniperWatchlist();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sniper Watchlist update failed');
    } finally {
      setSniperSaving(false);
    }
  };

  const removeSniperSymbol = async (symbol: string) => {
    try {
      const res = await fetch(`/api/fundamental/quarterly-reports/sniper-watchlist/${encodeURIComponent(symbol)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      await loadSniperWatchlist();
    } catch {
      // Non-fatal
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'pe' || key === 'pb' || key === 'symbol' || key === 'periodLabel' || key === 'verdict' ? 'asc' : 'desc');
    }
  };

  const applySignalPreset = (id: SignalFilter) => {
    const next: SignalFilter = signalFilter === id && id !== 'ALL' ? 'ALL' : id;
    setSignalFilter(next);
    if (next === 'LOW_PE_HIGH_DIV' || next === 'LOW_PE_15' || next === 'LOW_PE_HIGH_RE' || next === 'LOW_PE_GROWTH') {
      setSortKey('pe');
      setSortDir('asc');
    } else if (next === 'HIGH_RE_PAID') {
      setSortKey('retainedToCapPct');
      setSortDir('desc');
    } else if (next === 'HIGH_DIV' || next === 'HIGH_DIV_LOW_PB') {
      setSortKey('estDividendPct');
      setSortDir('desc');
    } else if (next === 'SECTOR_TOP_3' || next === 'MY_HOLDINGS' || next === 'TTM_ONLY') {
      setSortKey('undervaluedScore');
      setSortDir('desc');
    }
  };

  const resetFilters = () => {
    setFyFilter('ALL');
    setQuarterFilter('ALL');
    setSectorFilter('ALL');
    setVerdictFilter('ALL');
    setCapFilter('ALL');
    setSignalFilter('ALL');
    setSearch('');
    setMinScore('');
    setMaxPe('');
    setMaxPb('');
    setMinDiv('');
    setMinRePaid('');
    setMinMos('');
    setMinNpYoy('');
    setMinRoe('');
    setSortKey('undervaluedScore');
    setSortDir('desc');
  };

  const hasActiveFilters =
    fyFilter !== 'ALL' ||
    quarterFilter !== 'ALL' ||
    sectorFilter !== 'ALL' ||
    verdictFilter !== 'ALL' ||
    capFilter !== 'ALL' ||
    signalFilter !== 'ALL' ||
    search.trim() !== '' ||
    minScore !== '' ||
    maxPe !== '' ||
    maxPb !== '' ||
    minDiv !== '' ||
    minRePaid !== '' ||
    minMos !== '' ||
    minNpYoy !== '' ||
    minRoe !== '';

  const handleSaveSnapshot = async () => {
    setSavingSnap(true);
    setSnapMessage(null);
    setError(null);
    try {
      const res = await fetch('/api/fundamental/quarterly-reports/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equityOnly, sessionMode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Snapshot save failed');
      setSnapMessage(`Saved ${json.savedCount ?? 0} row(s) for ${json.snapshotDate ?? 'today'} (PostgreSQL-synced).`);
      if (json.validation && data) {
        setData({ ...data, validationSummary: json.validation });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save snapshot');
    } finally {
      setSavingSnap(false);
    }
  };

  const handleBackfillHistory = async (targetSymbols?: string[]) => {
    setBackfilling(true);
    setSnapMessage(null);
    setError(null);
    try {
      const res = await fetch('/api/fundamental/quarterly-reports/backfill-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          targetSymbols && targetSymbols.length > 0
            ? { symbols: targetSymbols, maxCompanies: targetSymbols.length }
            : { maxCompanies: 10, maxArticles: 6, maxAnnouncementPages: 2 }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'ShareSansar history sync failed');
      setSnapMessage(
        `ShareSansar History synced: ${json.updated ?? 0}/${json.processed ?? 0} companies updated (+${json.totalRecordsAdded ?? 0} periods). Remaining single-quarter companies: ${json.remainingWithoutHistory ?? 0}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync ShareSansar history');
    } finally {
      setBackfilling(false);
    }
  };

  const portfolioExposure = useMemo(() => {
    const bySymbol = new Map<string, { shares: number; valueNpr: number; weightPct: number }>();
    const bySector = new Map<string, { valueNpr: number; weightPct: number; count: number }>();
    if (holdings.length === 0) {
      return {
        bySymbol,
        bySector,
        sectorList: [] as Array<{ sector: string; valueNpr: number; weightPct: number; count: number }>,
        totalValueNpr: 0,
        uniqueSymbols: 0,
      };
    }
    const rowBySym = new Map<string, QuarterlyReportRow>();
    for (const r of data?.rows ?? []) {
      rowBySym.set(r.symbol.toUpperCase(), r);
    }
    const aggSym = new Map<string, { shares: number; valueNpr: number; sector: string }>();
    let totalValueNpr = 0;
    for (const h of holdings) {
      const sym = h.symbol.trim().toUpperCase();
      if (!sym || !(h.shares > 0)) continue;
      const row = rowBySym.get(sym);
      const price = row?.ltp && row.ltp > 0 ? row.ltp : h.buyPrice;
      const val = h.shares * price;
      if (!(val > 0)) continue;
      totalValueNpr += val;
      const prev = aggSym.get(sym);
      aggSym.set(sym, {
        shares: (prev?.shares ?? 0) + h.shares,
        valueNpr: (prev?.valueNpr ?? 0) + val,
        sector: row?.sector ?? prev?.sector ?? 'Other',
      });
    }
    if (totalValueNpr <= 0) {
      return {
        bySymbol,
        bySector,
        sectorList: [] as Array<{ sector: string; valueNpr: number; weightPct: number; count: number }>,
        totalValueNpr: 0,
        uniqueSymbols: 0,
      };
    }
    for (const [sym, entry] of aggSym.entries()) {
      bySymbol.set(sym, {
        shares: entry.shares,
        valueNpr: entry.valueNpr,
        weightPct: (entry.valueNpr / totalValueNpr) * 100,
      });
      const secPrev = bySector.get(entry.sector) ?? { valueNpr: 0, weightPct: 0, count: 0 };
      const nextVal = secPrev.valueNpr + entry.valueNpr;
      bySector.set(entry.sector, {
        valueNpr: nextVal,
        weightPct: (nextVal / totalValueNpr) * 100,
        count: secPrev.count + 1,
      });
    }
    const sectorList = Array.from(bySector.entries())
      .map(([sector, s]) => ({ sector, ...s }))
      .sort((a, b) => b.weightPct - a.weightPct);
    return {
      bySymbol,
      bySector,
      sectorList,
      totalValueNpr,
      uniqueSymbols: aggSym.size,
    };
  }, [holdings, data?.rows]);

  const isReliableTtm = (r: QuarterlyReportRow) =>
    r.epsSource === 'reported_ttm' || r.epsSource === 'computed_ttm' || r.epsSource === 'annual_filing';

  const sectorRankMap = useMemo(() => {
    const map = new Map<
      string,
      {
        rank: number;
        total: number;
        isTop3: boolean;
        isBottom: boolean;
        isBlockedFromTop: boolean;
        whyLine: string;
      }
    >();
    const allRows = data?.rows ?? [];
    if (allRows.length === 0) return map;
    const bySector = new Map<string, QuarterlyReportRow[]>();
    for (const r of allRows) {
      const list = bySector.get(r.sector) ?? [];
      list.push(r);
      bySector.set(r.sector, list);
    }
    const isBlocked = (r: QuarterlyReportRow) =>
      r.coreQuality.flag === 'Data Anomaly' ||
      r.balanceSheetRisk.isHardRisk ||
      r.balanceSheetRisk.flag === 'Severe Risk' ||
      (r.eps !== null && r.eps <= 0) ||
      (r.netProfitCr !== null && r.netProfitCr <= 0) ||
      r.verdict === 'Weak / Overvalued' ||
      r.verdict === 'Insufficient Data';
    const avgOf = (vals: Array<number | null | undefined>, maxVal?: number): number | null => {
      const clean = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (clean.length === 0) return null;
      const filtered = maxVal !== undefined ? clean.filter((v) => v > 0 && v <= maxVal) : clean;
      const pool = filtered.length > 0 ? filtered : clean;
      return pool.reduce((a, b) => a + b, 0) / pool.length;
    };
    for (const list of bySector.values()) {
      const secAvgPe = avgOf(
        list.map((r) => (r.pe !== null && r.pe > 0 ? r.pe : null)),
        150
      );
      const secAvgPb = avgOf(
        list.map((r) => (r.pb !== null && r.pb > 0 ? r.pb : null)),
        30
      );
      const secAvgRoe = avgOf(list.map((r) => r.roePct));
      const secAvgYield = avgOf(list.map((r) => r.dividendCapacity.impliedYieldPct));
      const sorted = [...list].sort((a, b) => {
        const ab = isBlocked(a) ? 1 : 0;
        const bb = isBlocked(b) ? 1 : 0;
        if (ab !== bb) return ab - bb;
        if (b.undervaluedScore !== a.undervaluedScore) return b.undervaluedScore - a.undervaluedScore;
        if (b.reportQualityScore !== a.reportQualityScore) return b.reportQualityScore - a.reportQualityScore;
        return (b.roePct ?? -999) - (a.roePct ?? -999);
      });
      const total = sorted.length;
      const topCap = total >= 6 ? 3 : total >= 4 ? 2 : total >= 3 ? 1 : 0;
      sorted.forEach((r, idx) => {
        const rank = idx + 1;
        const blocked = isBlocked(r);
        const isTop3 = topCap > 0 && rank <= topCap && !blocked;
        const isBottom = total >= 3 && rank === total;
        const parts: string[] = [];
        if (isTop3) {
          if (r.pe !== null && r.pe > 0 && secAvgPe !== null && secAvgPe > 0 && r.pe <= secAvgPe) {
            const diff = ((r.pe - secAvgPe) / secAvgPe) * 100;
            parts.push(`P/E ${r.pe.toFixed(1)}x (${diff.toFixed(0)}% vs Ind)`);
          }
          if (r.pb !== null && r.pb > 0 && secAvgPb !== null && secAvgPb > 0 && r.pb <= secAvgPb) {
            parts.push(`P/B ${r.pb.toFixed(2)}x (Ind ${secAvgPb.toFixed(2)}x)`);
          }
          if (r.roePct !== null && secAvgRoe !== null && r.roePct >= secAvgRoe) {
            parts.push(`ROE ${r.roePct.toFixed(1)}%`);
          }
          if (
            r.dividendCapacity.impliedYieldPct !== null &&
            secAvgYield !== null &&
            r.dividendCapacity.impliedYieldPct >= secAvgYield &&
            r.dividendCapacity.impliedYieldPct > 0
          ) {
            parts.push(`Yield ${r.dividendCapacity.impliedYieldPct.toFixed(1)}%`);
          }
          if (r.netProfitYoyPct !== null && r.netProfitYoyPct > 0 && parts.length < 4) {
            parts.push(`NP +${r.netProfitYoyPct.toFixed(0)}%`);
          }
          if (parts.length === 0) {
            parts.push(`Quality ${r.reportQualityScore}`);
          }
          parts.push(isReliableTtm(r) ? '4Q TTM' : `⚠ ${r.epsSourceLabel}`);
        } else if (isBottom) {
          if (r.coreQuality.flag === 'Data Anomaly') parts.push('Data Anomaly');
          else if (r.balanceSheetRisk.isHardRisk || r.balanceSheetRisk.flag === 'Severe Risk') {
            parts.push(r.balanceSheetRisk.flag);
          }
          if (r.eps !== null && r.eps < 0) parts.push(`Neg. EPS ${r.eps.toFixed(1)}`);
          else if (r.pe !== null && r.pe > 0 && secAvgPe !== null && r.pe > secAvgPe) {
            const diff = ((r.pe - secAvgPe) / secAvgPe) * 100;
            parts.push(`P/E ${r.pe.toFixed(1)}x (+${diff.toFixed(0)}% vs Ind)`);
          }
          if (r.roePct !== null && secAvgRoe !== null && r.roePct < secAvgRoe) {
            parts.push(`ROE ${r.roePct.toFixed(1)}%`);
          }
          if (r.netProfitYoyPct !== null && r.netProfitYoyPct < 0 && parts.length < 4) {
            parts.push(`NP ${r.netProfitYoyPct.toFixed(0)}%`);
          }
          if (r.dividendCapacity.status === 'Blocked' && parts.length < 4) {
            parts.push('Div Blocked');
          }
          if (parts.length === 0) {
            parts.push(`Lowest score in ${r.sector}`);
          }
        } else {
          if (blocked) {
            parts.push(
              r.coreQuality.flag === 'Data Anomaly'
                ? 'Blocked: Data Anomaly'
                : r.eps !== null && r.eps <= 0
                  ? `Blocked: Neg. EPS ${r.eps.toFixed(2)}`
                  : r.netProfitCr !== null && r.netProfitCr <= 0
                    ? `Blocked: Loss (${r.netProfitCr.toFixed(1)} Cr)`
                    : r.balanceSheetRisk.isHardRisk || r.balanceSheetRisk.flag === 'Severe Risk'
                      ? `Blocked: ${r.balanceSheetRisk.flag}`
                      : `Blocked: ${r.verdict}`
            );
          }
          if (r.pe !== null && r.pe > 0 && secAvgPe !== null && secAvgPe > 0) {
            const diff = ((r.pe - secAvgPe) / secAvgPe) * 100;
            parts.push(`P/E ${r.pe.toFixed(1)}x (${diff > 0 ? '+' : ''}${diff.toFixed(0)}% vs Ind)`);
          }
          if (r.roePct !== null) parts.push(`ROE ${r.roePct.toFixed(1)}%`);
          parts.push(isReliableTtm(r) ? '4Q TTM' : r.epsSourceLabel);
        }
        const prefix = isTop3
          ? `TOP #${rank}/${total}`
          : isBottom
            ? `BOTTOM #${rank}/${total}`
            : `#${rank}/${total}`;
        const whyLine = `${prefix} ${r.sector} · Score ${r.undervaluedScore} · ${parts.slice(0, 4).join(' · ')}`;
        map.set(r.symbol, {
          rank,
          total,
          isTop3,
          isBottom,
          isBlockedFromTop: blocked,
          whyLine,
        });
      });
    }
    return map;
  }, [data?.rows]);

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    const minScoreNum = minScore.trim() !== '' ? Number(minScore) : null;
    const maxPeNum = maxPe.trim() !== '' ? Number(maxPe) : null;
    const maxPbNum = maxPb.trim() !== '' ? Number(maxPb) : null;
    const minDivNum = minDiv.trim() !== '' ? Number(minDiv) : null;
    const minRePaidNum = minRePaid.trim() !== '' ? Number(minRePaid) : null;
    const minMosNum = minMos.trim() !== '' ? Number(minMos) : null;
    const minNpYoyNum = minNpYoy.trim() !== '' ? Number(minNpYoy) : null;
    const minRoeNum = minRoe.trim() !== '' ? Number(minRoe) : null;

    const list = rows.filter((r) => {
      if (quarterFilter !== 'ALL' && r.quarter !== quarterFilter) return false;
      if (sectorFilter !== 'ALL' && r.sector !== sectorFilter) return false;
      if (verdictFilter !== 'ALL' && r.verdict !== verdictFilter) return false;
      if (capFilter !== 'ALL' && r.capCategory !== capFilter) return false;
      if (signalFilter === 'SECTOR_TOP_3' && !sectorRankMap.get(r.symbol)?.isTop3) return false;
      if (signalFilter === 'MY_HOLDINGS' && !portfolioExposure.bySymbol.has(r.symbol.toUpperCase())) return false;
      if (signalFilter === 'TTM_ONLY' && !isReliableTtm(r)) return false;
      if (signalFilter === 'SNIPER_BUY' && r.buyZone.actionTag !== 'SNIPER BUY ZONE') return false;
      if (signalFilter === 'IN_BUY_ZONE' && r.buyZone.status !== 'In Buy Zone') return false;
      if (signalFilter === 'NEAR_ZONE' && r.buyZone.status !== 'Near Buy Zone' && r.buyZone.status !== 'In Buy Zone') return false;
      if (signalFilter === 'HIGH_DIV' && (r.dividendCapacity.estDividendPct === null || r.dividendCapacity.estDividendPct < 10)) return false;
      if (
        signalFilter === 'LOW_PE_HIGH_DIV' &&
        (r.pe === null ||
          r.pe <= 0 ||
          r.pe > 20 ||
          r.coreQuality.flag === 'Data Anomaly' ||
          r.balanceSheetRisk.isHardRisk ||
          ((r.dividendCapacity.estDividendPct ?? -1) < 10 && (r.dividendCapacity.retainedToCapPct ?? -1) < 10))
      ) {
        return false;
      }
      if (
        signalFilter === 'LOW_PE_15' &&
        (r.pe === null || r.pe <= 0 || r.pe > 15 || r.coreQuality.flag === 'Data Anomaly' || r.balanceSheetRisk.isHardRisk)
      ) {
        return false;
      }
      if (signalFilter === 'HIGH_RE_PAID' && (r.dividendCapacity.retainedToCapPct === null || r.dividendCapacity.retainedToCapPct < 15)) {
        return false;
      }
      if (
        signalFilter === 'LOW_PE_HIGH_RE' &&
        (r.pe === null ||
          r.pe <= 0 ||
          r.pe > 20 ||
          r.coreQuality.flag === 'Data Anomaly' ||
          r.dividendCapacity.retainedToCapPct === null ||
          r.dividendCapacity.retainedToCapPct < 10)
      ) {
        return false;
      }
      if (
        signalFilter === 'HIGH_DIV_LOW_PB' &&
        (r.pb === null ||
          r.pb <= 0 ||
          r.pb > 2.5 ||
          r.coreQuality.flag === 'Data Anomaly' ||
          r.dividendCapacity.estDividendPct === null ||
          r.dividendCapacity.estDividendPct < 10)
      ) {
        return false;
      }
      if (
        signalFilter === 'LOW_PE_GROWTH' &&
        (r.pe === null ||
          r.pe <= 0 ||
          r.pe > 20 ||
          r.coreQuality.flag === 'Data Anomaly' ||
          r.netProfitYoyPct === null ||
          r.netProfitYoyPct <= 0)
      ) {
        return false;
      }
      if (signalFilter === 'SNIPER_WATCH' && !sniperMap.has(r.symbol.toUpperCase())) return false;
      if (signalFilter === 'RISK_ONLY' && r.decision !== 'AVOID' && !r.balanceSheetRisk.isHardRisk) return false;
      if (signalFilter === 'DEBT_RESERVE_RISK' && !r.balanceSheetRisk.isHardRisk) return false;
      if (signalFilter === 'FALLING_KNIFE' && r.buyZone.trendState !== 'Falling Knife') return false;
      if (signalFilter === 'EARLY_ANY' && r.earlySignalCount < 1) return false;
      if (signalFilter === 'EARLY_MULTI' && r.earlySignalCount < 2) return false;
      if (signalFilter === 'ARCH_OP_LEV' && !r.earlySignals.some((s) => s.id === 'operating_leverage' && s.status === 'Strong')) return false;
      if (signalFilter === 'ARCH_RESERVE' && !r.earlySignals.some((s) => s.id === 'reserve_compounder' && s.status === 'Strong')) return false;
      if (signalFilter === 'ARCH_QUALITY' && !r.earlySignals.some((s) => s.id === 'quality_low_band' && s.status === 'Strong')) return false;
      if (signalFilter === 'ARCH_CASH' && !r.earlySignals.some((s) => s.id === 'cash_flow_fortress' && s.status === 'Strong')) return false;
      if (signalFilter === 'ARCH_DIVERGENCE' && !r.earlySignals.some((s) => s.id === 'deep_value_divergence' && s.status === 'Strong')) return false;
      if (signalFilter === 'UNCROWDED' && !r.reactionBroker.uncrowdedSetup) return false;
      if (signalFilter === 'TURNAROUND' && r.inflection.label !== 'Turnaround Accelerating') return false;
      if (signalFilter === 'CORE_ONLY' && r.coreQuality.flag !== 'Core-Driven') return false;
      if (
        signalFilter === 'AVOID_TRAPS' &&
        (r.decision === 'AVOID' ||
          r.balanceSheetRisk.isHardRisk ||
          r.coreQuality.flag === 'One-Off Risk' ||
          r.coreQuality.flag === 'Cash-Flow Alert' ||
          r.coreQuality.flag === 'Data Anomaly' ||
          r.buyZone.trendState === 'Falling Knife' ||
          r.dilution.status === 'Diluted' ||
          r.missingGateReasons.length > 0)
      ) {
        return false;
      }
      if (signalFilter === 'BELOW_OWN_BAND' && r.ownValuationBand.status !== 'Below Own History') return false;

      if (minScoreNum !== null && Number.isFinite(minScoreNum) && r.undervaluedScore < minScoreNum) return false;
      if (maxPeNum !== null && Number.isFinite(maxPeNum)) {
        if (r.pe === null || r.pe <= 0 || r.pe > maxPeNum) return false;
      }
      if (maxPbNum !== null && Number.isFinite(maxPbNum)) {
        if (r.pb === null || r.pb <= 0 || r.pb > maxPbNum) return false;
      }
      if (minDivNum !== null && Number.isFinite(minDivNum)) {
        if (r.dividendCapacity.estDividendPct === null || r.dividendCapacity.estDividendPct < minDivNum) return false;
      }
      if (minRePaidNum !== null && Number.isFinite(minRePaidNum)) {
        if (r.dividendCapacity.retainedToCapPct === null || r.dividendCapacity.retainedToCapPct < minRePaidNum) return false;
      }
      if (minMosNum !== null && Number.isFinite(minMosNum)) {
        if (r.marginOfSafetyPct === null || r.marginOfSafetyPct < minMosNum) return false;
      }
      if (minNpYoyNum !== null && Number.isFinite(minNpYoyNum)) {
        if (r.netProfitYoyPct === null || r.netProfitYoyPct < minNpYoyNum) return false;
      }
      if (minRoeNum !== null && Number.isFinite(minRoeNum)) {
        if (r.roePct === null || r.roePct < minRoeNum) return false;
      }

      if (
        q &&
        !r.symbol.toLowerCase().includes(q) &&
        !r.companyName.toLowerCase().includes(q) &&
        !r.sector.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      const av = getSortValue(a, sortKey);
      const bv = getSortValue(b, sortKey);
      const aMissing = av === null || av === undefined || (typeof av === 'number' && !Number.isFinite(av));
      const bMissing = bv === null || bv === undefined || (typeof bv === 'number' && !Number.isFinite(bv));
      if (aMissing && bMissing) return 0;
      if (aMissing) return 1;
      if (bMissing) return -1;

      if (typeof av === 'string' && typeof bv === 'string') {
        const cmp = av.localeCompare(bv);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const an = Number(av);
      const bn = Number(bv);
      return sortDir === 'asc' ? an - bn : bn - an;
    });
    return sorted;
  }, [
    data?.rows,
    quarterFilter,
    sectorFilter,
    verdictFilter,
    capFilter,
    signalFilter,
    sectorRankMap,
    portfolioExposure,
    sniperMap,
    search,
    minScore,
    maxPe,
    maxPb,
    minDiv,
    minRePaid,
    minMos,
    minNpYoy,
    minRoe,
    sortKey,
    sortDir,
  ]);

  const sectorAverages = useMemo(() => {
    if (filteredRows.length === 0) return null;
    const mean = (vals: Array<number | null | undefined>, maxVal?: number): number | null => {
      const clean = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (clean.length === 0) return null;
      const filtered = maxVal !== undefined ? clean.filter((v) => v > 0 && v <= maxVal) : clean;
      const pool = filtered.length > 0 ? filtered : clean;
      return pool.reduce((acc, v) => acc + v, 0) / pool.length;
    };
    const bounds = (
      pick: (r: QuarterlyReportRow) => number | null | undefined,
      positiveOnly = false
    ): { min: number; max: number; minSym: string; maxSym: string } | null => {
      let min = Infinity;
      let max = -Infinity;
      let minSym = '';
      let maxSym = '';
      for (const r of filteredRows) {
        const v = pick(r);
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        if (positiveOnly && v <= 0) continue;
        if (v < min) {
          min = v;
          minSym = r.symbol;
        }
        if (v > max) {
          max = v;
          maxSym = r.symbol;
        }
      }
      return min === Infinity ? null : { min, max, minSym, maxSym };
    };
    const posPe = filteredRows
      .map((r) => r.pe)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const cleanPe = posPe.filter((v) => v <= 150);
    const pePool = cleanPe.length > 0 ? cleanPe : posPe;
    const avgPe = pePool.length > 0 ? pePool.reduce((a, b) => a + b, 0) / pePool.length : null;
    const sortedPe = [...posPe].sort((a, b) => a - b);
    const medPe =
      sortedPe.length === 0
        ? null
        : sortedPe.length % 2 === 1
          ? sortedPe[(sortedPe.length - 1) / 2]
          : (sortedPe[sortedPe.length / 2 - 1] + sortedPe[sortedPe.length / 2]) / 2;
    return {
      count: filteredRows.length,
      peCount: posPe.length,
      ltp: mean(filteredRows.map((r) => r.ltp)),
      pe: avgPe,
      medPe,
      eps: mean(filteredRows.map((r) => r.eps)),
      pb: mean(filteredRows.map((r) => r.pb), 30),
      bvps: mean(filteredRows.map((r) => r.bvps)),
      roe: mean(filteredRows.map((r) => r.roePct)),
      estDiv: mean(filteredRows.map((r) => r.dividendCapacity.estDividendPct)),
      effYield: mean(filteredRows.map((r) => r.dividendCapacity.impliedYieldPct)),
      rePaid: mean(filteredRows.map((r) => r.dividendCapacity.retainedToCapPct)),
      reservesCr: mean(filteredRows.map((r) => r.reservesCr)),
      retainedCr: mean(filteredRows.map((r) => r.retainedEarningsCr)),
      paidUpCr: mean(filteredRows.map((r) => r.paidUpCapitalCr)),
      netProfitCr: mean(filteredRows.map((r) => r.netProfitCr)),
      ranges: {
        ltp: bounds((r) => r.ltp, true),
        eps: bounds((r) => r.eps),
        pe: bounds((r) => r.pe, true),
        bvps: bounds((r) => r.bvps),
        pb: bounds((r) => r.pb, true),
        estDiv: bounds((r) => r.dividendCapacity.estDividendPct),
        effYield: bounds((r) => r.dividendCapacity.impliedYieldPct),
        retainedCr: bounds((r) => r.retainedEarningsCr),
        netProfitCr: bounds((r) => r.netProfitCr),
        rePaid: bounds((r) => r.dividendCapacity.retainedToCapPct),
        paidUpCr: bounds((r) => r.paidUpCapitalCr, true),
        reservesCr: bounds((r) => r.reservesCr),
        roe: bounds((r) => r.roePct),
      },
    };
  }, [filteredRows]);

  const updateScrollState = useCallback(() => {
    const el = tableScrollRef.current;
    const tbl = tableElRef.current;
    if (!el) return;
    const sw = tbl ? tbl.scrollWidth : el.scrollWidth;
    setTableScrollWidth(sw);
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < sw - 2);
  }, []);

  useEffect(() => {
    const el = tableScrollRef.current;
    const tbl = tableElRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(updateScrollState);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollState) : null;
    if (ro) {
      ro.observe(el);
      if (tbl) ro.observe(tbl);
    }
    window.addEventListener('resize', updateScrollState);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [updateScrollState, filteredRows.length, lens]);

  const handleTopScroll = () => {
    if (syncingScrollRef.current === 'table') {
      syncingScrollRef.current = null;
      return;
    }
    const top = topScrollRef.current;
    const tbl = tableScrollRef.current;
    if (!top || !tbl) return;
    syncingScrollRef.current = 'top';
    tbl.scrollLeft = top.scrollLeft;
    setCanScrollLeft(tbl.scrollLeft > 2);
    setCanScrollRight(tbl.scrollLeft + tbl.clientWidth < tbl.scrollWidth - 2);
  };

  const handleTableScroll = () => {
    if (syncingScrollRef.current === 'top') {
      syncingScrollRef.current = null;
      return;
    }
    const top = topScrollRef.current;
    const tbl = tableScrollRef.current;
    if (!tbl) return;
    if (top) {
      syncingScrollRef.current = 'table';
      top.scrollLeft = tbl.scrollLeft;
    }
    setCanScrollLeft(tbl.scrollLeft > 2);
    setCanScrollRight(tbl.scrollLeft + tbl.clientWidth < tbl.scrollWidth - 2);
  };

  const nudgeTableScroll = (delta: number) => {
    const tbl = tableScrollRef.current;
    if (!tbl) return;
    tbl.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleExportCsv = () => {
    if (filteredRows.length === 0) return;
    const headers = [
      'Symbol', 'Company', 'Sector', 'Sector Group', 'Fiscal Year', 'Quarter', 'Period', 'Published Date',
      'LTP', 'Price Mode', 'Market Cap (Cr)', 'Paid-Up Capital (Cr)', 'Outstanding Shares', 'Cap Category', 'Cap Basis',
      'Verdict', 'Decision', 'BS Risk Flag', 'BS Risk Reasons',
      'Est. Dividend % (Paid-Up)', 'RE / Paid-Up % (True)', 'FY Pool (RE+Rem.NP) / Paid-Up %', 'Distributable Pool %', 'Ann. NP / Paid-Up %', 'Est. Div Basis', 'Implied Face Yield %',
      'Growth Momentum', 'QoQ Basis', 'Prev Period', 'YoY Period',
      'Missing / Gate Reasons', 'Undervalued Score', 'Report Quality Score', 'Valuation Score', 'Data Coverage %',
      // P&L + Cash Flow (with standalone QoQ & YoY)
      'Op. Revenue (Cr)', 'Op. Revenue YoY %', 'Op. Revenue QoQ %', 'Op. Revenue Raw QoQ %',
      'Op. Profit (Cr)', 'Op. Profit YoY %', 'Op. Profit QoQ %', 'Op. Profit Raw QoQ %',
      'EBIT (Cr)', 'Depreciation (Cr)', 'Interest Expense (Cr)',
      'Net Profit (Cr)', 'Net Profit YoY %', 'Net Profit QoQ %', 'Net Profit Raw QoQ %',
      'Operating Margin %', 'Net Margin %',
      'EPS (Active 12M)', 'EPS TTM', 'EPS Raw (Q1-Q3)', 'EPS Annualized', 'EPS Basis', 'EPS TTM Period', 'EPS YoY %', 'EPS QoQ %',
      'ROE %', 'ROE QoQ Δ (pp)', 'ROE YoY Δ (pp)', 'ROA %', 'ROIC %',
      'Reserves QoQ %', 'Reserves YoY %', 'Retained QoQ %', 'Retained YoY %', 'BVPS QoQ %',
      'NPL QoQ Δ (pp)', 'NPL YoY Δ (pp)',
      'OCF (Cr)', 'CapEx (Cr)', 'FCF (Cr)', 'Owner Earnings (Cr)',
      'Dividend Yield %', 'Payout Ratio %',
      // Balance Sheet
      'BVPS', 'BVPS YoY %', 'Net Worth / Equity (Cr)', 'Total Assets (Cr)', 'Total Liabilities (Cr)',
      'Reserves (Cr)', 'Retained Earnings (Cr)', 'Total Debt (Cr)', 'Cash & Equivalents (Cr)',
      'Current Assets (Cr)', 'Current Liabilities (Cr)', 'Current Ratio', 'Debt / Equity',
      'Deposits (Cr)', 'Loans (Cr)', 'CD Ratio %', 'NPL %', 'CAR %',
      'Net Premium (Cr)', 'Claim Ratio %', 'Solvency Ratio',
      // Derived BS/PL Ratios & Early Archetype Signals
      'EBITDA (Cr)', 'Interest Coverage (x)', 'Cash EPS', 'P/EBITDA (x)',
      'Reserves / Paid-Up (x)', 'Retained / Paid-Up %', 'Net Debt (Cr)', 'Net Debt / Equity',
      'FCF Yield %', 'Owner Earnings Yield %', 'Asset Turnover', 'Leverage (Assets/Equity)',
      'Primary Early Archetype', 'Early Signal Score', 'Strong Archetype Count', 'Triggered Archetypes',
      // Buy Zone & 52W Falling-Knife Guard
      'Action Tag', 'Buy Zone Status', 'Buy Zone Low', 'Buy Zone High', 'Distance to Zone %',
      '52W High', '52W Low', '52W Drawdown %', '120d Support', 'SMA20', 'SMA50', 'RSI14', 'Trend Guard',
      // Valuation & 6 Signals
      'P/E', 'P/E TTM', 'Industry Avg P/E', 'Industry Median P/E', 'Sector P/E %ile', 'P/B', 'Sector P/B %ile', 'PEG', 'Fair Value', 'Margin of Safety %',
      'Core Quality Flag', 'OCF / NP Ratio', 'Dilution Status', 'Share Capital YoY %',
      'Inflection', '60d Price Return %', 'Reaction Gap %', 'Smart Broker Signal', 'Sup->LTP Cost',
      'Own Band Status', 'Own Median P/E',
    ];
    const lines = [headers.map(csvCell).join(',')];
    for (const r of filteredRows) {
      const triggeredNames = r.earlySignals
        .filter((s) => s.status === 'Strong')
        .map((s) => s.shortLabel)
        .join('; ');
      lines.push(
        [
          r.symbol, r.companyName, r.sector, r.sectorGroup, r.fiscalYear, r.quarter, r.periodLabel, r.publicationDate ?? '',
          r.ltp ?? '', r.isLiveLtp ? 'LIVE' : 'EOD', r.marketCapCr ?? '', r.paidUpCapitalCr ?? '', r.outstandingShares ?? '', r.capCategory, r.capBasis,
          r.verdict, r.decision, r.balanceSheetRisk.flag, r.balanceSheetRisk.riskReasons.join('; '),
          r.dividendCapacity.estDividendPct ?? '', r.dividendCapacity.retainedToCapPct ?? '', r.dividendCapacity.rePlusRemNpToCapPct ?? '', r.dividendCapacity.distributablePoolPct ?? '', r.dividendCapacity.annualizedNpToCapPct ?? '', r.dividendCapacity.basis, r.dividendCapacity.impliedYieldPct ?? '',
          r.periodGrowth.momentum, r.periodGrowth.qoqBasis, r.periodGrowth.prevPeriodLabel ?? '', r.periodGrowth.yoyPeriodLabel ?? '',
          r.missingGateReasons.join('; '), r.undervaluedScore, r.reportQualityScore, r.valuationScore, r.dataCoveragePct,
          r.revenueCr ?? '', r.revenueYoyPct ?? '', r.revenueQoqPct ?? '', r.periodGrowth.revenue.rawFilingQoqPct ?? '',
          r.operatingProfitCr ?? '', r.operatingProfitYoyPct ?? '', r.operatingProfitQoqPct ?? '', r.periodGrowth.operatingProfit.rawFilingQoqPct ?? '',
          r.ebitCr ?? '', r.depreciationCr ?? '', r.interestExpenseCr ?? '',
          r.netProfitCr ?? '', r.netProfitYoyPct ?? '', r.netProfitQoqPct ?? '', r.periodGrowth.netProfit.rawFilingQoqPct ?? '',
          r.operatingMarginPct ?? '', r.netMarginPct ?? '',
          r.eps ?? '', r.epsTtm ?? '', r.epsRawQuarter ?? '', r.epsAnnualized ?? '', r.epsSourceLabel, r.epsTtmPeriod ?? '', r.epsYoyPct ?? '', r.epsQoqPct ?? '',
          r.roePct ?? '', r.periodGrowth.roePct.qoqDelta ?? '', r.periodGrowth.roePct.yoyDelta ?? '', r.roaPct ?? '', r.roicPct ?? '',
          r.periodGrowth.reserves.qoqPct ?? '', r.periodGrowth.reserves.yoyPct ?? '', r.periodGrowth.retainedEarnings.qoqPct ?? '', r.periodGrowth.retainedEarnings.yoyPct ?? '', r.periodGrowth.bvps.qoqPct ?? '',
          r.periodGrowth.nplPct.qoqDelta ?? '', r.periodGrowth.nplPct.yoyDelta ?? '',
          r.ocfCr ?? '', r.capexCr ?? '', r.fcfCr ?? '', r.ownerEarningsCr ?? '',
          r.dividendYieldPct ?? '', r.payoutRatioPct ?? '',
          r.bvps ?? '', r.bvpsYoyPct ?? '', r.netWorthCr ?? '', r.totalAssetsCr ?? '', r.totalLiabilitiesCr ?? '',
          r.reservesCr ?? '', r.retainedEarningsCr ?? '', r.totalDebtCr ?? '', r.cashCr ?? '',
          r.currentAssetsCr ?? '', r.currentLiabilitiesCr ?? '', r.currentRatio ?? '', r.debtToEquity ?? '',
          r.depositsCr ?? '', r.loansCr ?? '', r.cdRatioPct ?? '', r.nplPct ?? '', r.carPct ?? '',
          r.netPremiumCr ?? '', r.claimRatioPct ?? '', r.solvencyRatio ?? '',
          r.derivedRatios.ebitdaCr ?? '', r.derivedRatios.interestCoverage ?? '', r.derivedRatios.cashEarningsPerShare ?? '', r.derivedRatios.priceToEbitda ?? '',
          r.derivedRatios.reserveToCapitalRatio ?? '', r.derivedRatios.retainedToCapitalPct ?? '', r.derivedRatios.netDebtCr ?? '', r.derivedRatios.netDebtToEquity ?? '',
          r.derivedRatios.fcfYieldPct ?? '', r.derivedRatios.ownerEarningsYieldPct ?? '', r.derivedRatios.assetTurnover ?? '', r.derivedRatios.leverageRatio ?? '',
          r.primaryArchetype, r.earlySignalScore, r.earlySignalCount, triggeredNames,
          r.buyZone.actionTag, r.buyZone.status, r.buyZone.buyZoneLow ?? '', r.buyZone.buyZoneHigh ?? '', r.buyZone.distanceToZonePct ?? '',
          r.buyZone.high52w ?? '', r.buyZone.low52w ?? '', r.buyZone.drawdown52wPct ?? '', r.buyZone.support120d ?? '',
          r.buyZone.sma20 ?? '', r.buyZone.sma50 ?? '', r.buyZone.rsi14 ?? '', r.buyZone.trendState,
          r.pe ?? '', r.peTtm ?? '', r.sectorAvgPe ?? '', r.sectorMedianPe ?? '', r.sectorPePercentile ?? '', r.pb ?? '', r.sectorPbPercentile ?? '', r.peg ?? '', r.intrinsicValue ?? '', r.marginOfSafetyPct ?? '',
          r.coreQuality.flag, r.coreQuality.ocfToProfitRatio ?? '', r.dilution.status, r.dilution.shareCapitalYoyPct ?? '',
          r.inflection.label, r.reactionBroker.priceRet60dPct ?? '', r.reactionBroker.reactionGapPct ?? '', r.reactionBroker.smartBrokerLabel ?? '',
          r.reactionBroker.supportToLtpSmartAvgCost ?? r.reactionBroker.supportToLtpTop5AvgCost ?? '',
          r.ownValuationBand.status, r.ownValuationBand.ownPeMedian ?? '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const fyTag = fyFilter === 'ALL' ? 'all-fy' : fyFilter.replace(/\//g, '-');
    const qTag = quarterFilter === 'ALL' ? 'all-qtr' : quarterFilter.toLowerCase();
    const dateTag = data?.summary.asOfDate ?? new Date().toISOString().slice(0, 10);
    a.download = `nepse-financials-${fyTag}-${qTag}-${dateTag}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const selected: QuarterlyReportRow | null = useMemo(() => {
    if (!selectedSymbol) return filteredRows[0] ?? null;
    return filteredRows.find((r) => r.symbol === selectedSymbol) ?? filteredRows[0] ?? null;
  }, [filteredRows, selectedSymbol]);

  const summary = data?.summary;
  const validation = data?.validationSummary;

  const showOverview = lens === 'overview' || lens === 'all';
  const showGrowth = lens === 'growth' || lens === 'all';
  const showPnl = lens === 'pnl' || lens === 'all';
  const showBalance = lens === 'balance' || lens === 'all';
  const trailingColCount =
    (showOverview ? 10 : 0) + 2 + (showGrowth ? 17 : 0) + (showPnl ? 21 : 0) + (showBalance ? 17 : 0);

  const renderSortHeader = (
    key: SortKey,
    label: string,
    align: 'left' | 'right' = 'left'
  ) => {
    const isActive = sortKey === key;
    return (
      <th
        className={`py-2 px-2 font-medium whitespace-nowrap ${align === 'right' ? 'text-right' : 'text-left'}`}
      >
        <button
          type="button"
          onClick={() => handleSort(key)}
          className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer ${
            align === 'right' ? 'flex-row-reverse' : ''
          } ${isActive ? 'text-blue-700 dark:text-blue-400 font-semibold' : ''}`}
        >
          <span>{label}</span>
          {isActive ? (
            sortDir === 'asc' ? (
              <ArrowUp className="w-3 h-3 shrink-0" />
            ) : (
              <ArrowDown className="w-3 h-3 shrink-0" />
            )
          ) : (
            <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
          )}
        </button>
      </th>
    );
  };

  return (
    <div className="space-y-2 min-w-0 max-w-full font-mono">
      <FundamentalMenuBar
        active="quarterly-reports"
        activeSymbol={selected?.symbol ?? null}
        onSelect={onSelectFundamentalMenu}
      />

      <section className="min-w-0 max-w-full border border-slate-200 dark:border-[#1f293b] rounded-sm bg-white dark:bg-[#06090f] p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#1f293b] pb-1.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="bbg-fn-tag">QR &lt;GO&gt;</span>
            <FileBarChart2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 dark:text-amber-400 truncate">
              Quarterly Earnings &amp; Statements Desk
            </h2>
            <span className="hidden xl:inline text-[10px] text-slate-500 uppercase truncate">
              P&amp;L · BS · CF · Paid-Up · Value-Trap Shield
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-slate-200 dark:border-[#263349] bg-slate-50 dark:bg-[#020408] hover:border-amber-500/60 disabled:opacity-50 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>CSV ({filteredRows.length})</span>
            </button>
            <button
              type="button"
              disabled={savingSnap || (summary?.totalEvaluated ?? 0) === 0}
              onClick={() => void handleSaveSnapshot()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-slate-200 dark:border-[#263349] bg-slate-50 dark:bg-[#020408] hover:border-amber-500/60 disabled:opacity-50 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span>{savingSnap ? 'SAVING…' : 'SNAP'}</span>
            </button>
            <button
              type="button"
              disabled={backfilling}
              onClick={() => void handleBackfillHistory()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-emerald-500/40 bg-emerald-950/30 hover:bg-emerald-950/60 disabled:opacity-50 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 cursor-pointer"
              title="Pull multi-quarter historical filings (Q1–Q4 across prior FYs) directly from ShareSansar for YoY/QoQ growth"
            >
              <Database className={`w-3 h-3 ${backfilling ? 'animate-pulse' : ''}`} />
              <span>{backfilling ? 'SYNCING…' : 'SYNC SS (10)'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('monitor')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-slate-200 dark:border-[#263349] bg-slate-50 dark:bg-[#020408] hover:border-amber-500/60 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Database className="w-3 h-3" />
              <span>PULL</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-sm bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black text-[10px] font-bold uppercase cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              <span>REFRESH</span>
            </button>
          </div>
        </div>

        {snapMessage && (
          <div className="border border-emerald-500/40 rounded-sm px-2.5 py-1 bg-emerald-950/30 text-[10px] text-emerald-300">
            {snapMessage}
          </div>
        )}

        {/* Dense Bloomberg Decision KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1">
          {[
            { label: 'BUY ZONE', val: String(summary?.sniperBuyZoneCount ?? 0), sub: `${summary?.inBuyZoneCount ?? 0} in zone`, cls: 'text-emerald-600 dark:text-emerald-400', box: 'border-emerald-500/35 bg-emerald-950/15' },
            { label: 'NEAR ≤8%', val: String(summary?.nearBuyZoneCount ?? 0), sub: 'watchlist', cls: 'text-sky-600 dark:text-sky-400', box: 'border-sky-500/35 bg-sky-950/15' },
            { label: 'DIV ≥10%', val: String(summary?.highDivCapacityCount ?? 0), sub: summary?.avgEstDividendPct !== null && summary?.avgEstDividendPct !== undefined ? `avg ${summary.avgEstDividendPct.toFixed(1)}%` : 'Paid-Up', cls: 'text-emerald-600 dark:text-emerald-400', box: 'border-slate-200 dark:border-[#1f293b] bg-slate-50/70 dark:bg-[#020408]' },
            { label: 'RED FLAGS', val: String(summary?.avoidRiskCount ?? 0), sub: 'blocked', cls: 'text-rose-600 dark:text-rose-400', box: 'border-rose-500/35 bg-rose-950/15' },
            { label: 'NEG. RES', val: String(summary?.negReserveCount ?? 0), sub: 'div block', cls: (summary?.negReserveCount ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500', box: (summary?.negReserveCount ?? 0) > 0 ? 'border-rose-500/35 bg-rose-950/15' : 'border-slate-200 dark:border-[#1f293b] bg-slate-50/70 dark:bg-[#020408]' },
            { label: 'DEBT STR', val: String(summary?.debtStressCount ?? 0), sub: 'D/E >2.5x', cls: (summary?.debtStressCount ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500', box: (summary?.debtStressCount ?? 0) > 0 ? 'border-rose-500/35 bg-rose-950/15' : 'border-slate-200 dark:border-[#1f293b] bg-slate-50/70 dark:bg-[#020408]' },
            { label: 'FALL KNIFE', val: String(summary?.fallingKnifeCount ?? 0), sub: 'wait base', cls: (summary?.fallingKnifeCount ?? 0) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500', box: (summary?.fallingKnifeCount ?? 0) > 0 ? 'border-rose-500/35 bg-rose-950/15' : 'border-slate-200 dark:border-[#1f293b] bg-slate-50/70 dark:bg-[#020408]' },
            { label: 'EVAL / TTM', val: `${summary?.totalEvaluated ?? 0}`, sub: `${summary?.epsTtmCoverageCount ?? 0}T · ${summary?.epsAnnualizedFallbackCount ?? 0}A`, cls: 'text-amber-600 dark:text-amber-400', box: 'border-amber-500/35 bg-amber-950/10' },
          ].map((k) => (
            <div
              key={k.label}
              className={`border rounded-sm px-2 py-1 ${k.box}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                  {k.label}
                </span>
                <span className={`text-xs font-bold tabular-nums ${k.cls}`}>
                  {k.val}
                </span>
              </div>
              {'sub' in k && k.sub ? (
                <div className="text-[9px] text-slate-500 dark:text-slate-500 truncate">{k.sub}</div>
              ) : null}
            </div>
          ))}
        </div>

        {/* Triggered Sniper Watchlist Radar (PostgreSQL-persisted) */}
        {sniperItems.length > 0 && (
          <div className="border border-emerald-200 dark:border-emerald-900/70 rounded-md bg-emerald-50/40 dark:bg-emerald-950/20 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                <BellRing className="w-3.5 h-3.5" />
                <span>My Sniper Buy Watchlist (PostgreSQL)</span>
                <span className="font-mono text-[11px] font-normal text-emerald-700 dark:text-emerald-400">
                  · {sniperItems.filter((i) => i.triggered).length} triggered now
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSignalFilter(signalFilter === 'SNIPER_WATCH' ? 'ALL' : 'SNIPER_WATCH')}
                className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 hover:underline cursor-pointer"
              >
                {signalFilter === 'SNIPER_WATCH' ? 'Show All Stocks' : 'Filter Table to Watchlist'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead className="text-slate-500 dark:text-slate-400 border-b border-emerald-200/70 dark:border-emerald-900/50">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Symbol</th>
                    <th className="py-1 px-2 font-medium text-right">LTP</th>
                    <th className="py-1 px-2 font-medium text-right">Target Price</th>
                    <th className="py-1 px-2 font-medium text-right">Distance</th>
                    <th className="py-1 px-2 font-medium">Status</th>
                    <th className="py-1 px-2 font-medium">Trend</th>
                    <th className="py-1 pl-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100/80 dark:divide-emerald-900/40 font-mono tabular-nums">
                  {sniperItems.map((item) => (
                    <tr key={item.symbol} className={item.triggered ? 'bg-emerald-100/60 dark:bg-emerald-900/25' : ''}>
                      <td className="py-1 pr-2 font-semibold text-slate-900 dark:text-slate-100">
                        <button type="button" onClick={() => setSelectedSymbol(item.symbol)} className="hover:underline cursor-pointer">
                          {item.symbol}
                        </button>
                      </td>
                      <td className="py-1 px-2 text-right">{fmtOpt(item.currentLtp, '', 1)}</td>
                      <td className="py-1 px-2 text-right">{fmtOpt(item.effectiveTriggerPrice, '', 1)}</td>
                      <td className={`py-1 px-2 text-right ${pctTone(item.distancePct !== null && item.distancePct !== undefined ? -item.distancePct : null)}`}>
                        {fmtSignedPct(item.distancePct)}
                      </td>
                      <td className={`py-1 px-2 font-sans font-semibold ${item.triggered ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`}>
                        {item.triggered ? 'BUY TRIGGERED' : item.buyZoneStatus ?? 'Watching'}
                      </td>
                      <td className={`py-1 px-2 font-sans ${trendTone(item.trendState ?? '')}`}>
                        {item.trendState ?? '—'}
                      </td>
                      <td className="py-1 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => void removeSniperSymbol(item.symbol)}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          title="Remove from Sniper Watchlist"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Column Lens Switcher + Dynamic Cap Caption */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-fit">
            {(
              [
                { id: 'overview', label: 'Overview & Signals' },
                { id: 'growth', label: 'QoQ & YoY Growth' },
                { id: 'pnl', label: 'P&L & Cash Flow' },
                { id: 'balance', label: 'Balance Sheet' },
                { id: 'all', label: 'All Columns' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLens(tab.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  lens === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {summary?.capThresholds && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Low Cap ≤ Rs {summary.capThresholds.lowMaxCr.toFixed(0)} Cr · Mid Rs {summary.capThresholds.lowMaxCr.toFixed(0)}–{summary.capThresholds.midMaxCr.toFixed(0)} Cr · High &gt; Rs {summary.capThresholds.midMaxCr.toFixed(0)} Cr
            </div>
          )}
        </div>

        {/* Clear 3-Group Decision Filter Bar (Green = Buy/Safe · Blue = Setup · RED = Risk/Avoid) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Group 1: Buy & Watch (Green/Blue) */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20">
              <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Action
              </span>
              {(
                [
                  { id: 'SNIPER_BUY', label: `Ready to Buy (${summary?.sniperBuyZoneCount ?? 0})` },
                  { id: 'SECTOR_TOP_3', label: 'Sector Top 3' },
                  { id: 'MY_HOLDINGS', label: `My Holdings (${portfolioExposure.uniqueSymbols})` },
                  { id: 'TTM_ONLY', label: `4Q TTM Only (${summary?.epsTtmCoverageCount ?? 0})` },
                  { id: 'IN_BUY_ZONE', label: `In Buy Zone (${summary?.inBuyZoneCount ?? 0})` },
                  { id: 'NEAR_ZONE', label: `Near ≤8% (${(summary?.inBuyZoneCount ?? 0) + (summary?.nearBuyZoneCount ?? 0)})` },
                  { id: 'HIGH_DIV', label: `Est. Div ≥10% (${summary?.highDivCapacityCount ?? 0})` },
                  { id: 'LOW_PE_HIGH_DIV', label: 'Low P/E + High Div' },
                  { id: 'LOW_PE_15', label: 'Lowest P/E ≤15x' },
                  { id: 'HIGH_RE_PAID', label: 'RE/Paid ≥15%' },
                  { id: 'LOW_PE_HIGH_RE', label: 'Low P/E + RE≥10%' },
                  { id: 'HIGH_DIV_LOW_PB', label: 'High Div + P/B≤2.5' },
                  { id: 'LOW_PE_GROWTH', label: 'Low P/E + NP↑' },
                  { id: 'SNIPER_WATCH', label: `Watchlist (${sniperItems.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  title={SIGNAL_FILTER_HELP[tab.id].text}
                  onClick={() => applySignalPreset(tab.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    signalFilter === tab.id
                      ? 'bg-emerald-700 text-white'
                      : 'text-emerald-900/85 dark:text-emerald-200 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Group 2: Danger / Risk Filters (RED!) */}
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-red-200 dark:border-red-900/70 bg-red-50/50 dark:bg-red-950/25">
              <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-red-700 dark:text-red-400">
                Risk
              </span>
              {(
                [
                  { id: 'RISK_ONLY', label: `Avoid / Red Flags (${summary?.avoidRiskCount ?? 0})` },
                  { id: 'DEBT_RESERVE_RISK', label: `Neg. Reserve / Debt (${(summary?.negReserveCount ?? 0) + (summary?.debtStressCount ?? 0)})` },
                  { id: 'FALLING_KNIFE', label: `Falling Knives (${summary?.fallingKnifeCount ?? 0})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  title={SIGNAL_FILTER_HELP[tab.id].text}
                  onClick={() => setSignalFilter(signalFilter === tab.id ? 'ALL' : tab.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    signalFilter === tab.id
                      ? 'bg-red-700 text-white'
                      : 'text-red-800 dark:text-red-300 hover:bg-white dark:hover:bg-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Group 3: Clean Safety & Why Strong (Slate / Blue) */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-fit">
            <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Filter
            </span>
            {(
              [
                { id: 'ALL', label: 'All Stocks' },
                { id: 'AVOID_TRAPS', label: 'Safe Only (Hide Risks)' },
                { id: 'EARLY_MULTI', label: `Strong ≥2 (${summary?.multiArchetypeCount ?? 0})` },
                { id: 'ARCH_RESERVE', label: `Rich Reserves (${summary?.archetypeCounts?.reserve_compounder ?? 0})` },
                { id: 'ARCH_QUALITY', label: `Low-Band Quality (${summary?.archetypeCounts?.quality_low_band ?? 0})` },
                { id: 'ARCH_CASH', label: `Cash Fortress (${summary?.archetypeCounts?.cash_flow_fortress ?? 0})` },
                { id: 'ARCH_OP_LEV', label: `Op. Leverage (${summary?.archetypeCounts?.operating_leverage ?? 0})` },
                { id: 'ARCH_DIVERGENCE', label: `Under-Reacted (${summary?.archetypeCounts?.deep_value_divergence ?? 0})` },
                { id: 'CORE_ONLY', label: 'Core-Driven' },
                { id: 'TURNAROUND', label: 'Turnaround' },
                { id: 'BELOW_OWN_BAND', label: 'Below Own Band' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                title={SIGNAL_FILTER_HELP[tab.id].text}
                onClick={() => setSignalFilter(signalFilter === tab.id && tab.id !== 'ALL' ? 'ALL' : tab.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  signalFilter === tab.id
                    ? tab.id === 'AVOID_TRAPS'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* 1-Line Plain-Language Explainer for Active Filter */}
          <div
            className={`px-2.5 py-1.5 rounded border text-[11px] ${
              SIGNAL_FILTER_HELP[signalFilter].tone === 'risk'
                ? 'border-red-200 dark:border-red-900/70 bg-red-50/60 dark:bg-red-950/30 text-red-800 dark:text-red-300 font-medium'
                : SIGNAL_FILTER_HELP[signalFilter].tone === 'buy'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-600 dark:text-slate-300'
            }`}
          >
            {SIGNAL_FILTER_HELP[signalFilter].text}
          </div>
        </div>

        {/* Category & FY Dropdown Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search symbol or sector..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <select
            aria-label="Filter by Fiscal Year"
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-mono"
          >
            <option value="ALL">All FYs (Latest)</option>
            {(summary?.fiscalYears ?? []).map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by quarter"
            value={quarterFilter}
            onChange={(e) => setQuarterFilter(e.target.value as (typeof QUARTER_OPTIONS)[number])}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            {QUARTER_OPTIONS.map((q) => (
              <option key={q} value={q}>
                {q === 'ALL' ? 'All Quarters' : q}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by market cap category"
            value={capFilter}
            onChange={(e) => setCapFilter(e.target.value as 'ALL' | MarketCapCategory)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            {CAP_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Cap Tiers' : c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by sector"
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[180px]"
          >
            <option value="ALL">All Sectors</option>
            {(summary?.sectors ?? []).map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verdict"
            value={verdictFilter}
            onChange={(e) => setVerdictFilter(e.target.value as 'ALL' | QuarterlyVerdict)}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
          >
            {VERDICT_OPTIONS.map((v) => (
              <option key={v} value={v}>
                {v === 'ALL' ? 'All Verdicts' : v}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Numeric Threshold Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min Score
            <input type="number" value={minScore} onChange={(e) => setMinScore(e.target.value)} placeholder="e.g. 60" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Max P/E
            <input type="number" value={maxPe} onChange={(e) => setMaxPe(e.target.value)} placeholder="e.g. 20" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Max P/B
            <input type="number" step="0.1" value={maxPb} onChange={(e) => setMaxPb(e.target.value)} placeholder="e.g. 2.5" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min Div %
            <input type="number" value={minDiv} onChange={(e) => setMinDiv(e.target.value)} placeholder="e.g. 10" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min RE/Paid %
            <input type="number" value={minRePaid} onChange={(e) => setMinRePaid(e.target.value)} placeholder="e.g. 15" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min MoS %
            <input type="number" value={minMos} onChange={(e) => setMinMos(e.target.value)} placeholder="e.g. 10" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min NP YoY %
            <input type="number" value={minNpYoy} onChange={(e) => setMinNpYoy(e.target.value)} placeholder="e.g. 15" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min ROE %
            <input type="number" value={minRoe} onChange={(e) => setMinRoe(e.target.value)} placeholder="e.g. 12" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
        </div>

        {portfolioExposure.sectorList.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 text-[11px]">
            <span className="font-semibold text-blue-900 dark:text-blue-200 mr-1">
              My Sector Allocation ({portfolioExposure.uniqueSymbols}):
            </span>
            {portfolioExposure.sectorList.map((sec) => {
              const isHigh = sec.weightPct >= 40;
              const isMid = sec.weightPct >= 30 && !isHigh;
              const active = sectorFilter === sec.sector;
              return (
                <button
                  key={sec.sector}
                  type="button"
                  onClick={() => setSectorFilter(active ? 'ALL' : sec.sector)}
                  title={`${sec.sector}: NPR ${Math.round(sec.valueNpr).toLocaleString('en-US')} across ${sec.count} holding(s) — click to ${active ? 'clear' : 'filter'} sector`}
                  className={`px-2 py-0.5 rounded font-mono tabular-nums cursor-pointer transition-colors border ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700'
                      : isHigh
                        ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-200 dark:border-red-900/70 hover:bg-red-100 dark:hover:bg-red-900/40'
                        : isMid
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/70 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="font-sans font-medium">{sec.sector}</span>{' '}
                  <span className="font-semibold">{sec.weightPct.toFixed(1)}%</span>
                  {isHigh && <span className="ml-1 font-sans text-[9px] font-bold">HIGH</span>}
                </button>
              );
            })}
          </div>
        )}

        {error && (
          <div className="border border-red-200 dark:border-red-900/70 rounded-md p-3 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Loading quarterly P&amp;L, Balance Sheet statements, and valuation signals…
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md p-8 text-center space-y-2.5 bg-slate-50/50 dark:bg-slate-950/40">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {summary?.totalEvaluated === 0
                ? 'No quarterly financial reports loaded yet.'
                : 'No companies match your selected FY / filter criteria.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {summary?.totalEvaluated === 0
                ? 'Open Quarterly Monitor to pull Q1–Q4 filings from ShareSansar into the local vault. Once loaded, all FYs, P&L Statement, Balance Sheet, Cap Tiers, and full CSV export populate automatically.'
                : 'Try resetting FY, Quarter, Cap Tier, numeric, or signal filters.'}
            </p>
            {summary?.totalEvaluated === 0 ? (
              <button
                type="button"
                onClick={() => onSelectFundamentalMenu('monitor')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>Go to Quarterly Monitor</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden min-w-0">
            {/* Sticky/Top Horizontal Scroll Controls */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {filteredRows.length} stocks
                </span>
                {(canScrollLeft || canScrollRight) && (
                  <span className="hidden sm:inline truncate">
                    Scroll left/right to view all columns (BVPS, P/B, MoS, Buy Zone, BS/PL)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={!canScrollLeft}
                  onClick={() => nudgeTableScroll(-420)}
                  aria-label="Scroll table left"
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Left</span>
                </button>
                <button
                  type="button"
                  disabled={!canScrollRight}
                  onClick={() => nudgeTableScroll(420)}
                  aria-label="Scroll table right"
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                >
                  <span>Right</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Always-visible synced top scrollbar */}
            {(canScrollLeft || canScrollRight) && (
              <div
                ref={topScrollRef}
                onScroll={handleTopScroll}
                className="overflow-x-auto table-scrollbar bg-slate-50/70 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800"
                aria-hidden="true"
              >
                <div style={{ width: `${Math.max(tableScrollWidth, 1)}px`, height: '1px' }} />
              </div>
            )}

            <div
              ref={tableScrollRef}
              onScroll={handleTableScroll}
              className="overflow-auto max-h-[70vh] table-scrollbar"
            >
              <table ref={tableElRef} className="w-full min-w-max text-xs text-left border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-950 shadow-[inset_0_-1px_0_rgb(226,232,240)] dark:shadow-[inset_0_-1px_0_rgb(30,41,59)] text-[11px] text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="sticky left-0 z-30 bg-slate-50 dark:bg-slate-950 py-2 px-2 font-medium whitespace-nowrap text-left border-r border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleSort('symbol')}
                        className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer ${
                          sortKey === 'symbol' ? 'text-blue-700 dark:text-blue-400 font-semibold' : ''
                        }`}
                      >
                        <span>Stock</span>
                        {sortKey === 'symbol' ? (
                          sortDir === 'asc' ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                        )}
                      </button>
                    </th>
                    {renderSortHeader('decision', 'Decision', 'left')}
                    {renderSortHeader('ltp', 'LTP', 'right')}
                    {renderSortHeader('eps', 'EPS (TTM / 12M)', 'right')}
                    {renderSortHeader('pe', 'P/E (vs Ind.)', 'right')}
                    {renderSortHeader('bvps', 'BVPS (YoY)', 'right')}
                    {renderSortHeader('pb', 'P/B', 'right')}
                    {renderSortHeader('estDividendPct', 'Est. Div %', 'right')}
                    {renderSortHeader('impliedYieldPct', 'Eff. Yield %', 'right')}
                    {renderSortHeader('retainedEarningsCr', 'Retained', 'right')}
                    {renderSortHeader('netProfitCr', 'Net Profit', 'right')}
                    {renderSortHeader('retainedToCapPct', 'RE / Paid %', 'right')}
                    {renderSortHeader('paidUpCapitalCr', 'Paid-Up Cap', 'right')}
                    {renderSortHeader('reservesCr', 'Reserves', 'right')}
                    {renderSortHeader('roePct', 'ROE', 'right')}
                    {renderSortHeader('bsRiskFlag', 'Reserve / Debt', 'left')}

                    {showOverview && (
                      <>
                        {renderSortHeader('distanceToZonePct', 'Buy Zone', 'right')}
                        {renderSortHeader('drawdown52wPct', '52W DD / Trend', 'right')}
                        {renderSortHeader('verdict', 'Verdict', 'left')}
                        {renderSortHeader('undervaluedScore', 'Score', 'right')}
                        {renderSortHeader('marginOfSafetyPct', 'MoS', 'right')}
                        {renderSortHeader('primaryArchetype', 'Early Setup', 'left')}
                        {renderSortHeader('earlySignalScore', 'Setup Sc.', 'right')}
                        {renderSortHeader('coreFlag', 'Quality / Trap', 'left')}
                        {renderSortHeader('inflection', 'Inflection', 'left')}
                        {renderSortHeader('reactionGapPct', '60d Gap', 'right')}
                      </>
                    )}
                    {renderSortHeader('marketCapCr', 'Market Cap', 'right')}
                    {renderSortHeader('periodLabel', 'Period', 'left')}

                    {showGrowth && (
                      <>
                        {renderSortHeader('growthMomentum', 'Momentum', 'left')}
                        {renderSortHeader('revQoq', 'Rev QoQ', 'right')}
                        {renderSortHeader('revYoy', 'Rev YoY', 'right')}
                        {renderSortHeader('opQoq', 'Op.P QoQ', 'right')}
                        {renderSortHeader('opYoy', 'Op.P YoY', 'right')}
                        {renderSortHeader('npQoq', 'NP QoQ', 'right')}
                        {renderSortHeader('npYoy', 'NP YoY', 'right')}
                        {renderSortHeader('epsQoq', 'EPS QoQ', 'right')}
                        {renderSortHeader('epsYoy', 'EPS YoY', 'right')}
                        {renderSortHeader('resQoq', 'Res QoQ', 'right')}
                        {renderSortHeader('resYoy', 'Res YoY', 'right')}
                        {renderSortHeader('retQoq', 'RE QoQ', 'right')}
                        {renderSortHeader('retYoy', 'RE YoY', 'right')}
                        {renderSortHeader('bvpsQoq', 'BVPS QoQ', 'right')}
                        {renderSortHeader('bvpsYoy', 'BVPS YoY', 'right')}
                        {renderSortHeader('roeQoqDelta', 'ROE Δ', 'right')}
                        {renderSortHeader('nplQoqDelta', 'NPL Δ', 'right')}
                      </>
                    )}

                    {showPnl && (
                      <>
                        {renderSortHeader('revenueCr', 'Op. Rev (YoY/QoQ)', 'right')}
                        {renderSortHeader('operatingProfitCr', 'Op. Prof (YoY/QoQ)', 'right')}
                        {renderSortHeader('ebitCr', 'EBIT', 'right')}
                        {renderSortHeader('ebitdaCr', 'EBITDA', 'right')}
                        {renderSortHeader('depreciationCr', 'Depr.', 'right')}
                        {renderSortHeader('interestExpenseCr', 'Interest Exp', 'right')}
                        {renderSortHeader('interestCoverage', 'Int. Cov', 'right')}
                        {renderSortHeader('priceToEbitda', 'P/EBITDA', 'right')}
                        {renderSortHeader('operatingMarginPct', 'Op. Margin', 'right')}
                        {renderSortHeader('netMarginPct', 'Net Margin', 'right')}
                        {renderSortHeader('roaPct', 'ROA', 'right')}
                        {renderSortHeader('roicPct', 'ROIC', 'right')}
                        {renderSortHeader('ocfCr', 'OCF', 'right')}
                        {renderSortHeader('capexCr', 'CapEx', 'right')}
                        {renderSortHeader('fcfCr', 'FCF', 'right')}
                        {renderSortHeader('fcfYieldPct', 'FCF Yield', 'right')}
                        {renderSortHeader('ownerEarningsCr', 'Owner Earn', 'right')}
                        {renderSortHeader('dividendYieldPct', 'Div Yield', 'right')}
                        {renderSortHeader('payoutRatioPct', 'Payout %', 'right')}
                        {renderSortHeader('netPremiumCr', 'Net Prem', 'right')}
                        {renderSortHeader('claimRatioPct', 'Claim %', 'right')}
                      </>
                    )}

                    {showBalance && (
                      <>
                        {renderSortHeader('netWorthCr', 'Net Worth', 'right')}
                        {renderSortHeader('totalAssetsCr', 'Total Assets', 'right')}
                        {renderSortHeader('totalLiabilitiesCr', 'Total Liab.', 'right')}
                        {renderSortHeader('reserveToCapitalRatio', 'Res/Cap', 'right')}
                        {renderSortHeader('totalDebtCr', 'Total Debt', 'right')}
                        {renderSortHeader('cashCr', 'Cash', 'right')}
                        {renderSortHeader('netDebtCr', 'Net Debt', 'right')}
                        {renderSortHeader('currentAssetsCr', 'Curr. Assets', 'right')}
                        {renderSortHeader('currentLiabilitiesCr', 'Curr. Liab.', 'right')}
                        {renderSortHeader('currentRatio', 'Curr. Ratio', 'right')}
                        {renderSortHeader('debtToEquity', 'D/E', 'right')}
                        {renderSortHeader('depositsCr', 'Deposits', 'right')}
                        {renderSortHeader('loansCr', 'Loans', 'right')}
                        {renderSortHeader('cdRatioPct', 'CD %', 'right')}
                        {renderSortHeader('nplPct', 'NPL %', 'right')}
                        {renderSortHeader('carPct', 'CAR %', 'right')}
                        {renderSortHeader('solvencyRatio', 'Solvency', 'right')}
                      </>
                    )}
                  </tr>
                  {sectorAverages && (() => {
                    const uniqueSectors = new Set(filteredRows.map((r) => r.sector));
                    const isSingleSector = sectorFilter !== 'ALL' || uniqueSectors.size === 1;
                    const avgLabel =
                      sectorFilter !== 'ALL'
                        ? `${sectorFilter} Avg`
                        : uniqueSectors.size === 1
                          ? `${filteredRows[0].sector} Avg`
                          : 'Market Avg';
                    const renderStatCell = (
                      avgText: string,
                      range: { min: number; max: number; minSym: string; maxSym: string } | null,
                      fmtFn: (v: number) => string,
                      bold = false,
                      extraSuffix?: string
                    ) => (
                      <td
                        className="py-1.5 px-2 text-right whitespace-nowrap align-top"
                        title={
                          range
                            ? `Min: ${range.minSym} ${fmtFn(range.min)} · Avg: ${avgText} · Max: ${range.maxSym} ${fmtFn(range.max)}`
                            : `Avg: ${avgText}`
                        }
                      >
                        <div className={bold ? 'font-semibold' : ''}>
                          {avgText}
                          {extraSuffix && (
                            <span className="ml-1 text-[9px] font-normal text-slate-500 dark:text-slate-300">
                              {extraSuffix}
                            </span>
                          )}
                        </div>
                        {range && (
                          <div className="text-[9px] font-normal leading-tight text-slate-500 dark:text-slate-400">
                            {fmtFn(range.min)}–{fmtFn(range.max)}
                          </div>
                        )}
                      </td>
                    );
                    const fmtShortCr = (v: number) =>
                      Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v.toFixed(0)}`;
                    return (
                      <tr className="bg-blue-50/95 dark:bg-blue-950/85 text-[11px] font-mono tabular-nums text-slate-800 dark:text-slate-100 shadow-[inset_0_-1px_0_rgb(191,219,254)] dark:shadow-[inset_0_-1px_0_rgb(30,58,138)]">
                        <th className="sticky left-0 z-30 bg-blue-50 dark:bg-blue-950 py-1.5 px-2 text-left font-sans font-semibold text-blue-800 dark:text-blue-300 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                          <div>{avgLabel} ({sectorAverages.count})</div>
                          <div className="text-[9px] font-normal text-blue-600/80 dark:text-blue-300/70">Min–Max range</div>
                        </th>
                        <td className="py-1.5 px-2 text-left font-sans text-[10px] font-medium text-blue-700 dark:text-blue-300 whitespace-nowrap align-top">
                          <div>{isSingleSector ? 'Sector Avg' : 'All Shown'}</div>
                          <div className="text-[9px] font-normal text-slate-500 dark:text-slate-400">hover: syms</div>
                        </td>
                        {renderStatCell(fmtOpt(sectorAverages.ltp, '', 1), sectorAverages.ranges.ltp, (v) => v.toFixed(0))}
                        {renderStatCell(fmtOpt(sectorAverages.eps, '', 2), sectorAverages.ranges.eps, (v) => v.toFixed(1))}
                        {renderStatCell(
                          fmtOpt(sectorAverages.pe, 'x', 1),
                          sectorAverages.ranges.pe,
                          (v) => `${v.toFixed(0)}`,
                          true,
                          sectorAverages.medPe !== null ? `(Med ${sectorAverages.medPe.toFixed(1)})` : undefined
                        )}
                        {renderStatCell(fmtOpt(sectorAverages.bvps, '', 1), sectorAverages.ranges.bvps, (v) => v.toFixed(0))}
                        {renderStatCell(fmtOpt(sectorAverages.pb, 'x', 2), sectorAverages.ranges.pb, (v) => v.toFixed(1))}
                        {renderStatCell(fmtOpt(sectorAverages.estDiv, '%', 1), sectorAverages.ranges.estDiv, (v) => `${v.toFixed(0)}%`)}
                        {renderStatCell(fmtOpt(sectorAverages.effYield, '%', 2), sectorAverages.ranges.effYield, (v) => `${v.toFixed(1)}%`)}
                        {renderStatCell(fmtCr(sectorAverages.retainedCr), sectorAverages.ranges.retainedCr, fmtShortCr)}
                        {renderStatCell(fmtCr(sectorAverages.netProfitCr), sectorAverages.ranges.netProfitCr, fmtShortCr)}
                        {renderStatCell(fmtOpt(sectorAverages.rePaid, '%', 1), sectorAverages.ranges.rePaid, (v) => `${v.toFixed(0)}%`)}
                        {renderStatCell(fmtCapCr(sectorAverages.paidUpCr), sectorAverages.ranges.paidUpCr, fmtShortCr)}
                        {renderStatCell(fmtCr(sectorAverages.reservesCr), sectorAverages.ranges.reservesCr, fmtShortCr)}
                        {renderStatCell(fmtOpt(sectorAverages.roe, '%', 1), sectorAverages.ranges.roe, (v) => `${v.toFixed(0)}%`)}
                        <td className="py-1.5 px-2 text-left font-sans text-[10px] text-blue-700/80 dark:text-blue-300/80 whitespace-nowrap align-top">
                          vs avg
                        </td>
                        {trailingColCount > 0 && (
                          <td colSpan={trailingColCount} className="py-1.5 px-2 font-sans text-[10px] text-blue-700/75 dark:text-blue-300/75 whitespace-nowrap align-top">
                            Row tint: Green = Sector TOP #1–#3 · Red = Sector BOTTOM (by score) · Numbers: Green = better than avg
                          </td>
                        )}
                      </tr>
                    );
                  })()}
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredRows.map((row) => {
                    const isSelected = selected?.symbol === row.symbol;
                    const sRank = sectorRankMap.get(row.symbol);
                    const heldInfo = portfolioExposure.bySymbol.get(row.symbol.toUpperCase());
                    const secExposure = portfolioExposure.bySector.get(row.sector);
                    const isTop3 = Boolean(sRank?.isTop3);
                    const isTop1 = isTop3 && sRank?.rank === 1;
                    const isBottom = Boolean(sRank?.isBottom);
                    const reliableTtm = isReliableTtm(row);
                    const rowBg = isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/50'
                      : isTop1
                        ? 'bg-emerald-50/75 dark:bg-emerald-950/40 hover:bg-emerald-100/75 dark:hover:bg-emerald-950/55'
                        : isTop3
                          ? 'bg-emerald-50/35 dark:bg-emerald-950/20 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/35'
                          : isBottom
                            ? 'bg-red-50/50 dark:bg-red-950/25 hover:bg-red-50/85 dark:hover:bg-red-950/40'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60';
                    const stickyBg = isSelected
                      ? 'bg-blue-50 dark:bg-blue-950'
                      : isTop1
                        ? 'bg-emerald-50 dark:bg-emerald-950 group-hover:bg-emerald-100/90 dark:group-hover:bg-emerald-900/65'
                        : isTop3
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/80 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-900/45'
                          : isBottom
                            ? 'bg-red-50 dark:bg-red-950 group-hover:bg-red-100/80 dark:group-hover:bg-red-900/60'
                            : 'bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800';
                    const accentLeft = isTop1
                      ? 'border-l-[3px] border-l-emerald-600'
                      : isTop3
                        ? 'border-l-[3px] border-l-emerald-400'
                        : isBottom
                          ? 'border-l-[3px] border-l-red-500'
                          : 'border-l-[3px] border-l-transparent';
                    return (
                      <tr
                        key={row.symbol}
                        onClick={() => setSelectedSymbol(row.symbol)}
                        className={`group cursor-pointer transition-colors ${rowBg}`}
                      >
                        <td
                          className={`sticky left-0 z-10 py-2 px-2 whitespace-nowrap border-r border-slate-200 dark:border-slate-800 transition-colors ${accentLeft} ${stickyBg}`}
                          title={sRank?.whyLine}
                          onMouseEnter={(e) => {
                            if (!sRank?.whyLine) return;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setRankTooltip({
                              text: sRank.whyLine,
                              tone: isTop3 ? 'top' : isBottom ? 'bottom' : 'neutral',
                              x: Math.min(window.innerWidth - 20, Math.max(12, rect.left + 8)),
                              y: Math.max(8, rect.top - 32),
                            });
                          }}
                          onMouseLeave={() => setRankTooltip(null)}
                        >
                          <div className="flex items-center gap-1.5">
                            <WatchlistStarButton symbol={row.symbol} size="sm" />
                            <button
                              type="button"
                              disabled={sniperSaving}
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleSniperWatch(row);
                              }}
                              title={sniperMap.has(row.symbol.toUpperCase()) ? 'Remove from Sniper Watchlist (PG)' : 'Add to Sniper Watchlist (PG)'}
                              className={`cursor-pointer ${
                                sniperMap.has(row.symbol.toUpperCase())
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-300 dark:text-slate-600 hover:text-emerald-600 dark:hover:text-emerald-400'
                              }`}
                            >
                              <Crosshair className="w-3.5 h-3.5" />
                            </button>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                  {row.symbol}
                                </span>
                                {heldInfo && (
                                  <span
                                    title={`Owned: ${heldInfo.shares.toLocaleString('en-US')} kitta · Value: NPR ${Math.round(heldInfo.valueNpr).toLocaleString('en-US')} (${heldInfo.weightPct.toFixed(1)}% of portfolio)${secExposure ? ` · ${row.sector} weight: ${secExposure.weightPct.toFixed(1)}% (${secExposure.count} stocks)` : ''}`}
                                    className="text-[9px] font-bold uppercase tracking-wide text-blue-800 dark:text-blue-200 bg-blue-100/90 dark:bg-blue-900/75 px-1 py-0.5 rounded"
                                  >
                                    HELD {heldInfo.weightPct.toFixed(1)}%
                                  </span>
                                )}
                                {isTop3 && sRank && (
                                  <span
                                    className={`text-[9px] font-bold uppercase tracking-wide px-1 py-0.5 rounded ${
                                      isTop1
                                        ? 'text-emerald-900 dark:text-emerald-200 bg-emerald-200/90 dark:bg-emerald-900/80'
                                        : 'text-emerald-800 dark:text-emerald-300 bg-emerald-100/85 dark:bg-emerald-900/60'
                                    }`}
                                  >
                                    TOP #{sRank.rank}
                                  </span>
                                )}
                                {isBottom && (
                                  <span className="text-[9px] font-bold uppercase tracking-wide text-red-800 dark:text-red-300 bg-red-100/90 dark:bg-red-900/70 px-1 py-0.5 rounded">
                                    BOTTOM
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[165px]">
                                {row.sector}
                                {sRank && sRank.total >= 2 ? ` · #${sRank.rank}/${sRank.total}` : ''}
                                {secExposure && (
                                  <span
                                    className={`ml-1 font-semibold ${
                                      secExposure.weightPct >= 40
                                        ? 'text-red-700 dark:text-red-400'
                                        : secExposure.weightPct >= 30
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-blue-700 dark:text-blue-400'
                                    }`}
                                    title={`${row.sector} accounts for ${secExposure.weightPct.toFixed(1)}% of your portfolio (${secExposure.count} holdings)`}
                                  >
                                    · Sec {secExposure.weightPct.toFixed(0)}%
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold tracking-wide ${decisionBadgeCls(row.decision)}`}>
                          {row.decision}
                        </span>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtOpt(row.ltp, '', 1)}
                        {row.isLiveLtp && (
                          <span className="ml-1 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                            LIVE
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums"
                        title={
                          row.epsRawQuarter !== null
                            ? `Non-annualized ${row.quarter} Raw EPS: ${row.epsRawQuarter.toFixed(2)}`
                            : undefined
                        }
                      >
                        <div
                          className={`font-semibold ${
                            row.eps !== null && sectorAverages?.eps !== null && sectorAverages?.eps !== undefined
                              ? row.eps >= sectorAverages.eps
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmtOpt(row.eps, '', 2)}
                        </div>
                        <div className="mt-0.5 flex items-center justify-end gap-1 text-[9.5px] font-sans">
                          <span
                            title={
                              reliableTtm
                                ? `Consistent 4-quarter / 12-month EPS (${row.epsSourceLabel}${row.epsTtmPeriod ? ` · ${row.epsTtmPeriod}` : ''})`
                                : 'Single-quarter annualized estimate — seasonal revenue or one-off provisions can swing this EPS; prefer 4Q TTM when allocating capital.'
                            }
                            className={`px-1 py-0 rounded font-semibold ${
                              row.epsSource === 'unavailable'
                                ? 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800'
                                : reliableTtm
                                  ? 'text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/60'
                                  : 'text-amber-900 dark:text-amber-200 bg-amber-100/90 dark:bg-amber-900/65'
                            }`}
                          >
                            {row.epsSource === 'unavailable'
                              ? 'N/A'
                              : reliableTtm
                                ? row.epsSourceLabel
                                : `⚠ ${row.epsSourceLabel}`}
                          </span>
                          {row.epsRawQuarter !== null && (
                            <span className="text-slate-500 dark:text-slate-400 font-mono">
                              R {row.epsRawQuarter.toFixed(2)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums"
                        title={
                          row.sectorAvgPe !== null
                            ? `${row.sector} sector avg P/E: ${row.sectorAvgPe.toFixed(1)}x (${row.sectorPePeerCount} peers, outliers >150x excluded)${row.sectorMedianPe !== null ? ` · Median ${row.sectorMedianPe.toFixed(1)}x` : ''}`
                            : `${row.peTtm !== null ? row.epsSourceLabel : 'Ann.'} P/E`
                        }
                      >
                        <div
                          className={`font-semibold ${
                            row.pe !== null && row.pe > 0 && row.sectorAvgPe !== null && row.sectorAvgPe > 0
                              ? row.pe <= row.sectorAvgPe
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmtOpt(row.pe, 'x', 1)}
                        </div>
                        <div className="text-[10px]">
                          {row.pe !== null && row.pe > 0 && row.sectorAvgPe !== null && row.sectorAvgPe > 0 ? (() => {
                            const diffPct = ((row.pe - row.sectorAvgPe) / row.sectorAvgPe) * 100;
                            const isCheaper = diffPct <= 0;
                            return (
                              <span className={isCheaper ? 'text-emerald-700/90 dark:text-emerald-400/90' : 'text-red-700/90 dark:text-red-400/90'}>
                                Ind {row.sectorAvgPe.toFixed(1)} ({diffPct > 0 ? '+' : ''}{diffPct.toFixed(0)}%)
                              </span>
                            );
                          })() : (
                            <span className={row.peTtm !== null ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                              {row.peTtm !== null ? row.epsSourceLabel : 'Ann.'}
                              {row.sectorPePercentile !== null ? ` · ${row.sectorPePercentile.toFixed(0)}%` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            row.bvps !== null && sectorAverages?.bvps !== null && sectorAverages?.bvps !== undefined
                              ? row.bvps >= sectorAverages.bvps
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmtOpt(row.bvps, '', 1)}
                        </div>
                        <div className={`text-[10px] ${pctTone(row.bvpsYoyPct)}`}>{fmtSignedPct(row.bvpsYoyPct)}</div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            row.pb !== null && row.pb > 0 && sectorAverages?.pb !== null && sectorAverages?.pb !== undefined
                              ? row.pb <= sectorAverages.pb
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {fmtOpt(row.pb, 'x', 2)}
                        </div>
                        {sectorAverages?.pb !== null && sectorAverages?.pb !== undefined && row.pb !== null && row.pb > 0 && (() => {
                          const d = row.pb - sectorAverages.pb;
                          return (
                            <div className={`text-[10px] ${d <= 0 ? 'text-emerald-700/90 dark:text-emerald-400/90' : 'text-red-700/90 dark:text-red-400/90'}`}>
                              {d > 0 ? '+' : ''}{d.toFixed(2)}x
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums" title={row.dividendCapacity.note}>
                        <div
                          className={`font-semibold ${
                            row.dividendCapacity.status === 'Blocked'
                              ? 'text-red-700 dark:text-red-400'
                              : row.dividendCapacity.estDividendPct !== null && sectorAverages?.estDiv !== null && sectorAverages?.estDiv !== undefined
                                ? row.dividendCapacity.estDividendPct >= sectorAverages.estDiv
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                                : divStatusTone(row.dividendCapacity.status)
                          }`}
                        >
                          {row.dividendCapacity.status === 'Blocked'
                            ? '0% Blocked'
                            : row.dividendCapacity.estDividendPct !== null
                              ? `~${row.dividendCapacity.estDividendPct.toFixed(1)}%`
                              : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {row.dividendCapacity.distributablePoolPct !== null
                            ? `Pool ${row.dividendCapacity.distributablePoolPct.toFixed(0)}%`
                            : row.dividendCapacity.basis === 'np_proxy'
                              ? 'NP proxy'
                              : '—'}
                        </div>
                      </td>
                      <td
                        className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums"
                        title={
                          row.dividendCapacity.impliedYieldPct !== null && row.ltp !== null
                            ? `Est. Div ${row.dividendCapacity.estDividendPct?.toFixed(1) ?? '—'}% × (Rs 100 ÷ LTP Rs ${row.ltp.toFixed(1)}) = ${row.dividendCapacity.impliedYieldPct.toFixed(2)}% effective yield on current price (projection on face value Rs 100)`
                            : 'Effective dividend yield = Est. Div % × 100 ÷ LTP'
                        }
                      >
                        <div
                          className={`font-semibold ${
                            row.dividendCapacity.status === 'Blocked'
                              ? 'text-red-700 dark:text-red-400'
                              : row.dividendCapacity.impliedYieldPct !== null && sectorAverages?.effYield !== null && sectorAverages?.effYield !== undefined
                                ? row.dividendCapacity.impliedYieldPct >= sectorAverages.effYield
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {row.dividendCapacity.status === 'Blocked'
                            ? '0.00%'
                            : row.dividendCapacity.impliedYieldPct !== null
                              ? `${row.dividendCapacity.impliedYieldPct.toFixed(2)}%`
                              : '—'}
                        </div>
                        {sectorAverages?.effYield !== null && sectorAverages?.effYield !== undefined && row.dividendCapacity.impliedYieldPct !== null && row.dividendCapacity.status !== 'Blocked' && (() => {
                          const d = row.dividendCapacity.impliedYieldPct - sectorAverages.effYield;
                          return (
                            <div className={`text-[10px] ${d >= 0 ? 'text-emerald-700/90 dark:text-emerald-400/90' : 'text-red-700/90 dark:text-red-400/90'}`}>
                              {d >= 0 ? '+' : ''}{d.toFixed(2)}%
                            </div>
                          );
                        })()}
                      </td>
                      <td
                        className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums font-semibold ${
                          row.retainedEarningsCr === null
                            ? 'text-slate-400 dark:text-slate-500'
                            : row.retainedEarningsCr < 0
                              ? 'text-red-700 dark:text-red-400'
                              : sectorAverages?.retainedCr !== null && sectorAverages?.retainedCr !== undefined
                                ? row.retainedEarningsCr >= sectorAverages.retainedCr
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {fmtCr(row.retainedEarningsCr)}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            row.netProfitCr === null
                              ? 'text-slate-400 dark:text-slate-500'
                              : row.netProfitCr < 0
                                ? 'text-red-700 dark:text-red-400'
                                : sectorAverages?.netProfitCr !== null && sectorAverages?.netProfitCr !== undefined
                                  ? row.netProfitCr >= sectorAverages.netProfitCr
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                  : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmtCr(row.netProfitCr)}
                        </div>
                        {(row.netProfitYoyPct !== null || row.netProfitQoqPct !== null) && (
                          <div className="text-[10px] space-x-1">
                            <span className={pctTone(row.netProfitYoyPct)}>Y:{fmtSignedPct(row.netProfitYoyPct)}</span>
                            <span className={pctTone(row.netProfitQoqPct)}>Q:{fmtSignedPct(row.netProfitQoqPct)}</span>
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${
                          row.dividendCapacity.retainedToCapPct === null
                            ? 'text-slate-400 dark:text-slate-500'
                            : row.dividendCapacity.retainedToCapPct < 0
                              ? 'text-red-700 dark:text-red-400'
                              : sectorAverages?.rePaid !== null && sectorAverages?.rePaid !== undefined
                                ? row.dividendCapacity.retainedToCapPct >= sectorAverages.rePaid
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                                : 'text-slate-900 dark:text-slate-100'
                        }`}
                        title="True NFRS formula: Retained Earnings ÷ Paid-Up Capital × 100. Period-end RE already includes current YTD Net Profit (net of appropriations), so adding RE + NP double-counts profit. FY Pool shows RE + remaining FY profit (after 21% NRB reserve for BFIs)."
                      >
                        <div className="font-semibold">{fmtOpt(row.dividendCapacity.retainedToCapPct, '%', 1)}</div>
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          {row.dividendCapacity.rePlusRemNpToCapPct !== null
                            ? `FY ${row.dividendCapacity.rePlusRemNpToCapPct.toFixed(1)}%`
                            : '—'}
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtCapCr(row.paidUpCapitalCr)}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            row.reservesCr !== null && row.reservesCr < 0
                              ? 'text-red-700 dark:text-red-400'
                              : row.reservesCr !== null && sectorAverages?.reservesCr !== null && sectorAverages?.reservesCr !== undefined
                                ? row.reservesCr >= sectorAverages.reservesCr
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {fmtCr(row.reservesCr)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {fmtOpt(row.derivedRatios.reserveToCapitalRatio, 'x', 2)} Cap
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div
                          className={`font-semibold ${
                            row.roePct !== null && sectorAverages?.roe !== null && sectorAverages?.roe !== undefined
                              ? row.roePct >= sectorAverages.roe
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {fmtOpt(row.roePct, '%', 1)}
                        </div>
                        {sectorAverages?.roe !== null && sectorAverages?.roe !== undefined && row.roePct !== null && (() => {
                          const d = row.roePct - sectorAverages.roe;
                          return (
                            <div className={`text-[10px] ${d >= 0 ? 'text-emerald-700/90 dark:text-emerald-400/90' : 'text-red-700/90 dark:text-red-400/90'}`}>
                              {d > 0 ? '+' : ''}{d.toFixed(1)}pp
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-[11px]" title={row.balanceSheetRisk.note}>
                        <div className={bsRiskTone(row.balanceSheetRisk.flag)}>
                          {row.balanceSheetRisk.flag}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          Res {fmtOpt(row.derivedRatios.reserveToCapitalRatio, 'x', 2)} · D/E {fmtOpt(row.debtToEquity, 'x', 2)}
                        </div>
                      </td>

                      {showOverview && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className={`text-[11px] font-sans ${buyZoneTone(row.buyZone.status, row.buyZone.actionTag)}`}>
                              {row.buyZone.actionTag === 'SNIPER BUY ZONE' ? 'READY BUY' : row.buyZone.status === 'Blocked (Trap)' ? 'BLOCKED' : row.buyZone.status}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {row.buyZone.buyZoneLow !== null && row.buyZone.buyZoneHigh !== null
                                ? `${row.buyZone.buyZoneLow.toFixed(0)}–${row.buyZone.buyZoneHigh.toFixed(0)}`
                                : '—'}
                              {row.buyZone.distanceToZonePct !== null
                                ? ` (${fmtSignedPct(row.buyZone.distanceToZonePct, 0)})`
                                : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className={pctTone(row.buyZone.drawdown52wPct)}>
                              {fmtSignedPct(row.buyZone.drawdown52wPct)}
                            </div>
                            <div className={`text-[10px] font-sans ${trendTone(row.buyZone.trendState)}`}>
                              {row.buyZone.trendState}
                              {row.buyZone.rsi14 !== null ? ` · R${row.buyZone.rsi14.toFixed(0)}` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            <div className={`font-medium ${verdictTone(row.verdict)}`}>{row.verdict}</div>
                            {row.missingGateReasons?.length > 0 && (
                              <div className={`text-[10px] truncate max-w-[165px] ${row.balanceSheetRisk.isHardRisk ? 'text-red-700 dark:text-red-400 font-medium' : 'text-amber-700 dark:text-amber-400'}`} title={row.missingGateReasons.join(', ')}>
                                {row.missingGateReasons.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {row.undervaluedScore.toFixed(0)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.marginOfSafetyPct)}`}>
                            {fmtSignedPct(row.marginOfSafetyPct)}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-[11px]">
                            <div className={`font-medium ${row.earlySignalCount > 0 ? 'text-emerald-700 dark:text-emerald-400' : row.primaryArchetype === 'Developing' ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`}>
                              {row.primaryArchetype}
                            </div>
                            {row.earlySignalCount > 1 && (
                              <div className="text-[10px] font-mono text-emerald-600/90 dark:text-emerald-400/90">
                                {row.earlySignalCount} strong
                              </div>
                            )}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono font-semibold tabular-nums ${row.earlySignalScore >= 70 ? 'text-emerald-700 dark:text-emerald-400' : row.earlySignalScore >= 50 ? 'text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'}`}>
                            {row.earlySignalScore.toFixed(0)}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-[11px]">
                            <div className={`font-medium ${coreFlagTone(row.coreQuality.flag)}`}>{row.coreQuality.flag}</div>
                            {row.dilution.status === 'Diluted' && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-400">Diluted</div>
                            )}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-[11px] text-slate-700 dark:text-slate-300">
                            {row.inflection.label}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.reactionBroker.reactionGapPct)}`}>
                            {fmtSignedPct(row.reactionBroker.reactionGapPct)}
                          </td>
                        </>
                      )}
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtCapCr(row.marketCapCr)}</div>
                        <div className={`text-[10px] font-sans font-medium ${capCategoryTone(row.capCategory)}`}>
                          {row.capCategory}
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {row.fiscalYear} {row.quarter}
                      </td>

                      {showGrowth && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap text-[11px]">
                            <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${growthMomentumCls(row.periodGrowth.momentum)}`}>
                              {row.periodGrowth.momentum}
                            </span>
                            <div className="text-[9px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                              {row.periodGrowth.qoqBasis === 'standalone' ? 'Qtr Adj' : row.periodGrowth.qoqBasis === 'raw_filing' ? 'Raw YTD' : '—'}
                            </div>
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.revenue.qoqPct)}`}>
                            {row.periodGrowth.revenue.turnaroundQoq ? 'Turnaround' : fmtSignedPct(row.periodGrowth.revenue.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.revenue.yoyPct)}`}>
                            {row.periodGrowth.revenue.turnaroundYoy ? 'Turnaround' : fmtSignedPct(row.periodGrowth.revenue.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.operatingProfit.qoqPct)}`}>
                            {row.periodGrowth.operatingProfit.turnaroundQoq ? 'Turnaround' : fmtSignedPct(row.periodGrowth.operatingProfit.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.operatingProfit.yoyPct)}`}>
                            {row.periodGrowth.operatingProfit.turnaroundYoy ? 'Turnaround' : fmtSignedPct(row.periodGrowth.operatingProfit.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums font-medium ${pctTone(row.periodGrowth.netProfit.qoqPct)}`}>
                            {row.periodGrowth.netProfit.turnaroundQoq ? 'Turnaround' : fmtSignedPct(row.periodGrowth.netProfit.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums font-medium ${pctTone(row.periodGrowth.netProfit.yoyPct)}`}>
                            {row.periodGrowth.netProfit.turnaroundYoy ? 'Turnaround' : fmtSignedPct(row.periodGrowth.netProfit.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.eps.qoqPct)}`}>
                            {row.periodGrowth.eps.turnaroundQoq ? 'Turnaround' : fmtSignedPct(row.periodGrowth.eps.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.eps.yoyPct)}`}>
                            {row.periodGrowth.eps.turnaroundYoy ? 'Turnaround' : fmtSignedPct(row.periodGrowth.eps.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.reserves.qoqPct)}`}>
                            {fmtSignedPct(row.periodGrowth.reserves.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.reserves.yoyPct)}`}>
                            {fmtSignedPct(row.periodGrowth.reserves.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.retainedEarnings.qoqPct)}`}>
                            {fmtSignedPct(row.periodGrowth.retainedEarnings.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.retainedEarnings.yoyPct)}`}>
                            {fmtSignedPct(row.periodGrowth.retainedEarnings.yoyPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.bvps.qoqPct)}`}>
                            {fmtSignedPct(row.periodGrowth.bvps.qoqPct)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.periodGrowth.bvps.yoyPct)}`}>
                            {fmtSignedPct(row.periodGrowth.bvps.yoyPct)}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-[10px]">
                            <div className={pctTone(row.periodGrowth.roePct.qoqDelta)}>Q: {fmtSignedPp(row.periodGrowth.roePct.qoqDelta, 1)}</div>
                            <div className={pctTone(row.periodGrowth.roePct.yoyDelta)}>Y: {fmtSignedPp(row.periodGrowth.roePct.yoyDelta, 1)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-[10px]">
                            <div className={row.periodGrowth.nplPct.qoqDelta !== null ? (row.periodGrowth.nplPct.qoqDelta <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400') : 'text-slate-400'}>Q: {fmtSignedPp(row.periodGrowth.nplPct.qoqDelta, 2)}</div>
                            <div className={row.periodGrowth.nplPct.yoyDelta !== null ? (row.periodGrowth.nplPct.yoyDelta <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400') : 'text-slate-400'}>Y: {fmtSignedPp(row.periodGrowth.nplPct.yoyDelta, 2)}</div>
                          </td>
                        </>
                      )}

                      {showPnl && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.revenueCr)}</div>
                            <div className="text-[10px] space-x-1">
                              <span className={pctTone(row.revenueYoyPct)}>Y:{fmtSignedPct(row.revenueYoyPct)}</span>
                              <span className={pctTone(row.revenueQoqPct)}>Q:{fmtSignedPct(row.revenueQoqPct)}</span>
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.operatingProfitCr)}</div>
                            <div className="text-[10px] space-x-1">
                              <span className={pctTone(row.operatingProfitYoyPct)}>Y:{fmtSignedPct(row.operatingProfitYoyPct)}</span>
                              <span className={pctTone(row.operatingProfitQoqPct)}>Q:{fmtSignedPct(row.operatingProfitQoqPct)}</span>
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.ebitCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.derivedRatios.ebitdaCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.depreciationCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.interestExpenseCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.derivedRatios.interestCoverage, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.derivedRatios.priceToEbitda, 'x', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.operatingMarginPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.netMarginPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.roaPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.roicPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.ocfCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.capexCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.fcfCr)}</td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.derivedRatios.fcfYieldPct)}`}>{fmtOpt(row.derivedRatios.fcfYieldPct, '%', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.ownerEarningsCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.dividendYieldPct, '%', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.payoutRatioPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.netPremiumCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.claimRatioPct, '%', 1)}</td>
                        </>
                      )}

                      {showBalance && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.netWorthCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.totalAssetsCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.totalLiabilitiesCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtOpt(row.derivedRatios.reserveToCapitalRatio, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.totalDebtCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.cashCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.derivedRatios.netDebtCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.currentAssetsCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.currentLiabilitiesCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.currentRatio, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.debtToEquity, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.depositsCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.loansCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.cdRatioPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.nplPct, '%', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.carPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.solvencyRatio, 'x', 2)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </section>

      {/* Selected Company Full 6-Signal Digest */}
      {selected && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">{selected.symbol}</span>
                <span className={`px-2 py-0.5 rounded border text-[11px] font-bold tracking-wide ${decisionBadgeCls(selected.decision)}`}>
                  {selected.decision}
                </span>
                <span className="text-sm text-slate-600 dark:text-slate-300">{selected.companyName}</span>
                <span className={`text-xs font-semibold ${verdictTone(selected.verdict)}`}>{selected.verdict}</span>
                <span className={`text-xs font-medium ${capCategoryTone(selected.capCategory)}`}>{selected.capCategory}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-medium text-slate-900 dark:text-slate-100">{selected.periodLabel}:</span>{' '}
                {selected.plainSummary} · Market Cap {fmtCapCr(selected.marketCapCr)} · Paid-Up {fmtCapCr(selected.paidUpCapitalCr)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => onSelectFundamentalMenu('financials-vault', selected.symbol)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Database className="w-3.5 h-3.5" /><span>Raw Vault</span>
              </button>
              <button type="button" onClick={() => onOpenValuation(selected.symbol)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Scale className="w-3.5 h-3.5" /><span>Valuation</span>
              </button>
              <button type="button" onClick={() => onOpenAnnualReports(selected.symbol)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <FileText className="w-3.5 h-3.5" /><span>Annual</span>
              </button>
              <button type="button" onClick={() => onInspectInAnalyzer(selected.symbol)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <BarChart2 className="w-3.5 h-3.5" /><span>Chart</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('nepse-verify-symbol', { detail: { symbol: selected.symbol } })
                  )
                }
                title={`Search web for ${selected.symbol} annual report, early info, AGM/dividend notices and verify/contradict against DB`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" /><span>Verify vs Web</span>
              </button>
            </div>
          </div>

          {/* Expected Dividend Capacity (on Paid-Up) & Balance Sheet Risk Guard */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className={`border rounded-md p-3 space-y-1 ${
              selected.balanceSheetRisk.isHardRisk
                ? 'border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30'
                : selected.balanceSheetRisk.flag === 'Watch'
                  ? 'border-amber-200 dark:border-amber-800/80 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/15'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <ShieldAlert className={`w-4 h-4 ${selected.balanceSheetRisk.isHardRisk ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                  Balance Sheet, Reserve &amp; Debt Guard
                </span>
                <span className={`text-[11px] font-semibold ${bsRiskTone(selected.balanceSheetRisk.flag)}`}>
                  {selected.balanceSheetRisk.flag}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                Reserves: {fmtCr(selected.reservesCr)} ({fmtOpt(selected.derivedRatios.reserveToCapitalRatio, 'x', 2)} Cap) · Retained: {fmtCr(selected.retainedEarningsCr)} · D/E: {fmtOpt(selected.debtToEquity, 'x', 2)} · Int. Cov: {fmtOpt(selected.derivedRatios.interestCoverage, 'x', 2)}
              </div>
              <p className={`text-[11px] ${selected.balanceSheetRisk.isHardRisk ? 'text-red-800 dark:text-red-300 font-medium' : 'text-slate-600 dark:text-slate-300'}`}>
                {selected.balanceSheetRisk.note}
              </p>
            </div>

            <div className={`border rounded-md p-3 space-y-1 ${
              selected.dividendCapacity.status === 'Blocked'
                ? 'border-red-300 dark:border-red-800 bg-red-50/50 dark:bg-red-950/25'
                : selected.dividendCapacity.status === 'Strong (≥15%)'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
            }`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Est. Dividend Capacity (on Paid-Up Capital)
                </span>
                <span className={`font-mono font-bold text-xs ${divStatusTone(selected.dividendCapacity.status)}`}>
                  {selected.dividendCapacity.status === 'Blocked'
                    ? '0% Blocked'
                    : selected.dividendCapacity.estDividendPct !== null
                      ? `~${selected.dividendCapacity.estDividendPct.toFixed(1)}%`
                      : 'Unavailable'}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                RE/Paid: <span className="font-semibold">{fmtOpt(selected.dividendCapacity.retainedToCapPct, '%', 1)}</span> ({fmtCr(selected.retainedEarningsCr)} ÷ {fmtCapCr(selected.paidUpCapitalCr)}, no NP double-count) · FY Pool: {fmtOpt(selected.dividendCapacity.rePlusRemNpToCapPct, '%', 1)} · Face Yield: {fmtOpt(selected.dividendCapacity.impliedYieldPct, '%', 2)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {selected.dividendCapacity.note}
              </p>
            </div>
          </div>

          {/* Buy Zone & Sniper Alert Card */}
          <div className={`border rounded-md p-3 flex flex-wrap items-center justify-between gap-3 ${
            selected.buyZone.actionTag === 'SNIPER BUY ZONE'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/25'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
          }`}>
            <div className="space-y-1 text-xs min-w-[240px] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Crosshair className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">Buy Zone &amp; 52W Falling-Knife Guard</span>
                <span className={`font-semibold text-[11px] ${buyZoneTone(selected.buyZone.status, selected.buyZone.actionTag)}`}>
                  {selected.buyZone.actionTag} · {selected.buyZone.status}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                {selected.buyZone.note}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                Anchors: {selected.buyZone.anchorsUsed.length > 0 ? selected.buyZone.anchorsUsed.join(' · ') : 'Unavailable'} · 52W Range: {fmtOpt(selected.buyZone.low52w, '', 0)}–{fmtOpt(selected.buyZone.high52w, '', 0)} · 120d Support: {fmtOpt(selected.buyZone.support120d, '', 0)} · SMA20/50: {fmtOpt(selected.buyZone.sma20, '', 0)} / {fmtOpt(selected.buyZone.sma50, '', 0)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                value={sniperTargetInput}
                onChange={(e) => setSniperTargetInput(e.target.value)}
                placeholder={selected.buyZone.buyZoneHigh ? `Target ≤ ${selected.buyZone.buyZoneHigh}` : 'Target Rs'}
                className="w-28 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={sniperNoteInput}
                onChange={(e) => setSniperNoteInput(e.target.value)}
                placeholder="Note (optional)"
                className="w-36 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={sniperSaving}
                onClick={() => {
                  const parsed = sniperTargetInput.trim() !== '' ? Number(sniperTargetInput) : selected.buyZone.buyZoneHigh;
                  void toggleSniperWatch(
                    selected,
                    parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                    sniperNoteInput.trim() || null
                  ).then(() => {
                    setSniperTargetInput('');
                    setSniperNoteInput('');
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>{sniperMap.has(selected.symbol.toUpperCase()) ? 'Update Alert (PG)' : 'Add Sniper Alert (PG)'}</span>
              </button>
            </div>
          </div>

          {/* Early-Entry BS/PL Undervalued Archetype Signals */}
          {selected.earlySignals?.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Early-Entry BS/PL Undervalued Archetypes (Zero Hardcode)
                </h3>
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  Setup Score: <strong className="text-slate-900 dark:text-slate-100">{selected.earlySignalScore.toFixed(0)}/100</strong> · {selected.earlySignalCount} Strong Archetype(s)
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2.5 text-xs">
                {selected.earlySignals.map((sig) => (
                  <div
                    key={sig.id}
                    className={`border rounded-md p-2.5 space-y-1 ${
                      sig.status === 'Strong'
                        ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : sig.status === 'Developing'
                          ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="font-semibold text-[11px] text-slate-900 dark:text-slate-100 leading-tight">
                        {sig.label}
                      </span>
                      <span className={`font-semibold text-[10px] whitespace-nowrap ${archetypeStatusTone(sig.status)}`}>
                        {sig.status}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-400">
                      Checks: {sig.evidenceMet}/{sig.availableChecks} met ({sig.score.toFixed(0)}/100)
                    </div>
                    {sig.reasons.length > 0 && (
                      <ul className="space-y-0.5 text-[10px] text-slate-700 dark:text-slate-300">
                        {sig.reasons.slice(0, 3).map((reason, rIdx) => (
                          <li key={`${sig.id}-${rIdx}-${reason}`}>• {reason}</li>
                        ))}
                      </ul>
                    )}
                    {sig.status === 'Unavailable' && sig.missing.length > 0 && (
                      <p className="text-[10px] text-slate-400 dark:text-slate-500">
                        Missing: {sig.missing.slice(0, 2).join(', ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 text-xs">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  1. Core vs One-Off Trap
                </span>
                <span className={`font-semibold ${coreFlagTone(selected.coreQuality.flag)}`}>{selected.coreQuality.flag}</span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                NP–Op Gap: {fmtSignedPct(selected.coreQuality.oneOffGapPct)} · OCF/NP: {fmtOpt(selected.coreQuality.ocfToProfitRatio, 'x', 2)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.coreQuality.note}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  2. QoQ Inflection
                </span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">{selected.inflection.label}</span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                Rev Streak: {selected.inflection.revenueStreak}Q · EPS Streak: {selected.inflection.epsStreak}Q · Margin Δ: {fmtSignedPct(selected.inflection.marginTrendDeltaPct)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.inflection.note}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">3. Capital Dilution Check</span>
                <span className={`font-semibold ${selected.dilution.status === 'Diluted' ? 'text-amber-700 dark:text-amber-400' : selected.dilution.status === 'Accretive' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`}>
                  {selected.dilution.status}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                Capital YoY: {fmtSignedPct(selected.dilution.shareCapitalYoyPct)} · NP–EPS Gap: {fmtSignedPct(selected.dilution.profitVsEpsGapPct)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.dilution.note}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">4. Sector Drivers ({selected.sectorGroup})</div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.sectorDrivers.note}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">5. Price Gap &amp; Smart Brokers</span>
                <span className={`font-semibold ${selected.reactionBroker.uncrowdedSetup ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'}`}>
                  {selected.reactionBroker.smartBrokerLabel ?? (selected.reactionBroker.uncrowdedSetup ? 'Uncrowded' : '—')}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                30d: {fmtSignedPct(selected.reactionBroker.priceRet30dPct)} · 60d: {fmtSignedPct(selected.reactionBroker.priceRet60dPct)} · Sup→LTP: {fmtOpt(selected.reactionBroker.supportToLtpSmartAvgCost ?? selected.reactionBroker.supportToLtpTop5AvgCost, '', 1)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.reactionBroker.note}</p>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">6. Own Historical Band</span>
                <span className={`font-semibold ${selected.ownValuationBand.status === 'Below Own History' ? 'text-emerald-700 dark:text-emerald-400' : selected.ownValuationBand.status === 'Above Own History' ? 'text-red-700 dark:text-red-400' : 'text-slate-600 dark:text-slate-300'}`}>
                  {selected.ownValuationBand.status}
                </span>
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                Med P/E: {fmtOpt(selected.ownValuationBand.ownPeMedian, 'x', 1)} · Range: {fmtOpt(selected.ownValuationBand.ownPeMin, '', 1)}–{fmtOpt(selected.ownValuationBand.ownPeMax, 'x', 1)}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">{selected.ownValuationBand.note}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" /><span>Strengths</span>
              </div>
              {selected.strengths.length > 0 ? (
                <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                  {selected.strengths.map((s, idx) => (<li key={`${idx}-${s}`}>• {s}</li>))}
                </ul>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">No standout positive triggers this quarter.</p>
              )}
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" /><span>Watchouts / Traps</span>
              </div>
              {selected.watchouts.length > 0 ? (
                <ul className="space-y-1 text-slate-700 dark:text-slate-300">
                  {selected.watchouts.map((w, idx) => (<li key={`${idx}-${w}`}>• {w}</li>))}
                </ul>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">No major red flags triggered.</p>
              )}
            </div>
          </div>

          {/* Dedicated Previous-Quarter (QoQ) vs Year-over-Year (YoY) Growth Table */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  QoQ (Previous Qtr) &amp; YoY (Last FY Same Qtr) Growth
                </h3>
                <span className={`inline-flex px-1.5 py-0.5 rounded border text-[10px] font-semibold ${growthMomentumCls(selected.periodGrowth.momentum)}`}>
                  {selected.periodGrowth.momentum}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {selected.periodGrowth.note}
              </span>
            </div>
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 px-3 font-medium">Metric</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">Current ({selected.periodGrowth.currentPeriodLabel})</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">Prev Qtr ({selected.periodGrowth.prevPeriodLabel ?? '—'})</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">QoQ {selected.periodGrowth.qoqBasis === 'standalone' ? '(Qtr Adj)' : '(Raw)'}</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">Last FY ({selected.periodGrowth.yoyPeriodLabel ?? '—'})</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">YoY Growth</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                  {([
                    { label: 'Op. Revenue', m: selected.periodGrowth.revenue, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: 'Op. Profit', m: selected.periodGrowth.operatingProfit, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: 'Net Profit', m: selected.periodGrowth.netProfit, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: `EPS (${selected.epsSourceLabel})`, m: selected.periodGrowth.eps, fmt: (v: number | null) => fmtOpt(v, '', 2), isPp: false, lowerGood: false },
                    { label: 'Reserves', m: selected.periodGrowth.reserves, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: 'Retained Earnings', m: selected.periodGrowth.retainedEarnings, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: 'BVPS', m: selected.periodGrowth.bvps, fmt: (v: number | null) => fmtOpt(v, '', 1), isPp: false, lowerGood: false },
                    { label: 'Net Worth', m: selected.periodGrowth.netWorth, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: false },
                    { label: 'ROE %', m: selected.periodGrowth.roePct, fmt: (v: number | null) => fmtOpt(v, '%', 1), isPp: true, lowerGood: false },
                    ...(isBfi(selected.sectorGroup)
                      ? [{ label: 'NPL %', m: selected.periodGrowth.nplPct, fmt: (v: number | null) => fmtOpt(v, '%', 2), isPp: true, lowerGood: true }]
                      : [{ label: 'Total Debt', m: selected.periodGrowth.debt, fmt: (v: number | null) => fmtCr(v), isPp: false, lowerGood: true }]),
                  ]).map((g) => {
                    const qVal = g.isPp ? g.m.qoqDelta : g.m.qoqPct;
                    const yVal = g.isPp ? g.m.yoyDelta : g.m.yoyPct;
                    const tone = (val: number | null) => {
                      if (val === null) return 'text-slate-400 dark:text-slate-500';
                      if (g.lowerGood) return val <= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400';
                      return pctTone(val);
                    };
                    return (
                      <tr key={g.label}>
                        <td className="py-1.5 px-3 font-sans font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{g.label}</td>
                        <td className="py-1.5 px-2.5 text-right text-slate-900 dark:text-slate-100">{g.fmt(g.m.current)}</td>
                        <td className="py-1.5 px-2.5 text-right text-slate-500 dark:text-slate-400">{g.fmt(g.m.prevQuarter)}</td>
                        <td className={`py-1.5 px-2.5 text-right font-medium ${tone(qVal)}`}>
                          {g.m.turnaroundQoq ? 'Turnaround' : g.isPp ? fmtSignedPp(qVal, 2) : fmtSignedPct(qVal)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right text-slate-500 dark:text-slate-400">{g.fmt(g.m.prevYearSameQ)}</td>
                        <td className={`py-1.5 px-2.5 text-right font-medium ${tone(yVal)}`}>
                          {g.m.turnaroundYoy ? 'Turnaround' : g.isPp ? fmtSignedPp(yVal, 2) : fmtSignedPct(yVal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {selected.quarterlyHistory.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Recent Quarters Trend ({selected.symbol})
                </h3>
                <button type="button" onClick={() => onInspectSymbol(selected.symbol)} className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer">
                  Open Stock Explorer →
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-1.5 px-3 font-medium">Period</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Op. Revenue</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Op. Profit</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">Net Profit</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">EPS</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">BVPS</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">ROE</th>
                      <th className="py-1.5 px-2.5 font-medium text-right">{isBfi(selected.sectorGroup) ? 'NPL%' : 'OCF'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {selected.quarterlyHistory.map((pt) => (
                      <tr key={pt.periodLabel}>
                        <td className="py-1.5 px-3 text-slate-800 dark:text-slate-200 whitespace-nowrap">{pt.periodLabel}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.revenueCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.operatingProfitCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtCr(pt.netProfitCr)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.eps, '', 2)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.bvps, '', 1)}</td>
                        <td className="py-1.5 px-2.5 text-right">{fmtOpt(pt.roePct, '%', 1)}</td>
                        <td className="py-1.5 px-2.5 text-right">{isBfi(selected.sectorGroup) ? fmtOpt(pt.nplPct, '%', 2) : fmtCr(pt.ocfCr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {validation && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              PostgreSQL Historical Validation (3M / 6M / 12M Forward Returns)
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {validation.totalSnapshots} snapshot(s) · {validation.distinctDates} date(s)
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{validation.note}</p>
          {validation.buckets.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 px-3 font-medium">Verdict Bucket</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">Snapshots</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">3M Avg (Hit%)</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">6M Avg (Hit%)</th>
                    <th className="py-1.5 px-2.5 font-medium text-right">12M Avg (Hit%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                  {validation.buckets.map((b) => (
                    <tr key={b.verdict}>
                      <td className="py-1.5 px-3 font-sans font-medium text-slate-800 dark:text-slate-200">{b.label}</td>
                      <td className="py-1.5 px-2.5 text-right">{b.count}</td>
                      <td className="py-1.5 px-2.5 text-right">{b.matured3mCount > 0 ? `${fmtSignedPct(b.avgRet3mPct)} (${b.hitRate3mPct?.toFixed(0)}%)` : '—'}</td>
                      <td className="py-1.5 px-2.5 text-right">{b.matured6mCount > 0 ? `${fmtSignedPct(b.avgRet6mPct)} (${b.hitRate6mPct?.toFixed(0)}%)` : '—'}</td>
                      <td className="py-1.5 px-2.5 text-right">{b.matured12mCount > 0 ? `${fmtSignedPct(b.avgRet12mPct)} (${b.hitRate12mPct?.toFixed(0)}%)` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {data?.caveats?.length ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50/60 dark:bg-slate-950/40 px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
          {data.caveats.map((c, idx) => (<p key={`${idx}-${c}`}>• {c}</p>))}
        </div>
      ) : null}

      {rankTooltip && (
        <div
          style={{ left: `${rankTooltip.x}px`, top: `${rankTooltip.y}px` }}
          className={`fixed z-50 pointer-events-none px-2.5 py-1 rounded shadow-lg border text-[11px] font-medium whitespace-nowrap max-w-[92vw] truncate ${
            rankTooltip.tone === 'top'
              ? 'bg-emerald-950/95 text-emerald-100 border-emerald-700'
              : rankTooltip.tone === 'bottom'
                ? 'bg-red-950/95 text-red-100 border-red-700'
                : 'bg-slate-900/95 text-slate-100 border-slate-700'
          }`}
        >
          {rankTooltip.text}
        </div>
      )}
    </div>
  );
};
