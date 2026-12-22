import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calculator,
  Gauge,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { InfoTip } from '../components/InfoTip';
import {
  PositionSizerPanel,
  type SizerSymbolOption,
} from '../components/edgeRisk/PositionSizerPanel';
import { LearnTermsAndSimPanel } from '../components/edgeRisk/LearnTermsAndSimPanel';
import { EDGE_RISK_GLOSSARY } from '../data/edgeRiskGlossary';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';

type LabSubTab = 'sizer' | 'journal' | 'learn';

const COACH_STORAGE_KEY = 'nepse_edge_risk_coach_mode_v1';

interface MarketRegimeReport {
  asOfDate: string | null;
  verdict: string;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
  score: number;
  maxRecommendedExposurePct: number;
  recommendedExposureRange: string;
  recommendedCashRange: string;
  pctAboveSma20: number;
  pctAboveSma50: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  advanceDeclineRatio: number;
  advancingTurnoverPct: number;
  latestTurnoverNpr: number;
  avgTurnover20Npr: number;
  avgTurnover60Npr: number;
  turnoverRatio20vs60: number;
  breadthDelta5dPct: number;
  equityCount: number;
  plainEnglishHeadline: string;
  plainEnglishAction: string;
  recentBreadth: Array<{
    date: string;
    advancers: number;
    decliners: number;
    turnoverNpr: number;
    pctAboveSma20: number;
  }>;
}

interface NormalizedTradeRow {
  id: string;
  source: 'auto_lab' | 'paper_live';
  planLabel: string;
  symbol: string;
  status: 'OPEN' | 'CLOSED';
  entryDate: string;
  exitDate: string | null;
  entryPrice: number;
  stopLoss: number | null;
  exitPrice: number | null;
  riskPerShare: number | null;
  riskPct: number | null;
  netReturnPct: number | null;
  netPnlNpr: number | null;
  rMultiple: number | null;
  exitReason: string | null;
  holdSessions: number | null;
}

interface StrategyExpectancyRow {
  planLabel: string;
  source: 'auto_lab' | 'paper_live';
  closedCount: number;
  openCount: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  profitFactor: number | null;
  totalR: number;
}

interface RCurvePoint {
  index: number;
  date: string;
  symbol: string;
  tradeR: number;
  cumulativeR: number;
}

interface RHistogramBucket {
  label: string;
  min: number;
  max: number;
  count: number;
  tone: 'rose' | 'amber' | 'slate' | 'emerald';
}

interface TradeJournalReport {
  totalClosed: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  profitFactor: number | null;
  maxConsecutiveLosses: number;
  maxDrawdownR: number;
  totalR: number;
  bestTradeR: number | null;
  worstTradeR: number | null;
  openPositionsCount: number;
  openAutoTradesCount: number;
  openPaperPositionsCount: number;
  openEstimatedRiskNote: string;
  rCurve: RCurvePoint[];
  histogram: RHistogramBucket[];
  byStrategy: StrategyExpectancyRow[];
  recentTrades: NormalizedTradeRow[];
  coachTakeaways: string[];
  dataSourceSummary: {
    autoLabClosed: number;
    autoLabOpen: number;
    paperClosed: number;
    paperOpen: number;
  };
}

interface EdgeRiskLabReport {
  generatedAt: string;
  marketRegime: MarketRegimeReport;
  journal: TradeJournalReport;
  liquidSymbols: SizerSymbolOption[];
}

interface EdgeRiskLabViewProps {
  onInspectSymbol?: (symbol: string) => void;
}

function fmtCrore(npr: number): string {
  if (!Number.isFinite(npr) || npr <= 0) return 'NPR 0';
  const crore = npr / 1e7;
  if (crore >= 100) return `NPR ${crore.toFixed(0)} Cr`;
  return `NPR ${crore.toFixed(2)} Cr`;
}

function Tip({ glossaryKey, align }: { glossaryKey: string; align?: 'left' | 'right' }) {
  const g = EDGE_RISK_GLOSSARY[glossaryKey];
  if (!g) return null;
  return <InfoTip title={g.term} body={g.body} example={g.example} align={align} />;
}

const RegimeGauge: React.FC<{ score: number; tone: MarketRegimeReport['tone'] }> = ({
  score,
  tone,
}) => {
  const clamped = Math.max(0, Math.min(100, score));
  const angle = Math.PI - (clamped / 100) * Math.PI; // 180° (left) -> 0° (right)
  const cx = 110;
  const cy = 104;
  const r = 78;
  const needleX = cx + Math.cos(angle) * (r - 6);
  const needleY = cy - Math.sin(angle) * (r - 6);

  const colorMap = {
    emerald: '#10b981',
    blue: '#3b82f6',
    amber: '#f59e0b',
    rose: '#f43f5e',
  };
  const strokeColor = colorMap[tone];

  return (
    <svg viewBox="0 0 220 120" className="w-48 sm:w-56 h-auto mx-auto shrink-0" aria-label={`Market Regime Score ${clamped} out of 100`}>
      <defs>
        <linearGradient id="regimeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#f43f5e" />
          <stop offset="40%" stopColor="#f59e0b" />
          <stop offset="70%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      {/* Background track */}
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke="currentColor"
        className="text-slate-200 dark:text-slate-800"
        strokeWidth="16"
        strokeLinecap="round"
      />
      {/* Colored scale arc */}
      <path
        d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
        fill="none"
        stroke="url(#regimeArcGrad)"
        strokeWidth="10"
        strokeLinecap="round"
        opacity="0.85"
      />
      {/* Needle */}
      <line
        x1={cx}
        y1={cy}
        x2={needleX}
        y2={needleY}
        stroke={strokeColor}
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy} r="6.5" fill={strokeColor} />
      <text
        x={cx}
        y={cy - 22}
        textAnchor="middle"
        className="fill-slate-900 dark:fill-white font-bold"
        fontSize="26"
      >
        {clamped}
      </text>
      <text
        x={cx}
        y={cy - 6}
        textAnchor="middle"
        className="fill-slate-500 dark:fill-slate-400"
        fontSize="10"
      >
        OUT OF 100
      </text>
      <text x={cx - r} y={cy + 15} textAnchor="middle" className="fill-rose-500" fontSize="9" fontWeight="600">
        CASH
      </text>
      <text x={cx + r} y={cy + 15} textAnchor="middle" className="fill-emerald-500" fontSize="9" fontWeight="600">
        ATTACK
      </text>
    </svg>
  );
};

const RCurveChart: React.FC<{ points: RCurvePoint[] }> = ({ points }) => {
  if (points.length === 0) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        Close at least 1 trade with a stop-loss to plot your cumulative R-curve.
      </div>
    );
  }

  const width = 560;
  const height = 190;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 26;

  const series = [{ index: 0, cumulativeR: 0 }, ...points];
  const minVal = Math.min(0, ...series.map((p) => p.cumulativeR));
  const maxVal = Math.max(0.5, ...series.map((p) => p.cumulativeR));
  const span = Math.max(1, maxVal - minVal);

  const xOf = (idx: number) =>
    padL + (idx / Math.max(1, series.length - 1)) * (width - padL - padR);
  const yOf = (val: number) =>
    padT + ((maxVal - val) / span) * (height - padT - padB);

  const pathD = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.cumulativeR).toFixed(1)}`)
    .join(' ');
  const zeroY = yOf(0);
  const last = series[series.length - 1].cumulativeR;
  const stroke = last >= 0 ? '#10b981' : '#f43f5e';
  const fillPath = `${pathD} L ${xOf(series.length - 1).toFixed(1)} ${zeroY.toFixed(1)} L ${xOf(0).toFixed(1)} ${zeroY.toFixed(1)} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Cumulative R-Multiple curve">
      {/* Horizontal grid & zero line */}
      <line
        x1={padL}
        y1={zeroY}
        x2={width - padR}
        y2={zeroY}
        stroke="currentColor"
        className="text-slate-300 dark:text-slate-700"
        strokeDasharray="4 4"
      />
      <text x={padL - 6} y={zeroY + 4} textAnchor="end" className="fill-slate-400" fontSize="10">
        0R
      </text>
      <text x={padL - 6} y={padT + 6} textAnchor="end" className="fill-slate-400" fontSize="10">
        {maxVal >= 0 ? `+${maxVal.toFixed(1)}R` : `${maxVal.toFixed(1)}R`}
      </text>
      {minVal < -0.1 && (
        <text x={padL - 6} y={height - padB} textAnchor="end" className="fill-slate-400" fontSize="10">
          {minVal.toFixed(1)}R
        </text>
      )}
      <path d={fillPath} fill={stroke} opacity="0.12" />
      <path d={pathD} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle
          key={`${p.date}-${p.symbol}-${i}`}
          cx={xOf(i + 1)}
          cy={yOf(p.cumulativeR)}
          r="3"
          fill={p.tradeR >= 0 ? '#10b981' : '#f43f5e'}
        >
          <title>
            #{p.index} {p.symbol} ({p.date}): {p.tradeR >= 0 ? '+' : ''}
            {p.tradeR}R → Total {p.cumulativeR >= 0 ? '+' : ''}
            {p.cumulativeR}R
          </title>
        </circle>
      ))}
      <text x={padL} y={height - 6} className="fill-slate-400" fontSize="9">
        Start
      </text>
      <text x={width - padR} y={height - 6} textAnchor="end" className="fill-slate-400" fontSize="9">
        Trade #{points.length}
      </text>
    </svg>
  );
};

export const EdgeRiskLabView: React.FC<EdgeRiskLabViewProps> = ({ onInspectSymbol }) => {
  const [subTab, setSubTab] = useState<LabSubTab>('sizer');
  const [coachMode, setCoachMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(COACH_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [data, setData] = useState<EdgeRiskLabReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const toggleCoach = () => {
    setCoachMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COACH_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/edge-risk-lab');
      const json = (await res.json()) as EdgeRiskLabReport & { error?: string };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Edge & Risk Lab');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const regime = data?.marketRegime;
  const journal = data?.journal;

  const toneBadge =
    regime?.tone === 'emerald'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      : regime?.tone === 'blue'
      ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800'
      : regime?.tone === 'amber'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800';

  const maxHistCount = Math.max(1, ...(journal?.histogram.map((b) => b.count) || [1]));

  return (
    <div className="space-y-5 pb-10">
      {/* Header & Beginner Coach toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Gauge className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            Edge &amp; Risk Lab
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Time your exposure, size every NEPSE trade safely, measure your real R-multiple edge,
            and learn every term in plain English as you go.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleCoach}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              coachMode
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Beginner Coach: {coachMode ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => void loadReport()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading market breadth, R-multiple journal, and liquid NEPSE symbols...
        </div>
      ) : (
        data &&
        regime &&
        journal && (
          <>
            {/* Market Regime Gate Hero Card */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                <div className="lg:col-span-3 flex flex-col items-center">
                  <RegimeGauge score={regime.score} tone={regime.tone} />
                  <span className={`mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${toneBadge}`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {regime.verdict}
                  </span>
                </div>

                <div className="lg:col-span-5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Market Regime Gate
                    <Tip glossaryKey="marketRegime" />
                    {regime.asOfDate && <span className="ml-auto font-normal normal-case">As of {regime.asOfDate}</span>}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                    {regime.plainEnglishHeadline}
                  </h2>
                  {coachMode && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {regime.plainEnglishAction}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-3 pt-1 text-xs">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Invested Target: </span>
                      <strong className="text-slate-900 dark:text-white">
                        {regime.recommendedExposureRange}
                      </strong>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Cash Shield: </span>
                      <strong className="text-slate-900 dark:text-white">
                        {regime.recommendedCashRange}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Above SMA20
                      <Tip glossaryKey="sma20_50" align="right" />
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                      {regime.pctAboveSma20.toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      5d shift: {regime.breadthDelta5dPct >= 0 ? '+' : ''}
                      {regime.breadthDelta5dPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Above SMA50
                      <Tip glossaryKey="breadth" align="right" />
                    </div>
                    <div className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                      {regime.pctAboveSma50.toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {regime.equityCount} equities tracked
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Up vs Down Stocks
                    </div>
                    <div className="text-sm font-bold mt-0.5 flex items-center gap-1.5">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {regime.advancers}
                      </span>
                      <span className="text-slate-400">/</span>
                      <span className="text-rose-600 dark:text-rose-400">
                        {regime.decliners}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Ratio: {regime.advanceDeclineRatio.toFixed(2)}×
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Daily Turnover
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {fmtCrore(regime.latestTurnoverNpr)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      20d vs 60d: {regime.turnoverRatio20vs60.toFixed(2)}×
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sub-Tab Navigation */}
            <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              {[
                {
                  id: 'sizer' as LabSubTab,
                  label: 'Position Sizer & Heat Cap',
                  icon: Calculator,
                },
                {
                  id: 'journal' as LabSubTab,
                  label: `R-Multiple Journal (${journal.totalClosed} closed)`,
                  icon: BarChart3,
                },
                {
                  id: 'learn' as LabSubTab,
                  label: 'Learn the Terms & Simulator',
                  icon: BookOpen,
                },
              ].map((t) => {
                const Icon = t.icon;
                const active = subTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Position Sizer */}
            {subTab === 'sizer' && (
              <PositionSizerPanel
                liquidSymbols={data.liquidSymbols}
                marketRegime={regime}
                coachMode={coachMode}
                onInspectSymbol={onInspectSymbol}
              />
            )}

            {/* Tab 2: R-Multiple Journal & Expectancy Analytics */}
            {subTab === 'journal' && (
              <div className="space-y-5">
                {coachMode && (
                  <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 px-4 py-3 text-sm text-blue-900 dark:text-blue-200 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      Beginner Coach — Reading Your Scoreboard
                    </div>
                    <p className="text-xs leading-relaxed">
                      Every trade below is measured in <strong>R</strong> (your planned risk unit).
                      Winning +2R means you earned twice what you risked. Focus on{' '}
                      <strong>Expectancy</strong> (average R per trade) and{' '}
                      <strong>Profit Factor</strong> — not just how often you win.
                    </p>
                  </div>
                )}

                {/* KPI Strip */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Expectancy / Trade
                      <Tip glossaryKey="expectancy" />
                    </div>
                    <div
                      className={`text-xl font-bold mt-0.5 ${
                        journal.expectancyR > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : journal.expectancyR < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {journal.expectancyR > 0 ? '+' : ''}
                      {journal.expectancyR.toFixed(2)}R
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Total: {journal.totalR >= 0 ? '+' : ''}
                      {journal.totalR.toFixed(2)}R
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Profit Factor
                      <Tip glossaryKey="profitFactor" />
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {journal.profitFactor === null ? '∞' : journal.profitFactor.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Goal: ≥ 1.50
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Win Rate
                      <Tip glossaryKey="winRate" />
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {journal.winRatePct.toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {journal.winCount}W / {journal.lossCount}L
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Avg Win / Avg Loss
                      <Tip glossaryKey="rMultiple" align="right" />
                    </div>
                    <div className="text-base font-bold mt-1 flex items-center gap-1">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        +{journal.avgWinR.toFixed(2)}R
                      </span>
                      <span className="text-slate-400">/</span>
                      <span className="text-rose-600 dark:text-rose-400">
                        -{journal.avgLossR.toFixed(2)}R
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Keep loss near -1.0R
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Max Drawdown
                      <Tip glossaryKey="drawdown" align="right" />
                    </div>
                    <div className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                      -{journal.maxDrawdownR.toFixed(2)}R
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Peak-to-bottom drop
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Losing Streak
                      <Tip glossaryKey="maxConsecutiveLosses" align="right" />
                    </div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {journal.maxConsecutiveLosses} in a row
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {journal.openPositionsCount} open now
                    </div>
                  </div>
                </div>

                {/* Plain-English Coach Takeaways */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    What the numbers are telling you right now
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-5">
                    {journal.coachTakeaways.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                    <li>{journal.openEstimatedRiskNote}</li>
                  </ul>
                </div>

                {/* R-Curve & Distribution Histogram */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        {journal.totalR >= 0 ? (
                          <TrendingUp className="w-4 h-4 text-emerald-500" />
                        ) : (
                          <TrendingDown className="w-4 h-4 text-rose-500" />
                        )}
                        Cumulative R-Curve (Growth in Risk Units)
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Auto-Lab: {journal.dataSourceSummary.autoLabClosed} | Paper:{' '}
                        {journal.dataSourceSummary.paperClosed}
                      </span>
                    </div>
                    <RCurveChart points={journal.rCurve} />
                  </div>

                  <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      R-Multiple Distribution
                    </h3>
                    <div className="space-y-2">
                      {journal.histogram.map((bucket) => {
                        const pct = (bucket.count / maxHistCount) * 100;
                        const barColor =
                          bucket.tone === 'emerald'
                            ? 'bg-emerald-500'
                            : bucket.tone === 'amber'
                            ? 'bg-amber-400'
                            : bucket.tone === 'rose'
                            ? 'bg-rose-500'
                            : 'bg-slate-400';
                        return (
                          <div key={bucket.label} className="flex items-center gap-2 text-xs">
                            <span className="w-28 text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                              {bucket.label}
                            </span>
                            <div className="flex-1 h-4 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${barColor} rounded transition-all`}
                                style={{ width: `${Math.max(bucket.count > 0 ? 6 : 0, pct)}%` }}
                              />
                            </div>
                            <span className="w-6 text-right font-semibold text-slate-700 dark:text-slate-200">
                              {bucket.count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {coachMode && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Healthy traders cluster losses near <strong>-1R</strong> with long green
                        tails at <strong>+2R / +3R+</strong>.
                      </p>
                    )}
                  </div>
                </div>

                {/* Strategy Breakdown */}
                {journal.byStrategy.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3 overflow-x-auto">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Expectancy Breakdown by Strategy / Plan
                    </h3>
                    <table className="w-full text-xs text-left min-w-[620px]">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3 font-medium">Strategy / Plan</th>
                          <th className="py-2 px-2 font-medium">Source</th>
                          <th className="py-2 px-2 font-medium text-right">Closed</th>
                          <th className="py-2 px-2 font-medium text-right">Open</th>
                          <th className="py-2 px-2 font-medium text-right">Win %</th>
                          <th className="py-2 px-2 font-medium text-right">Avg Win</th>
                          <th className="py-2 px-2 font-medium text-right">Avg Loss</th>
                          <th className="py-2 px-2 font-medium text-right">Expectancy</th>
                          <th className="py-2 pl-2 font-medium text-right">Total R</th>
                        </tr>
                      </thead>
                      <tbody>
                        {journal.byStrategy.map((row) => (
                          <tr
                            key={`${row.source}-${row.planLabel}`}
                            className="border-b border-slate-100 dark:border-slate-800/70"
                          >
                            <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {row.planLabel}
                            </td>
                            <td className="py-2.5 px-2 text-slate-500 dark:text-slate-400">
                              {row.source === 'auto_lab' ? 'Auto-Lab' : 'Paper Desk'}
                            </td>
                            <td className="py-2.5 px-2 text-right">{row.closedCount}</td>
                            <td className="py-2.5 px-2 text-right">{row.openCount}</td>
                            <td className="py-2.5 px-2 text-right">{row.winRatePct.toFixed(1)}%</td>
                            <td className="py-2.5 px-2 text-right text-emerald-600 dark:text-emerald-400">
                              +{row.avgWinR.toFixed(2)}R
                            </td>
                            <td className="py-2.5 px-2 text-right text-rose-600 dark:text-rose-400">
                              -{row.avgLossR.toFixed(2)}R
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-semibold ${
                                row.expectancyR > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : row.expectancyR < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              {row.expectancyR > 0 ? '+' : ''}
                              {row.expectancyR.toFixed(2)}R
                            </td>
                            <td
                              className={`py-2.5 pl-2 text-right font-bold ${
                                row.totalR >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {row.totalR >= 0 ? '+' : ''}
                              {row.totalR.toFixed(2)}R
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Recent Trades Table */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3 overflow-x-auto">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Recent Trades (Closed &amp; Open)
                  </h3>
                  {journal.recentTrades.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                      No trades logged yet. Place a trade in Portfolio &amp; Trade Desk or run an
                      Auto-Lab evaluation to start tracking your R-multiples.
                    </p>
                  ) : (
                    <table className="w-full text-xs text-left min-w-[700px]">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-2 font-medium">Symbol</th>
                          <th className="py-2 px-2 font-medium">Status</th>
                          <th className="py-2 px-2 font-medium">Plan</th>
                          <th className="py-2 px-2 font-medium">Entry Date</th>
                          <th className="py-2 px-2 font-medium text-right">Entry</th>
                          <th className="py-2 px-2 font-medium text-right">Stop</th>
                          <th className="py-2 px-2 font-medium text-right">Exit</th>
                          <th className="py-2 px-2 font-medium text-right">Net %</th>
                          <th className="py-2 pl-2 font-medium text-right">R-Multiple</th>
                        </tr>
                      </thead>
                      <tbody>
                        {journal.recentTrades.map((t) => (
                          <tr
                            key={t.id}
                            className="border-b border-slate-100 dark:border-slate-800/70"
                          >
                            <td className="py-2 pr-2 font-semibold">
                              <span className="inline-flex items-center gap-1">
                                <WatchlistStarButton symbol={t.symbol} size="xs" />
                                {onInspectSymbol ? (
                                  <button
                                    type="button"
                                    onClick={() => onInspectSymbol(t.symbol)}
                                    className="text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    {t.symbol}
                                  </button>
                                ) : (
                                  t.symbol
                                )}
                              </span>
                            </td>
                            <td className="py-2 px-2">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  t.status === 'OPEN'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-slate-600 dark:text-slate-300">
                              {t.planLabel}
                            </td>
                            <td className="py-2 px-2 text-slate-500 dark:text-slate-400">
                              {t.entryDate}
                            </td>
                            <td className="py-2 px-2 text-right">{t.entryPrice.toFixed(1)}</td>
                            <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                              {t.stopLoss != null ? t.stopLoss.toFixed(1) : '—'}
                            </td>
                            <td className="py-2 px-2 text-right">
                              {t.exitPrice != null ? t.exitPrice.toFixed(1) : '—'}
                            </td>
                            <td
                              className={`py-2 px-2 text-right font-medium ${
                                t.netReturnPct == null
                                  ? 'text-slate-400'
                                  : t.netReturnPct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {t.netReturnPct == null
                                ? '—'
                                : `${t.netReturnPct >= 0 ? '+' : ''}${t.netReturnPct.toFixed(2)}%`}
                            </td>
                            <td className="py-2 pl-2 text-right">
                              {t.rMultiple == null ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                                    t.rMultiple > 0
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : t.rMultiple < 0
                                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {t.rMultiple > 0 ? '+' : ''}
                                  {t.rMultiple.toFixed(2)}R
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Learn the Terms & Expectancy Simulator */}
            {subTab === 'learn' && <LearnTermsAndSimPanel coachMode={coachMode} />}
          </>
        )
      )}
    </div>
  );
};
