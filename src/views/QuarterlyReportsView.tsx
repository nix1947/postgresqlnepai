import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  Camera,
  CheckCircle2,
  Database,
  Download,
  FileBarChart2,
  FileText,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  FundamentalMenuBar,
  type FundamentalMenuId,
} from '../components/FundamentalMenuBar';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';
import { useSessionMode } from '../context/SessionModeContext';
import type {
  MarketCapCategory,
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlyVerdict,
} from '../types/quarterlyReports';

interface QuarterlyReportsViewProps {
  equityOnly: boolean;
  onInspectSymbol: (symbol: string) => void;
  onInspectInAnalyzer: (symbol: string) => void;
  onOpenValuation: (symbol?: string) => void;
  onOpenAnnualReports: (symbol?: string) => void;
  onSelectFundamentalMenu: (target: FundamentalMenuId, symbol?: string | null) => void;
}

type ColumnLens = 'overview' | 'pnl' | 'balance' | 'all';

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
  | 'coreFlag'
  | 'inflection'
  | 'reactionGapPct'
  | 'primaryArchetype'
  | 'earlySignalScore'
  | 'ebitdaCr'
  | 'interestCoverage'
  | 'priceToEbitda'
  | 'fcfYieldPct'
  | 'reserveToCapitalRatio'
  | 'netDebtCr'
  | 'pe'
  | 'pb'
  | 'marginOfSafetyPct';

type SortDir = 'asc' | 'desc';

type SignalFilter =
  | 'ALL'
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

export const QuarterlyReportsView: React.FC<QuarterlyReportsViewProps> = ({
  equityOnly,
  onInspectSymbol,
  onInspectInAnalyzer,
  onOpenValuation,
  onOpenAnnualReports,
  onSelectFundamentalMenu,
}) => {
  const { sessionMode } = useSessionMode();
  const [data, setData] = useState<QuarterlyReportsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [savingSnap, setSavingSnap] = useState<boolean>(false);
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
  const [minMos, setMinMos] = useState<string>('');
  const [minNpYoy, setMinNpYoy] = useState<string>('');
  const [minRoe, setMinRoe] = useState<string>('');

  const [sortKey, setSortKey] = useState<SortKey>('undervaluedScore');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze quarterly reports');
    } finally {
      setLoading(false);
    }
  }, [equityOnly, sessionMode, fyFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'pe' || key === 'pb' || key === 'symbol' || key === 'periodLabel' || key === 'verdict' ? 'asc' : 'desc');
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

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    const minScoreNum = minScore.trim() !== '' ? Number(minScore) : null;
    const maxPeNum = maxPe.trim() !== '' ? Number(maxPe) : null;
    const minMosNum = minMos.trim() !== '' ? Number(minMos) : null;
    const minNpYoyNum = minNpYoy.trim() !== '' ? Number(minNpYoy) : null;
    const minRoeNum = minRoe.trim() !== '' ? Number(minRoe) : null;

    const list = rows.filter((r) => {
      if (quarterFilter !== 'ALL' && r.quarter !== quarterFilter) return false;
      if (sectorFilter !== 'ALL' && r.sector !== sectorFilter) return false;
      if (verdictFilter !== 'ALL' && r.verdict !== verdictFilter) return false;
      if (capFilter !== 'ALL' && r.capCategory !== capFilter) return false;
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
        (r.coreQuality.flag === 'One-Off Risk' ||
          r.coreQuality.flag === 'Cash-Flow Alert' ||
          r.coreQuality.flag === 'Data Anomaly' ||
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
    search,
    minScore,
    maxPe,
    minMos,
    minNpYoy,
    minRoe,
    sortKey,
    sortDir,
  ]);

  const handleExportCsv = () => {
    if (filteredRows.length === 0) return;
    const headers = [
      'Symbol', 'Company', 'Sector', 'Sector Group', 'Fiscal Year', 'Quarter', 'Period', 'Published Date',
      'LTP', 'Price Mode', 'Market Cap (Cr)', 'Paid-Up Capital (Cr)', 'Outstanding Shares', 'Cap Category', 'Cap Basis',
      'Verdict', 'Missing / Gate Reasons', 'Undervalued Score', 'Report Quality Score', 'Valuation Score', 'Data Coverage %',
      // P&L + Cash Flow
      'Op. Revenue (Cr)', 'Op. Revenue YoY %', 'Op. Revenue QoQ %',
      'Op. Profit (Cr)', 'Op. Profit YoY %', 'Op. Profit QoQ %',
      'EBIT (Cr)', 'Depreciation (Cr)', 'Interest Expense (Cr)',
      'Net Profit (Cr)', 'Net Profit YoY %', 'Net Profit QoQ %',
      'Operating Margin %', 'Net Margin %',
      'EPS', 'EPS YoY %', 'EPS QoQ %',
      'ROE %', 'ROA %', 'ROIC %',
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
      // Valuation & 6 Signals
      'P/E', 'Sector P/E %ile', 'P/B', 'Sector P/B %ile', 'PEG', 'Fair Value', 'Margin of Safety %',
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
          r.verdict, r.missingGateReasons.join('; '), r.undervaluedScore, r.reportQualityScore, r.valuationScore, r.dataCoveragePct,
          r.revenueCr ?? '', r.revenueYoyPct ?? '', r.revenueQoqPct ?? '',
          r.operatingProfitCr ?? '', r.operatingProfitYoyPct ?? '', r.operatingProfitQoqPct ?? '',
          r.ebitCr ?? '', r.depreciationCr ?? '', r.interestExpenseCr ?? '',
          r.netProfitCr ?? '', r.netProfitYoyPct ?? '', r.netProfitQoqPct ?? '',
          r.operatingMarginPct ?? '', r.netMarginPct ?? '',
          r.eps ?? '', r.epsYoyPct ?? '', r.epsQoqPct ?? '',
          r.roePct ?? '', r.roaPct ?? '', r.roicPct ?? '',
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
          r.pe ?? '', r.sectorPePercentile ?? '', r.pb ?? '', r.sectorPbPercentile ?? '', r.peg ?? '', r.intrinsicValue ?? '', r.marginOfSafetyPct ?? '',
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
  const showPnl = lens === 'pnl' || lens === 'all';
  const showBalance = lens === 'balance' || lens === 'all';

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
    <div className="space-y-4">
      <FundamentalMenuBar
        active="quarterly-reports"
        activeSymbol={selected?.symbol ?? null}
        onSelect={onSelectFundamentalMenu}
      />

      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileBarChart2 className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Quarterly Report Analyzer &amp; Financial Statements
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              FY / Quarter anusar P&amp;L Statement, Balance Sheet, Cash Flow, Paid-Up &amp; Market Cap (Low/Mid/High Cap), Value-Trap Shield, ra CSV export ekai thau ma.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Full CSV ({filteredRows.length})</span>
            </button>
            <button
              type="button"
              disabled={savingSnap || (summary?.totalEvaluated ?? 0) === 0}
              onClick={() => void handleSaveSnapshot()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{savingSnap ? 'Saving…' : 'Save Snapshot (PG)'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectFundamentalMenu('monitor')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Pull Reports</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {snapMessage && (
          <div className="border border-emerald-200 dark:border-emerald-900/60 rounded-md px-3 py-2 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
            {snapMessage}
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {[
            { label: 'Analyzed', val: String(summary?.totalEvaluated ?? 0), cls: 'text-slate-900 dark:text-slate-100' },
            { label: 'Undervalued', val: String(summary?.undervaluedImprovingCount ?? 0), cls: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Early Setups', val: String(summary?.earlySetupCount ?? 0), sub: `${summary?.multiArchetypeCount ?? 0} multi-signal`, cls: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Low / Mid / High', val: `${summary?.lowCapCount ?? 0} / ${summary?.midCapCount ?? 0} / ${summary?.highCapCount ?? 0}`, cls: 'text-slate-900 dark:text-slate-100' },
            { label: 'Turnarounds', val: String(summary?.turnaroundCount ?? 0), cls: 'text-blue-700 dark:text-blue-400' },
            { label: 'Uncrowded', val: String(summary?.uncrowdedCount ?? 0), cls: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'One-Off / OCF', val: String(summary?.oneOffRiskCount ?? 0), cls: 'text-red-700 dark:text-red-400' },
            { label: 'FY / Mode', val: fyFilter === 'ALL' ? 'Latest' : fyFilter, sub: `${summary?.sessionMode ?? sessionMode}${summary?.asOfDate ? ` · ${summary.asOfDate}` : ''}`, cls: 'text-blue-700 dark:text-blue-400' },
          ].map((k) => (
            <div
              key={k.label}
              className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/70 dark:bg-slate-950/60"
            >
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                {k.label}
              </div>
              <div className={`mt-0.5 text-sm font-bold font-mono tabular-nums ${k.cls}`}>
                {k.val}
              </div>
              {'sub' in k && k.sub ? (
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">{k.sub}</div>
              ) : null}
            </div>
          ))}
        </div>

        {/* Column Lens Switcher + Dynamic Cap Caption */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-fit">
            {(
              [
                { id: 'overview', label: 'Overview & Signals' },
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

        {/* Early BS/PL Archetype Quick Filters */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 w-fit">
            {(
              [
                { id: 'EARLY_ANY', label: `All Early Setups (${summary?.earlySetupCount ?? 0})` },
                { id: 'EARLY_MULTI', label: `Multi-Signal ≥2 (${summary?.multiArchetypeCount ?? 0})` },
                { id: 'ARCH_OP_LEV', label: `Op. Leverage (${summary?.archetypeCounts?.operating_leverage ?? 0})` },
                { id: 'ARCH_RESERVE', label: `Reserve Comp. (${summary?.archetypeCounts?.reserve_compounder ?? 0})` },
                { id: 'ARCH_QUALITY', label: `Quality Low Band (${summary?.archetypeCounts?.quality_low_band ?? 0})` },
                { id: 'ARCH_CASH', label: `Cash Fortress (${summary?.archetypeCounts?.cash_flow_fortress ?? 0})` },
                { id: 'ARCH_DIVERGENCE', label: `Deep-Value Div. (${summary?.archetypeCounts?.deep_value_divergence ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSignalFilter(signalFilter === tab.id ? 'ALL' : tab.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  signalFilter === tab.id
                    ? 'bg-emerald-700 text-white'
                    : 'text-emerald-900/80 dark:text-emerald-200/90 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 w-fit">
            {(
              [
                { id: 'ALL', label: 'All Signals' },
                { id: 'AVOID_TRAPS', label: 'Hide Traps (Clean Only)' },
                { id: 'CORE_ONLY', label: 'Core-Driven Only' },
                { id: 'TURNAROUND', label: 'Turnaround Accelerating' },
                { id: 'UNCROWDED', label: 'Uncrowded Reaction Gap' },
                { id: 'BELOW_OWN_BAND', label: 'Below Own 3Y Band' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSignalFilter(tab.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  signalFilter === tab.id
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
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
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min Score
            <input type="number" value={minScore} onChange={(e) => setMinScore(e.target.value)} placeholder="e.g. 60" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Max P/E
            <input type="number" value={maxPe} onChange={(e) => setMaxPe(e.target.value)} placeholder="e.g. 20" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min MoS %
            <input type="number" value={minMos} onChange={(e) => setMinMos(e.target.value)} placeholder="e.g. 10" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min Net Profit YoY %
            <input type="number" value={minNpYoy} onChange={(e) => setMinNpYoy(e.target.value)} placeholder="e.g. 15" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            Min ROE %
            <input type="number" value={minRoe} onChange={(e) => setMinRoe(e.target.value)} placeholder="e.g. 12" className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100" />
          </label>
        </div>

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
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <tr>
                  {renderSortHeader('symbol', 'Stock', 'left')}
                  {renderSortHeader('periodLabel', 'Period', 'left')}
                  {renderSortHeader('ltp', 'LTP', 'right')}
                  {renderSortHeader('marketCapCr', 'Market Cap', 'right')}
                  {renderSortHeader('paidUpCapitalCr', 'Paid-Up Cap', 'right')}

                  {showOverview && (
                    <>
                      {renderSortHeader('verdict', 'Verdict', 'left')}
                      {renderSortHeader('undervaluedScore', 'Score', 'right')}
                      {renderSortHeader('primaryArchetype', 'Early Setup', 'left')}
                      {renderSortHeader('earlySignalScore', 'Setup Sc.', 'right')}
                      {renderSortHeader('coreFlag', 'Quality / Trap', 'left')}
                      {renderSortHeader('inflection', 'Inflection', 'left')}
                      {renderSortHeader('reactionGapPct', '60d Gap', 'right')}
                      {renderSortHeader('pe', 'P/E (%ile)', 'right')}
                      {renderSortHeader('pb', 'P/B', 'right')}
                      {renderSortHeader('marginOfSafetyPct', 'MoS', 'right')}
                    </>
                  )}

                  {showPnl && (
                    <>
                      {renderSortHeader('revenueCr', 'Op. Rev (YoY)', 'right')}
                      {renderSortHeader('operatingProfitCr', 'Op. Profit (YoY)', 'right')}
                      {renderSortHeader('ebitCr', 'EBIT', 'right')}
                      {renderSortHeader('ebitdaCr', 'EBITDA', 'right')}
                      {renderSortHeader('depreciationCr', 'Depr.', 'right')}
                      {renderSortHeader('interestExpenseCr', 'Interest Exp', 'right')}
                      {renderSortHeader('interestCoverage', 'Int. Cov', 'right')}
                      {renderSortHeader('priceToEbitda', 'P/EBITDA', 'right')}
                      {renderSortHeader('netProfitCr', 'Net Profit (YoY)', 'right')}
                      {renderSortHeader('operatingMarginPct', 'Op. Margin', 'right')}
                      {renderSortHeader('netMarginPct', 'Net Margin', 'right')}
                      {renderSortHeader('eps', 'EPS (YoY)', 'right')}
                      {renderSortHeader('roePct', 'ROE', 'right')}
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
                      {renderSortHeader('bvps', 'BVPS (YoY)', 'right')}
                      {renderSortHeader('netWorthCr', 'Net Worth', 'right')}
                      {renderSortHeader('totalAssetsCr', 'Total Assets', 'right')}
                      {renderSortHeader('totalLiabilitiesCr', 'Total Liab.', 'right')}
                      {renderSortHeader('reservesCr', 'Reserves', 'right')}
                      {renderSortHeader('reserveToCapitalRatio', 'Res/Cap', 'right')}
                      {renderSortHeader('retainedEarningsCr', 'Retained Earn', 'right')}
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
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredRows.map((row) => {
                  const isSelected = selected?.symbol === row.symbol;
                  return (
                    <tr
                      key={row.symbol}
                      onClick={() => setSelectedSymbol(row.symbol)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <WatchlistStarButton symbol={row.symbol} size="sm" />
                          <div>
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {row.symbol}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[110px]">
                              {row.sector}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {row.fiscalYear} {row.quarter}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtOpt(row.ltp, '', 1)}
                        {row.isLiveLtp && (
                          <span className="ml-1 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                            LIVE
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-900 dark:text-slate-100">{fmtCapCr(row.marketCapCr)}</div>
                        <div className={`text-[10px] font-sans font-medium ${capCategoryTone(row.capCategory)}`}>
                          {row.capCategory}
                        </div>
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {fmtCapCr(row.paidUpCapitalCr)}
                      </td>

                      {showOverview && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap">
                            <div className={`font-medium ${verdictTone(row.verdict)}`}>{row.verdict}</div>
                            {row.missingGateReasons?.length > 0 && (
                              <div className="text-[10px] text-amber-700 dark:text-amber-400 truncate max-w-[165px]" title={row.missingGateReasons.join(', ')}>
                                {row.missingGateReasons.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {row.undervaluedScore.toFixed(0)}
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
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtOpt(row.pe, 'x', 1)}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {row.sectorPePercentile !== null
                                ? `${row.sectorPePercentile.toFixed(0)}%${row.sectorPeerCount < 3 ? ' (thin)' : ''}`
                                : '—'}
                            </div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {fmtOpt(row.pb, 'x', 2)}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums ${pctTone(row.marginOfSafetyPct)}`}>
                            {fmtSignedPct(row.marginOfSafetyPct)}
                          </td>
                        </>
                      )}

                      {showPnl && (
                        <>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.revenueCr)}</div>
                            <div className={`text-[10px] ${pctTone(row.revenueYoyPct)}`}>{fmtSignedPct(row.revenueYoyPct)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.operatingProfitCr)}</div>
                            <div className={`text-[10px] ${pctTone(row.operatingProfitYoyPct)}`}>{fmtSignedPct(row.operatingProfitYoyPct)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.ebitCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.derivedRatios.ebitdaCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.depreciationCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.interestExpenseCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.derivedRatios.interestCoverage, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.derivedRatios.priceToEbitda, 'x', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtCr(row.netProfitCr)}</div>
                            <div className={`text-[10px] ${pctTone(row.netProfitYoyPct)}`}>{fmtSignedPct(row.netProfitYoyPct)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.operatingMarginPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtOpt(row.netMarginPct, '%', 1)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtOpt(row.eps, '', 2)}</div>
                            <div className={`text-[10px] ${pctTone(row.epsYoyPct)}`}>{fmtSignedPct(row.epsYoyPct)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtOpt(row.roePct, '%', 1)}</td>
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
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtOpt(row.bvps, '', 1)}</div>
                            <div className={`text-[10px] ${pctTone(row.bvpsYoyPct)}`}>{fmtSignedPct(row.bvpsYoyPct)}</div>
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.netWorthCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtCr(row.totalAssetsCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.totalLiabilitiesCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.reservesCr)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{fmtOpt(row.derivedRatios.reserveToCapitalRatio, 'x', 2)}</td>
                          <td className="py-2 px-2 whitespace-nowrap text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{fmtCr(row.retainedEarningsCr)}</td>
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
        )}
      </section>

      {/* Selected Company Full 6-Signal Digest */}
      {selected && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">{selected.symbol}</span>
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
                        {sig.reasons.slice(0, 3).map((reason) => (
                          <li key={reason}>• {reason}</li>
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
                  {selected.strengths.map((s) => (<li key={s}>• {s}</li>))}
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
                  {selected.watchouts.map((w) => (<li key={w}>• {w}</li>))}
                </ul>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">No major red flags triggered.</p>
              )}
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
          {data.caveats.map((c) => (<p key={c}>• {c}</p>))}
        </div>
      ) : null}
    </div>
  );
};
