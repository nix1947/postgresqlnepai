import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Award,
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Filter,
  Flame,
  Gem,
  GitBranch,
  GitCompare,
  Layers,
  RefreshCw,
  Rocket,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { InfoTip } from '../components/InfoTip';
import { useCompareList } from '../hooks/useWatchlist';
import {
  INSTITUTIONAL_FUNDAMENTAL_LENSES,
  rankByInstitutionalLens,
  type FundamentalDiagnosticResult,
  type InstitutionalFundamentalLens,
} from '../utils/fundamentalSorters';
import type {
  MasterScreenerPreset,
  MasterScreenerResponse,
  MasterScreenerRow,
} from '../types/fundamental';

interface MasterScreenerViewProps {
  equityOnly: boolean;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
  onInspectInScreener: (symbol: string) => void;
}

type SortKey =
  | 'masterScore'
  | 'ltp'
  | 'changePct'
  | 'playerInterestScore'
  | 'avgTurnover20Cr'
  | 'turnoverSpikeMult'
  | 'technicalScore'
  | 'rsi14'
  | 'marginOfSafetyPct'
  | 'valuationHealthScore'
  | 'pe'
  | 'pb'
  | 'bvps'
  | 'roePct'
  | 'netMarginPct'
  | 'earningsMomentumScore'
  | 'eps'
  | 'epsGrowth'
  | 'dpsRs'
  | 'dividendYieldPct'
  | 'bonusPct'
  | 'reservesCr'
  | 'reserveToCapitalRatio'
  | 'shareCapitalCr'
  | 'nplPct'
  | 'debtToEquity'
  | 'carPct'
  | 'hiddenGemScore'
  | 'tenXScore'
  | 'bull5yMultiple'
  | 'comingQuarterScore'
  | 'regRisk'
  | 'regOpp'
  | 'mfFundsCount'
  | 'mfValueCr'
  | 'mfShares'
  | 'mfConfluence';

type TableColumnView = 'confluence' | 'fundamentals_dps' | 'valuation_10x' | 'technical_flow';

type ExpertQuickPresetId =
  | 'bonus_reserve_gems'
  | 'dividend_value'
  | 'clean_bfi_mf'
  | 'low_cap_compounders'
  | 'garp_uptrend';

const EXPERT_QUICK_PRESETS: Array<{
  id: ExpertQuickPresetId;
  label: string;
  hint: string;
  targetView: TableColumnView;
}> = [
  {
    id: 'bonus_reserve_gems',
    label: 'High Reserve Bonus Gems',
    hint: 'Res/Cap ≥ 1.0x · EPS ≥ 20 · ROE ≥ 12% · P/E 5–30x',
    targetView: 'fundamentals_dps',
  },
  {
    id: 'dividend_value',
    label: 'Dividend + Value Compounders',
    hint: 'DPS ≥ Rs 10 · P/E ≤ 25x · EPS > 0 · Beats Nepal FD',
    targetView: 'fundamentals_dps',
  },
  {
    id: 'clean_bfi_mf',
    label: 'Clean BFIs & MF (Low NPL)',
    hint: 'NPL ≤ 3.5% · CAR ≥ 11.5% · ROE ≥ 11% · P/B ≤ 2.5x',
    targetView: 'fundamentals_dps',
  },
  {
    id: 'low_cap_compounders',
    label: 'Low-Cap High-ROE Gems',
    hint: 'Paid-Up Cap ≤ 150 Cr · ROE ≥ 14% · Res/Cap ≥ 0.6x · EPS ≥ 15',
    targetView: 'fundamentals_dps',
  },
  {
    id: 'garp_uptrend',
    label: 'GARP Value + Uptrend',
    hint: 'EPS ≥ 15 · P/E 5–28x · MoS ≥ 5% · Above EMA20',
    targetView: 'confluence',
  },
];

const PRESET_MENUS: Array<{
  id: MasterScreenerPreset;
  label: string;
  subtitle: string;
  defaultSort: SortKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'master_all',
    label: 'Master Confluence',
    subtitle: 'Balanced best across Valuation, Fundamentals, Technicals & Player Flow',
    defaultSort: 'masterScore',
    icon: Layers,
  },
  {
    id: 'player_liquidity',
    label: 'Player Flow & Liquidity',
    subtitle: 'Active institutional/HNI ticket sizes, volume spikes & smart-money accumulation',
    defaultSort: 'playerInterestScore',
    icon: Flame,
  },
  {
    id: 'best_valuation',
    label: 'Best Valuation',
    subtitle: 'Deep Margin of Safety, Buy Zone entries, low P/E & FD yield spread',
    defaultSort: 'marginOfSafetyPct',
    icon: Scale,
  },
  {
    id: 'annual_gems',
    label: 'Annual Report Gems',
    subtitle: 'Annual/Q4 verified reports, high Reserve/Capital bonus cushions & hidden gems',
    defaultSort: 'hiddenGemScore',
    icon: Gem,
  },
  {
    id: 'fundamental_titans',
    label: 'Fundamental Titans',
    subtitle: '9-Investor framework qualifiers, high ROE moats & clean solvency',
    defaultSort: 'valuationHealthScore',
    icon: Award,
  },
  {
    id: 'earnings_accelerators',
    label: 'Earnings & Growth',
    subtitle: 'High EPS power, ROE compounding, FD spread & accelerating earnings momentum',
    defaultSort: 'earningsMomentumScore',
    icon: TrendingUp,
  },
  {
    id: 'technical_breakouts',
    label: 'Technical Breakouts',
    subtitle: '20D volume breakouts, Strong Uptrends, EMA20 & D120/D180 Golden Cross',
    defaultSort: 'technicalScore',
    icon: Activity,
  },
  {
    id: 'future_10x',
    label: 'Future 10x Runway',
    subtitle: 'Small/mid-cap runway, ROE compounding, earnings inflection & 5Y Bull upside',
    defaultSort: 'tenXScore',
    icon: Rocket,
  },
  {
    id: 'coming_qtr_blowup',
    label: 'Next Qtr Blow-Up',
    subtitle: 'Current-FY quarter signals upside earnings/valuation blow-up with cited refs',
    defaultSort: 'comingQuarterScore',
    icon: TrendingUp,
  },
  {
    id: 'coming_qtr_blowdown',
    label: 'Next Qtr Blow-Down',
    subtitle: 'Current-FY quarter signals margin, NPL, or regulatory downside risk with cited refs',
    defaultSort: 'comingQuarterScore',
    icon: Flame,
  },
];

function fmtRs(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toFixed(digits)}`;
}

function fmtNum(v: number | null | undefined, digits = 1, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

function fmtSigned(v: number | null | undefined, digits = 1, suffix = '%'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

function scoreTone(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'text-slate-400';
  if (score >= 70) return 'text-emerald-600 dark:text-emerald-400 font-bold';
  if (score >= 55) return 'text-blue-600 dark:text-blue-400 font-semibold';
  if (score >= 40) return 'text-amber-600 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

export const MasterScreenerView: React.FC<MasterScreenerViewProps> = ({
  equityOnly,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onInspectInScreener,
}) => {
  const { hasCompare, toggleCompare } = useCompareList();
  const [annualWeightPct, setAnnualWeightPct] = useState<number>(70);
  const [data, setData] = useState<MasterScreenerResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [preset, setPreset] = useState<MasterScreenerPreset>('master_all');
  const [institutionalLens, setInstitutionalLens] = useState<InstitutionalFundamentalLens | null>(null);
  const [syncedFundamentalsOnly, setSyncedFundamentalsOnly] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<SortKey>('masterScore');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [tableView, setTableView] = useState<TableColumnView>('confluence');
  const [activeExpertPreset, setActiveExpertPreset] = useState<ExpertQuickPresetId | null>(null);
  const [showFilters, setShowFilters] = useState<boolean>(true);
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);

  // Filter States across all requested domains
  const [search, setSearch] = useState<string>('');
  const [sectorFilter, setSectorFilter] = useState<string>('ALL');
  const [regFilter, setRegFilter] = useState<'ALL' | 'high_risk' | 'opportunity' | 'active_alerts' | 'clean'>('ALL');
  const [annualOnly, setAnnualOnly] = useState<boolean>(false);
  const [excludeRiskFlags, setExcludeRiskFlags] = useState<boolean>(false);

  // Liquidity / Player filters
  const [minAvgTurnoverCr, setMinAvgTurnoverCr] = useState<string>('');
  const [minVolSpike, setMinVolSpike] = useState<string>('');
  const [accumulationOnly, setAccumulationOnly] = useState<boolean>(false);
  const [playerTierFilter, setPlayerTierFilter] = useState<string>('ALL');

  // Price & Valuation filters
  const [minLtp, setMinLtp] = useState<string>('');
  const [maxLtp, setMaxLtp] = useState<string>('');
  const [minMosPct, setMinMosPct] = useState<string>('');
  const [minPe, setMinPe] = useState<string>('');
  const [maxPe, setMaxPe] = useState<string>('');
  const [minPb, setMinPb] = useState<string>('');
  const [maxPb, setMaxPb] = useState<string>('');
  const [maxPeg, setMaxPeg] = useState<string>('');
  const [minHealthScore, setMinHealthScore] = useState<string>('');
  const [inBuyZoneOnly, setInBuyZoneOnly] = useState<boolean>(false);
  const [beatsFdOnly, setBeatsFdOnly] = useState<boolean>(false);

  // Technical filters
  const [trendFilter, setTrendFilter] = useState<string>('ALL');
  const [rsiBand, setRsiBand] = useState<'ALL' | 'sweet_spot' | 'oversold' | 'momentum'>('ALL');
  const [aboveEma20Only, setAboveEma20Only] = useState<boolean>(false);
  const [breakout20dOnly, setBreakout20dOnly] = useState<boolean>(false);

  // Fundamental, DPS, Reserves, Capital, Solvency & 10x filters
  const [minEps, setMinEps] = useState<string>('');
  const [maxEps, setMaxEps] = useState<string>('');
  const [minBvps, setMinBvps] = useState<string>('');
  const [minRoePct, setMinRoePct] = useState<string>('');
  const [minNetMarginPct, setMinNetMarginPct] = useState<string>('');
  const [minPassedInvestors, setMinPassedInvestors] = useState<string>('');
  const [minReserveCap, setMinReserveCap] = useState<string>('');
  const [minReservesCr, setMinReservesCr] = useState<string>('');
  const [minReservesPerShare, setMinReservesPerShare] = useState<string>('');
  const [minShareCapCr, setMinShareCapCr] = useState<string>('');
  const [maxShareCapCr, setMaxShareCapCr] = useState<string>('');
  const [minDpsRs, setMinDpsRs] = useState<string>('');
  const [minDivYieldPct, setMinDivYieldPct] = useState<string>('');
  const [minBonusPct, setMinBonusPct] = useState<string>('');
  const [hasDividendOnly, setHasDividendOnly] = useState<boolean>(false);
  const [bonusPayerOnly, setBonusPayerOnly] = useState<boolean>(false);
  const [maxNplPct, setMaxNplPct] = useState<string>('');
  const [maxDebtToEquity, setMaxDebtToEquity] = useState<string>('');
  const [minCarPct, setMinCarPct] = useState<string>('');
  const [minEpsGrowth, setMinEpsGrowth] = useState<string>('');
  const [positiveEpsOnly, setPositiveEpsOnly] = useState<boolean>(false);
  const [minTenXScore, setMinTenXScore] = useState<string>('');
  const [maxMarketCapCr, setMaxMarketCapCr] = useState<string>('');
  const [minBullMultiple, setMinBullMultiple] = useState<string>('');
  const [mfTopHoldingsOnly, setMfTopHoldingsOnly] = useState<boolean>(false);
  const [mfBuyingOnly, setMfBuyingOnly] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/master-screener?equityOnly=${equityOnly}&annualWeightPct=${annualWeightPct}`
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setData(body as MasterScreenerResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load master screener');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, annualWeightPct]);

  const [syncingVault, setSyncingVault] = useState(false);
  const [pullingPending, setPullingPending] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSyncGitHubVault = async () => {
    setSyncingVault(true);
    setSyncStatusMsg(null);
    try {
      const res = await fetch('/api/github/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: false }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setSyncStatusMsg(json.entry?.message || `Synced ${json.syncedLedgers ?? 0} ledgers from GitHub.`);
      await loadData();
    } catch (err) {
      setSyncStatusMsg(err instanceof Error ? err.message : 'GitHub sync failed');
    } finally {
      setSyncingVault(false);
    }
  };

  const handlePullPendingShareSansar = async () => {
    setPullingPending(true);
    setSyncStatusMsg(null);
    try {
      const res = await fetch('/api/screener/refresh-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'pending', force: false }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setSyncStatusMsg(json.message || 'ShareSansar pending batch started.');
      if (json.active) {
        const poll = setInterval(async () => {
          try {
            const monRes = await fetch('/api/screener/monitor');
            if (!monRes.ok) return;
            const monJson = await monRes.json();
            if (monJson?.batch?.message) setSyncStatusMsg(monJson.batch.message);
            if (!monJson?.batch?.active) {
              clearInterval(poll);
              setPullingPending(false);
              await loadData();
            }
          } catch {
            clearInterval(poll);
            setPullingPending(false);
          }
        }, 2500);
      } else {
        setPullingPending(false);
        await loadData();
      }
    } catch (err) {
      setSyncStatusMsg(err instanceof Error ? err.message : 'ShareSansar batch failed');
      setPullingPending(false);
    }
  };

  const handleSelectPreset = (p: MasterScreenerPreset) => {
    setPreset(p);
    setInstitutionalLens(null);
    const meta = PRESET_MENUS.find((m) => m.id === p);
    if (meta) {
      setSortKey(meta.defaultSort);
      setSortAsc(false);
    }
  };

  const handleSelectInstitutionalLens = (lens: InstitutionalFundamentalLens) => {
    if (institutionalLens === lens) {
      setInstitutionalLens(null);
      return;
    }
    setPreset('master_all');
    setInstitutionalLens(lens);
    setSyncedFundamentalsOnly(true);
  };

  const clearNumericAndRuleFilters = () => {
    setInstitutionalLens(null);
    setSyncedFundamentalsOnly(false);
    setSearch('');
    setSectorFilter('ALL');
    setRegFilter('ALL');
    setAnnualOnly(false);
    setExcludeRiskFlags(false);
    setMinAvgTurnoverCr('');
    setMinVolSpike('');
    setAccumulationOnly(false);
    setPlayerTierFilter('ALL');
    setMinLtp('');
    setMaxLtp('');
    setMinMosPct('');
    setMinPe('');
    setMaxPe('');
    setMinPb('');
    setMaxPb('');
    setMaxPeg('');
    setMinHealthScore('');
    setInBuyZoneOnly(false);
    setBeatsFdOnly(false);
    setTrendFilter('ALL');
    setRsiBand('ALL');
    setAboveEma20Only(false);
    setBreakout20dOnly(false);
    setMinEps('');
    setMaxEps('');
    setMinBvps('');
    setMinRoePct('');
    setMinNetMarginPct('');
    setMinPassedInvestors('');
    setMinReserveCap('');
    setMinReservesCr('');
    setMinReservesPerShare('');
    setMinShareCapCr('');
    setMaxShareCapCr('');
    setMinDpsRs('');
    setMinDivYieldPct('');
    setMinBonusPct('');
    setHasDividendOnly(false);
    setBonusPayerOnly(false);
    setMaxNplPct('');
    setMaxDebtToEquity('');
    setMinCarPct('');
    setMinEpsGrowth('');
    setPositiveEpsOnly(false);
    setMinTenXScore('');
    setMaxMarketCapCr('');
    setMinBullMultiple('');
    setMfTopHoldingsOnly(false);
    setMfBuyingOnly(false);
  };

  const resetAllFilters = () => {
    setActiveExpertPreset(null);
    clearNumericAndRuleFilters();
  };

  const applyExpertQuickPreset = (presetId: ExpertQuickPresetId) => {
    if (activeExpertPreset === presetId) {
      resetAllFilters();
      return;
    }
    setPreset('master_all');
    clearNumericAndRuleFilters();
    setActiveExpertPreset(presetId);
    setSyncedFundamentalsOnly(true);
    setShowFilters(true);

    if (presetId === 'bonus_reserve_gems') {
      setMinReserveCap('1.0');
      setMinEps('20');
      setMinRoePct('12');
      setMinPe('5');
      setMaxPe('30');
      setPositiveEpsOnly(true);
      setTableView('fundamentals_dps');
      setSortKey('reserveToCapitalRatio');
      setSortAsc(false);
    } else if (presetId === 'dividend_value') {
      setMinDpsRs('10');
      setHasDividendOnly(true);
      setMaxPe('25');
      setPositiveEpsOnly(true);
      setBeatsFdOnly(true);
      setTableView('fundamentals_dps');
      setSortKey('dpsRs');
      setSortAsc(false);
    } else if (presetId === 'clean_bfi_mf') {
      setMaxNplPct('3.5');
      setMinCarPct('11.5');
      setMinRoePct('11');
      setMaxPb('2.5');
      setPositiveEpsOnly(true);
      setTableView('fundamentals_dps');
      setSortKey('roePct');
      setSortAsc(false);
    } else if (presetId === 'low_cap_compounders') {
      setMaxShareCapCr('150');
      setMinRoePct('14');
      setMinReserveCap('0.6');
      setMinEps('15');
      setPositiveEpsOnly(true);
      setTableView('fundamentals_dps');
      setSortKey('roePct');
      setSortAsc(false);
    } else if (presetId === 'garp_uptrend') {
      setMinEps('15');
      setMinPe('5');
      setMaxPe('28');
      setMinMosPct('5');
      setAboveEma20Only(true);
      setPositiveEpsOnly(true);
      setTableView('confluence');
      setSortKey('masterScore');
      setSortAsc(false);
    }
  };

  const activeFilterCount = useMemo(() => {
    const flags = [
      institutionalLens !== null,
      syncedFundamentalsOnly,
      search.trim() !== '',
      sectorFilter !== 'ALL',
      regFilter !== 'ALL',
      annualOnly,
      excludeRiskFlags,
      minAvgTurnoverCr !== '',
      minVolSpike !== '',
      accumulationOnly,
      playerTierFilter !== 'ALL',
      minLtp !== '',
      maxLtp !== '',
      minMosPct !== '',
      minPe !== '',
      maxPe !== '',
      minPb !== '',
      maxPb !== '',
      maxPeg !== '',
      minHealthScore !== '',
      inBuyZoneOnly,
      beatsFdOnly,
      trendFilter !== 'ALL',
      rsiBand !== 'ALL',
      aboveEma20Only,
      breakout20dOnly,
      minEps !== '',
      maxEps !== '',
      minBvps !== '',
      minRoePct !== '',
      minNetMarginPct !== '',
      minPassedInvestors !== '',
      minReserveCap !== '',
      minReservesCr !== '',
      minReservesPerShare !== '',
      minShareCapCr !== '',
      maxShareCapCr !== '',
      minDpsRs !== '',
      minDivYieldPct !== '',
      minBonusPct !== '',
      hasDividendOnly,
      bonusPayerOnly,
      maxNplPct !== '',
      maxDebtToEquity !== '',
      minCarPct !== '',
      minEpsGrowth !== '',
      positiveEpsOnly,
      minTenXScore !== '',
      maxMarketCapCr !== '',
      minBullMultiple !== '',
      mfTopHoldingsOnly,
      mfBuyingOnly,
    ];
    return flags.filter(Boolean).length;
  }, [
    institutionalLens,
    syncedFundamentalsOnly,
    search,
    sectorFilter,
    regFilter,
    annualOnly,
    excludeRiskFlags,
    minAvgTurnoverCr,
    minVolSpike,
    accumulationOnly,
    playerTierFilter,
    minLtp,
    maxLtp,
    minMosPct,
    minPe,
    maxPe,
    minPb,
    maxPb,
    maxPeg,
    minHealthScore,
    inBuyZoneOnly,
    beatsFdOnly,
    trendFilter,
    rsiBand,
    aboveEma20Only,
    breakout20dOnly,
    minEps,
    maxEps,
    minBvps,
    minRoePct,
    minNetMarginPct,
    minPassedInvestors,
    minReserveCap,
    minReservesCr,
    minReservesPerShare,
    minShareCapCr,
    maxShareCapCr,
    minDpsRs,
    minDivYieldPct,
    minBonusPct,
    hasDividendOnly,
    bonusPayerOnly,
    maxNplPct,
    maxDebtToEquity,
    minCarPct,
    minEpsGrowth,
    positiveEpsOnly,
    minTenXScore,
    maxMarketCapCr,
    minBullMultiple,
    mfTopHoldingsOnly,
    mfBuyingOnly,
  ]);

  const numOrNull = (s: string): number | null => {
    if (!s.trim()) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  const syncedFundamentalCount = useMemo(
    () => (data ? data.rows.filter((r) => r.hasFundamentalData).length : 0),
    [data]
  );

  const { filteredAndSorted, institutionalDiagnostics } = useMemo<{
    filteredAndSorted: MasterScreenerRow[];
    institutionalDiagnostics: Record<string, FundamentalDiagnosticResult>;
  }>(() => {
    if (!data) return { filteredAndSorted: [], institutionalDiagnostics: {} };

    const q = search.trim().toLowerCase();
    const nMinTurn = numOrNull(minAvgTurnoverCr);
    const nMinSpike = numOrNull(minVolSpike);
    const nMinLtp = numOrNull(minLtp);
    const nMaxLtp = numOrNull(maxLtp);
    const nMinMos = numOrNull(minMosPct);
    const nMinPe = numOrNull(minPe);
    const nMaxPe = numOrNull(maxPe);
    const nMinPb = numOrNull(minPb);
    const nMaxPb = numOrNull(maxPb);
    const nMaxPeg = numOrNull(maxPeg);
    const nMinHealth = numOrNull(minHealthScore);
    const nMinEps = numOrNull(minEps);
    const nMaxEps = numOrNull(maxEps);
    const nMinBvps = numOrNull(minBvps);
    const nMinRoe = numOrNull(minRoePct);
    const nMinNetMargin = numOrNull(minNetMarginPct);
    const nMinPassed = numOrNull(minPassedInvestors);
    const nMinRes = numOrNull(minReserveCap);
    const nMinReservesCr = numOrNull(minReservesCr);
    const nMinResPerShare = numOrNull(minReservesPerShare);
    const nMinShareCapCr = numOrNull(minShareCapCr);
    const nMaxShareCapCr = numOrNull(maxShareCapCr);
    const nMinDpsRs = numOrNull(minDpsRs);
    const nMinDivYield = numOrNull(minDivYieldPct);
    const nMinBonusPct = numOrNull(minBonusPct);
    const nMaxNpl = numOrNull(maxNplPct);
    const nMaxDe = numOrNull(maxDebtToEquity);
    const nMinCar = numOrNull(minCarPct);
    const nMinEpsG = numOrNull(minEpsGrowth);
    const nMin10x = numOrNull(minTenXScore);
    const nMaxCap = numOrNull(maxMarketCapCr);
    const nMinMult = numOrNull(minBullMultiple);

    const out = data.rows.filter((r) => {
      if (syncedFundamentalsOnly && !r.hasFundamentalData) return false;

      // Preset Gate
      if (preset === 'player_liquidity') {
        if (r.liquidity.playerInterestScore < 55 && r.liquidity.avgTurnover20Cr < 1.0) return false;
      } else if (preset === 'best_valuation') {
        if ((r.valuation.marginOfSafetyPct ?? -999) < 8 && !r.valuation.inBuyZone) return false;
      } else if (preset === 'annual_gems') {
        if (
          !r.hasAnnualReport &&
          (r.gems.hiddenGemScore ?? 0) < 58 &&
          (r.fundamentals.reserveToCapitalRatio ?? 0) < 0.75
        ) {
          return false;
        }
      } else if (preset === 'fundamental_titans') {
        if (
          !r.hasFundamentalData ||
          r.fundamentals.overallScore < 58 ||
          r.fundamentals.passedInvestorCount < 3
        ) {
          return false;
        }
      } else if (preset === 'earnings_accelerators') {
        if (
          (r.earnings.epsYoyPct ?? -999) < 10 &&
          (r.earnings.epsCagr3yPct ?? -999) < 10 &&
          r.earnings.earningsMomentumScore < 60
        ) {
          return false;
        }
      } else if (preset === 'technical_breakouts') {
        if (
          !r.technical.breakout20d &&
          r.technical.trendState !== 'Strong Uptrend' &&
          r.technical.trendState !== 'Uptrend'
        ) {
          return false;
        }
      } else if (preset === 'future_10x') {
        if (r.tenX.tenXScore < 55) return false;
      } else if (preset === 'coming_qtr_blowup') {
        if (
          r.comingQuarterOutlook.direction !== 'Blow Up' &&
          r.comingQuarterOutlook.direction !== 'Moderate Upside'
        ) {
          return false;
        }
      } else if (preset === 'coming_qtr_blowdown') {
        if (
          r.comingQuarterOutlook.direction !== 'Blow Down' &&
          r.comingQuarterOutlook.direction !== 'Downside Risk'
        ) {
          return false;
        }
      }

      // Search & Sector
      if (q) {
        const hit =
          r.symbol.toLowerCase().includes(q) ||
          r.companyName.toLowerCase().includes(q) ||
          r.sector.toLowerCase().includes(q) ||
          r.actionTags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (sectorFilter !== 'ALL' && r.sector !== sectorFilter) return false;
      if (regFilter === 'high_risk' && (r.regulatoryProfile?.regulatoryFundamentalRiskScore ?? 0) < 60) return false;
      if (regFilter === 'opportunity' && (r.regulatoryProfile?.regulatoryOpportunityScore ?? 0) < 55) return false;
      if (regFilter === 'active_alerts' && (r.regulatoryProfile?.activeRegulatoryAlertCount ?? 0) === 0) return false;
      if (regFilter === 'clean' && (r.regulatoryProfile?.regulatoryFundamentalRiskScore ?? 0) >= 55) return false;
      if (annualOnly && !r.hasAnnualReport) return false;
      if (
        excludeRiskFlags &&
        (r.fundamentals.lockInOverhangFlag || r.fundamentals.regulatoryStanding === 'Alert')
      ) {
        return false;
      }

      // Liquidity & Player Flow
      if (nMinTurn !== null && r.liquidity.avgTurnover20Cr < nMinTurn) return false;
      if (
        nMinSpike !== null &&
        (r.liquidity.turnoverSpikeMult ?? 0) < nMinSpike &&
        (r.liquidity.volumeSpikeMult ?? 0) < nMinSpike
      ) {
        return false;
      }
      if (accumulationOnly && !r.liquidity.accumulationFlag) return false;
      if (playerTierFilter !== 'ALL' && r.liquidity.playerTier !== playerTierFilter) return false;

      // Price & Valuation
      if (nMinLtp !== null && (r.ltp === null || r.ltp < nMinLtp)) return false;
      if (nMaxLtp !== null && (r.ltp === null || r.ltp > nMaxLtp)) return false;
      if (nMinMos !== null && (r.valuation.marginOfSafetyPct ?? -999) < nMinMos) return false;
      if (nMinPe !== null && (r.valuation.pe === null || r.valuation.pe < nMinPe)) return false;
      if (nMaxPe !== null && (r.valuation.pe === null || r.valuation.pe <= 0 || r.valuation.pe > nMaxPe)) {
        return false;
      }
      if (nMinPb !== null && (r.valuation.pb === null || r.valuation.pb < nMinPb)) return false;
      if (nMaxPb !== null && (r.valuation.pb === null || r.valuation.pb <= 0 || r.valuation.pb > nMaxPb)) {
        return false;
      }
      if (nMaxPeg !== null && (r.valuation.peg === null || r.valuation.peg <= 0 || r.valuation.peg > nMaxPeg)) {
        return false;
      }
      if (nMinHealth !== null && (r.valuation.valuationHealthScore ?? 0) < nMinHealth) return false;
      if (inBuyZoneOnly && !r.valuation.inBuyZone) return false;
      if (beatsFdOnly && (r.valuation.fdSpreadPct ?? -999) <= 0) return false;

      // Technicals
      if (trendFilter !== 'ALL' && r.technical.trendState !== trendFilter) return false;
      if (rsiBand === 'sweet_spot') {
        if (r.technical.rsi14 === null || r.technical.rsi14 < 50 || r.technical.rsi14 > 68) {
          return false;
        }
      } else if (rsiBand === 'oversold') {
        if (r.technical.rsi14 === null || r.technical.rsi14 > 35) return false;
      } else if (rsiBand === 'momentum') {
        if (r.technical.rsi14 === null || r.technical.rsi14 < 60) return false;
      }
      if (aboveEma20Only && !r.technical.aboveEma20) return false;
      if (breakout20dOnly && !r.technical.breakout20d) return false;

      // Fundamentals, EPS, Reserves, Capital, DPS & Solvency
      if (positiveEpsOnly && (r.earnings.eps ?? 0) <= 0) return false;
      if (nMinEps !== null && (r.earnings.eps === null || r.earnings.eps < nMinEps)) return false;
      if (nMaxEps !== null && (r.earnings.eps === null || r.earnings.eps > nMaxEps)) return false;
      if (nMinBvps !== null && (r.earnings.bvps === null || r.earnings.bvps < nMinBvps)) return false;
      if (nMinRoe !== null && (r.fundamentals.roePct === null || r.fundamentals.roePct < nMinRoe)) return false;
      if (nMinNetMargin !== null && (r.fundamentals.netMarginPct === null || r.fundamentals.netMarginPct < nMinNetMargin)) {
        return false;
      }
      if (nMinPassed !== null && r.fundamentals.passedInvestorCount < nMinPassed) return false;
      if (nMinRes !== null && (r.fundamentals.reserveToCapitalRatio ?? -999) < nMinRes) return false;
      const effReservesCr = r.fundamentals.totalReservesCr ?? r.fundamentals.reservesCr ?? null;
      if (nMinReservesCr !== null && (effReservesCr === null || effReservesCr < nMinReservesCr)) return false;
      if (nMinResPerShare !== null && (r.fundamentals.reservesPerShare === null || r.fundamentals.reservesPerShare === undefined || r.fundamentals.reservesPerShare < nMinResPerShare)) {
        return false;
      }
      if (nMinShareCapCr !== null && (r.fundamentals.shareCapitalCr === null || r.fundamentals.shareCapitalCr === undefined || r.fundamentals.shareCapitalCr < nMinShareCapCr)) {
        return false;
      }
      if (nMaxShareCapCr !== null && (r.fundamentals.shareCapitalCr === null || r.fundamentals.shareCapitalCr === undefined || r.fundamentals.shareCapitalCr > nMaxShareCapCr)) {
        return false;
      }
      if (hasDividendOnly && (r.dividends?.latestDpsRs ?? 0) <= 0 && (r.dividends?.dividendYieldPct ?? 0) <= 0) {
        return false;
      }
      if (bonusPayerOnly && (r.dividends?.latestBonusPct ?? 0) <= 0) return false;
      if (nMinDpsRs !== null && (r.dividends?.latestDpsRs === null || r.dividends?.latestDpsRs === undefined || r.dividends.latestDpsRs < nMinDpsRs)) {
        return false;
      }
      if (nMinDivYield !== null && (r.dividends?.dividendYieldPct === null || r.dividends?.dividendYieldPct === undefined || r.dividends.dividendYieldPct < nMinDivYield)) {
        return false;
      }
      if (nMinBonusPct !== null && (r.dividends?.latestBonusPct === null || r.dividends?.latestBonusPct === undefined || r.dividends.latestBonusPct < nMinBonusPct)) {
        return false;
      }
      if (nMaxNpl !== null && (r.fundamentals.nplPct === null || r.fundamentals.nplPct > nMaxNpl)) return false;
      if (nMaxDe !== null && (r.fundamentals.debtToEquity === null || r.fundamentals.debtToEquity > nMaxDe)) {
        return false;
      }
      if (nMinCar !== null && (r.fundamentals.carPct === null || r.fundamentals.carPct < nMinCar)) return false;

      if (nMinEpsG !== null) {
        const g = r.earnings.epsCagr3yPct ?? r.earnings.epsYoyPct ?? -999;
        if (g < nMinEpsG) return false;
      }
      if (nMin10x !== null && r.tenX.tenXScore < nMin10x) return false;
      if (nMaxCap !== null && (r.tenX.marketCapCr === null || r.tenX.marketCapCr > nMaxCap)) {
        return false;
      }
      if (nMinMult !== null && (r.tenX.bull5yMultiple ?? 0) < nMinMult) return false;
      if (mfTopHoldingsOnly && !r.mutualFund?.isTopHolding) return false;
      if (mfBuyingOnly && (r.mutualFund?.netFlowShares ?? 0) <= 0) return false;

      return true;
    });

    if (institutionalLens) {
      const ranked = rankByInstitutionalLens(out, institutionalLens, data.benchmarkFdRatePct);
      return {
        filteredAndSorted: ranked.sortedRows,
        institutionalDiagnostics: ranked.diagnosticsBySymbol,
      };
    }

    const valForSort = (r: MasterScreenerRow, key: SortKey): number | null => {
      switch (key) {
        case 'masterScore':
          return r.masterScore;
        case 'ltp':
          return r.ltp;
        case 'changePct':
          return r.changePct;
        case 'playerInterestScore':
          return r.liquidity.playerInterestScore;
        case 'avgTurnover20Cr':
          return r.liquidity.avgTurnover20Cr;
        case 'turnoverSpikeMult':
          return r.liquidity.turnoverSpikeMult;
        case 'technicalScore':
          return r.technical.technicalScore;
        case 'rsi14':
          return r.technical.rsi14;
        case 'marginOfSafetyPct':
          return r.valuation.marginOfSafetyPct;
        case 'valuationHealthScore':
          return r.valuation.valuationHealthScore;
        case 'pe':
          return r.valuation.pe;
        case 'pb':
          return r.valuation.pb;
        case 'bvps':
          return r.earnings.bvps;
        case 'roePct':
          return r.fundamentals.roePct;
        case 'netMarginPct':
          return r.fundamentals.netMarginPct;
        case 'earningsMomentumScore':
          return r.earnings.earningsMomentumScore;
        case 'eps':
          return r.earnings.eps;
        case 'epsGrowth':
          return r.earnings.epsCagr3yPct ?? r.earnings.epsYoyPct;
        case 'dpsRs':
          return r.dividends?.latestDpsRs ?? null;
        case 'dividendYieldPct':
          return r.dividends?.dividendYieldPct ?? null;
        case 'bonusPct':
          return r.dividends?.latestBonusPct ?? null;
        case 'reservesCr':
          return r.fundamentals.totalReservesCr ?? r.fundamentals.reservesCr ?? null;
        case 'reserveToCapitalRatio':
          return r.fundamentals.reserveToCapitalRatio;
        case 'shareCapitalCr':
          return r.fundamentals.shareCapitalCr ?? null;
        case 'nplPct':
          return r.fundamentals.nplPct;
        case 'debtToEquity':
          return r.fundamentals.debtToEquity;
        case 'carPct':
          return r.fundamentals.carPct;
        case 'hiddenGemScore':
          return r.gems.hiddenGemScore;
        case 'tenXScore':
          return r.tenX.tenXScore;
        case 'bull5yMultiple':
          return r.tenX.bull5yMultiple;
        case 'comingQuarterScore':
          return r.comingQuarterOutlook.direction === 'Insufficient Data'
            ? null
            : r.comingQuarterOutlook.score;
        case 'regRisk':
          return r.regulatoryProfile?.regulatoryFundamentalRiskScore ?? null;
        case 'regOpp':
          return r.regulatoryProfile?.regulatoryOpportunityScore ?? null;
        case 'mfFundsCount':
          return r.mutualFund?.fundsHoldingCount ?? null;
        case 'mfValueCr':
          return r.mutualFund?.totalValueCr ?? null;
        case 'mfShares':
          return r.mutualFund?.totalShares ?? null;
        case 'mfConfluence':
          return r.mutualFund?.confluenceScore ?? null;
      }
    };

    out.sort((a, b) => {
      const av = valForSort(a, sortKey);
      const bv = valForSort(b, sortKey);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortAsc ? av - bv : bv - av;
    });

    return { filteredAndSorted: out, institutionalDiagnostics: {} };
  }, [
    data,
    institutionalLens,
    syncedFundamentalsOnly,
    preset,
    search,
    sectorFilter,
    regFilter,
    annualOnly,
    excludeRiskFlags,
    minAvgTurnoverCr,
    minVolSpike,
    accumulationOnly,
    playerTierFilter,
    minLtp,
    maxLtp,
    minMosPct,
    minPe,
    maxPe,
    minPb,
    maxPb,
    maxPeg,
    minHealthScore,
    inBuyZoneOnly,
    beatsFdOnly,
    trendFilter,
    rsiBand,
    aboveEma20Only,
    breakout20dOnly,
    minEps,
    maxEps,
    minBvps,
    minRoePct,
    minNetMarginPct,
    minPassedInvestors,
    minReserveCap,
    minReservesCr,
    minReservesPerShare,
    minShareCapCr,
    maxShareCapCr,
    minDpsRs,
    minDivYieldPct,
    minBonusPct,
    hasDividendOnly,
    bonusPayerOnly,
    maxNplPct,
    maxDebtToEquity,
    minCarPct,
    minEpsGrowth,
    positiveEpsOnly,
    minTenXScore,
    maxMarketCapCr,
    minBullMultiple,
    mfTopHoldingsOnly,
    mfBuyingOnly,
    sortKey,
    sortAsc,
  ]);

  const handleSort = (key: SortKey) => {
    setInstitutionalLens(null);
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(
        key === 'pe' ||
          key === 'pb' ||
          key === 'nplPct' ||
          key === 'debtToEquity' ||
          key === 'regRisk' ||
          preset === 'coming_qtr_blowdown'
      );
    }
  };

  const handleExportCsv = () => {
    if (filteredAndSorted.length === 0) return;
    const headers = [
      'Symbol',
      'Name',
      'Sector',
      'LTP',
      'ChangePct',
      'MasterScore',
      'PlayerScore',
      'AvgTurnover20Cr',
      'TurnSpikeX',
      'TechScore',
      'Trend',
      'RSI14',
      'FairValue',
      'MoSPct',
      'HealthScore',
      'PE',
      'PB',
      'BVPS',
      'FundScore',
      'ROE',
      'NetMarginPct',
      'EPS',
      'EPSGrowthPct',
      'DPS_Rs',
      'BonusPct',
      'CashPct',
      'DivYieldPct',
      'ReservesCr',
      'ShareCapitalCr',
      'ReserveToCapital',
      'NPLPct',
      'DebtToEquity',
      'CARPct',
      'GemScore',
      'TenXScore',
      'Bull5YMultiple',
      'AnnualReport',
      'NextQtrTarget',
      'NextQtrDirection',
      'NextQtrScore',
      'NextQtrReasons',
      'NextQtrReferences',
      'InstitutionalLens',
      'InstitutionalRank',
      'InstitutionalScore',
      'ROEPerPB',
      'JustifiedPB',
      'TrapSeverity',
      'InstitutionalRationale',
      'MFFundsCount',
      'MFTopHoldingLabel',
      'MFFlowDirection',
      'MFNetSharesDelta',
    ];
    const csvRows = [
      headers.join(','),
      ...filteredAndSorted.map((r) => {
        const diag = institutionalDiagnostics[r.symbol];
        return [
          r.symbol,
          `"${r.companyName.replace(/"/g, '""')}"`,
          `"${r.sector.replace(/"/g, '""')}"`,
          r.ltp ?? '',
          r.changePct ?? '',
          r.masterScore,
          r.liquidity.playerInterestScore,
          r.liquidity.avgTurnover20Cr,
          r.liquidity.turnoverSpikeMult ?? '',
          r.technical.technicalScore,
          `"${r.technical.trendState}"`,
          r.technical.rsi14 ?? '',
          r.valuation.compositeFairValue ?? '',
          r.valuation.marginOfSafetyPct ?? '',
          r.valuation.valuationHealthScore ?? '',
          r.valuation.pe ?? '',
          r.valuation.pb ?? '',
          r.earnings.bvps ?? '',
          r.fundamentals.overallScore,
          r.fundamentals.roePct ?? '',
          r.fundamentals.netMarginPct ?? '',
          r.earnings.eps ?? '',
          r.earnings.epsCagr3yPct ?? r.earnings.epsYoyPct ?? '',
          r.dividends?.latestDpsRs ?? '',
          r.dividends?.latestBonusPct ?? '',
          r.dividends?.latestCashPct ?? '',
          r.dividends?.dividendYieldPct ?? '',
          r.fundamentals.totalReservesCr ?? r.fundamentals.reservesCr ?? '',
          r.fundamentals.shareCapitalCr ?? '',
          r.fundamentals.reserveToCapitalRatio ?? '',
          r.fundamentals.nplPct ?? '',
          r.fundamentals.debtToEquity ?? '',
          r.fundamentals.carPct ?? '',
          r.gems.hiddenGemScore ?? '',
          r.tenX.tenXScore,
          r.tenX.bull5yMultiple ?? '',
          r.hasAnnualReport ? 'Yes' : 'No',
          `"${r.comingQuarterOutlook.comingQuarterLabel.replace(/"/g, '""')}"`,
          `"${r.comingQuarterOutlook.direction}"`,
          r.comingQuarterOutlook.score,
          `"${r.comingQuarterOutlook.reasons.join(' | ').replace(/"/g, '""')}"`,
          `"${r.comingQuarterOutlook.references
            .map((ref) => (ref.url ? `${ref.label} (${ref.url})` : ref.label))
            .join(' | ')
            .replace(/"/g, '""')}"`,
          diag ? `"${diag.lens}"` : '',
          diag?.rank ?? '',
          diag ? diag.lensScore : '',
          diag?.roePerPb ?? '',
          diag?.justifiedPb ?? '',
          diag ? `"${diag.trapSeverity}"` : '',
          diag ? `"${diag.rationale.replace(/"/g, '""')}"` : '',
          r.mutualFund?.fundsHoldingCount ?? '',
          r.mutualFund?.topHoldingLabel ? `"${r.mutualFund.topHoldingLabel}"` : '',
          r.mutualFund?.flowDirection ? `"${r.mutualFund.flowDirection}"` : '',
          r.mutualFund?.netFlowShares ?? '',
        ].join(',');
      }),
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nepse-master-screener-${institutionalLens ?? activeExpertPreset ?? preset}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-16 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
        <div className="h-28 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
        <div className="h-96 animate-pulse bg-slate-200 dark:bg-slate-800 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Master Multi-Factor Screener &amp; 10x Discovery Hub
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Confluence of Player Liquidity, Technical Breakouts, 6-Model Valuation, {annualWeightPct}% Annual Report Gems, Earnings Acceleration &amp; Future 10x Runway
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-[11px]">
            {[
              { pct: 70, label: '70% Annual / 30% Qtr' },
              { pct: 100, label: '100% Annual' },
              { pct: 0, label: 'Latest Qtr' },
            ].map((w) => (
              <button
                key={w.pct}
                type="button"
                onClick={() => setAnnualWeightPct(w.pct)}
                className={`px-2.5 py-1 rounded font-medium whitespace-nowrap transition-colors ${
                  annualWeightPct === w.pct
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredAndSorted.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 rounded-lg p-4 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 10 Strategy Menu Lenses */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-5 xl:grid-cols-5 gap-2">
          {PRESET_MENUS.map((m) => {
            const Icon = m.icon;
            const active = preset === m.id && !institutionalLens;
            const count = data.presetCounts[m.id] ?? 0;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSelectPreset(m.id)}
                title={m.subtitle}
                className={`px-3 py-2.5 rounded-lg border text-left transition-colors flex flex-col justify-between gap-1 ${
                  active
                    ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                    }`}
                  />
                  <span className="font-mono text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                    {count}
                  </span>
                </div>
                <div
                  className={`text-xs font-semibold leading-tight truncate ${
                    active ? 'text-blue-700 dark:text-blue-300' : 'text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {m.label}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Institutional Multi-Factor Fundamental Sorting Strip */}
      {data && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Institutional Multi-Factor Fundamental Sorting
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cross-sectional factor rankings designed to filter out EPS ≤ 0 fake P/E=0 and low-ROE value traps ·{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {syncedFundamentalCount} / {data.totalSymbols}
                  </span>{' '}
                  equities have synced quarterly statements
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {syncedFundamentalCount < data.totalSymbols && (
                <>
                  <button
                    type="button"
                    disabled={syncingVault || pullingPending}
                    onClick={() => void handleSyncGitHubVault()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <GitBranch className={`w-3 h-3 ${syncingVault ? 'animate-spin' : ''}`} />
                    <span>{syncingVault ? 'Syncing GitHub…' : 'Sync GitHub Vault'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={pullingPending || syncingVault}
                    onClick={() => void handlePullPendingShareSansar()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-emerald-600/40 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${pullingPending ? 'animate-spin' : ''}`} />
                    <span>{pullingPending ? 'Scraping ShareSansar…' : 'Fetch Pending (ShareSansar)'}</span>
                  </button>
                </>
              )}

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={syncedFundamentalsOnly}
                  onChange={(e) => setSyncedFundamentalsOnly(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600"
                />
                <span className="font-mono">
                  Synced Fundamentals Only ({syncedFundamentalCount})
                </span>
              </label>

              {institutionalLens && (
                <button
                  type="button"
                  onClick={() => setInstitutionalLens(null)}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Clear Sort Lens
                </button>
              )}
            </div>
          </div>
          {syncStatusMsg && (
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-2">
              {syncStatusMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2">
            {INSTITUTIONAL_FUNDAMENTAL_LENSES.map((lens) => {
              const active = institutionalLens === lens.id;
              return (
                <button
                  key={lens.id}
                  type="button"
                  onClick={() => handleSelectInstitutionalLens(lens.id)}
                  title={lens.subtitle}
                  className={`px-3 py-2 rounded-md border text-left transition-colors flex flex-col justify-between gap-1 ${
                    active
                      ? lens.inverseWarning
                        ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/35'
                        : 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/35'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[10px] font-mono font-semibold uppercase tracking-wide truncate ${
                        active
                          ? lens.inverseWarning
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {lens.authorTag}
                    </span>
                    {lens.inverseWarning && (
                      <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />
                    )}
                  </div>
                  <div
                    className={`text-xs font-semibold leading-tight truncate ${
                      active
                        ? lens.inverseWarning
                          ? 'text-rose-800 dark:text-rose-200'
                          : 'text-emerald-800 dark:text-emerald-200'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {lens.shortLabel}
                  </div>
                </button>
              );
            })}
          </div>

          {institutionalLens && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-700 dark:text-slate-200">
                <span className="font-semibold">
                  {INSTITUTIONAL_FUNDAMENTAL_LENSES.find((l) => l.id === institutionalLens)?.label}:
                </span>{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  {INSTITUTIONAL_FUNDAMENTAL_LENSES.find((l) => l.id === institutionalLens)?.subtitle}
                </span>
              </div>
              <div className="font-mono text-slate-500 dark:text-slate-400">
                {INSTITUTIONAL_FUNDAMENTAL_LENSES.find((l) => l.id === institutionalLens)?.formulaSummary}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Search + Sector + Filter Drawer Toggle */}
      {data && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search symbol, company, sector, tag…"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>

              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All Sectors ({data.sectors.length})</option>
                {data.sectors.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={regFilter}
                onChange={(e) =>
                  setRegFilter(e.target.value as 'ALL' | 'high_risk' | 'opportunity' | 'active_alerts' | 'clean')
                }
                className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All Regulatory</option>
                <option value="high_risk">Reg High Risk (≥ 60)</option>
                <option value="opportunity">Reg Tailwind (≥ 55)</option>
                <option value="active_alerts">Active Reg Alerts</option>
                <option value="clean">Low Reg Risk (&lt; 55)</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={annualOnly}
                  onChange={(e) => setAnnualOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Annual / Q4 Verified</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={inBuyZoneOnly}
                  onChange={(e) => setInBuyZoneOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>In Buy Zone (MoS ≥ 15%)</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={accumulationOnly}
                  onChange={(e) => setAccumulationOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Player Accumulation</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-indigo-700 dark:text-indigo-300 font-medium cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={mfTopHoldingsOnly}
                  onChange={(e) => setMfTopHoldingsOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>MF Top Holdings</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={mfBuyingOnly}
                  onChange={(e) => setMfBuyingOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>MF Net Buying</span>
              </label>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset ({activeFilterCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Filter className="w-3.5 h-3.5" />
                <span>{showFilters ? 'Hide Filter Menus' : 'All Filter Menus'}</span>
                {showFilters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Structured Multi-Domain Parameter Filter Drawer */}
          {showFilters && (
            <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 text-xs">
              {/* Expert Parameter Presets */}
              <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mr-1 whitespace-nowrap">
                  Expert Screens:
                </span>
                {EXPERT_QUICK_PRESETS.map((ep) => {
                  const isActive = activeExpertPreset === ep.id;
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => applyExpertQuickPreset(ep.id)}
                      title={ep.hint}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      {ep.label}
                    </button>
                  );
                })}
              </div>

              <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
                {/* 1. Price, Valuation & P/E Range */}
                <div className="space-y-2">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    1. Valuation, P/E &amp; Price Range
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min LTP (Rs)</label>
                      <input
                        type="number"
                        value={minLtp}
                        onChange={(e) => setMinLtp(e.target.value)}
                        placeholder="e.g. 200"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max LTP (Rs)</label>
                      <input
                        type="number"
                        value={maxLtp}
                        onChange={(e) => setMaxLtp(e.target.value)}
                        placeholder="e.g. 1200"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min P/E (x)</label>
                      <input
                        type="number"
                        step="1"
                        value={minPe}
                        onChange={(e) => setMinPe(e.target.value)}
                        placeholder="e.g. 5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max P/E (x)</label>
                      <input
                        type="number"
                        step="1"
                        value={maxPe}
                        onChange={(e) => setMaxPe(e.target.value)}
                        placeholder="e.g. 25"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min P/B (x)</label>
                      <input
                        type="number"
                        step="0.2"
                        value={minPb}
                        onChange={(e) => setMinPb(e.target.value)}
                        placeholder="0.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max P/B (x)</label>
                      <input
                        type="number"
                        step="0.2"
                        value={maxPb}
                        onChange={(e) => setMaxPb(e.target.value)}
                        placeholder="2.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min MoS%</label>
                      <input
                        type="number"
                        value={minMosPct}
                        onChange={(e) => setMinMosPct(e.target.value)}
                        placeholder="10"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max PEG</label>
                      <input
                        type="number"
                        step="0.1"
                        value={maxPeg}
                        onChange={(e) => setMaxPeg(e.target.value)}
                        placeholder="1.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Health</label>
                      <input
                        type="number"
                        value={minHealthScore}
                        onChange={(e) => setMinHealthScore(e.target.value)}
                        placeholder="60"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={beatsFdOnly}
                      onChange={(e) => setBeatsFdOnly(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>Earnings Yield Beats Nepal FD ({data.benchmarkFdRatePct}%)</span>
                  </label>
                </div>

                {/* 2. EPS, ROE, Margin & Solvency (NPL / D/E / CAR) */}
                <div className="space-y-2">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    2. EPS, ROE, Margin &amp; Solvency
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min EPS (Rs)</label>
                      <input
                        type="number"
                        value={minEps}
                        onChange={(e) => setMinEps(e.target.value)}
                        placeholder="15"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max EPS (Rs)</label>
                      <input
                        type="number"
                        value={maxEps}
                        onChange={(e) => setMaxEps(e.target.value)}
                        placeholder="150"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">EPS Gr%</label>
                      <input
                        type="number"
                        value={minEpsGrowth}
                        onChange={(e) => setMinEpsGrowth(e.target.value)}
                        placeholder="10"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min ROE%</label>
                      <input
                        type="number"
                        value={minRoePct}
                        onChange={(e) => setMinRoePct(e.target.value)}
                        placeholder="12"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Margin%</label>
                      <input
                        type="number"
                        value={minNetMarginPct}
                        onChange={(e) => setMinNetMarginPct(e.target.value)}
                        placeholder="15"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min BVPS</label>
                      <input
                        type="number"
                        value={minBvps}
                        onChange={(e) => setMinBvps(e.target.value)}
                        placeholder="150"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max NPL%</label>
                      <input
                        type="number"
                        step="0.2"
                        value={maxNplPct}
                        onChange={(e) => setMaxNplPct(e.target.value)}
                        placeholder="3.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max D/E</label>
                      <input
                        type="number"
                        step="0.2"
                        value={maxDebtToEquity}
                        onChange={(e) => setMaxDebtToEquity(e.target.value)}
                        placeholder="1.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min CAR%</label>
                      <input
                        type="number"
                        step="0.5"
                        value={minCarPct}
                        onChange={(e) => setMinCarPct(e.target.value)}
                        placeholder="11.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={positiveEpsOnly}
                        onChange={(e) => setPositiveEpsOnly(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>EPS &gt; 0</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeRiskFlags}
                        onChange={(e) => setExcludeRiskFlags(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Clean CDSC/NRB</span>
                    </label>
                    <select
                      value={minPassedInvestors}
                      onChange={(e) => setMinPassedInvestors(e.target.value)}
                      className="px-1.5 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <option value="">Any Investors</option>
                      <option value="3">≥ 3/9 Investors</option>
                      <option value="5">≥ 5/9 Investors</option>
                    </select>
                  </div>
                </div>

                {/* 3. DPS, Dividends, Reserves & Paid-Up Capital */}
                <div className="space-y-2">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    3. DPS, Reserves &amp; Paid-Up Capital
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min DPS (Rs)</label>
                      <input
                        type="number"
                        step="1"
                        value={minDpsRs}
                        onChange={(e) => setMinDpsRs(e.target.value)}
                        placeholder="10"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Yield%</label>
                      <input
                        type="number"
                        step="0.5"
                        value={minDivYieldPct}
                        onChange={(e) => setMinDivYieldPct(e.target.value)}
                        placeholder="2.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Bonus%</label>
                      <input
                        type="number"
                        step="1"
                        value={minBonusPct}
                        onChange={(e) => setMinBonusPct(e.target.value)}
                        placeholder="5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Res (Cr)</label>
                      <input
                        type="number"
                        step="10"
                        value={minReservesCr}
                        onChange={(e) => setMinReservesCr(e.target.value)}
                        placeholder="100"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Res/Cap</label>
                      <input
                        type="number"
                        step="0.2"
                        value={minReserveCap}
                        onChange={(e) => setMinReserveCap(e.target.value)}
                        placeholder="0.7"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Res/Share</label>
                      <input
                        type="number"
                        step="10"
                        value={minReservesPerShare}
                        onChange={(e) => setMinReservesPerShare(e.target.value)}
                        placeholder="70"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Cap Cr</label>
                      <input
                        type="number"
                        value={minShareCapCr}
                        onChange={(e) => setMinShareCapCr(e.target.value)}
                        placeholder="50"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Max Cap Cr</label>
                      <input
                        type="number"
                        value={maxShareCapCr}
                        onChange={(e) => setMaxShareCapCr(e.target.value)}
                        placeholder="300"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasDividendOnly}
                        onChange={(e) => setHasDividendOnly(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Has Dividend Record</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bonusPayerOnly}
                        onChange={(e) => setBonusPayerOnly(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Bonus Share Payer</span>
                    </label>
                  </div>
                </div>

                {/* 4. Player Liquidity, Technicals & 10x Runway */}
                <div className="space-y-2">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    4. Liquidity, Technicals &amp; 10x Runway
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min 20D Turn (Cr)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={minAvgTurnoverCr}
                        onChange={(e) => setMinAvgTurnoverCr(e.target.value)}
                        placeholder="1.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min Vol Spike (x)</label>
                      <input
                        type="number"
                        step="0.2"
                        value={minVolSpike}
                        onChange={(e) => setMinVolSpike(e.target.value)}
                        placeholder="1.5"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={trendFilter}
                      onChange={(e) => setTrendFilter(e.target.value)}
                      className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">All Trends</option>
                      <option value="Strong Uptrend">Strong Uptrend</option>
                      <option value="Uptrend">Uptrend</option>
                      <option value="Pullback in Uptrend">Pullback in Uptrend</option>
                      <option value="Base / Accumulation">Base / Accumulation</option>
                      <option value="Downtrend">Downtrend</option>
                    </select>
                    <select
                      value={rsiBand}
                      onChange={(e) =>
                        setRsiBand(e.target.value as 'ALL' | 'sweet_spot' | 'oversold' | 'momentum')
                      }
                      className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">All RSI-14</option>
                      <option value="sweet_spot">RSI 50–68</option>
                      <option value="oversold">RSI ≤ 35</option>
                      <option value="momentum">RSI ≥ 60</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Min 10x</label>
                      <input
                        type="number"
                        value={minTenXScore}
                        onChange={(e) => setMinTenXScore(e.target.value)}
                        placeholder="60"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">Mkt Cap≤Cr</label>
                      <input
                        type="number"
                        value={maxMarketCapCr}
                        onChange={(e) => setMaxMarketCapCr(e.target.value)}
                        placeholder="2000"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500 block mb-0.5">5Y Mult</label>
                      <input
                        type="number"
                        step="0.5"
                        value={minBullMultiple}
                        onChange={(e) => setMinBullMultiple(e.target.value)}
                        placeholder="2.0"
                        className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={aboveEma20Only}
                        onChange={(e) => setAboveEma20Only(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>Above EMA20</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={breakout20dOnly}
                        onChange={(e) => setBreakout20dOnly(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span>20D Vol Breakout</span>
                    </label>
                    <select
                      value={playerTierFilter}
                      onChange={(e) => setPlayerTierFilter(e.target.value)}
                      className="px-1.5 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <option value="ALL">All Flow Tiers</option>
                      <option value="Institutional / HNI Flow">Institutional / HNI</option>
                      <option value="Active High Liquidity">Active High Liq</option>
                      <option value="Moderate Retail">Moderate Retail</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Results Header & Master Table */}
      {data && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              Showing{' '}
              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {filteredAndSorted.length}
              </span>{' '}
              of {data.totalSymbols} scripts ·{' '}
              <span className="text-slate-500 dark:text-slate-400">
                {institutionalLens
                  ? INSTITUTIONAL_FUNDAMENTAL_LENSES.find((l) => l.id === institutionalLens)?.label
                  : activeExpertPreset
                    ? EXPERT_QUICK_PRESETS.find((e) => e.id === activeExpertPreset)?.hint
                    : PRESET_MENUS.find((p) => p.id === preset)?.subtitle}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSort('mfValueCr')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                  sortKey === 'mfValueCr'
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>MF Value (Cr)</span>
              </button>
              <button
                type="button"
                onClick={() => handleSort('mfShares')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                  sortKey === 'mfShares'
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>MF Qty</span>
              </button>
              <button
                type="button"
                onClick={() => handleSort('mfFundsCount')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                  sortKey === 'mfFundsCount'
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>MF Breadth</span>
              </button>
              <button
                type="button"
                onClick={() => handleSort('mfConfluence')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap transition-colors ${
                  sortKey === 'mfConfluence'
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>MF+Broker</span>
              </button>

              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-[11px]">
                {(
                  [
                    ['confluence', 'Confluence (4-Pillar)'],
                    ['fundamentals_dps', 'Fundamentals & DPS'],
                    ['valuation_10x', 'Valuation & 10x'],
                    ['technical_flow', 'Technical & Flow'],
                  ] as const
                ).map(([vId, vLabel]) => (
                  <button
                    key={vId}
                    type="button"
                    onClick={() => setTableView(vId)}
                    className={`px-2.5 py-1 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                      tableView === vId
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {vLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredAndSorted.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No scripts match the active filter combination
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Loosen one of your minimum thresholds or switch back to Master Confluence.
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-2 px-3 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-700 text-white"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <th className="px-3 py-2 text-left font-medium whitespace-nowrap">Script</th>
                    {institutionalLens && (
                      <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                        Inst. Rank · Edge
                      </th>
                    )}
                    <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('ltp')}
                        className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>LTP</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>

                    {tableView === 'confluence' && (
                      <>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleSort('masterScore')}
                              className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                            >
                              <span>Master</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                            <InfoTip glossaryKey="masterScore" />
                          </span>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleSort('playerInterestScore')}
                              className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                            >
                              <span>Player · 20D</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                            <InfoTip glossaryKey="playerInterestScore" />
                          </span>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('technicalScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Tech / RSI</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleSort('marginOfSafetyPct')}
                              className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                            >
                              <span>Fair / MoS</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                            <InfoTip glossaryKey="marginOfSafetyPct" align="right" />
                          </span>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleSort('valuationHealthScore')}
                              className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                            >
                              <span>Health</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                            <InfoTip glossaryKey="valuationHealthScore" align="right" />
                          </span>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('pe')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>P/E · ROE</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('eps')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>EPS · Earn</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('dpsRs')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>DPS · Res/Cap</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <span className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleSort('tenXScore')}
                              className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                            >
                              <span>10x / 5Y</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                            <InfoTip glossaryKey="tenXScore" align="right" />
                          </span>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('comingQuarterScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Next Qtr</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      </>
                    )}

                    {tableView === 'fundamentals_dps' && (
                      <>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('eps')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>EPS (Rs)</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('pe')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>P/E (x)</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('pb')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>P/B · BVPS</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('roePct')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>ROE %</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('netMarginPct')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Net Margin</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('dpsRs')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Last DPS (Bon+Cash)</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('dividendYieldPct')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Div Yield %</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('reservesCr')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Reserves · Res/Sh</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('reserveToCapitalRatio')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Res/Cap · Cap Cr</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('nplPct')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>NPL · CAR · D/E</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      </>
                    )}

                    {tableView === 'valuation_10x' && (
                      <>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('marginOfSafetyPct')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Fair Val · MoS</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('valuationHealthScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Health (Saf/Gr)</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('pe')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>P/E · P/B</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          EY vs FD
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('tenXScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>10x Score</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('bull5yMultiple')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>5Y Bull · Mkt Cap</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('hiddenGemScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Gem Score</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      </>
                    )}

                    {tableView === 'technical_flow' && (
                      <>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          5D / 20D %
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('technicalScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Tech Score · Trend</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('rsi14')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>RSI-14 · VWAP</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          EMA20 / D120 / 52W
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('playerInterestScore')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Player Score · Tier</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('avgTurnover20Cr')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>20D Turn · U/D</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('turnoverSpikeMult')}
                            className="inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-white"
                          >
                            <span>Spike · Avg Ticket</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      </>
                    )}

                    <th className="px-3 py-2 text-right font-medium whitespace-nowrap">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {filteredAndSorted.slice(0, 150).map((r) => {
                    const expanded = expandedSymbol === r.symbol;
                    const epsG = r.earnings.epsCagr3yPct ?? r.earnings.epsYoyPct;
                    const diag = institutionalLens ? institutionalDiagnostics[r.symbol] : undefined;
                    const effResCr = r.fundamentals.totalReservesCr ?? r.fundamentals.reservesCr ?? null;
                    const baseCols =
                      tableView === 'confluence'
                        ? 13
                        : tableView === 'fundamentals_dps'
                          ? 13
                          : tableView === 'valuation_10x'
                            ? 10
                            : 10;
                    const totalColSpan = baseCols + (institutionalLens ? 1 : 0);

                    return (
                      <React.Fragment key={r.symbol}>
                        <tr
                          onClick={() =>
                            setExpandedSymbol((prev) => (prev === r.symbol ? null : r.symbol))
                          }
                          className={`cursor-pointer transition-colors ${
                            expanded
                              ? 'bg-blue-50/50 dark:bg-blue-950/20'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                          }`}
                        >
                          <td className="px-3 py-2 font-sans">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                {r.symbol}
                              </span>
                              {r.hasAnnualReport && (
                                <span className="text-[10px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                                  ANNUAL
                                </span>
                              )}
                              {r.valuation.inBuyZone && (
                                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                  BUY ZONE
                                </span>
                              )}
                              {(r.mutualFund?.isTopHoldingByValue || r.mutualFund?.isTopHolding) && (
                                <span
                                  title={`Value #${r.mutualFund.holdRankByValue ?? '—'} (${r.mutualFund.totalValueCr !== null ? `Rs ${r.mutualFund.totalValueCr.toFixed(1)} Cr` : '—'}) · Qty #${r.mutualFund.holdRankByQty ?? '—'} · Breadth ${r.mutualFund.fundsHoldingCount}/${r.mutualFund.totalSchemesInMonth}`}
                                  className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
                                >
                                  {r.mutualFund.valueTopLabel ?? r.mutualFund.topHoldingLabel ?? 'MF Top'}
                                </span>
                              )}
                              {r.mutualFund?.isMonthFav && (
                                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                  Month Fav
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[230px]">
                              {r.sector}
                              {r.mutualFund && r.mutualFund.fundsHoldingCount > 0 && (
                                <span className="text-indigo-600/80 dark:text-indigo-400/80">
                                  {' '}
                                  · {r.mutualFund.fundsHoldingCount} MFs
                                  {r.mutualFund.totalValueCr !== null
                                    ? ` · Rs ${r.mutualFund.totalValueCr.toFixed(1)}Cr`
                                    : ''}
                                  {r.mutualFund.confluenceLabel === 'Strong Bullish'
                                    ? ' · Bullish Align'
                                    : r.mutualFund.isTop1Sold
                                      ? ' · Top Sell'
                                      : ''}
                                </span>
                              )}
                            </div>
                          </td>

                          {institutionalLens && (
                            <td className="px-2.5 py-2 text-right whitespace-nowrap">
                              {diag ? (
                                <>
                                  <div
                                    className={
                                      institutionalLens === 'fundamental_traps'
                                        ? diag.lensScore >= 45
                                          ? 'text-rose-600 dark:text-rose-400 font-bold'
                                          : diag.lensScore >= 18
                                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                        : !diag.eligible
                                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                          : scoreTone(diag.lensScore)
                                    }
                                  >
                                    {diag.rank ? `#${diag.rank} · ` : ''}
                                    {diag.lensScore >= 0 ? diag.lensScore.toFixed(1) : '—'}
                                  </div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 max-w-[190px] truncate">
                                    {diag.compactMetricLine}
                                  </div>
                                </>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          )}

                          <td className="px-2.5 py-2 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {fmtRs(r.ltp, 0)}
                            </div>
                            <div
                              className={`text-[10px] ${
                                (r.changePct ?? 0) > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : (r.changePct ?? 0) < 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-slate-400'
                              }`}
                            >
                              {fmtSigned(r.changePct, 1, '%')}
                            </div>
                          </td>

                          {tableView === 'confluence' && (
                            <>
                              <td className={`px-2.5 py-2 text-right ${scoreTone(r.masterScore)}`}>
                                {r.masterScore.toFixed(0)}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className={scoreTone(r.liquidity.playerInterestScore)}>
                                  {r.liquidity.playerInterestScore.toFixed(0)} · {r.liquidity.avgTurnover20Cr.toFixed(1)}Cr
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.liquidity.turnoverSpikeMult !== null
                                    ? `${r.liquidity.turnoverSpikeMult.toFixed(1)}x spk`
                                    : '—'}
                                  {r.liquidity.upDownVolRatio !== null
                                    ? ` · U/D ${r.liquidity.upDownVolRatio.toFixed(1)}x`
                                    : ''}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5">
                                  <span className={scoreTone(r.technical.technicalScore)}>
                                    {r.technical.technicalScore.toFixed(0)}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    R:{r.technical.rsi14 !== null ? r.technical.rsi14.toFixed(0) : '—'}
                                  </span>
                                </div>
                                <div
                                  className={`font-sans text-[10px] font-medium ${
                                    r.technical.trendState === 'Strong Uptrend'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : r.technical.trendState === 'Uptrend'
                                        ? 'text-blue-600 dark:text-blue-400'
                                        : r.technical.trendState === 'Pullback in Uptrend'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : r.technical.trendState === 'Downtrend'
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {r.technical.trendState}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-900 dark:text-slate-100">
                                  {fmtRs(r.valuation.compositeFairValue, 0)}
                                </div>
                                <div
                                  className={`text-[10px] font-semibold ${
                                    (r.valuation.marginOfSafetyPct ?? -999) >= 10
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : (r.valuation.marginOfSafetyPct ?? 0) < -10
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {fmtSigned(r.valuation.marginOfSafetyPct, 1, '%')}
                                </div>
                              </td>

                              <td
                                className={`px-2.5 py-2 text-right ${scoreTone(
                                  r.valuation.valuationHealthScore
                                )}`}
                              >
                                {r.valuation.valuationHealthScore !== null
                                  ? r.valuation.valuationHealthScore.toFixed(0)
                                  : '—'}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {fmtNum(r.valuation.pe, 1, 'x')}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  ROE {fmtNum(r.fundamentals.roePct, 1, '%')}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div
                                  className={
                                    (r.earnings.eps ?? 0) > 0
                                      ? 'text-slate-900 dark:text-slate-100 font-semibold'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  {fmtRs(r.earnings.eps, 1)}
                                </div>
                                <div
                                  className={`text-[10px] ${
                                    epsG !== null
                                      ? epsG >= 12
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : epsG < 0
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-slate-400'
                                      : scoreTone(r.earnings.earningsMomentumScore)
                                  }`}
                                >
                                  {epsG !== null
                                    ? `Gr ${fmtSigned(epsG, 1, '%')}`
                                    : `Earn ${r.earnings.earningsMomentumScore.toFixed(0)}`}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {r.dividends?.latestDpsRs
                                    ? `Rs ${r.dividends.latestDpsRs.toFixed(1)}`
                                    : effResCr !== null
                                      ? `${effResCr.toFixed(0)}Cr`
                                      : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.fundamentals.reserveToCapitalRatio !== null
                                    ? `R/C ${r.fundamentals.reserveToCapitalRatio.toFixed(2)}x`
                                    : '—'}
                                  {r.dividends?.dividendYieldPct
                                    ? ` · ${r.dividends.dividendYieldPct.toFixed(1)}%`
                                    : ''}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className={scoreTone(r.tenX.tenXScore)}>
                                  {r.tenX.tenXScore.toFixed(0)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.tenX.bull5yMultiple !== null
                                    ? `${r.tenX.bull5yMultiple.toFixed(1)}x`
                                    : '—'}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div
                                  className={`font-semibold ${
                                    r.comingQuarterOutlook.direction === 'Blow Up' ||
                                    r.comingQuarterOutlook.direction === 'Moderate Upside'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : r.comingQuarterOutlook.direction === 'Blow Down' ||
                                          r.comingQuarterOutlook.direction === 'Downside Risk'
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {r.comingQuarterOutlook.direction === 'Insufficient Data'
                                    ? '—'
                                    : r.comingQuarterOutlook.direction}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.comingQuarterOutlook.direction === 'Insufficient Data'
                                    ? 'No Qtr'
                                    : `${r.comingQuarterOutlook.score >= 0 ? '+' : ''}${r.comingQuarterOutlook.score} · ${r.comingQuarterOutlook.comingQuarterLabel.split(' ')[0]}`}
                                </div>
                              </td>
                            </>
                          )}

                          {tableView === 'fundamentals_dps' && (
                            <>
                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div
                                  className={
                                    (r.earnings.eps ?? 0) > 0
                                      ? 'text-slate-900 dark:text-slate-100 font-semibold'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  {fmtRs(r.earnings.eps, 1)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {epsG !== null ? `Gr ${fmtSigned(epsG, 1, '%')}` : `Score ${r.fundamentals.overallScore.toFixed(0)}`}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap text-slate-800 dark:text-slate-200">
                                {fmtNum(r.valuation.pe, 1, 'x')}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {fmtNum(r.valuation.pb, 2, 'x')}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  BV {fmtRs(r.earnings.bvps, 0)}
                                </div>
                              </td>

                              <td
                                className={`px-2.5 py-2 text-right whitespace-nowrap font-semibold ${
                                  (r.fundamentals.roePct ?? 0) >= 15
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : (r.fundamentals.roePct ?? 0) < 6
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {fmtNum(r.fundamentals.roePct, 1, '%')}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap text-slate-700 dark:text-slate-300">
                                {fmtNum(r.fundamentals.netMarginPct, 1, '%')}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {r.dividends?.latestDpsRs ? `Rs ${r.dividends.latestDpsRs.toFixed(1)}` : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.dividends?.latestDpsRs
                                    ? `${(r.dividends.latestBonusPct ?? 0).toFixed(1)}B + ${(r.dividends.latestCashPct ?? 0).toFixed(1)}C`
                                    : 'No div data'}
                                </div>
                              </td>

                              <td
                                className={`px-2.5 py-2 text-right whitespace-nowrap ${
                                  (r.dividends?.dividendYieldPct ?? 0) >= 3
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : 'text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {fmtNum(r.dividends?.dividendYieldPct, 2, '%')}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {effResCr !== null ? `${effResCr.toFixed(0)} Cr` : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.fundamentals.reservesPerShare !== null && r.fundamentals.reservesPerShare !== undefined
                                    ? `Rs ${r.fundamentals.reservesPerShare.toFixed(0)}/sh`
                                    : '—'}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div
                                  className={`font-semibold ${
                                    (r.fundamentals.reserveToCapitalRatio ?? 0) >= 1.0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-800 dark:text-slate-200'
                                  }`}
                                >
                                  {fmtNum(r.fundamentals.reserveToCapitalRatio, 2, 'x')}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Cap {r.fundamentals.shareCapitalCr ? `${r.fundamentals.shareCapitalCr.toFixed(0)}Cr` : '—'}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-700 dark:text-slate-300">
                                  {r.fundamentals.nplPct !== null
                                    ? `NPL ${r.fundamentals.nplPct.toFixed(2)}%`
                                    : r.fundamentals.debtToEquity !== null
                                      ? `D/E ${r.fundamentals.debtToEquity.toFixed(2)}x`
                                      : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.fundamentals.carPct !== null
                                    ? `CAR ${r.fundamentals.carPct.toFixed(1)}%`
                                    : r.fundamentals.roaPct !== null && r.fundamentals.roaPct !== undefined
                                      ? `ROA ${r.fundamentals.roaPct.toFixed(1)}%`
                                      : `${r.fundamentals.passedInvestorCount}/9 Inv`}
                                </div>
                              </td>
                            </>
                          )}

                          {tableView === 'valuation_10x' && (
                            <>
                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-900 dark:text-slate-100">
                                  {fmtRs(r.valuation.compositeFairValue, 0)}
                                </div>
                                <div
                                  className={`text-[10px] font-semibold ${
                                    (r.valuation.marginOfSafetyPct ?? -999) >= 10
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : (r.valuation.marginOfSafetyPct ?? 0) < -10
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  MoS {fmtSigned(r.valuation.marginOfSafetyPct, 1, '%')}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className={scoreTone(r.valuation.valuationHealthScore)}>
                                  {r.valuation.valuationHealthScore !== null
                                    ? r.valuation.valuationHealthScore.toFixed(0)
                                    : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  S:{r.valuation.safetyScore?.toFixed(0) ?? '—'} · G:{r.valuation.growthScore?.toFixed(0) ?? '—'}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  P/E {fmtNum(r.valuation.pe, 1, 'x')}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  P/B {fmtNum(r.valuation.pb, 2, 'x')} · PEG {fmtNum(r.valuation.peg, 2)}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  EY {fmtNum(r.valuation.earningsYieldPct, 1, '%')}
                                </div>
                                <div
                                  className={`text-[10px] ${
                                    (r.valuation.fdSpreadPct ?? -1) > 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  FD {fmtSigned(r.valuation.fdSpreadPct, 1, 'pp')}
                                </div>
                              </td>

                              <td className={`px-2.5 py-2 text-right whitespace-nowrap ${scoreTone(r.tenX.tenXScore)}`}>
                                {r.tenX.tenXScore.toFixed(0)}
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-900 dark:text-slate-100">
                                  {r.tenX.bull5yMultiple !== null ? `${r.tenX.bull5yMultiple.toFixed(1)}x` : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Cap {r.tenX.marketCapCr ? `${r.tenX.marketCapCr.toFixed(0)}Cr` : '—'}
                                </div>
                              </td>

                              <td className={`px-2.5 py-2 text-right whitespace-nowrap ${scoreTone(r.gems.hiddenGemScore)}`}>
                                {r.gems.hiddenGemScore !== null ? r.gems.hiddenGemScore.toFixed(0) : '—'}
                              </td>
                            </>
                          )}

                          {tableView === 'technical_flow' && (
                            <>
                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div
                                  className={
                                    (r.technical.return5dPct ?? 0) >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  5D {fmtSigned(r.technical.return5dPct, 1, '%')}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  20D {fmtSigned(r.technical.return20dPct, 1, '%')}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className={scoreTone(r.technical.technicalScore)}>
                                  {r.technical.technicalScore.toFixed(0)}
                                  {r.technical.breakout20d ? ' · BRK' : ''}
                                </div>
                                <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                                  {r.technical.trendState}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  RSI {r.technical.rsi14 !== null ? r.technical.rsi14.toFixed(1) : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  VWAP {fmtSigned(r.technical.vwapPct, 1, '%')}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {r.technical.aboveEma20 ? 'Above EMA20' : 'Below EMA20'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  D120 {fmtSigned(r.technical.vsD120Pct, 1, '%')} · 52W {fmtNum(r.technical.pos52wPct, 0, '%')}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className={scoreTone(r.liquidity.playerInterestScore)}>
                                  {r.liquidity.playerInterestScore.toFixed(0)}
                                </div>
                                <div className="font-sans text-[10px] text-slate-400">
                                  {r.liquidity.playerTier}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {r.liquidity.avgTurnover20Cr.toFixed(2)} Cr
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  U/D {r.liquidity.upDownVolRatio !== null ? `${r.liquidity.upDownVolRatio.toFixed(2)}x` : '—'}
                                </div>
                              </td>

                              <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                <div className="text-slate-800 dark:text-slate-200">
                                  {r.liquidity.turnoverSpikeMult !== null
                                    ? `${r.liquidity.turnoverSpikeMult.toFixed(2)}x`
                                    : '—'}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {r.liquidity.avgTicketNpr
                                    ? `Rs ${(r.liquidity.avgTicketNpr / 1000).toFixed(0)}k`
                                    : '—'}
                                </div>
                              </td>
                            </>
                          )}

                          <td
                            className="px-3 py-2 text-right font-sans whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenValuation(r.symbol)}
                                title="Open Pricing, Health Score & Annual Report Dissector"
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                              >
                                <Scale className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onInspectInScreener(r.symbol)}
                                title="Open 9-Investor Fundamental Dossier"
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                              >
                                <Award className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(r.symbol)}
                                title="Open Technical Chart Explorer"
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <CandlestickChart className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onInspectInAnalyzer(r.symbol)}
                                title="Open ICT/SMC Trade Analyzer"
                                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Crosshair className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleCompare(r.symbol)}
                                title={hasCompare(r.symbol) ? 'Remove from Compare' : 'Add to Side-by-Side Compare'}
                                className={`p-1 rounded border ${
                                  hasCompare(r.symbol)
                                    ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <GitCompare className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Expandable 4-Pillar + Next Qtr Quick Dossier Drawer */}
                        {expanded && (
                          <tr className="bg-slate-50/70 dark:bg-slate-950/60 font-sans">
                            <td colSpan={totalColSpan} className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3">
                              {diag && (
                                <div className="pb-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div>
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                      {INSTITUTIONAL_FUNDAMENTAL_LENSES.find((l) => l.id === diag.lens)?.label}:
                                    </span>{' '}
                                    <span className="text-slate-600 dark:text-slate-300">
                                      {diag.rationale}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                                    EY {fmtNum(diag.earningsYieldPct, 2, '%')} · FD Spread{' '}
                                    {fmtSigned(diag.fdSpreadPct, 2, 'pp')} · ROE/PB{' '}
                                    {fmtNum(diag.roePerPb, 2, '%')} · Fair P/B{' '}
                                    {fmtNum(diag.justifiedPb, 2, 'x')}
                                    {diag.trapFlags.length > 0 ? ` · Flags: ${diag.trapFlags.join(', ')}` : ''}
                                  </div>
                                </div>
                              )}
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Player Flow &amp; Technicals
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    {r.liquidity.playerTier} · Avg Ticket{' '}
                                    {r.liquidity.avgTicketNpr
                                      ? `Rs ${(r.liquidity.avgTicketNpr / 1000).toFixed(0)}k`
                                      : '—'}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    5D {fmtSigned(r.technical.return5dPct, 1, '%')} · 20D{' '}
                                    {fmtSigned(r.technical.return20dPct, 1, '%')} · vs D120{' '}
                                    {fmtSigned(r.technical.vsD120Pct, 1, '%')} · 52W Pos{' '}
                                    {fmtNum(r.technical.pos52wPct, 0, '%')}
                                  </div>
                                  {r.technical.signals.length > 0 && (
                                    <div className="text-[11px] text-blue-600 dark:text-blue-400">
                                      {r.technical.signals.join(' · ')}
                                    </div>
                                  )}
                                </div>

                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Valuation &amp; Health Cushion
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    Buy Zone ≤ {fmtRs(r.valuation.buyZonePrice, 0)} · P/B{' '}
                                    {fmtNum(r.valuation.pb, 2, 'x')} · BVPS {fmtRs(r.earnings.bvps, 1)} · FD{' '}
                                    {fmtSigned(r.valuation.fdSpreadPct, 2, '%')}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    Health {r.valuation.healthBand ?? '—'} (Safety{' '}
                                    {r.valuation.safetyScore?.toFixed(0) ?? '—'} / Growth{' '}
                                    {r.valuation.growthScore?.toFixed(0) ?? '—'})
                                  </div>
                                </div>

                                <div className="space-y-1">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Reserves, Capital &amp; DPS
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    Res {effResCr !== null ? `Rs ${effResCr.toFixed(1)} Cr` : '—'} · Cap{' '}
                                    {r.fundamentals.shareCapitalCr ? `Rs ${r.fundamentals.shareCapitalCr.toFixed(1)} Cr` : '—'} ·{' '}
                                    R/C {fmtNum(r.fundamentals.reserveToCapitalRatio, 2, 'x')}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    DPS {r.dividends?.latestDpsRs ? `Rs ${r.dividends.latestDpsRs.toFixed(1)} (${(r.dividends.latestBonusPct ?? 0).toFixed(1)}B + ${(r.dividends.latestCashPct ?? 0).toFixed(1)}C)` : 'Unavailable'} · Yield {fmtNum(r.dividends?.dividendYieldPct, 2, '%')}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {r.fundamentals.passedInvestorCount}/9 Investors ({r.fundamentals.verdict}) · Gem {r.gems.hiddenGemScore?.toFixed(1) ?? '—'}
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Future 10x Multi-Bagger Thesis ({r.tenX.tier})
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    Mkt Cap {r.tenX.marketCapCr ? `Rs ${r.tenX.marketCapCr.toFixed(0)} Cr` : '—'} · 5Y Bull{' '}
                                    {fmtRs(r.tenX.bull5yPrice, 0)} ({fmtNum(r.tenX.bull5yCagrPct, 1, '%/yr')})
                                  </div>
                                  {r.tenX.catalysts.length > 0 && (
                                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                      {r.tenX.catalysts.join(' · ')}
                                    </div>
                                  )}
                                  <div className="flex flex-wrap gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => onOpenValuation(r.symbol)}
                                      className="px-2.5 py-1 text-[11px] font-medium rounded bg-blue-600 hover:bg-blue-700 text-white"
                                    >
                                      Open Valuation &amp; Dissector
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onInspectInScreener(r.symbol)}
                                      className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      9-Investor Dossier
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onInspectSymbol(r.symbol)}
                                      className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      Chart &amp; Analyzer
                                    </button>
                                  </div>
                                </div>
                              </div>

                              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    Coming Quarter Outlook ({r.comingQuarterOutlook.comingQuarterLabel} from {r.comingQuarterOutlook.currentPeriodLabel}):{' '}
                                    <span
                                      className={`font-mono ${
                                        r.comingQuarterOutlook.direction === 'Blow Up' ||
                                        r.comingQuarterOutlook.direction === 'Moderate Upside'
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : r.comingQuarterOutlook.direction === 'Blow Down' ||
                                              r.comingQuarterOutlook.direction === 'Downside Risk'
                                            ? 'text-red-600 dark:text-red-400'
                                            : 'text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      {r.comingQuarterOutlook.direction} ({r.comingQuarterOutlook.score >= 0 ? '+' : ''}
                                      {r.comingQuarterOutlook.score})
                                    </span>
                                  </div>
                                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    Confidence: {r.comingQuarterOutlook.confidence}
                                  </span>
                                </div>
                                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 list-disc list-inside">
                                  {r.comingQuarterOutlook.reasons.slice(0, 4).map((reason, idx) => (
                                    <li key={idx}>{reason}</li>
                                  ))}
                                </ul>
                                {r.comingQuarterOutlook.references.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    <span>Refs:</span>
                                    {r.comingQuarterOutlook.references.map((ref, idx) =>
                                      ref.url ? (
                                        <a
                                          key={idx}
                                          href={ref.url}
                                          target="_blank"
                                          rel="noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="text-blue-600 dark:text-blue-400 hover:underline"
                                        >
                                          {ref.label} ({ref.period})
                                        </a>
                                      ) : (
                                        <span key={idx}>
                                          {ref.label} ({ref.period})
                                        </span>
                                      )
                                    )}
                                  </div>
                                )}
                              </div>

                                {r.regulatoryProfile && (
                                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                                        Regulatory Intelligence (NRB · SEBON · NIA · CDSC)
                                      </div>
                                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                        Risk {r.regulatoryProfile.regulatoryFundamentalRiskScore}/100 · Opp {r.regulatoryProfile.regulatoryOpportunityScore}/100 · Earnings {r.regulatoryProfile.regulatoryEarningsImpactScore >= 0 ? '+' : ''}
                                        {r.regulatoryProfile.regulatoryEarningsImpactScore}
                                        {r.regulatoryProfile.upcomingComplianceDeadline
                                          ? ` · Deadline ${r.regulatoryProfile.upcomingComplianceDeadline}`
                                          : ''}
                                      </div>
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                      {r.regulatoryProfile.regulatorySummary}
                                    </p>
                                    {r.regulatoryProfile.topAlerts.length > 0 && (
                                      <ul className="space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 list-disc list-inside">
                                        {r.regulatoryProfile.topAlerts.slice(0, 3).map((a) => (
                                          <li key={a.docId}>
                                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                                              [{a.sourceId.toUpperCase()}]
                                            </span>{' '}
                                            {a.title} ({a.matchBasis}, R:{a.riskScore} / O:{a.opportunityScore})
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}

                                {r.mutualFund && r.mutualFund.fundsHoldingCount > 0 && (
                                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="font-semibold text-indigo-700 dark:text-indigo-300">
                                        Mutual Fund Sponsorship ·{' '}
                                        {r.mutualFund.topHoldingLabel ??
                                          `Held by ${r.mutualFund.fundsHoldingCount}/${r.mutualFund.totalSchemesInMonth} Mutual Funds`}
                                      </div>
                                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                        {r.mutualFund.latestMonthLabel ?? ''} ·{' '}
                                        {r.mutualFund.totalShares.toLocaleString('en-US')} sh
                                        {r.mutualFund.totalValueCr !== null
                                          ? ` (Rs ${r.mutualFund.totalValueCr.toFixed(2)} Cr)`
                                          : ''}
                                        {r.mutualFund.netFlowShares !== null
                                          ? ` · Net ${r.mutualFund.netFlowShares >= 0 ? '+' : ''}${r.mutualFund.netFlowShares.toLocaleString('en-US')} sh (${r.mutualFund.flowDirection})`
                                          : ''}
                                      </div>
                                    </div>
                                    {r.mutualFund.topHolderSchemes.length > 0 && (
                                      <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                                        Top Fund Holders:{' '}
                                        {r.mutualFund.topHolderSchemes
                                          .slice(0, 5)
                                          .map(
                                            (h) =>
                                              `${h.schemeSymbol} (${h.shares.toLocaleString('en-US')} sh)`
                                          )
                                          .join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                )}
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
  );
};
