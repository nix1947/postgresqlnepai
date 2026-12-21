import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  DAILY_ROUTINE_STEPS,
  EDGE_RISK_GLOSSARY_LIST,
  EXPECTANCY_PRESETS,
  GLOSSARY_CATEGORIES,
  type GlossaryCategory,
} from '../../data/edgeRiskGlossary';

const ROUTINE_STORAGE_KEY = 'nepse_edge_risk_daily_routine_v1';

interface LearnTermsAndSimPanelProps {
  coachMode: boolean;
}

export const LearnTermsAndSimPanel: React.FC<LearnTermsAndSimPanelProps> = ({ coachMode }) => {
  // Glossary search & category filter
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | GlossaryCategory>('All');

  // Interactive Expectancy Simulator
  const [winRatePct, setWinRatePct] = useState(40);
  const [avgWinR, setAvgWinR] = useState(3.0);
  const [avgLossR, setAvgLossR] = useState(1.0);
  const [riskPct, setRiskPct] = useState(1.0);
  const [tradesCount, setTradesCount] = useState(40);

  // Daily 15-Minute Routine Checklist (persisted per day in localStorage)
  const todayKey = new Date().toISOString().slice(0, 10);
  const [checkedSteps, setCheckedSteps] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(ROUTINE_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { date?: string; done?: string[] };
      if (parsed.date === todayKey && Array.isArray(parsed.done)) return parsed.done;
      return [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        ROUTINE_STORAGE_KEY,
        JSON.stringify({ date: todayKey, done: checkedSteps })
      );
    } catch {
      // ignore storage errors
    }
  }, [checkedSteps, todayKey]);

  const toggleRoutineStep = (id: string) => {
    setCheckedSteps((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const resetRoutine = () => setCheckedSteps([]);

  const filteredGlossary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return EDGE_RISK_GLOSSARY_LIST.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.shortLabel.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const sim = useMemo(() => {
    const pWin = winRatePct / 100;
    const pLoss = 1 - pWin;
    const expectancyR = pWin * avgWinR - pLoss * avgLossR;
    const totalExpectedR = expectancyR * tradesCount;
    const winTotalR = pWin * tradesCount * avgWinR;
    const lossTotalAbsR = pLoss * tradesCount * avgLossR;
    const profitFactor = lossTotalAbsR > 0 ? winTotalR / lossTotalAbsR : winTotalR > 0 ? Infinity : 0;

    // Approximate account growth using simple compounding per trade
    const approxGrowthPct =
      expectancyR >= 0
        ? (Math.pow(1 + (expectancyR * riskPct) / 100, tradesCount) - 1) * 100
        : (Math.pow(Math.max(0.05, 1 + (expectancyR * riskPct) / 100), tradesCount) - 1) * 100;

    // Rough worst-streak guidance (6 losses in a row)
    const sixLossAccountLeftPct = Math.pow(Math.max(0, 1 - (riskPct * avgLossR) / 100), 6) * 100;
    const sixLossDrawdownPct = 100 - sixLossAccountLeftPct;

    let verdictLabel = 'Winning Mathematical Edge';
    let verdictTone: 'emerald' | 'amber' | 'rose' = 'emerald';
    let verdictNote =
      'Even without predicting every move, this math grows your capital steadily over dozens of trades.';

    if (expectancyR <= 0) {
      verdictLabel = 'Losing Math (Negative Expectancy)';
      verdictTone = 'rose';
      verdictNote =
        'No matter how good it feels to win often, this setup loses money over time. Raise Reward-to-Risk or cut losses faster.';
    } else if (expectancyR < 0.25) {
      verdictLabel = 'Thin Edge (Needs Strict Discipline)';
      verdictTone = 'amber';
      verdictNote =
        'Positive, but NEPSE broker fees and CGT can eat thin edges quickly. Aim for +0.30R or higher.';
    }

    return {
      expectancyR,
      totalExpectedR,
      profitFactor,
      approxGrowthPct,
      sixLossDrawdownPct,
      verdictLabel,
      verdictTone,
      verdictNote,
    };
  }, [avgLossR, avgWinR, riskPct, tradesCount, winRatePct]);

  return (
    <div className="space-y-6">
      {coachMode && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Learn By Doing: </span>
            You don&apos;t need to memorize Wall Street jargon to trade well. Try the sliders below
            to see the single biggest secret of profitable trading, tick off the 15-minute daily
            routine, and look up any term in plain English whenever you see it.
          </div>
        </div>
      )}

      {/* Mini Expectancy Simulator */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Interactive Expectancy Simulator (Why 40% Win Rate Beats 70%)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Drag the sliders or click a preset to watch how Win Rate and win size combine into
              long-term profit.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EXPECTANCY_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setWinRatePct(preset.winRatePct);
                  setAvgWinR(preset.avgWinR);
                  setAvgLossR(preset.avgLossR);
                  setRiskPct(preset.riskPct);
                }}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                title={preset.description}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-6 space-y-3.5">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Win Rate (how often you are right)
                </span>
                <span className="font-bold text-slate-900 dark:text-white">{winRatePct}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={85}
                step={1}
                value={winRatePct}
                onChange={(e) => setWinRatePct(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Average Win Size (in R)
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  +{avgWinR.toFixed(1)}R
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={5.0}
                step={0.1}
                value={avgWinR}
                onChange={(e) => setAvgWinR(Number(e.target.value))}
                className="w-full accent-emerald-600"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Average Loss Size (in R — keep near 1.0R!)
                </span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  -{avgLossR.toFixed(1)}R
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={3.5}
                step={0.1}
                value={avgLossR}
                onChange={(e) => setAvgLossR(Number(e.target.value))}
                className="w-full accent-rose-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Risk / Trade
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {riskPct.toFixed(1)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={5.0}
                  step={0.5}
                  value={riskPct}
                  onChange={(e) => setRiskPct(Number(e.target.value))}
                  className="w-full accent-amber-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Trades Simulated
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">{tradesCount}</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={tradesCount}
                  onChange={(e) => setTradesCount(Number(e.target.value))}
                  className="w-full accent-slate-600"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <div
              className={`rounded-xl border p-4 ${
                sim.verdictTone === 'emerald'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : sim.verdictTone === 'amber'
                  ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30'
                  : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30'
              }`}
            >
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {sim.verdictLabel}
              </div>
              <div className="grid grid-cols-3 gap-3 mt-2">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Expectancy / Trade
                  </div>
                  <div
                    className={`text-2xl font-bold ${
                      sim.expectancyR > 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {sim.expectancyR > 0 ? '+' : ''}
                    {sim.expectancyR.toFixed(2)}R
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Profit Factor
                  </div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-white">
                    {Number.isFinite(sim.profitFactor) ? sim.profitFactor.toFixed(2) : '∞'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    After {tradesCount} Trades
                  </div>
                  <div
                    className={`text-2xl font-bold ${
                      sim.totalExpectedR >= 0
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {sim.totalExpectedR >= 0 ? '+' : ''}
                    {sim.totalExpectedR.toFixed(1)}R
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 mt-2.5 leading-relaxed">
                {sim.verdictNote}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Illustrative Account Change
                </div>
                <div
                  className={`text-lg font-bold mt-0.5 ${
                    sim.approxGrowthPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {sim.approxGrowthPct >= 0 ? '+' : ''}
                  {sim.approxGrowthPct.toFixed(1)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Before fees/taxes (educational math only)
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  6 Losses in a Row Drawdown
                </div>
                <div
                  className={`text-lg font-bold mt-0.5 ${
                    sim.sixLossDrawdownPct <= 10
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : sim.sixLossDrawdownPct <= 20
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  -{sim.sixLossDrawdownPct.toFixed(1)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {sim.sixLossDrawdownPct <= 10
                    ? 'Very safe & easy to recover.'
                    : 'Painful — lower your Risk % per trade!'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Daily 15-Minute Trading Routine Checklist */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily 15-Minute Trading Routine ({checkedSteps.length}/{DAILY_ROUTINE_STEPS.length} done today)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Follow this exact order every market evening so discipline replaces emotion. Saved
              automatically for today ({todayKey}).
            </p>
          </div>
          <button
            type="button"
            onClick={resetRoutine}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset today
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {DAILY_ROUTINE_STEPS.map((step) => {
            const done = checkedSteps.includes(step.id);
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleRoutineStep(step.id)}
                className={`text-left rounded-xl border p-3.5 transition-all flex items-start gap-3 ${
                  done
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-blue-300 dark:hover:border-blue-700'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-xs font-semibold ${
                        done
                          ? 'text-emerald-800 dark:text-emerald-200 line-through'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {step.order}. {step.title}
                    </span>
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                      {step.minutes}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {step.plainEnglishWhy}
                  </p>
                  <div className="text-[10px] font-medium text-blue-700 dark:text-blue-400">
                    Where: {step.whereInApp}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Plain-English Searchable Glossary */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Plain-English Trading Dictionary ({filteredGlossary.length} terms)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Every technical term used in this lab explained simply with real NEPSE / NPR
              examples.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search term (e.g. ATR, Heat, R-Multiple)..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {GLOSSARY_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                category === cat
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredGlossary.map((entry) => (
            <div
              key={entry.key}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {entry.term}
                  </h4>
                  <p className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
                    {entry.shortLabel}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                  {entry.category}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {entry.body}
              </p>
              <div className="rounded-lg bg-white dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong className="text-blue-700 dark:text-blue-400">NEPSE Example: </strong>
                {entry.example}
              </div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                Rule to remember: {entry.actionRule}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
