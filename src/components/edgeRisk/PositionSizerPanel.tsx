import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Droplets,
  ExternalLink,
  Layers,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { InfoTip } from '../InfoTip';
import { EDGE_RISK_GLOSSARY } from '../../data/edgeRiskGlossary';
import {
  calcNepseBuyCost,
  calcNepseSellProceeds,
  solvePriceForNetProceeds,
} from '../../utils/nepseFees';

export interface SizerSymbolOption {
  symbol: string;
  name: string;
  sector: string;
  close: number;
  atr14: number;
  avgVol20: number;
  avgTurn20: number;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  ret20d: number | null;
  aboveSma20: boolean;
  aboveSma50: boolean;
}

interface MarketRegimeSummary {
  verdict: string;
  tone: 'emerald' | 'blue' | 'amber' | 'rose';
  maxRecommendedExposurePct: number;
  recommendedExposureRange: string;
}

interface PositionSizerPanelProps {
  liquidSymbols: SizerSymbolOption[];
  marketRegime: MarketRegimeSummary;
  coachMode: boolean;
  onInspectSymbol?: (symbol: string) => void;
}

function fmtNpr(value: number): string {
  if (!Number.isFinite(value)) return 'NPR 0';
  return `NPR ${Math.round(value).toLocaleString('en-IN')}`;
}

function fmtPrice(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  return value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function Tip({ glossaryKey, align }: { glossaryKey: string; align?: 'left' | 'right' }) {
  const g = EDGE_RISK_GLOSSARY[glossaryKey];
  if (!g) return null;
  return <InfoTip title={g.term} body={g.body} example={g.example} align={align} />;
}

export const PositionSizerPanel: React.FC<PositionSizerPanelProps> = ({
  liquidSymbols,
  marketRegime,
  coachMode,
  onInspectSymbol,
}) => {
  const firstSym = liquidSymbols[0] ?? null;

  const [symbolSearch, setSymbolSearch] = useState('');
  const [selectedSymbol, setSelectedSymbol] = useState<string>(firstSym?.symbol || '');
  const [capitalNpr, setCapitalNpr] = useState<number>(500_000);
  const [riskPct, setRiskPct] = useState<number>(1.0);
  const [openHeatPct, setOpenHeatPct] = useState<number>(2.0);
  const [entryPrice, setEntryPrice] = useState<number>(firstSym?.close || 500);
  const [stopPrice, setStopPrice] = useState<number>(
    firstSym ? Math.max(1, Number((firstSym.close - firstSym.atr14 * 1.5).toFixed(2))) : 475
  );
  const [targetPrice, setTargetPrice] = useState<number>(
    firstSym
      ? Number((firstSym.close + Math.max(10, firstSym.atr14 * 1.5) * 3).toFixed(2))
      : 575
  );
  const [useLot10, setUseLot10] = useState<boolean>(true);
  const [cgtRate, setCgtRate] = useState<number>(0.075);

  const activeSymObj = useMemo(
    () => liquidSymbols.find((s) => s.symbol === selectedSymbol) ?? null,
    [liquidSymbols, selectedSymbol]
  );

  const filteredSymbols = useMemo(() => {
    const q = symbolSearch.trim().toLowerCase();
    if (!q) return liquidSymbols.slice(0, 40);
    return liquidSymbols
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.sector.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [liquidSymbols, symbolSearch]);

  const applySymbol = (sym: SizerSymbolOption) => {
    setSelectedSymbol(sym.symbol);
    const entry = sym.close;
    const stopDist = Math.max(entry * 0.02, sym.atr14 * 1.5);
    const stop = Math.max(1, Number((entry - stopDist).toFixed(2)));
    const target = Number((entry + (entry - stop) * 3).toFixed(2));
    setEntryPrice(entry);
    setStopPrice(stop);
    setTargetPrice(target);
  };

  const applyStopAtrMultiple = (mult: number) => {
    if (!activeSymObj || entryPrice <= 0) return;
    const stop = Math.max(1, Number((entryPrice - activeSymObj.atr14 * mult).toFixed(2)));
    setStopPrice(stop);
  };

  const applyTargetRMultiple = (rMult: number) => {
    const dist = entryPrice - stopPrice;
    if (dist <= 0) return;
    setTargetPrice(Number((entryPrice + dist * rMult).toFixed(2)));
  };

  const calc = useMemo(() => {
    const safeCapital = Math.max(0, Number(capitalNpr) || 0);
    const safeRiskPct = Math.max(0.1, Number(riskPct) || 0);
    const safeEntry = Math.max(0, Number(entryPrice) || 0);
    const safeStop = Math.max(0, Number(stopPrice) || 0);
    const safeTarget = Math.max(0, Number(targetPrice) || 0);

    const maxRiskNpr = safeCapital * (safeRiskPct / 100);
    const rawRiskPerShare = safeEntry - safeStop;
    const invalidStop = safeEntry <= 0 || safeStop <= 0 || rawRiskPerShare <= 0;

    if (invalidStop || safeCapital <= 0) {
      return { invalid: true as const, maxRiskNpr };
    }

    // Estimate per-share loss including ~0.75% round-trip NEPSE commission buffer for initial sizing
    const feeAdjustedRiskPerShare = rawRiskPerShare + safeEntry * 0.0075;
    let shares = Math.floor(maxRiskNpr / feeAdjustedRiskPerShare);

    // Cap shares so total buy cost never exceeds 100% of capital
    const capShares = Math.floor(safeCapital / (safeEntry * 1.005));
    shares = Math.min(shares, capShares);

    if (useLot10) {
      shares = Math.floor(shares / 10) * 10;
    }

    // Tighten if fees push actual stop-out loss slightly above budget
    while (shares > 0) {
      const b = calcNepseBuyCost(shares, safeEntry, 0);
      const sStop = calcNepseSellProceeds(shares, safeStop, b.total, 0, cgtRate);
      if (Math.abs(sStop.netProfit) <= maxRiskNpr * 1.02 || shares <= (useLot10 ? 10 : 1)) break;
      shares -= useLot10 ? 10 : 1;
    }

    const buy = calcNepseBuyCost(shares, safeEntry, 0);
    const stopExit = calcNepseSellProceeds(shares, safeStop, buy.total, 0, cgtRate);
    const targetExit = calcNepseSellProceeds(shares, safeTarget, buy.total, 0, cgtRate);
    const breakevenPrice = shares > 0 ? solvePriceForNetProceeds(shares, buy.total, cgtRate, buy.total) : 0;

    const actualLossNpr = Math.max(0, -stopExit.netProfit);
    const actualRiskPct = safeCapital > 0 ? (actualLossNpr / safeCapital) * 100 : 0;
    const netProfitAtTarget = targetExit.netProfit;
    const rrNet = actualLossNpr > 0 ? netProfitAtTarget / actualLossNpr : 0;
    const positionPctOfCapital = safeCapital > 0 ? (buy.total / safeCapital) * 100 : 0;

    const avgVol20 = activeSymObj?.avgVol20 || 0;
    const safeDailySellCapacity = avgVol20 * 0.2;
    const liquidityExitDays =
      safeDailySellCapacity > 0 && shares > 0 ? shares / safeDailySellCapacity : null;

    const projectedHeatPct = Math.max(0, Number(openHeatPct) || 0) + actualRiskPct;
    const heatCapPct = marketRegime.tone === 'emerald' ? 8 : marketRegime.tone === 'rose' ? 2 : 6;

    // Regime-adjusted sizing check
    const maxSingleByRegimePct = marketRegime.maxRecommendedExposurePct;
    const exceedsRegimeCap = positionPctOfCapital > maxSingleByRegimePct;

    // Pyramiding plan (50% starter / 25% at +1R / 25% at +2R)
    const roundShares = (n: number) => (useLot10 ? Math.max(0, Math.floor(n / 10) * 10) : Math.max(0, Math.floor(n)));
    const p1Shares = roundShares(shares * 0.5);
    const p2Shares = roundShares(shares * 0.25);
    const p3Shares = Math.max(0, shares - p1Shares - p2Shares);
    const add1Price = safeEntry + rawRiskPerShare;
    const add2Price = safeEntry + rawRiskPerShare * 2;

    return {
      invalid: false as const,
      maxRiskNpr,
      rawRiskPerShare,
      shares,
      buy,
      stopExit,
      targetExit,
      breakevenPrice,
      actualLossNpr,
      actualRiskPct,
      netProfitAtTarget,
      rrNet,
      positionPctOfCapital,
      liquidityExitDays,
      projectedHeatPct,
      heatCapPct,
      exceedsRegimeCap,
      pyramid: [
        {
          step: '1. Starter (50%)',
          shares: p1Shares,
          triggerPrice: safeEntry,
          stopRule: `Stop at ${fmtPrice(safeStop)}`,
          note: 'Start half-size to test your idea safely.',
        },
        {
          step: '2. First Add (25%)',
          shares: p2Shares,
          triggerPrice: add1Price,
          stopRule: `Move stop toward ${fmtPrice(breakevenPrice)} (True Breakeven)`,
          note: 'Only add AFTER the stock proves you right (+1R).',
        },
        {
          step: '3. Final Add (25%)',
          shares: p3Shares,
          triggerPrice: add2Price,
          stopRule: `Trail stop to ${fmtPrice(safeEntry + rawRiskPerShare * 0.5)}`,
          note: 'Lock in profit while letting a winning trend run.',
        },
      ],
    };
  }, [
    activeSymObj,
    capitalNpr,
    cgtRate,
    entryPrice,
    marketRegime.maxRecommendedExposurePct,
    marketRegime.tone,
    openHeatPct,
    riskPct,
    stopPrice,
    targetPrice,
    useLot10,
  ]);

  const regimeBannerClasses =
    marketRegime.tone === 'emerald'
      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
      : marketRegime.tone === 'blue'
      ? 'border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200'
      : marketRegime.tone === 'amber'
      ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
      : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200';

  return (
    <div className="space-y-5">
      {coachMode && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 px-4 py-3 text-sm text-blue-900 dark:text-blue-200 flex items-start gap-3">
          <Calculator className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Beginner Coach: </span>
            Never guess how many shares to buy. Decide the maximum rupees you can calmly lose if
            wrong (usually <strong>0.5% to 1.5%</strong> of your account), set your stop-loss using
            the stock&apos;s normal daily swing (ATR), and let this calculator tell you the exact
            share count — including NEPSE broker fees, SEBON fee, DP charge, and CGT.
          </div>
        </div>
      )}

      {/* Regime Exposure Reminder */}
      <div className={`rounded-xl border px-4 py-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2 ${regimeBannerClasses}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Current Market Regime: <strong>{marketRegime.verdict}</strong> — suggested total
            invested exposure is <strong>{marketRegime.recommendedExposureRange}</strong>.
          </span>
        </div>
        <span className="text-[11px] font-medium opacity-90">
          Recommended Heat Cap: ≤ {marketRegime.tone === 'emerald' ? '8%' : marketRegime.tone === 'rose' ? '2%' : '6%'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Inputs column */}
        <div className="lg:col-span-5 space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              1. Pick a Stock &amp; Set Risk Rules
              <Tip glossaryKey="positionSizing" />
            </h3>
            {activeSymObj && onInspectSymbol && (
              <button
                type="button"
                onClick={() => onInspectSymbol(activeSymObj.symbol)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open {activeSymObj.symbol}
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Quick-pick liquid NEPSE symbol */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Quick-Pick Liquid NEPSE Stock (auto-fills Close &amp; ATR14)
            </label>
            <input
              type="text"
              value={symbolSearch}
              onChange={(e) => setSymbolSearch(e.target.value)}
              placeholder="Search symbol, name, or sector (e.g. NABIL, Hydro)..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <select
              value={selectedSymbol}
              onChange={(e) => {
                const found = liquidSymbols.find((s) => s.symbol === e.target.value);
                if (found) applySymbol(found);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {filteredSymbols.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — NPR {s.close.toFixed(1)} | ATR {s.atr14.toFixed(1)} |{' '}
                  {s.aboveSma20 && s.aboveSma50 ? 'Above SMA20/50' : s.aboveSma20 ? 'Above SMA20' : 'Below SMA20'}
                </option>
              ))}
            </select>
            {activeSymObj && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span className="inline-flex items-center gap-1">
                  ATR14: <strong className="text-slate-700 dark:text-slate-200">{activeSymObj.atr14.toFixed(2)}</strong>
                  <Tip glossaryKey="atr" />
                </span>
                <span>
                  Avg Vol 20d:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {activeSymObj.avgVol20.toLocaleString('en-IN')}
                  </strong>
                </span>
                {activeSymObj.rsi14 != null && (
                  <span className="inline-flex items-center gap-1">
                    RSI14: <strong className="text-slate-700 dark:text-slate-200">{activeSymObj.rsi14}</strong>
                    <Tip glossaryKey="rsi14" />
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Capital & Open Heat */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Total Trading Capital (NPR)
              </label>
              <input
                type="number"
                min={1000}
                step={10000}
                value={capitalNpr}
                onChange={(e) => setCapitalNpr(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                Open Portfolio Heat (%)
                <Tip glossaryKey="portfolioHeat" align="right" />
              </label>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={openHeatPct}
                onChange={(e) => setOpenHeatPct(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Risk per trade */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                Risk Per Trade (% of Capital)
                <Tip glossaryKey="riskOfRuin" />
              </label>
              <span
                className={`text-xs font-semibold ${
                  riskPct > 2
                    ? 'text-rose-600 dark:text-rose-400'
                    : riskPct > 1.5
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {riskPct.toFixed(2)}% ({fmtNpr((capitalNpr * riskPct) / 100)})
              </span>
            </div>
            <input
              type="range"
              min={0.25}
              max={5}
              step={0.25}
              value={riskPct}
              onChange={(e) => setRiskPct(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
            <div className="flex flex-wrap gap-1.5">
              {[0.5, 1.0, 1.5, 2.0].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setRiskPct(v)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                    Math.abs(riskPct - v) < 0.01
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {v}%{v === 1.0 ? ' (Safe)' : ''}
                </button>
              ))}
            </div>
            {riskPct > 2 && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Warning: risking over 2% per trade makes a normal losing streak very painful.
              </p>
            )}
          </div>

          {/* Prices */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Entry (NPR)
              </label>
              <input
                type="number"
                min={1}
                step={0.5}
                value={entryPrice}
                onChange={(e) => setEntryPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Stop Loss
              </label>
              <input
                type="number"
                min={1}
                step={0.5}
                value={stopPrice}
                onChange={(e) => setStopPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Target Price
              </label>
              <input
                type="number"
                min={1}
                step={0.5}
                value={targetPrice}
                onChange={(e) => setTargetPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Quick ATR Stop & R Target helpers */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-slate-500 dark:text-slate-400">ATR stop:</span>
              {[1.5, 2.0].map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={!activeSymObj}
                  onClick={() => applyStopAtrMultiple(m)}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
                >
                  {m}× ATR
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-slate-500 dark:text-slate-400">Target:</span>
              {[2, 3, 4].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => applyTargetRMultiple(r)}
                  className="px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                >
                  +{r}R
                </button>
              ))}
            </div>
          </div>

          {/* NEPSE options */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useLot10}
                onChange={(e) => setUseLot10(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Round down to 10-share lot</span>
              <Tip glossaryKey="lotSize" />
            </label>
            <div className="inline-flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                CGT <Tip glossaryKey="cgt" align="right" />
              </span>
              <select
                value={cgtRate}
                onChange={(e) => setCgtRate(Number(e.target.value))}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value={0.075}>7.5% (&lt; 1 yr)</option>
                <option value={0.05}>5.0% (1 yr+)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Results column */}
        <div className="lg:col-span-7 space-y-4">
          {calc.invalid ? (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-6 text-sm text-amber-900 dark:text-amber-200">
              <div className="font-semibold mb-1">Check your Stop Loss price</div>
              Stop Loss must be <strong>below</strong> your Entry price so we can measure your real
              downside risk per share.
            </div>
          ) : (
            <>
              {/* Hero sizing result */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Recommended Share Count
                    </div>
                    <div className="text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white tracking-tight mt-0.5">
                      {calc.shares.toLocaleString('en-IN')}{' '}
                      <span className="text-base font-medium text-slate-500 dark:text-slate-400">
                        shares {activeSymObj ? `of ${activeSymObj.symbol}` : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Total cash needed (incl. NEPSE broker, SEBON 0.015%, DP NPR 25):{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {fmtNpr(calc.buy.total)}
                      </strong>{' '}
                      ({calc.positionPctOfCapital.toFixed(1)}% of capital)
                    </p>
                  </div>
                  <div
                    className={`rounded-xl px-3.5 py-2 text-right border ${
                      calc.rrNet >= 2
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    <div className="text-[11px] font-medium flex items-center justify-end gap-1">
                      Net Reward : Risk
                      <Tip glossaryKey="rewardToRisk" align="right" />
                    </div>
                    <div className="text-2xl font-bold">{calc.rrNet.toFixed(2)}R</div>
                  </div>
                </div>

                {/* Key metric boxes */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Actual Max Loss (1R)
                    </div>
                    <div className="text-sm font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                      -{fmtNpr(calc.actualLossNpr)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {calc.actualRiskPct.toFixed(2)}% of capital
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      True Breakeven
                      <Tip glossaryKey="breakEven" />
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      NPR {fmtPrice(calc.breakevenPrice)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Buy fees: {fmtNpr(calc.buy.fee)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Net Profit at Target
                    </div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        calc.netProfitAtTarget >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {calc.netProfitAtTarget >= 0 ? '+' : ''}
                      {fmtNpr(calc.netProfitAtTarget)}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      After CGT: {fmtNpr(calc.targetExit.cgt)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      Exit Liquidity
                      <Tip glossaryKey="liquidityExitDays" align="right" />
                    </div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        calc.liquidityExitDays == null
                          ? 'text-slate-600 dark:text-slate-300'
                          : calc.liquidityExitDays <= 1
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : calc.liquidityExitDays <= 2
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {calc.liquidityExitDays == null ? 'N/A' : `${calc.liquidityExitDays.toFixed(2)} days`}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      At 20% of daily vol
                    </div>
                  </div>
                </div>

                {/* Safety guardrails */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div
                    className={`rounded-lg border px-3 py-2 flex items-start gap-2 ${
                      calc.projectedHeatPct <= calc.heatCapPct
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-200'
                        : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    {calc.projectedHeatPct <= calc.heatCapPct ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-semibold">
                        Portfolio Heat: {calc.projectedHeatPct.toFixed(2)}% / {calc.heatCapPct}% cap
                      </span>
                      <div className="text-[11px] opacity-90">
                        {calc.projectedHeatPct <= calc.heatCapPct
                          ? 'Safe — even if every open stop hits together, your account survives cleanly.'
                          : 'Too hot! Reduce risk per trade or wait for an existing trade to reach breakeven.'}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`rounded-lg border px-3 py-2 flex items-start gap-2 ${
                      calc.rrNet >= 2
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-200'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    {calc.rrNet >= 2 ? (
                      <TrendingUp className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-semibold">
                        {calc.rrNet >= 2 ? 'Good asymmetric payoff' : 'Payoff is below 2:1 R:R'}
                      </span>
                      <div className="text-[11px] opacity-90">
                        {calc.rrNet >= 2
                          ? '1 winning trade can pay for 2+ small losses — real mathematical edge.'
                          : 'After NEPSE fees and tax, the reward barely beats the risk. Wait for a better entry.'}
                      </div>
                    </div>
                  </div>

                  {calc.exceedsRegimeCap && (
                    <div className="sm:col-span-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <Droplets className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Heads up:</strong> this single trade uses{' '}
                        {calc.positionPctOfCapital.toFixed(1)}% of your account, above the{' '}
                        {marketRegime.maxRecommendedExposurePct}% cap suggested for a{' '}
                        <strong>{marketRegime.verdict}</strong> market. Consider halving your share
                        count.
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Pyramiding / Scale-In Plan */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    2. Pro Pyramiding Scale-In Plan (Never Average Down)
                    <Tip glossaryKey="pyramiding" />
                  </h4>
                </div>
                {coachMode && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Instead of buying all {calc.shares.toLocaleString('en-IN')} shares at once,
                    pros start smaller and only add more shares when the price climbs in their favor.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {calc.pyramid.map((p) => (
                    <div
                      key={p.step}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-1"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {p.step}
                      </div>
                      <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                        {p.shares.toLocaleString('en-IN')} sh
                      </div>
                      <div className="text-[11px] text-slate-700 dark:text-slate-300">
                        Trigger: <strong>NPR {fmtPrice(p.triggerPrice)}</strong>
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {p.stopRule}
                      </div>
                      {coachMode && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                          {p.note}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
