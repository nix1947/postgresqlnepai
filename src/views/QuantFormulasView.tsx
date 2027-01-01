import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crosshair,
  Gauge,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  QuantDeskId,
  QuantFormulaReportResponse,
  QuantPortfolioResult,
  QuantScreenerResponse,
  QuantScreenerRow,
  QuantStatArbResult,
} from '../types/quantFormulas';

interface QuantFormulasViewProps {
  onInspectSymbol?: (symbol: string) => void;
  defaultSymbol?: string;
}

const DESK_TABS: Array<{
  id: QuantDeskId;
  code: string;
  label: string;
  nepseUseful: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', code: '00', label: 'Screener', nepseUseful: true, icon: BarChart3 },
  { id: 'sizing', code: '01', label: 'Sizing (Kati Kinne)', nepseUseful: true, icon: Scale },
  { id: 'risk', code: '03', label: 'Risk (Kati Jukhim)', nepseUseful: true, icon: ShieldAlert },
  { id: 'volatility', code: '04', label: 'Volatility (Halchal)', nepseUseful: true, icon: Activity },
  { id: 'portfolio', code: '08', label: 'Portfolio (Split)', nepseUseful: true, icon: Layers },
  { id: 'options', code: '02', label: 'Options', nepseUseful: false, icon: Calculator },
  { id: 'market_making', code: '05', label: 'Market Making', nepseUseful: false, icon: Gauge },
  { id: 'execution', code: '06', label: 'Execution · AC', nepseUseful: false, icon: Crosshair },
  { id: 'stat_arb', code: '07', label: 'Stat Arb · Pairs', nepseUseful: false, icon: TrendingUp },
];

const QUANT_GUIDE_STORAGE_KEY = 'nepse_quant_guide_open_v1';

const BEGINNER_TERMS: Array<{ term: string; nepali: string; use: string }> = [
  {
    term: 'Algo (Algorithm)',
    nepali: 'Computer ko fixed niyam — jastai "price support bata volume badhera break bhayo bhane signal deu". Magic haina, emotion hataune rule ho.',
    use: 'NEPSE ma Trade Desk ko Stage-2 Breakout, Support Volume Breakout, Smart Broker Trap, ra Fake-Spike Guard nai real algos hun.',
  },
  {
    term: 'Sharpe Ratio',
    nepali: 'Risk liyera kati return aayo? 0 bhanda kam = ghati/waste. 0.5–1.0 = thik-thak. 1.0+ = ramro.',
    use: '00 Screener ma high Sharpe bhayeko stock channus.',
  },
  {
    term: 'Max Drawdown',
    nepali: 'Highest price bata kati % samma jhareko thiyo (sabse thulo dukha). Jastai -40% bhane Rs 1,00,000 ghatera Rs 60,000 bhako.',
    use: 'Kam drawdown (-15% to -25%) bhayeko stock hold garna sajilo huncha.',
  },
  {
    term: 'Kelly / Half-Kelly',
    nepali: 'Eutai stock ma max kati % paisa halne formula. Full Kelly risky huncha, tei bhayera Half-Kelly (aadha) matra hernu.',
    use: '01 Sizing ma safe Rs ra kitta calculate garna.',
  },
  {
    term: 'Volatility / GARCH',
    nepali: 'Stock kati chito tala-mathi ufrincha. Low vol = shanta (slow & steady). High vol = wild (dherai profit pani, dherai loss pani).',
    use: 'Wild stock ma kitta sano rakhne ra stop-loss tight rakhne.',
  },
  {
    term: 'PSR / DSR',
    nepali: 'Yo stock ko past profit real skill ho ki pure luck (sanjog)? 80%+ bhaye bharosa garna sakincha.',
    use: 'Overfit / fake backtest bata bachna.',
  },
  {
    term: 'Hurst & TSMOM',
    nepali: 'Hurst > 0.55 = trend chalcha (mathi gaye mathi jancha). Hurst < 0.45 = sideways/range (mathi bechne, tala kinne). TSMOM = trend up ki down.',
    use: 'Breakout stock ma Hurst > 0.55 + LONG ramro sign ho.',
  },
  {
    term: 'Options / Market Making / Pairs',
    nepali: 'Global market (US/India futures & short-selling) ko math ho. NEPSE retail ma sidhai Equity Options ra Short-Selling chaina.',
    use: 'Paisa lagauna haina, sikna (study) ko lagi matra.',
  },
];

// Client-side Black-Scholes helper so Options desk sliders respond at 60fps
function normCdfClient(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
      Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}

function normPdfClient(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp(-0.5 * x * x);
}

function bsClientCalc(S: number, K: number, days: number, rPct: number, sigmaPct: number, qPct: number) {
  const T = Math.max(1 / 365, days / 365);
  const r = rPct / 100;
  const sig = Math.max(0.01, sigmaPct / 100);
  const q = qPct / 100;
  const sq = sig * Math.sqrt(T);
  const d1 = (Math.log(Math.max(1, S) / Math.max(1, K)) + (r - q + 0.5 * sig * sig) * T) / sq;
  const d2 = d1 - sq;
  const dQ = Math.exp(-q * T);
  const dR = Math.exp(-r * T);
  const call = S * dQ * normCdfClient(d1) - K * dR * normCdfClient(d2);
  const put = K * dR * normCdfClient(-d2) - S * dQ * normCdfClient(-d1);
  const gamma = (dQ * normPdfClient(d1)) / (Math.max(1, S) * sq);
  const vega = (S * dQ * normPdfClient(d1) * Math.sqrt(T)) / 100;
  const callTheta = (-(S * dQ * normPdfClient(d1) * sig) / (2 * Math.sqrt(T)) + q * S * dQ * normCdfClient(d1) - r * K * dR * normCdfClient(d2)) / 365;
  const putTheta = (-(S * dQ * normPdfClient(d1) * sig) / (2 * Math.sqrt(T)) - q * S * dQ * normCdfClient(-d1) + r * K * dR * normCdfClient(-d2)) / 365;
  return {
    call,
    put,
    callDelta: dQ * normCdfClient(d1),
    putDelta: dQ * (normCdfClient(d1) - 1),
    gamma,
    vega,
    callTheta,
    putTheta,
    parityGap: call - put - (S * dQ - K * dR),
  };
}

function fmtNpr(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1e7) return `Rs ${(v / 1e7).toFixed(2)} Cr`;
  if (Math.abs(v) >= 1e5) return `Rs ${(v / 1e5).toFixed(2)} L`;
  return `Rs ${Math.round(v).toLocaleString()}`;
}

function SimpleLineChart({
  data,
  height = 170,
  stroke = '#f59e0b',
  fill = 'rgba(245, 158, 11, 0.12)',
  refLine,
  refLines,
  ySuffix = '',
  secondary,
  secondaryStroke = '#38bdf8',
  zeroBase = false,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
  stroke?: string;
  fill?: string;
  refLine?: number;
  refLines?: Array<{ value: number; color: string; label?: string }>;
  ySuffix?: string;
  secondary?: Array<number>;
  secondaryStroke?: string;
  zeroBase?: boolean;
}) {
  if (!data || data.length < 2) {
    return (
      <div className="flex items-center justify-center h-36 text-xs text-slate-400 dark:text-zinc-500">
        Insufficient history points
      </div>
    );
  }
  const w = 640;
  const h = height;
  const padL = 44;
  const padR = 14;
  const padT = 12;
  const padB = 22;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const allVals = [
    ...data.map((d) => d.value),
    ...(secondary ?? []),
    ...(refLine !== undefined ? [refLine] : []),
    ...(refLines ? refLines.map((rl) => rl.value) : []),
    ...(zeroBase ? [0] : []),
  ].filter(Number.isFinite);
  let minV = Math.min(...allVals);
  let maxV = Math.max(...allVals);
  if (maxV - minV < 1e-6) {
    minV -= 1;
    maxV += 1;
  }
  const padV = (maxV - minV) * 0.08;
  minV -= padV;
  maxV += padV;

  const xAt = (i: number) => padL + (i / Math.max(1, data.length - 1)) * innerW;
  const yAt = (v: number) => padT + ((maxV - v) / (maxV - minV)) * innerH;

  const linePath = data.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(d.value).toFixed(1)}`).join(' ');
  const baseVal = zeroBase ? yAt(0) : h - padB;
  const areaPath = `${linePath} L ${xAt(data.length - 1).toFixed(1)} ${baseVal.toFixed(1)} L ${xAt(0).toFixed(1)} ${baseVal.toFixed(1)} Z`;
  const secPath =
    secondary && secondary.length === data.length
      ? secondary.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`).join(' ')
      : null;

  const yTicks = [minV, (minV + maxV) / 2, maxV];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto overflow-visible">
      {yTicks.map((t, i) => (
        <g key={i}>
          <line x1={padL} y1={yAt(t)} x2={w - padR} y2={yAt(t)} stroke="currentColor" strokeOpacity={0.1} strokeDasharray="2 3" />
          <text x={padL - 6} y={yAt(t) + 3.5} textAnchor="end" fontSize={9} className="fill-slate-500 dark:fill-zinc-400 font-mono">
            {t.toFixed(Math.abs(t) >= 100 ? 0 : 1)}
            {ySuffix}
          </text>
        </g>
      ))}
      {refLine !== undefined && (
        <line x1={padL} y1={yAt(refLine)} x2={w - padR} y2={yAt(refLine)} stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={1} />
      )}
      {refLines?.map((rl, idx) => (
        <g key={idx}>
          <line x1={padL} y1={yAt(rl.value)} x2={w - padR} y2={yAt(rl.value)} stroke={rl.color} strokeDasharray="4 3" strokeWidth={1} />
          {rl.label && (
            <text x={w - padR - 2} y={yAt(rl.value) - 3} textAnchor="end" fontSize={8.5} fill={rl.color} className="font-mono font-semibold">
              {rl.label}
            </text>
          )}
        </g>
      ))}
      <path d={areaPath} fill={fill} />
      <path d={linePath} fill="none" stroke={stroke} strokeWidth={1.8} strokeLinejoin="round" />
      {secPath && <path d={secPath} fill="none" stroke={secondaryStroke} strokeWidth={1.5} strokeDasharray="4 3" />}
      <text x={padL} y={h - 5} fontSize={8.5} className="fill-slate-400 dark:fill-zinc-500 font-mono">
        {data[0].label}
      </text>
      <text x={w - padR} y={h - 5} textAnchor="end" fontSize={8.5} className="fill-slate-400 dark:fill-zinc-500 font-mono">
        {data[data.length - 1].label}
      </text>
    </svg>
  );
}

function MetricCard({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'good' | 'bad' | 'warn' | 'accent';
}) {
  const valueCls =
    tone === 'good'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'bad'
        ? 'text-rose-700 dark:text-rose-400'
        : tone === 'warn'
          ? 'text-amber-700 dark:text-amber-400'
          : tone === 'accent'
            ? 'text-blue-700 dark:text-sky-400'
            : 'text-slate-900 dark:text-zinc-100';
  return (
    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/80 px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 truncate">
        {label}
      </div>
      <div className={`mt-1 text-base font-bold font-mono tabular-nums leading-tight ${valueCls}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-slate-500 dark:text-zinc-500 truncate">{sub}</div>}
    </div>
  );
}

export const QuantFormulasView: React.FC<QuantFormulasViewProps> = ({
  onInspectSymbol,
  defaultSymbol = 'NABIL',
}) => {
  const [desk, setDesk] = useState<QuantDeskId>('overview');
  const [symbolInput, setSymbolInput] = useState(defaultSymbol);
  const [activeSymbol, setActiveSymbol] = useState(defaultSymbol);
  const [rfPct, setRfPct] = useState(6.5);
  const [targetVolPct, setTargetVolPct] = useState(20);
  const [capitalNpr, setCapitalNpr] = useState(1_000_000);
  const [orderQty, setOrderQty] = useState(2500);
  const [days, setDays] = useState(260);
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [screenerSort, setScreenerSort] = useState<keyof QuantScreenerRow>('sharpe');
  const [screenerDir, setScreenerDir] = useState<'asc' | 'desc'>('desc');
  const [searchFilter, setSearchFilter] = useState('');

  const [screener, setScreener] = useState<QuantScreenerResponse | null>(null);
  const [report, setReport] = useState<QuantFormulaReportResponse | null>(null);
  const [loadingScreener, setLoadingScreener] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideStudyTabs, setHideStudyTabs] = useState(false);
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(QUANT_GUIDE_STORAGE_KEY);
      if (saved === '0') return false;
      return true;
    } catch {
      return true;
    }
  });
  const toggleGuide = () => {
    setGuideOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(QUANT_GUIDE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Interactive desk overrides
  const [optStrike, setOptStrike] = useState<number>(0);
  const [optDays, setOptDays] = useState<number>(30);
  const [optSigma, setOptSigma] = useState<number>(30);
  const [optDiv, setOptDiv] = useState<number>(0);
  const [mmInventory, setMmInventory] = useState<number>(0);
  const [mmGamma, setMmGamma] = useState<number>(0.1);
  const [mmIntensity, setMmIntensity] = useState<number>(1.5);
  const [riskTrials, setRiskTrials] = useState<number>(10);

  // Custom Stat Arb Pair state
  const [pairSymX, setPairSymX] = useState<string>('');
  const [pairOverride, setPairOverride] = useState<QuantStatArbResult | null>(null);
  const [loadingPair, setLoadingPair] = useState(false);

  // Custom Portfolio Basket state
  const [basketText, setBasketText] = useState<string>('');
  const [viewSym, setViewSym] = useState<string>('');
  const [viewRetPct, setViewRetPct] = useState<number>(18);
  const [portfolioOverride, setPortfolioOverride] = useState<QuantPortfolioResult | null>(null);
  const [loadingPortfolio, setLoadingPortfolio] = useState(false);

  const loadScreener = useCallback(async () => {
    setLoadingScreener(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        limit: '100',
        sector: sectorFilter,
        rf: String(rfPct),
        targetVol: String(targetVolPct),
      });
      const r = await fetch(`/api/quant-formulas/overview?${qs}`);
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || `HTTP ${r.status}`);
      setScreener(json as QuantScreenerResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Quant Screener');
    } finally {
      setLoadingScreener(false);
    }
  }, [sectorFilter, rfPct, targetVolPct]);

  const loadReport = useCallback(
    async (symRaw: string) => {
      const sym = symRaw.trim().toUpperCase();
      if (!sym) return;
      setLoadingReport(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          rf: String(rfPct),
          targetVol: String(targetVolPct),
          capital: String(capitalNpr),
          orderQty: String(orderQty),
          days: String(days),
          nTrials: String(riskTrials),
          gamma: String(mmGamma),
          inventoryQ: String(mmInventory),
        });
        const r = await fetch(`/api/quant-formulas/analyze/${encodeURIComponent(sym)}?${qs}`);
        const json = await r.json();
        if (!r.ok) throw new Error(json?.error || `HTTP ${r.status}`);
        const data = json as QuantFormulaReportResponse;
        setReport(data);
        setActiveSymbol(data.symbol);
        setSymbolInput(data.symbol);
        setOptStrike(Math.round(data.ltp));
        setOptSigma(Math.max(10, Math.round(data.risk.annVolPct)));
        setPairSymX(data.statArb.symbolX);
        setPairOverride(null);
        setBasketText(data.portfolio.symbols.join(', '));
        setViewSym(data.portfolio.viewSymbol ?? data.symbol);
        setPortfolioOverride(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to analyze ${sym}`);
      } finally {
        setLoadingReport(false);
      }
    },
    [rfPct, targetVolPct, capitalNpr, orderQty, days, riskTrials, mmGamma, mmInventory]
  );

  useEffect(() => {
    void loadScreener();
  }, [loadScreener]);

  useEffect(() => {
    void loadReport(activeSymbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSymbol, days]);

  const runCustomPair = async (overrideX?: string) => {
    const x = (overrideX ?? pairSymX).trim().toUpperCase();
    if (!x || !activeSymbol || x === activeSymbol) return;
    setLoadingPair(true);
    try {
      const r = await fetch('/api/quant-formulas/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbolY: activeSymbol, symbolX: x, days, zWindow: 30 }),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || `HTTP ${r.status}`);
      setPairOverride(json as QuantStatArbResult);
      setPairSymX(x);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute pair');
    } finally {
      setLoadingPair(false);
    }
  };

  const runCustomPortfolio = async () => {
    const syms = basketText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (syms.length < 2) {
      setError('Enter at least 2 NEPSE symbols separated by commas.');
      return;
    }
    setLoadingPortfolio(true);
    setError(null);
    try {
      const r = await fetch('/api/quant-formulas/portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: syms,
          rfPct,
          delta: 2.5,
          tau: 0.05,
          viewSymbol: viewSym || syms[0],
          viewReturnPct: viewRetPct,
        }),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json?.error || `HTTP ${r.status}`);
      setPortfolioOverride(json as QuantPortfolioResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to optimize portfolio');
    } finally {
      setLoadingPortfolio(false);
    }
  };

  const sectors = useMemo(() => {
    const s = new Set<string>();
    for (const row of screener?.rows ?? []) s.add(row.sector);
    return ['ALL', ...[...s].sort()];
  }, [screener]);

  const sortedScreenerRows = useMemo(() => {
    const q = searchFilter.trim().toUpperCase();
    const list = (screener?.rows ?? []).filter(
      (r) => !q || r.symbol.includes(q) || r.name.toUpperCase().includes(q) || r.sector.toUpperCase().includes(q)
    );
    const mult = screenerDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const av = a[screenerSort];
      const bv = b[screenerSort];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
      if (av === null) return 1;
      if (bv === null) return -1;
      return String(av).localeCompare(String(bv)) * mult;
    });
    return list;
  }, [screener, searchFilter, screenerSort, screenerDir]);

  const liveOpt = useMemo(() => {
    const spot = report?.ltp ?? 100;
    const strike = optStrike > 0 ? optStrike : spot;
    return bsClientCalc(spot, strike, optDays, rfPct, optSigma, optDiv);
  }, [report?.ltp, optStrike, optDays, rfPct, optSigma, optDiv]);

  const liveMm = useMemo(() => {
    if (!report) return null;
    const mid = report.marketMaking.midPrice;
    const sig = report.marketMaking.dailySigmaNpr;
    const T = 1;
    const resPx = mid - mmInventory * mmGamma * sig * sig * T;
    const spread =
      mmGamma * sig * sig * T + (2 / Math.max(0.05, mmGamma)) * Math.log(1 + mmGamma / Math.max(0.05, mmIntensity));
    return {
      resPx,
      spread,
      bid: Math.max(0.05, resPx - spread / 2),
      ask: resPx + spread / 2,
      spreadBps: (spread / Math.max(1, mid)) * 10000,
    };
  }, [report, mmInventory, mmGamma, mmIntensity]);

  const pairData = pairOverride ?? report?.statArb ?? null;
  const portData = portfolioOverride ?? report?.portfolio ?? null;

  const plainSummary = useMemo(() => {
    if (!report) return null;
    const sr = report.risk.sharpe;
    const dd = Math.abs(report.risk.maxDrawdownPct);
    const psr = report.risk.psrPct;
    const vol = report.risk.annVolPct;
    const trend = report.statArb.tsmomLabel;
    const regime = report.statArb.regimeY;
    const safeRs = Math.max(0, report.sizing.suggestedCapitalNpr);
    const safeQty = Math.max(0, report.sizing.suggestedShares);

    let verdict: 'FAVORABLE' | 'WAIT' | 'AVOID' = 'WAIT';
    let title = 'WAIT — Confirm garera matra hernus';
    let reason = 'Return ra risk bich-ko (average) cha. Trade Desk / SMC chart ma breakout ra broker confirm hernus.';

    if (sr >= 0.8 && psr >= 70 && trend === 'LONG' && dd <= 35) {
      verdict = 'FAVORABLE';
      title = 'RAMRO QUALITY — Breakout / Support ma kinna milne';
      reason = `Risk-adjusted return ramro (Sharpe ${sr.toFixed(2)}), trend ${trend}, ra skill probability ${psr.toFixed(0)}% cha.`;
    } else if (sr < 0 || trend === 'SHORT' || dd > 50 || psr < 35) {
      verdict = 'AVOID';
      title = 'AVOID / DHERAI RISK — Aile hatar na garnus';
      reason = `Weak trend (${trend}), negative/low Sharpe (${sr.toFixed(2)}), ya thulo drawdown (-${dd.toFixed(0)}%) cha.`;
    }

    const volTag =
      vol >= 45 ? 'HIGH (Dherai ufrincha — sano kitta)' : vol >= 28 ? 'MEDIUM (Normal chal)' : 'LOW (Shanta stock)';

    return { verdict, title, reason, safeRs, safeQty, dd, vol, volTag, sr, psr, trend, regime };
  }, [report]);

  const visibleTabs = useMemo(
    () => (hideStudyTabs ? DESK_TABS.filter((t) => t.nepseUseful) : DESK_TABS),
    [hideStudyTabs]
  );

  const toggleSort = (col: keyof QuantScreenerRow) => {
    if (screenerSort === col) setScreenerDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setScreenerSort(col);
      setScreenerDir('desc');
    }
  };

  return (
    <div className="space-y-3 text-slate-900 dark:text-zinc-100">
      {/* Terminal Header */}
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center rounded-md bg-amber-500 text-black font-mono font-black text-xs px-2 py-1 tracking-tight">
              QF &lt;GO&gt;
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Quant & Risk Helper — Simple Nepali Summary + Math Lab
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                Direct buy/sell signal ko lagi Trade Desk / SMC Chart hernus · Yeta kati kitta / kati risk safe cha ra term ko artha bujhnus
              </p>
            </div>
          </div>

          {/* Symbol Search & Global Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (symbolInput.trim()) {
                  void loadReport(symbolInput.trim().toUpperCase());
                  if (desk === 'overview') setDesk('risk');
                }
              }}
              className="flex items-center gap-1"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-zinc-500" />
                <input
                  value={symbolInput}
                  onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                  placeholder="SYMBOL..."
                  className="w-28 sm:w-32 pl-7 pr-2 py-1 text-xs font-mono font-semibold uppercase rounded-md border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1 rounded-md bg-slate-900 dark:bg-amber-500 text-white dark:text-black text-xs font-bold hover:opacity-90 cursor-pointer"
              >
                LOAD
              </button>
            </form>

            <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 dark:text-zinc-400">
              RF%
              <input
                type="number"
                step="0.5"
                value={rfPct}
                onChange={(e) => setRfPct(Number(e.target.value) || 0)}
                className="w-14 px-1.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 font-mono text-[11px]"
              />
            </label>
            <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 dark:text-zinc-400">
              DAYS
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="px-1.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 font-mono text-[11px]"
              >
                <option value={120}>120d</option>
                <option value={260}>260d (1Y)</option>
                <option value={500}>500d (2Y)</option>
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                void loadScreener();
                void loadReport(activeSymbol);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingScreener || loadingReport ? 'animate-spin' : ''}`} />
              Run
            </button>
          </div>
        </div>

        {/* Active Ticker Context Strip */}
        {report && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 dark:border-zinc-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono">
            <span className="font-bold text-slate-900 dark:text-amber-400">{report.symbol}</span>
            <span className="text-slate-600 dark:text-zinc-400 font-sans truncate max-w-[200px]">{report.name}</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-[10px]">
              {report.sector}
            </span>
            <span>LTP <strong>Rs {report.ltp.toFixed(2)}</strong></span>
            <span>Bars <strong>{report.bars}</strong></span>
            <span>ADV <strong>{fmtNpr(report.advTurnover)}</strong></span>
            <span className={report.risk.sharpe >= 0.5 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-zinc-300'}>
              SR <strong>{report.risk.sharpe.toFixed(2)}</strong>
            </span>
            <span>Hurst <strong>{report.statArb.hurstY.toFixed(2)}</strong> ({report.statArb.regimeY})</span>
            {report.asOfDate && <span className="text-slate-400 dark:text-zinc-500 ml-auto">As of {report.asOfDate}</span>}
            {onInspectSymbol && (
              <button
                type="button"
                onClick={() => onInspectSymbol(report.symbol)}
                className="text-blue-700 dark:text-sky-400 hover:underline font-sans font-semibold cursor-pointer inline-flex items-center gap-0.5"
              >
                Chart Terminal <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {/* Desk Tabs */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {visibleTabs.map((t) => {
              const Icon = t.icon;
              const active = desk === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDesk(t.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-black dark:border-amber-500'
                      : t.nepseUseful
                        ? 'bg-emerald-50/70 text-emerald-900 border-emerald-200 hover:bg-emerald-100/70 dark:bg-emerald-950/25 dark:text-emerald-200 dark:border-emerald-900/60 dark:hover:bg-emerald-950/40'
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span className="font-mono text-[9.5px] opacity-75">{t.code}</span>
                  <Icon className="w-3 h-3" />
                  <span>{t.label}</span>
                  <span
                    className={`text-[8.5px] px-1 py-0.5 rounded font-mono uppercase ${
                      active
                        ? 'bg-black/20 text-current'
                        : t.nepseUseful
                          ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200/80 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {t.nepseUseful ? 'NEPSE' : 'STUDY'}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setHideStudyTabs((v) => !v)}
              className="px-2 py-1 rounded-md border border-slate-300 dark:border-zinc-700 text-[10px] font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {hideStudyTabs ? 'Show Study Tabs' : 'NEPSE Only'}
            </button>
            <button
              type="button"
              onClick={toggleGuide}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-400/70 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{guideOpen ? 'Hide Guide' : 'Simple Guide'}</span>
              {guideOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>
        </div>
      </div>

      {/* Simple Nepali-English Action Card (Translates Quant math into K garnu / Kati kitta / Kati risk) */}
      {plainSummary && report && (
        <div
          className={`rounded-xl border p-3.5 shadow-sm ${
            plainSummary.verdict === 'FAVORABLE'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25'
              : plainSummary.verdict === 'AVOID'
                ? 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/25'
                : 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-black uppercase ${
                    plainSummary.verdict === 'FAVORABLE'
                      ? 'bg-emerald-600 text-white'
                      : plainSummary.verdict === 'AVOID'
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-500 text-black'
                  }`}
                >
                  {plainSummary.verdict}
                </span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {report.symbol}: {plainSummary.title}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-700 dark:text-zinc-300">{plainSummary.reason}</p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono shrink-0 w-full sm:w-auto">
              <div className="rounded-lg bg-white/80 dark:bg-zinc-950/70 border border-slate-200 dark:border-zinc-800 px-2.5 py-1.5">
                <div className="text-[9px] font-sans font-semibold text-slate-500">Safe Amount</div>
                <div className="font-bold">{fmtNpr(plainSummary.safeRs)}</div>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-zinc-950/70 border border-slate-200 dark:border-zinc-800 px-2.5 py-1.5">
                <div className="text-[9px] font-sans font-semibold text-slate-500">Safe Kitta</div>
                <div className="font-bold">{plainSummary.safeQty.toLocaleString()} sh</div>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-zinc-950/70 border border-slate-200 dark:border-zinc-800 px-2.5 py-1.5">
                <div className="text-[9px] font-sans font-semibold text-slate-500">Past Max Drop</div>
                <div className="font-bold text-rose-600 dark:text-rose-400">-{plainSummary.dd.toFixed(1)}%</div>
              </div>
              <div className="rounded-lg bg-white/80 dark:bg-zinc-950/70 border border-slate-200 dark:border-zinc-800 px-2.5 py-1.5">
                <div className="text-[9px] font-sans font-semibold text-slate-500">Halchal (Vol)</div>
                <div className="font-bold">{plainSummary.vol.toFixed(0)}%</div>
              </div>
            </div>
          </div>
          <div className="mt-2 text-[10px] text-slate-600 dark:text-zinc-400">
            *Yo quality + risk check matra ho (Rs {capitalNpr.toLocaleString()} capital ma based). Final <b>ENTRY / SL / T1 / T2</b> ra broker confirm ko lagi <b>Trade Desk</b> ra <b>SMC Chart</b> herera matra trade garnus.
          </div>
        </div>
      )}

      {/* Collapsible Beginner Guide: Quant ra Algo bhaneko k ho? */}
      {guideOpen && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <BookOpen className="w-4 h-4 text-amber-500" />
              Beginner Guide: Algo & Quant ko sabai kura sajilo Nepali ma
            </h2>
            <button
              type="button"
              onClick={toggleGuide}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {BEGINNER_TERMS.map((item) => (
              <div
                key={item.term}
                className="rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/50 p-2.5"
              >
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">{item.term}</div>
                <p className="mt-1 text-[11px] leading-snug text-slate-700 dark:text-zinc-300">{item.nepali}</p>
                <p className="mt-1 text-[10px] leading-snug text-emerald-700 dark:text-emerald-400 font-medium">
                  Kaam: {item.use}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {screener && screener.rows.length > 0 && screener.rows[0].bars < 30 && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
          Local DB currently has <strong>{screener.rows[0].bars}</strong> daily session(s) loaded. Snapshot metrics (LTP, Options BSM/CRR, Range Vol, Market Impact) are live; sync more historical EOD dates in <strong>Scheduler / Settings</strong> to populate multi-day GARCH(1,1), Kalman Pairs, PSR/DSR &amp; Portfolio optimization curves.
        </div>
      )}

      {/* 00 · Screener Overview */}
      {desk === 'overview' && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 overflow-hidden shadow-sm">
          <div className="p-3 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filter ticker / sector…"
                className="w-44 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100"
              />
              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100"
              >
                {sectors.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
              {loadingScreener ? (
                <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Scanning NEPSE…</span>
              ) : (
                `${sortedScreenerRows.length} liquid equities · click any row to open all 8 desks`
              )}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[62vh]">
            <table className="w-full text-[11px] font-mono border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                <tr>
                  {[
                    { k: 'symbol', l: 'Symbol', left: true },
                    { k: 'sector', l: 'Sector', left: true },
                    { k: 'ltp', l: 'LTP' },
                    { k: 'annReturnPct', l: 'AnnRet%' },
                    { k: 'sharpe', l: 'Sharpe' },
                    { k: 'sortino', l: 'Sortino' },
                    { k: 'psrPct', l: 'PSR%' },
                    { k: 'maxDrawdownPct', l: 'MDD%' },
                    { k: 'var95Pct', l: 'VaR95%' },
                    { k: 'parkinsonVolPct', l: 'ParkVol%' },
                    { k: 'garmanKlassVolPct', l: 'GKVol%' },
                    { k: 'kellyHalfPct', l: '½Kelly%' },
                    { k: 'hurst', l: 'Hurst' },
                    { k: 'tsmomSignal', l: 'TSMOM' },
                    { k: 'rollSpreadBps', l: 'RollBps' },
                    { k: 'sqrtImpactBps100k', l: 'Imp1L(bps)' },
                  ].map((c) => (
                    <th
                      key={c.k}
                      onClick={() => toggleSort(c.k as keyof QuantScreenerRow)}
                      className={`px-2 py-2 font-semibold whitespace-nowrap cursor-pointer hover:bg-slate-200 dark:hover:bg-zinc-800 ${
                        c.left ? 'text-left' : 'text-right'
                      }`}
                    >
                      {c.l} {screenerSort === c.k ? (screenerDir === 'desc' ? '↓' : '↑') : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {sortedScreenerRows.map((row) => (
                  <tr
                    key={row.symbol}
                    onClick={() => {
                      void loadReport(row.symbol);
                      setDesk('risk');
                    }}
                    className={`cursor-pointer hover:bg-amber-50/70 dark:hover:bg-zinc-900/90 transition-colors ${
                      row.symbol === activeSymbol ? 'bg-amber-50/50 dark:bg-amber-500/10' : ''
                    }`}
                  >
                    <td className="px-2 py-1.5 font-bold text-slate-900 dark:text-amber-400">{row.symbol}</td>
                    <td className="px-2 py-1.5 font-sans text-[10.5px] text-slate-600 dark:text-zinc-400 whitespace-nowrap">{row.sector}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.ltp.toFixed(1)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${row.annReturnPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                      {row.annReturnPct >= 0 ? '+' : ''}{row.annReturnPct.toFixed(1)}
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-bold ${row.sharpe >= 0.8 ? 'text-emerald-700 dark:text-emerald-400' : row.sharpe < 0 ? 'text-rose-700 dark:text-rose-400' : ''}`}>
                      {row.sharpe.toFixed(2)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.sortino.toFixed(2)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${row.psrPct >= 75 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}`}>
                      {row.psrPct.toFixed(0)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-rose-700 dark:text-rose-400">{row.maxDrawdownPct.toFixed(1)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.var95Pct.toFixed(2)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.parkinsonVolPct.toFixed(1)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.garmanKlassVolPct.toFixed(1)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${row.kellyHalfPct > 0 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400 dark:text-zinc-500'}`}>
                      {row.kellyHalfPct.toFixed(1)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      <span
                        className={`px-1 py-0.5 rounded text-[9.5px] font-semibold ${
                          row.regime === 'MEAN-REV'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                            : row.regime === 'TRENDING'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {row.hurst.toFixed(2)}
                      </span>
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${row.tsmomSignal > 0.15 ? 'text-emerald-700 dark:text-emerald-400' : row.tsmomSignal < -0.15 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-400'}`}>
                      {row.tsmomSignal >= 0 ? '+' : ''}{row.tsmomSignal.toFixed(2)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-slate-600 dark:text-zinc-400">
                      {row.rollSpreadBps !== null ? row.rollSpreadBps.toFixed(0) : '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-slate-600 dark:text-zinc-400">{row.sqrtImpactBps100k.toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {desk !== 'overview' && loadingReport && !report && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black p-12 text-center text-sm text-slate-500 dark:text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin inline mr-2" /> Computing 8 quant desks for {activeSymbol}…
        </div>
      )}

      {/* 01 · SIZING DESK */}
      {desk === 'sizing' && report && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="Win Rate (p)" value={`${report.sizing.winRate.toFixed(1)}%`} sub={`Avg Win +${report.sizing.avgWinPct.toFixed(2)}%`} />
            <MetricCard label="Payoff Ratio (b)" value={report.sizing.payoffRatio.toFixed(2)} sub={`Avg Loss -${report.sizing.avgLossPct.toFixed(2)}%`} />
            <MetricCard label="Full Kelly (Binary)" value={`${(report.sizing.kellyBinaryFull * 100).toFixed(1)}%`} tone={report.sizing.kellyBinaryFull > 0 ? 'good' : 'bad'} />
            <MetricCard label="Half Kelly (Safe)" value={`${(report.sizing.kellyBinaryHalf * 100).toFixed(1)}%`} tone={report.sizing.kellyBinaryHalf > 0 ? 'accent' : 'warn'} />
            <MetricCard label="Vol-Target Scalar" value={`${report.sizing.volTargetScalar.toFixed(2)}x`} sub={`Target ${targetVolPct}% / σ ${report.sizing.annSigmaPct.toFixed(1)}%`} />
            <MetricCard label="Suggested Position" value={`${report.sizing.suggestedShares} kitta`} sub={fmtNpr(report.sizing.suggestedCapitalNpr)} tone="accent" />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-amber-400">
                  Kelly Expected Log-Growth Curve (g(f) − r = f(μ−r) − ½ f²σ²)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Peak sits at continuous Kelly f* = {report.sizing.kellyContinuousFull.toFixed(2)}; excess growth drops to zero at 2× Kelly.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-1">
                  Capital NPR
                  <input
                    type="number"
                    step="50000"
                    value={capitalNpr}
                    onChange={(e) => setCapitalNpr(Math.max(10000, Number(e.target.value) || 100000))}
                    className="w-28 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono text-xs"
                  />
                </label>
                <label className="flex items-center gap-1">
                  Target Vol%
                  <input
                    type="number"
                    value={targetVolPct}
                    onChange={(e) => setTargetVolPct(Math.max(5, Number(e.target.value) || 20))}
                    className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void loadReport(activeSymbol)}
                  className="px-2.5 py-1 rounded bg-slate-900 dark:bg-amber-500 text-white dark:text-black font-semibold text-xs cursor-pointer"
                >
                  Apply
                </button>
              </div>
            </div>
            <SimpleLineChart
              data={report.sizing.growthCurve.map((pt) => ({ label: `${pt.f.toFixed(2)}x`, value: pt.excessGrowthPct }))}
              ySuffix="%"
              zeroBase
              refLines={[{ value: 0, color: '#94a3b8', label: '0% Excess' }]}
            />
          </div>
        </div>
      )}

      {/* 02 · OPTIONS DESK */}
      {desk === 'options' && report && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-mono font-bold text-slate-700 dark:text-amber-400">SPOT {report.symbol}: Rs {report.ltp.toFixed(2)}</span>
            <label className="flex items-center gap-1">
              Strike K
              <input type="number" value={optStrike} onChange={(e) => setOptStrike(Number(e.target.value) || report.ltp)} className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
            <label className="flex items-center gap-1">
              Days T
              <input type="number" value={optDays} onChange={(e) => setOptDays(Math.max(1, Number(e.target.value) || 30))} className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
            <label className="flex items-center gap-1">
              Vol σ%
              <input type="number" value={optSigma} onChange={(e) => setOptSigma(Math.max(1, Number(e.target.value) || 25))} className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
            <label className="flex items-center gap-1">
              Div q%
              <input type="number" step="0.5" value={optDiv} onChange={(e) => setOptDiv(Math.max(0, Number(e.target.value) || 0))} className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="BSM Call" value={`Rs ${liveOpt.call.toFixed(2)}`} sub={`Δ ${liveOpt.callDelta.toFixed(3)} · Θ ${liveOpt.callTheta.toFixed(2)}/d`} tone="good" />
            <MetricCard label="BSM Put" value={`Rs ${liveOpt.put.toFixed(2)}`} sub={`Δ ${liveOpt.putDelta.toFixed(3)} · Θ ${liveOpt.putTheta.toFixed(2)}/d`} tone="bad" />
            <MetricCard label="Gamma (Γ)" value={liveOpt.gamma.toFixed(5)} sub="Same Call/Put" />
            <MetricCard label="Vega (per 1%)" value={`Rs ${liveOpt.vega.toFixed(2)}`} sub="Volatility sens." tone="accent" />
            <MetricCard label="CRR US Put" value={`Rs ${report.options.crrAmerPut.toFixed(2)}`} sub={`Early ex. +Rs ${report.options.earlyExercisePutPremium.toFixed(2)}`} />
            <MetricCard label="Parity Gap" value={liveOpt.parityGap.toFixed(5)} sub="C−P−(Se⁻qT−Ke⁻rT)" />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 overflow-x-auto">
            <table className="w-full text-xs font-mono">
              <thead className="bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300">
                <tr>
                  <th className="px-3 py-2 text-right">Call Rs</th>
                  <th className="px-3 py-2 text-right">Call Δ</th>
                  <th className="px-3 py-2 text-center bg-slate-200/70 dark:bg-zinc-800">Strike K</th>
                  <th className="px-3 py-2 text-right">Put Δ</th>
                  <th className="px-3 py-2 text-right">Put Rs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {report.options.strikeGrid.map((g) => (
                  <tr key={g.strike} className={Math.abs(g.strike - report.ltp) < report.ltp * 0.01 ? 'bg-amber-50 dark:bg-amber-500/10 font-bold' : ''}>
                    <td className="px-3 py-1.5 text-right text-emerald-700 dark:text-emerald-400">{g.call.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right">{g.callDelta.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-center font-bold bg-slate-50 dark:bg-zinc-900/70">{g.strike.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right">{g.putDelta.toFixed(3)}</td>
                    <td className="px-3 py-1.5 text-right text-rose-700 dark:text-rose-400">{g.put.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 03 · RISK & PSR/DSR DESK */}
      {desk === 'risk' && report && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="Sharpe (Ann)" value={report.risk.sharpe.toFixed(3)} sub={`Sortino ${report.risk.sortino.toFixed(2)}`} tone={report.risk.sharpe >= 0.7 ? 'good' : report.risk.sharpe < 0 ? 'bad' : 'default'} />
            <MetricCard label="Max Drawdown" value={`${report.risk.maxDrawdownPct.toFixed(1)}%`} sub={`Calmar ${report.risk.calmar.toFixed(2)}`} tone="bad" />
            <MetricCard label="VaR 95% (Hist)" value={`${report.risk.var95HistPct.toFixed(2)}%`} sub={`Param ${report.risk.var95ParamPct.toFixed(2)}%`} />
            <MetricCard label="CVaR 95% (ES)" value={`${report.risk.cvar95Pct.toFixed(2)}%`} sub={`CVaR99 ${report.risk.cvar99Pct.toFixed(2)}%`} tone="warn" />
            <MetricCard label="PSR (vs RF)" value={`${report.risk.psrPct.toFixed(1)}%`} sub={`Skew ${report.risk.skewness.toFixed(2)} · Kurt ${report.risk.kurtosisNonExcess.toFixed(2)}`} tone={report.risk.psrPct >= 80 ? 'good' : 'default'} />
            <MetricCard label="DSR (Haircut)" value={`${report.risk.dsrPct.toFixed(1)}%`} sub={`E[maxSR] ${report.risk.expectedMaxSharpe.toFixed(2)} (N=${report.risk.nTrials})`} tone={report.risk.dsrPct >= 70 ? 'good' : 'warn'} />
          </div>

          <div className="grid lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                Underwater Drawdown Curve (%)
              </div>
              <SimpleLineChart
                data={report.risk.drawdownSeries.map((p) => ({ label: p.date.slice(5), value: p.value }))}
                stroke="#f43f5e"
                fill="rgba(244,63,94,0.14)"
                ySuffix="%"
                zeroBase
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400">
                  RiskMetrics EWMA Vol (λ=0.94)
                </div>
                <label className="text-[10px] font-mono flex items-center gap-1">
                  DSR Trials
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={riskTrials}
                    onChange={(e) => setRiskTrials(Math.max(1, Number(e.target.value) || 10))}
                    className="w-14 px-1.5 py-0.5 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={() => void loadReport(activeSymbol)}
                    className="px-1.5 py-0.5 rounded bg-slate-800 dark:bg-amber-500 text-white dark:text-black font-semibold cursor-pointer"
                  >
                    Go
                  </button>
                </label>
              </div>
              <SimpleLineChart
                data={report.risk.ewmaSeries.map((p) => ({ label: p.date.slice(5), value: p.value }))}
                stroke="#0ea5e9"
                fill="rgba(14,165,233,0.12)"
                ySuffix="%"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
              Daily Return Distribution (Red = ≤ −VaR 95% Left Tail)
            </div>
            <div className="grid grid-cols-12 gap-1 items-end h-28 pt-2">
              {(() => {
                const maxC = Math.max(1, ...report.risk.returnHistogram.map((b) => b.count));
                return report.risk.returnHistogram.map((b, i) => (
                  <div key={i} className="flex flex-col items-center gap-1 h-full justify-end">
                    <div
                      title={`${b.binLabel}: ${b.count} days`}
                      style={{ height: `${Math.max(4, (b.count / maxC) * 100)}%` }}
                      className={`w-full rounded-t ${b.isTail ? 'bg-rose-500' : 'bg-emerald-500/80 dark:bg-amber-500/80'}`}
                    />
                    <span className="text-[8.5px] font-mono text-slate-500 dark:text-zinc-500 truncate max-w-full">{b.binLabel}</span>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {/* 04 · VOLATILITY & GARCH(1,1) DESK */}
      {desk === 'volatility' && report && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="Close-to-Close Vol" value={`${report.volatility.closeToCloseVolPct.toFixed(1)}%`} />
            <MetricCard label="Parkinson (H-L)" value={`${report.volatility.parkinsonVolPct.toFixed(1)}%`} sub={`Ratio ${report.volatility.parkinsonToCcRatio.toFixed(2)}x`} tone="accent" />
            <MetricCard label="Garman-Klass (OHLC)" value={`${report.volatility.garmanKlassVolPct.toFixed(1)}%`} />
            <MetricCard label="GARCH α + β" value={report.volatility.garchPersistence.toFixed(3)} sub={`α=${report.volatility.garchAlpha} β=${report.volatility.garchBeta}`} tone={report.volatility.garchPersistence > 0.96 ? 'warn' : 'good'} />
            <MetricCard label="Next-Day Forecast" value={`${report.volatility.nextDayVolPct.toFixed(2)}%`} sub={`Ann ${report.volatility.nextAnnVolPct.toFixed(1)}%`} />
            <MetricCard label="Long-Run Vol" value={`${report.volatility.longRunVolPct.toFixed(1)}%`} sub={`ω=${report.volatility.garchOmega}`} />
          </div>

          <div className="grid lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                GARCH(1,1) Conditional Volatility (Annualised %)
              </div>
              <SimpleLineChart
                data={report.volatility.garchHistory.map((p) => ({ label: p.date.slice(5), value: p.condVolPct }))}
                stroke="#f59e0b"
                fill="rgba(245,158,11,0.12)"
                ySuffix="%"
                refLine={report.volatility.longRunVolPct}
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                20-Day Volatility Forecast Term Structure vs Long-Run Mean
              </div>
              <SimpleLineChart
                data={report.volatility.garchForecast.map((f) => ({ label: `T+${f.horizon}`, value: f.volPct }))}
                secondary={report.volatility.garchForecast.map((f) => f.longRunPct)}
                secondaryStroke="#94a3b8"
                stroke="#10b981"
                fill="rgba(16,185,129,0.12)"
                ySuffix="%"
              />
            </div>
          </div>
        </div>
      )}

      {/* 05 · MARKET MAKING & MICROSTRUCTURE DESK */}
      {desk === 'market_making' && report && liveMm && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5">
              Inventory q
              <input type="range" min={-50} max={50} value={mmInventory} onChange={(e) => setMmInventory(Number(e.target.value))} className="w-28 accent-amber-500" />
              <span className="font-mono font-bold w-8 text-right">{mmInventory}</span>
            </label>
            <label className="flex items-center gap-1.5">
              Risk Aversion γ
              <input type="number" step="0.05" min="0.05" max="2" value={mmGamma} onChange={(e) => setMmGamma(Math.max(0.05, Number(e.target.value) || 0.1))} className="w-16 px-1.5 py-0.5 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
            <label className="flex items-center gap-1.5">
              Intensity k
              <input type="number" step="0.1" min="0.2" max="5" value={mmIntensity} onChange={(e) => setMmIntensity(Math.max(0.2, Number(e.target.value) || 1.5))} className="w-16 px-1.5 py-0.5 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="Reservation Price" value={`Rs ${liveMm.resPx.toFixed(2)}`} sub={`Mid Rs ${report.marketMaking.midPrice.toFixed(2)}`} tone="accent" />
            <MetricCard label="AS Bid Quote" value={`Rs ${liveMm.bid.toFixed(2)}`} tone="good" />
            <MetricCard label="AS Ask Quote" value={`Rs ${liveMm.ask.toFixed(2)}`} tone="bad" />
            <MetricCard label="Optimal Spread" value={`Rs ${liveMm.spread.toFixed(2)}`} sub={`${liveMm.spreadBps.toFixed(0)} bps`} />
            <MetricCard label="Roll Implied Spread" value={report.marketMaking.rollSpreadNpr !== null ? `Rs ${report.marketMaking.rollSpreadNpr.toFixed(2)}` : 'N/A'} sub={report.marketMaking.rollSpreadBps !== null ? `${report.marketMaking.rollSpreadBps.toFixed(0)} bps` : 'cov ≥ 0'} />
            <MetricCard label="Order Book Imbal." value={`${(report.marketMaking.orderBookImbalance * 100).toFixed(1)}%`} sub={`Micro Rs ${report.marketMaking.microprice.toFixed(2)}`} tone={report.marketMaking.orderBookImbalance >= 0 ? 'good' : 'bad'} />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-4 text-xs space-y-2">
            <div className="font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400">
              Kyle&apos;s Lambda &amp; Microstructure Summary
            </div>
            <div className="grid sm:grid-cols-3 gap-3 font-mono">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                <div className="text-[10px] text-slate-500 dark:text-zinc-400 font-sans">Kyle&apos;s λ (ΔP / 10k kitta)</div>
                <div className="text-sm font-bold mt-0.5">{report.marketMaking.kyleLambdaPer10k !== null ? `Rs ${report.marketMaking.kyleLambdaPer10k.toFixed(3)}` : 'N/A'}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                <div className="text-[10px] text-slate-500 dark:text-zinc-400 font-sans">Est. Buy / Sell Pressure</div>
                <div className="text-sm font-bold mt-0.5">{report.marketMaking.estimatedBidSize.toLocaleString()} / {report.marketMaking.estimatedAskSize.toLocaleString()}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                <div className="text-[10px] text-slate-500 dark:text-zinc-400 font-sans">Daily σ (NPR)</div>
                <div className="text-sm font-bold mt-0.5">Rs {report.marketMaking.dailySigmaNpr.toFixed(2)}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 06 · EXECUTION & ALMGREN-CHRISS DESK */}
      {desk === 'execution' && report && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3 flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              Order Qty (kitta)
              <input type="number" step="500" value={orderQty} onChange={(e) => setOrderQty(Math.max(10, Number(e.target.value) || 2500))} className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
            </label>
            <button
              type="button"
              onClick={() => void loadReport(activeSymbol)}
              className="px-2.5 py-1 rounded bg-slate-900 dark:bg-amber-500 text-white dark:text-black font-semibold cursor-pointer"
            >
              Recalc Schedule
            </button>
            <span className="font-mono text-slate-500 dark:text-zinc-400 ml-auto">
              Notional: <strong>{fmtNpr(report.execution.orderValueNpr)}</strong> · ADV: {report.execution.advShares.toLocaleString()} kitta
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="ADV Participation" value={`${report.execution.participationPct.toFixed(1)}%`} tone={report.execution.participationPct > 15 ? 'bad' : 'good'} />
            <MetricCard label="Sqrt Impact" value={`${report.execution.sqrtImpactBps.toFixed(0)} bps`} sub={fmtNpr(report.execution.sqrtImpactNpr)} tone="warn" />
            <MetricCard label="Est. Shortfall (IS)" value={`${report.execution.sampleIsBps.toFixed(0)} bps`} sub="Perold (1988)" />
            <MetricCard label="VWAP (20d)" value={`Rs ${report.execution.vwap20.toFixed(2)}`} sub={`${report.execution.lastCloseVsVwapBps >= 0 ? '+' : ''}${report.execution.lastCloseVsVwapBps.toFixed(0)} bps vs LTP`} />
            <MetricCard label="VWAP (Full)" value={`Rs ${report.execution.vwapFull.toFixed(2)}`} />
            <MetricCard label="AC Urgency (κ)" value={report.execution.kappa.toFixed(3)} sub="Higher = front-load" tone="accent" />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
              Almgren-Chriss Optimal Liquidation Trajectory vs Naive TWAP (Remaining Kitta)
            </div>
            <SimpleLineChart
              data={report.execution.acSchedule.map((s) => ({ label: `S${s.slice}`, value: s.remainingShares }))}
              secondary={report.execution.acSchedule.map((s) => Math.max(0, report.execution.orderShares - s.twapTradeShares * s.slice))}
              secondaryStroke="#94a3b8"
              stroke="#0ea5e9"
              fill="rgba(14,165,233,0.12)"
              zeroBase
            />
          </div>
        </div>
      )}

      {/* 07 · STAT ARB & PAIRS DESK */}
      {desk === 'stat_arb' && report && pairData && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono font-bold text-slate-900 dark:text-amber-400">PAIR: {activeSymbol} vs</span>
            <input
              value={pairSymX}
              onChange={(e) => setPairSymX(e.target.value.toUpperCase())}
              className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono uppercase"
            />
            <button
              type="button"
              disabled={loadingPair}
              onClick={() => void runCustomPair()}
              className="px-2.5 py-1 rounded bg-slate-900 dark:bg-amber-500 text-white dark:text-black font-semibold cursor-pointer"
            >
              {loadingPair ? 'Running…' : 'Test Pair'}
            </button>
            <div className="flex flex-wrap items-center gap-1 ml-2">
              {report.statArb.peerCandidates.slice(0, 6).map((p) => (
                <button
                  key={p.symbol}
                  type="button"
                  onClick={() => void runCustomPair(p.symbol)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono border cursor-pointer ${
                    pairData.symbolX === p.symbol
                      ? 'bg-amber-500 text-black border-amber-500 font-bold'
                      : 'bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {p.symbol} ({p.correlation.toFixed(2)})
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <MetricCard label="Correlation (r)" value={pairData.correlation.toFixed(3)} sub={`${pairData.alignedBars} days`} />
            <MetricCard label="OLS Hedge β" value={pairData.olsBeta.toFixed(3)} sub={`R² ${pairData.olsR2.toFixed(2)}`} />
            <MetricCard label="Kalman Live β" value={pairData.kalmanBeta.toFixed(3)} sub={`α ${pairData.kalmanAlpha.toFixed(1)}`} tone="accent" />
            <MetricCard label="Spread Z-Score" value={pairData.latestZScore.toFixed(2)} sub={pairData.signalAction} tone={Math.abs(pairData.latestZScore) >= 2 ? 'warn' : 'default'} />
            <MetricCard label="OU Half-Life" value={pairData.ouHalfLifeDays !== null ? `${pairData.ouHalfLifeDays.toFixed(1)} d` : '∞'} sub="Mean reversion speed" tone={pairData.ouHalfLifeDays !== null && pairData.ouHalfLifeDays < 20 ? 'good' : 'default'} />
            <MetricCard label="Hurst (Spread)" value={pairData.hurstSpread.toFixed(2)} sub={pairData.regimeSpread} tone={pairData.regimeSpread === 'MEAN-REV' ? 'good' : 'default'} />
          </div>

          <div className="grid lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                Rolling Spread Z-Score ({pairData.symbolY} − β·{pairData.symbolX}) with ±2σ Entry Bands
              </div>
              <SimpleLineChart
                data={pairData.spreadSeries.map((p) => ({ label: p.date.slice(5), value: p.zscore }))}
                stroke="#f59e0b"
                fill="rgba(245,158,11,0.10)"
                refLines={[
                  { value: 2, color: '#ef4444', label: '+2σ SHORT' },
                  { value: 0, color: '#94a3b8' },
                  { value: -2, color: '#10b981', label: '-2σ LONG' },
                ]}
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                Dynamic Kalman Filter Hedge Ratio (β_t)
              </div>
              <SimpleLineChart
                data={pairData.spreadSeries.map((p) => ({ label: p.date.slice(5), value: p.kalmanBeta }))}
                stroke="#38bdf8"
                fill="rgba(56,189,248,0.12)"
                refLine={pairData.olsBeta}
              />
            </div>
          </div>
        </div>
      )}

      {/* 08 · PORTFOLIO & BLACK-LITTERMAN DESK */}
      {desk === 'portfolio' && portData && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3 flex flex-wrap items-center gap-2.5 text-xs">
            <label className="flex items-center gap-1.5 flex-1 min-w-[220px]">
              <span className="font-semibold whitespace-nowrap">Basket:</span>
              <input
                value={basketText}
                onChange={(e) => setBasketText(e.target.value.toUpperCase())}
                placeholder="NABIL, SCB, NICA, SHL, CHDC"
                className="flex-1 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono"
              />
            </label>
            <label className="flex items-center gap-1">
              BL View:
              <input value={viewSym} onChange={(e) => setViewSym(e.target.value.toUpperCase())} className="w-20 px-1.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />
              <input type="number" value={viewRetPct} onChange={(e) => setViewRetPct(Number(e.target.value) || 0)} className="w-16 px-1.5 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono" />%
            </label>
            <button
              type="button"
              disabled={loadingPortfolio}
              onClick={() => void runCustomPortfolio()}
              className="px-3 py-1 rounded bg-slate-900 dark:bg-amber-500 text-white dark:text-black font-bold cursor-pointer"
            >
              {loadingPortfolio ? 'Optimizing…' : 'Optimize'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { l: 'Equal Weight', m: portData.metrics.equal },
              { l: 'Min Variance', m: portData.metrics.minVar },
              { l: 'Max Sharpe', m: portData.metrics.maxSharpe },
              { l: 'Risk Parity (ERC)', m: portData.metrics.riskParity },
              { l: 'Black-Litterman', m: portData.metrics.blackLitterman },
            ].map((x) => (
              <MetricCard key={x.l} label={x.l} value={`SR ${x.m.sharpe.toFixed(2)}`} sub={`Ret ${x.m.retPct.toFixed(1)}% · Vol ${x.m.volPct.toFixed(1)}%`} tone={x.m.sharpe >= 0.7 ? 'good' : 'default'} />
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 overflow-x-auto">
            <table className="w-full text-xs font-mono">
              <thead className="bg-slate-100 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300">
                <tr>
                  <th className="px-3 py-2 text-left">Symbol</th>
                  <th className="px-3 py-2 text-right">AnnRet%</th>
                  <th className="px-3 py-2 text-right">AnnVol%</th>
                  <th className="px-3 py-2 text-right">Equal%</th>
                  <th className="px-3 py-2 text-right">MinVar%</th>
                  <th className="px-3 py-2 text-right">MaxSR%</th>
                  <th className="px-3 py-2 text-right text-amber-700 dark:text-amber-400">RiskParity%</th>
                  <th className="px-3 py-2 text-right text-sky-700 dark:text-sky-400">BL Wt%</th>
                  <th className="px-3 py-2 text-right">RC(Eq)%</th>
                  <th className="px-3 py-2 text-right">RC(RP)%</th>
                  <th className="px-3 py-2 text-right">BL Post%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {portData.rows.map((r) => (
                  <tr key={r.symbol}>
                    <td className="px-3 py-1.5 font-bold text-slate-900 dark:text-amber-400">{r.symbol}</td>
                    <td className={`px-3 py-1.5 text-right ${r.annReturnPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{r.annReturnPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right">{r.annVolPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right">{r.equalPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right">{r.minVarPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right">{r.maxSharpePct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right font-bold text-amber-700 dark:text-amber-400">{r.riskParityPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right font-bold text-sky-700 dark:text-sky-400">{r.blPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right text-slate-500">{r.rcEqualPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right text-emerald-700 dark:text-emerald-400">{r.rcRiskParityPct.toFixed(1)}</td>
                    <td className="px-3 py-1.5 text-right">{r.blPosteriorReturnPct.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {portData.correlationMatrix.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-black/90 p-3.5 overflow-x-auto">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-amber-400 mb-2">
                Correlation Matrix ({portData.alignedBars} common sessions)
              </div>
              <table className="text-[11px] font-mono border-collapse">
                <thead>
                  <tr>
                    <th className="p-1.5" />
                    {portData.symbols.map((s) => (
                      <th key={s} className="px-3 py-1.5 text-center font-bold">{s}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {portData.symbols.map((sy, i) => (
                    <tr key={sy}>
                      <td className="px-2 py-1.5 font-bold">{sy}</td>
                      {portData.correlationMatrix[i].map((val, j) => {
                        const cls =
                          val >= 0.7
                            ? 'bg-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                            : val >= 0.35
                              ? 'bg-emerald-500/15 text-slate-800 dark:text-zinc-200'
                              : val <= -0.2
                                ? 'bg-rose-500/20 text-rose-800 dark:text-rose-200'
                                : 'bg-slate-100 dark:bg-zinc-900 text-slate-600 dark:text-zinc-400';
                        return (
                          <td key={j} className={`px-3 py-1.5 text-center border border-white dark:border-black ${cls}`}>
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
