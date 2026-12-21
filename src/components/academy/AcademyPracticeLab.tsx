import React, { useMemo, useState } from 'react';
import { Calculator, ShieldAlert, TrendingUp, Rocket, Scale } from 'lucide-react';
import { computeRiskPositionSize } from '../../utils/paperAnalytics';

type LabId = 'compound' | 'valuation' | 'startup' | 'trading' | 'audit';

export const AcademyPracticeLab: React.FC = () => {
  const [lab, setLab] = useState<LabId>('compound');

  // 1. Compounding
  const [principal, setPrincipal] = useState(200_000);
  const [monthlySip, setMonthlySip] = useState(10_000);
  const [annualReturn, setAnnualReturn] = useState(15);
  const [years, setYears] = useState(15);

  // 2. Valuation
  const [eps, setEps] = useState(32);
  const [bvps, setBvps] = useState(210);
  const [growthPct, setGrowthPct] = useState(14);
  const [discountPct, setDiscountPct] = useState(12.5);
  const [terminalMult, setTerminalMult] = useState(14);
  const [marketPrice, setMarketPrice] = useState(420);

  // 3. Startup
  const [arpu, setArpu] = useState(2500);
  const [gmPct, setGmPct] = useState(78);
  const [churnPct, setChurnPct] = useState(3);
  const [cac, setCac] = useState(18_000);
  const [cashBal, setCashBal] = useState(30_000_000);
  const [monthlyBurn, setMonthlyBurn] = useState(1_200_000);

  // 4. Trading & Risk Sizing
  const [equity, setEquity] = useState(1_000_000);
  const [riskPct, setRiskPct] = useState(1);
  const [winRate, setWinRate] = useState(45);
  const [avgWinR, setAvgWinR] = useState(2.5);
  const [avgLossR, setAvgLossR] = useState(1.0);
  const [entryPrice, setEntryPrice] = useState(500);
  const [stopPrice, setStopPrice] = useState(465);

  // 5. Audit & Forensics
  const [currAssets, setCurrAssets] = useState(150);
  const [currLiab, setCurrLiab] = useState(80);
  const [revenue, setRevenue] = useState(400);
  const [receivables, setReceivables] = useState(55);
  const [netIncome, setNetIncome] = useState(60);
  const [cfo, setCfo] = useState(48);

  const compoundResult = useMemo(() => {
    const pts: Array<{ year: number; total: number; contributed: number }> = [];
    const rMonthly = annualReturn / 100 / 12;
    let bal = Math.max(0, principal);
    let contrib = Math.max(0, principal);
    pts.push({ year: 0, total: bal, contributed: contrib });
    for (let y = 1; y <= years; y++) {
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + rMonthly) + Math.max(0, monthlySip);
        contrib += Math.max(0, monthlySip);
      }
      pts.push({ year: y, total: bal, contributed: contrib });
    }
    const last = pts[pts.length - 1];
    return {
      pts,
      finalValue: Math.round(last.total),
      totalContributed: Math.round(last.contributed),
      compoundingGain: Math.round(last.total - last.contributed),
      ruleOf72: annualReturn > 0 ? Number((72 / annualReturn).toFixed(1)) : 0,
    };
  }, [principal, monthlySip, annualReturn, years]);

  const valuationResult = useMemo(() => {
    const g = growthPct / 100;
    const d = Math.max(0.05, discountPct / 100);
    let pvSum = 0;
    let currEps = eps;
    for (let y = 1; y <= 5; y++) {
      currEps *= 1 + g;
      // assume 50% FCF/dividend proxy during growth phase
      pvSum += (currEps * 0.5) / (1 + d) ** y;
    }
    const terminalVal = (currEps * terminalMult) / (1 + d) ** 5;
    const dcfValue = pvSum + terminalVal;
    const graham = eps > 0 && bvps > 0 ? Math.sqrt(22.5 * eps * bvps) : 0;
    const fairBlend = graham > 0 ? dcfValue * 0.7 + graham * 0.3 : dcfValue;
    const mosPct = fairBlend > 0 ? ((fairBlend - marketPrice) / fairBlend) * 100 : 0;
    const pe = eps > 0 ? marketPrice / eps : 0;
    const peg = growthPct > 0 ? pe / growthPct : 0;
    const verdict =
      mosPct >= 25 ? 'Strong Buy Zone (≥25% MoS)' : mosPct >= 10 ? 'Fair / Accumulate' : mosPct >= -10 ? 'Fully Priced' : 'Overvalued — Wait';
    return { dcfValue, graham, fairBlend, mosPct, pe, peg, verdict };
  }, [eps, bvps, growthPct, discountPct, terminalMult, marketPrice]);

  const startupResult = useMemo(() => {
    const grossProfitMo = arpu * (gmPct / 100);
    const ltv = churnPct > 0 ? grossProfitMo / (churnPct / 100) : 0;
    const ltvCac = cac > 0 ? ltv / cac : 0;
    const paybackMo = grossProfitMo > 0 ? cac / grossProfitMo : 0;
    const runwayMo = monthlyBurn > 0 ? cashBal / monthlyBurn : 999;
    return { grossProfitMo, ltv, ltvCac, paybackMo, runwayMo };
  }, [arpu, gmPct, churnPct, cac, cashBal, monthlyBurn]);

  const tradingResult = useMemo(() => {
    const pWin = winRate / 100;
    const expectancyR = pWin * avgWinR - (1 - pWin) * avgLossR;
    const breakevenWinPct = avgWinR + avgLossR > 0 ? (avgLossR / (avgWinR + avgLossR)) * 100 : 50;
    const sized = computeRiskPositionSize({
      equityNpr: equity,
      riskPct,
      entryPrice,
      stopLoss: stopPrice,
      cashAvailableNpr: equity,
      roundLot10: true,
    });
    return { expectancyR, breakevenWinPct, sized };
  }, [equity, riskPct, winRate, avgWinR, avgLossR, entryPrice, stopPrice]);

  const auditResult = useMemo(() => {
    const currentRatio = currLiab > 0 ? currAssets / currLiab : 0;
    const dso = revenue > 0 ? (receivables / revenue) * 365 : 0;
    const cashConversion = netIncome > 0 ? cfo / netIncome : cfo >= 0 ? 1 : -1;
    const flags: string[] = [];
    if (currentRatio < 1.2) flags.push('Liquidity warning: Current Ratio < 1.2x');
    if (dso > 75) flags.push('Receivables warning: DSO > 75 days (check channel stuffing / collection)');
    if (cashConversion < 0.75) flags.push('Earnings quality warning: Cash Conversion < 0.75x (profit not turning into cash)');
    return { currentRatio, dso, cashConversion, flags };
  }, [currAssets, currLiab, revenue, receivables, netIncome, cfo]);

  const renderCompoundChart = () => {
    const pts = compoundResult.pts;
    const w = 520;
    const h = 160;
    const pad = 28;
    const maxV = Math.max(1, ...pts.map((p) => p.total));
    const xOf = (i: number) => pad + (i / Math.max(1, pts.length - 1)) * (w - pad * 2);
    const yOf = (v: number) => h - pad - (v / maxV) * (h - pad * 1.5);
    const totalPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.total).toFixed(1)}`).join(' ');
    const contribPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.contributed).toFixed(1)}`).join(' ');
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
        <path d={contribPath} fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
        <path d={totalPath} fill="none" stroke="#10b981" strokeWidth="2.5" />
        <text x={pad} y={h - 8} fontSize="10" fill="#64748b">Year 0</text>
        <text x={w - pad} y={h - 8} fontSize="10" textAnchor="end" fill="#64748b">Year {years}</text>
        <text x={pad} y={16} fontSize="10" fill="#10b981">Total Wealth</text>
        <text x={pad + 82} y={16} fontSize="10" fill="#64748b">-- Cash Contributed</text>
      </svg>
    );
  };

  const labs: Array<{ id: LabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'compound', label: 'Compounding & Patience', icon: TrendingUp },
    { id: 'valuation', label: 'DCF & Valuation', icon: Scale },
    { id: 'startup', label: 'Startup Unit Economics', icon: Rocket },
    { id: 'trading', label: 'Expectancy & Risk Size', icon: Calculator },
    { id: 'audit', label: 'Audit Forensics', icon: ShieldAlert },
  ];

  const field = (label: string, value: number, setter: (n: number) => void, step = 1) => (
    <label className="block">
      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{label}</span>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => setter(Number(e.target.value))}
        className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
      />
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
        {labs.map((l) => {
          const Icon = l.icon;
          const active = lab === l.id;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => setLab(l.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {l.label}
            </button>
          );
        })}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        {lab === 'compound' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 grid grid-cols-2 gap-3">
              {field('Initial Capital (NPR)', principal, setPrincipal, 10000)}
              {field('Monthly SIP (NPR)', monthlySip, setMonthlySip, 1000)}
              {field('Annual Return (%)', annualReturn, setAnnualReturn, 0.5)}
              {field('Years', years, (v) => setYears(Math.max(1, Math.min(40, Math.round(v)))), 1)}
            </div>
            <div className="lg:col-span-8 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-3">
                  <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Final Wealth</div>
                  <div className="font-mono font-bold text-sm text-emerald-800 dark:text-emerald-200">
                    Rs {compoundResult.finalValue.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Contributed</div>
                  <div className="font-mono font-bold text-sm">Rs {compoundResult.totalContributed.toLocaleString()}</div>
                </div>
                <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3">
                  <div className="text-[10px] uppercase text-blue-700 dark:text-blue-300">Gain from Time</div>
                  <div className="font-mono font-bold text-sm text-blue-800 dark:text-blue-200">
                    Rs {compoundResult.compoundingGain.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Rule of 72</div>
                  <div className="font-mono font-bold text-sm">{compoundResult.ruleOf72} yrs</div>
                </div>
              </div>
              {renderCompoundChart()}
            </div>
          </div>
        )}

        {lab === 'valuation' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {field('EPS (Rs)', eps, setEps, 1)}
              {field('BVPS (Rs)', bvps, setBvps, 5)}
              {field('5Y Growth (%)', growthPct, setGrowthPct, 0.5)}
              {field('Discount Rate (%)', discountPct, setDiscountPct, 0.5)}
              {field('Exit P/E Mult', terminalMult, setTerminalMult, 1)}
              {field('Market Price (Rs)', marketPrice, setMarketPrice, 5)}
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">5Y DCF Value</div>
                <div className="font-mono font-bold text-base">Rs {valuationResult.dcfValue.toFixed(0)}</div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Graham Number</div>
                <div className="font-mono font-bold text-base">Rs {valuationResult.graham.toFixed(0)}</div>
              </div>
              <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3">
                <div className="text-[10px] uppercase text-blue-700 dark:text-blue-300">Blended Fair Value</div>
                <div className="font-mono font-bold text-base text-blue-800 dark:text-blue-200">
                  Rs {valuationResult.fairBlend.toFixed(0)}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Margin of Safety</div>
                <div className={`font-mono font-bold text-base ${valuationResult.mosPct >= 20 ? 'text-emerald-600' : valuationResult.mosPct < 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                  {valuationResult.mosPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">P/E · PEG</div>
                <div className="font-mono font-bold text-base">
                  {valuationResult.pe.toFixed(1)}x · {valuationResult.peg.toFixed(2)}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-3 flex flex-col justify-center">
                <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Verdict</div>
                <div className="font-semibold text-xs text-emerald-800 dark:text-emerald-200">{valuationResult.verdict}</div>
              </div>
            </div>
          </div>
        )}

        {lab === 'startup' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {field('ARPU / mo (Rs)', arpu, setArpu, 100)}
              {field('Gross Margin (%)', gmPct, setGmPct, 1)}
              {field('Monthly Churn (%)', churnPct, setChurnPct, 0.5)}
              {field('CAC (Rs)', cac, setCac, 500)}
              {field('Cash Balance (Rs)', cashBal, setCashBal, 500000)}
              {field('Net Burn / mo (Rs)', monthlyBurn, setMonthlyBurn, 100000)}
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">LTV</div>
                <div className="font-mono font-bold text-base">Rs {Math.round(startupResult.ltv).toLocaleString()}</div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">LTV : CAC</div>
                <div className={`font-mono font-bold text-base ${startupResult.ltvCac >= 3 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {startupResult.ltvCac.toFixed(2)}×
                </div>
                <div className="text-[10px] text-slate-500">Target ≥ 3.0×</div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">CAC Payback</div>
                <div className="font-mono font-bold text-base">{startupResult.paybackMo.toFixed(1)} mo</div>
                <div className="text-[10px] text-slate-500">Target ≤ 12 mo</div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Runway</div>
                <div className={`font-mono font-bold text-base ${startupResult.runwayMo >= 18 ? 'text-emerald-600' : startupResult.runwayMo < 10 ? 'text-rose-600' : 'text-amber-600'}`}>
                  {startupResult.runwayMo.toFixed(1)} mo
                </div>
                <div className="text-[10px] text-slate-500">Safe ≥ 18 mo</div>
              </div>
            </div>
          </div>
        )}

        {lab === 'trading' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {field('Account Equity (Rs)', equity, setEquity, 50000)}
              {field('Risk / Trade (%)', riskPct, setRiskPct, 0.25)}
              {field('Win Rate (%)', winRate, setWinRate, 1)}
              {field('Avg Win (R)', avgWinR, setAvgWinR, 0.1)}
              {field('Avg Loss (R)', avgLossR, setAvgLossR, 0.1)}
              {field('Entry Price', entryPrice, setEntryPrice, 5)}
              {field('Stop-Loss', stopPrice, setStopPrice, 5)}
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Expectancy / Trade</div>
                <div className={`font-mono font-bold text-base ${tradingResult.expectancyR > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {tradingResult.expectancyR > 0 ? '+' : ''}{tradingResult.expectancyR.toFixed(2)}R
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Breakeven Win%</div>
                <div className="font-mono font-bold text-base">{tradingResult.breakevenWinPct.toFixed(1)}%</div>
              </div>
              <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 p-3">
                <div className="text-[10px] uppercase text-blue-700 dark:text-blue-300">10-Kitta Position</div>
                <div className="font-mono font-bold text-base text-blue-800 dark:text-blue-200">
                  {tradingResult.sized.shares} kitta
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-[10px] uppercase text-slate-500">Total Debit (+Fees)</div>
                <div className="font-mono font-bold text-sm">Rs {tradingResult.sized.totalDebitNpr.toLocaleString()}</div>
              </div>
              <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3">
                <div className="text-[10px] uppercase text-rose-700 dark:text-rose-300">Exact Max Loss</div>
                <div className="font-mono font-bold text-sm text-rose-700 dark:text-rose-300">
                  Rs {tradingResult.sized.maxLossNpr.toLocaleString()} ({tradingResult.sized.riskPctOfEquity}%)
                </div>
              </div>
            </div>
          </div>
        )}

        {lab === 'audit' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {field('Current Assets (Cr)', currAssets, setCurrAssets, 5)}
              {field('Current Liab (Cr)', currLiab, setCurrLiab, 5)}
              {field('Revenue (Cr)', revenue, setRevenue, 10)}
              {field('Receivables (Cr)', receivables, setReceivables, 5)}
              {field('Net Income (Cr)', netIncome, setNetIncome, 5)}
              {field('Operating CF (Cr)', cfo, setCfo, 5)}
            </div>
            <div className="lg:col-span-7 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Current Ratio</div>
                  <div className={`font-mono font-bold text-base ${auditResult.currentRatio >= 1.5 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {auditResult.currentRatio.toFixed(2)}×
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-[10px] uppercase text-slate-500">DSO (Days)</div>
                  <div className={`font-mono font-bold text-base ${auditResult.dso <= 60 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {auditResult.dso.toFixed(0)} d
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-[10px] uppercase text-slate-500">CFO / Net Income</div>
                  <div className={`font-mono font-bold text-base ${auditResult.cashConversion >= 0.85 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {auditResult.cashConversion.toFixed(2)}×
                  </div>
                </div>
              </div>
              {auditResult.flags.length === 0 ? (
                <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-3 text-emerald-700 dark:text-emerald-300">
                  Clean forensic snapshot: liquidity, receivables collection, and cash conversion look healthy.
                </div>
              ) : (
                <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 space-y-1 text-rose-700 dark:text-rose-300">
                  {auditResult.flags.map((f) => (
                    <div key={f}>• {f}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
