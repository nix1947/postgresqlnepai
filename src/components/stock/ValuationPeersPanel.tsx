import React from 'react';
import { Scale, Users } from 'lucide-react';
import type { ExplorerOverviewResponse } from '../../types/fundamental';
import type { EquityDossierAnalysis } from '../../utils/stockDossierEngine';

interface ValuationPeersPanelProps {
  symbol: string;
  dossier: EquityDossierAnalysis;
  sectorBenchmark: ExplorerOverviewResponse['sectorBenchmark'] | null | undefined;
  onSelectSymbol: (sym: string) => void;
  onOpenValuation: (sym: string) => void;
}

function fmtRs(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `Rs ${v.toFixed(digits)}`;
}

function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtNum(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

export const ValuationPeersPanel: React.FC<ValuationPeersPanelProps> = ({
  symbol,
  dossier,
  sectorBenchmark,
  onSelectSymbol,
  onOpenValuation,
}) => {
  const { valuation } = dossier;
  const avg = sectorBenchmark?.averages ?? null;
  const peers = sectorBenchmark?.topPeers ?? [];

  return (
    <div className="space-y-4">
      {/* Valuation Overview & Reverse Valuation */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Valuation Suite &amp; Reverse-Valuation Check</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{valuation.summary}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenValuation(symbol)}
            className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Open DCF / Pricing Model
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums">
          {[
            {
              label: 'Live P/E (Filing)',
              val: `${fmtNum(valuation.livePe, 1, 'x')}`,
              sub: valuation.reportedPe !== null ? `Filing ${valuation.reportedPe.toFixed(1)}x` : undefined,
            },
            {
              label: 'Live P/B (Filing)',
              val: `${fmtNum(valuation.livePb, 2, 'x')}`,
              sub: valuation.reportedPb !== null ? `Filing ${valuation.reportedPb.toFixed(2)}x` : undefined,
            },
            {
              label: 'Graham Number',
              val: fmtRs(valuation.grahamNumber, 0),
              sub: valuation.grahamUpsidePct !== null ? fmtSignedPct(valuation.grahamUpsidePct, 1) : undefined,
            },
            {
              label: 'Composite Fair Value',
              val: fmtRs(valuation.compositeFairValue, 0),
              sub: valuation.marginOfSafetyPct !== null ? `MoS ${fmtSignedPct(valuation.marginOfSafetyPct, 1)}` : undefined,
            },
            {
              label: `Earnings Yield vs ${valuation.fdRatePct.toFixed(1)}% FD`,
              val: fmtNum(valuation.earningsYieldPct, 1, '%'),
              sub: valuation.fdSpreadPp !== null ? `Spread ${valuation.fdSpreadPp >= 0 ? '+' : ''}${valuation.fdSpreadPp.toFixed(2)} pp` : undefined,
            },
            {
              label: 'Implied EPS @ 15x',
              val: fmtRs(valuation.impliedEpsAt15x, 1),
              sub: valuation.impliedRoeAtCurrentPbPct !== null ? `Implied ROE ~${valuation.impliedRoeAtCurrentPbPct.toFixed(1)}%` : undefined,
            },
          ].map((item) => (
            <div
              key={item.label}
              className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
            >
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                {item.label}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {item.val}
              </div>
              {item.sub && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.sub}</div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Bear / Base / Bull Sensitivity Matrices */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              P/E Multiple Sensitivity (EPS {fmtRs(valuation.eps, 2)})
            </span>
            <span className="font-mono text-slate-500">
              Sector Avg {fmtNum(valuation.sectorAvgPe, 1, 'x')}
            </span>
          </div>
          {valuation.peScenarios.length > 0 ? (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">Scenario</th>
                  <th className="text-right px-4 py-2 font-semibold">P/E</th>
                  <th className="text-right px-4 py-2 font-semibold">Implied Price</th>
                  <th className="text-right px-4 py-2 font-semibold">vs LTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {valuation.peScenarios.map((sc) => (
                  <tr key={sc.label}>
                    <td className="px-4 py-2 font-sans font-medium text-slate-800 dark:text-slate-200">
                      {sc.label}
                    </td>
                    <td className="px-4 py-2 text-right">{sc.multiple.toFixed(0)}x</td>
                    <td className="px-4 py-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                      {fmtRs(sc.impliedPrice, 0)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-semibold ${
                        (sc.upsidePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtSignedPct(sc.upsidePct, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-xs text-slate-500 text-center">
              Requires positive annualized EPS to compute P/E bands.
            </div>
          )}
        </section>

        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              P/B Multiple Sensitivity (BVPS {fmtRs(valuation.bvps, 1)})
            </span>
            <span className="font-mono text-slate-500">
              Sector Avg {fmtNum(valuation.sectorAvgPb, 2, 'x')}
            </span>
          </div>
          {valuation.pbScenarios.length > 0 ? (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">Scenario</th>
                  <th className="text-right px-4 py-2 font-semibold">P/B</th>
                  <th className="text-right px-4 py-2 font-semibold">Implied Price</th>
                  <th className="text-right px-4 py-2 font-semibold">vs LTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {valuation.pbScenarios.map((sc) => (
                  <tr key={sc.label}>
                    <td className="px-4 py-2 font-sans font-medium text-slate-800 dark:text-slate-200">
                      {sc.label}
                    </td>
                    <td className="px-4 py-2 text-right">{sc.multiple.toFixed(1)}x</td>
                    <td className="px-4 py-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                      {fmtRs(sc.impliedPrice, 0)}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-semibold ${
                        (sc.upsidePct ?? 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtSignedPct(sc.upsidePct, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-xs text-slate-500 text-center">
              Requires positive BVPS to compute P/B bands.
            </div>
          )}
        </section>
      </div>

      {/* Sector Peer Comparison Table */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>
              Sector Peer Comparison — {dossier.sector}
              {sectorBenchmark?.rankInSector
                ? ` (Rank #${sectorBenchmark.rankInSector}/${sectorBenchmark.rankedTotal})`
                : ''}
            </span>
          </h3>
          {avg && (
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {avg.peerCountWithFundamentals} peers with filings
            </span>
          )}
        </div>

        {peers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Script</th>
                  <th className="text-right px-3 py-2 font-semibold">LTP</th>
                  <th className="text-right px-3 py-2 font-semibold">Score</th>
                  <th className="text-right px-3 py-2 font-semibold">EPS</th>
                  <th className="text-right px-3 py-2 font-semibold">ROE %</th>
                  <th className="text-right px-3 py-2 font-semibold">P/E</th>
                  <th className="text-right px-3 py-2 font-semibold">P/B</th>
                  <th className="text-right px-3 py-2 font-semibold">MoS %</th>
                  <th className="text-left px-3 py-2 font-semibold">Verdict</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {peers.map((p) => {
                  const isActive = p.symbol === symbol;
                  return (
                    <tr
                      key={p.symbol}
                      className={
                        isActive
                          ? 'bg-blue-50/80 dark:bg-blue-950/35 font-semibold'
                          : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="px-3 py-2 text-left">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol(p.symbol)}
                          className="text-blue-600 dark:text-blue-400 hover:underline font-bold"
                        >
                          {p.symbol}
                        </button>
                        {isActive && (
                          <span className="ml-1.5 font-sans text-[10px] text-slate-500">
                            (Active)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.ltp, 1)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.overallScore, 1)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.eps, 2)}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.roePct, 1, '%')}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.pe, 1, 'x')}</td>
                      <td className="px-3 py-2 text-right">{fmtNum(p.pb, 2, 'x')}</td>
                      <td
                        className={`px-3 py-2 text-right ${
                          (p.marginOfSafetyPct ?? -1) >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {fmtSignedPct(p.marginOfSafetyPct, 1)}
                      </td>
                      <td className="px-3 py-2 font-sans text-[11px] text-slate-700 dark:text-slate-300">
                        {p.verdict}
                      </td>
                    </tr>
                  );
                })}
                {avg && (
                  <tr className="bg-slate-50 dark:bg-slate-950 font-semibold text-slate-700 dark:text-slate-300 border-t border-slate-200 dark:border-slate-700">
                    <td className="px-3 py-2 font-sans">Sector Avg</td>
                    <td className="px-3 py-2 text-right">—</td>
                    <td className="px-3 py-2 text-right">{fmtNum(avg.avgOverallScore, 1)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(avg.avgEps, 2)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(avg.avgRoePct, 1, '%')}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(avg.avgPe, 1, 'x')}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(avg.avgPb, 2, 'x')}</td>
                    <td className="px-3 py-2 text-right">{fmtSignedPct(avg.avgMosPct, 1)}</td>
                    <td className="px-3 py-2 font-sans text-[11px] text-slate-500">
                      {avg.avgNplPct !== null ? `Avg NPL ${avg.avgNplPct.toFixed(2)}%` : 'Benchmark'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-xs text-slate-500 text-center">
            No sector peers ranked for {dossier.sector}.
          </div>
        )}
      </section>
    </div>
  );
};
