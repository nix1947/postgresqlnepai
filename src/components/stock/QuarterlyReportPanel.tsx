import React, { useMemo, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, Search } from 'lucide-react';
import type { Q4ThreeYearBenchmark } from '../../types/fundamental';
import type { EquityDossierAnalysis, SectorKpiItem } from '../../utils/stockDossierEngine';

interface CompanyComprehensiveLite {
  profile: Record<string, unknown> | null;
  dividends: Array<Record<string, unknown>>;
  rightShares: Array<Record<string, unknown>>;
  agms: Array<Record<string, unknown>>;
}

interface QuarterlyReportPanelProps {
  symbol: string;
  dossier: EquityDossierAnalysis;
  q4: Q4ThreeYearBenchmark | null;
  comprehensive: CompanyComprehensiveLite | null;
  loadingDeep: boolean;
  hasNonOperatingCaution?: boolean;
  cautionMessage?: string | null;
  onOpenFinancialsVault: (symbol: string) => void;
  onOpenValuation: (symbol: string) => void;
}

function statusTextClass(status: SectorKpiItem['status']): string {
  switch (status) {
    case 'Strong':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Constructive':
      return 'text-blue-700 dark:text-blue-400';
    case 'Watch':
      return 'text-amber-700 dark:text-amber-400';
    case 'Risk':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function fmtNum(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}${suffix}`;
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asStr(v: unknown, fallback = '—'): string {
  if (v === null || v === undefined || v === '') return fallback;
  return String(v);
}

export const QuarterlyReportPanel: React.FC<QuarterlyReportPanelProps> = ({
  symbol,
  dossier,
  q4,
  comprehensive,
  loadingDeep,
  hasNonOperatingCaution,
  cautionMessage,
  onOpenFinancialsVault,
  onOpenValuation,
}) => {
  const [selectedTabIdx, setSelectedTabIdx] = useState<number>(0);
  const [lineQuery, setLineQuery] = useState<string>('');
  const [onlyKeyRows, setOnlyKeyRows] = useState<boolean>(false);

  const safeIdx = selectedTabIdx < dossier.tabs.length ? selectedTabIdx : 0;
  const activeTab = dossier.tabs[safeIdx] ?? null;

  const filteredRows = useMemo(() => {
    if (!activeTab) return [];
    const q = lineQuery.trim().toUpperCase();
    return activeTab.rows.filter((r) => {
      if (onlyKeyRows && !r.isTotalOrKey) return false;
      if (q && !r.particulars.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [activeTab, lineQuery, onlyKeyRows]);

  const { highlights, dupont } = dossier;

  return (
    <div className="space-y-4">
      {/* Quarterly Headline Summary */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              Latest Quarterly Financial Report — {dossier.periodLabel ?? 'Not Indexed'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {dossier.sector} ({dossier.sectorGroup})
              {highlights.impliedParValue && highlights.impliedParValue !== 100
                ? ` · Par Value ~Rs ${highlights.impliedParValue}`
                : ''}
              {dossier.annualizationFactor > 1
                ? ` · Annualized ×${dossier.annualizationFactor === 4 ? '4' : dossier.annualizationFactor.toFixed(2)} for ratio checks`
                : ''}
              {dossier.tabs.length > 0
                ? ` · ${dossier.tabs.reduce((a, t) => a + t.rows.length, 0)} audited line items`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onOpenValuation(symbol)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Pricing Sandbox
            </button>
            <button
              type="button"
              onClick={() => onOpenFinancialsVault(symbol)}
              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Full Quarterly Vault
            </button>
          </div>
        </div>

        {(hasNonOperatingCaution && cautionMessage) || dupont.divergenceNote ? (
          <div className="px-3.5 py-2.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            {hasNonOperatingCaution && cautionMessage && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cautionMessage}</span>
              </div>
            )}
            {dupont.divergenceNote && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Data Sanity Check: {dupont.divergenceNote}</span>
              </div>
            )}
          </div>
        ) : null}

        {/* Core 6-Metric Quarterly Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono tabular-nums">
          {[
            { label: 'Operating Revenue', val: highlights.revenueCr !== null ? `Rs ${highlights.revenueCr.toFixed(2)} Cr` : '—' },
            { label: 'Net Profit (Qtr)', val: highlights.netProfitCr !== null ? `Rs ${highlights.netProfitCr.toFixed(2)} Cr` : '—' },
            {
              label: 'Net Margin',
              val: fmtNum(highlights.netMarginPct, 1, '%'),
              sub: highlights.ebitdaMarginPct !== null ? `EBITDA ${highlights.ebitdaMarginPct.toFixed(1)}%` : undefined,
            },
            { label: 'EPS (Annualized)', val: highlights.reportedEps !== null ? `Rs ${highlights.reportedEps.toFixed(2)}` : '—' },
            { label: 'BVPS (Net Worth)', val: highlights.bvps !== null ? `Rs ${highlights.bvps.toFixed(2)}` : '—' },
            {
              label: 'ROE / Calc ROA',
              val: `${fmtNum(highlights.roePct, 1, '%')} / ${fmtNum(highlights.computedRoaPct ?? highlights.roaPct, 1, '%')}`,
            },
          ].map((m) => (
            <div
              key={m.label}
              className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
            >
              <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                {m.label}
              </div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">{m.val}</div>
              {m.sub && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{m.sub}</div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Sector-Specific KPIs + DuPont ROE Breakdown */}
      {(dossier.sectorKpis.length > 0 || dupont.available) && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <section className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                {dossier.sectorGroup} Health &amp; Regulatory KPIs
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                {dossier.sectorKpis.length} metrics
              </span>
            </div>
            {dossier.sectorKpis.length > 0 ? (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {dossier.sectorKpis.map((k) => (
                  <div
                    key={k.key}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {k.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {k.benchmark}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {k.value}
                      </div>
                      <div className={`text-[10px] font-semibold ${statusTextClass(k.status)}`}>
                        {k.status}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No sector-specific filing metrics indexed for {symbol}.
              </p>
            )}
          </section>

          <section className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                DuPont 3-Factor ROE Breakdown
              </h3>
              <span className="text-[11px] text-slate-500">{dupont.basisLabel}</span>
            </div>

            {dupont.available ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-center">
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                    <div className="font-sans text-[10px] text-slate-500">Net Margin</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {fmtNum(dupont.netMarginPct, 1, '%')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                    <div className="font-sans text-[10px] text-slate-500">Asset Turn</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {fmtNum(dupont.assetTurnover, 2, 'x')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                    <div className="font-sans text-[10px] text-slate-500">Equity Mult.</div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {fmtNum(dupont.equityMultiplier, 2, 'x')}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono tabular-nums">
                  <span className="font-sans text-slate-600 dark:text-slate-300">
                    Computed ROE / Reported ROE
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {fmtNum(dupont.computedAnnualizedRoePct, 1, '%')} /{' '}
                    {fmtNum(dupont.reportedRoePct, 1, '%')}
                  </span>
                </div>

                <div className="p-3 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono tabular-nums">
                  <span className="font-sans text-slate-600 dark:text-slate-300">
                    Computed ROA / Reported ROA
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {fmtNum(dupont.computedAnnualizedRoaPct, 2, '%')} /{' '}
                    {fmtNum(dupont.reportedRoaPct, 2, '%')}
                  </span>
                </div>

                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {dupont.dominantDriver}
                </p>

                {highlights.ociCr !== null && highlights.totalComprehensiveCr !== null && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="font-sans text-slate-500">
                      OCI / Total Comprehensive Income
                    </span>
                    <span
                      className={
                        highlights.ociCr < 0
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {highlights.ociCr >= 0 ? '+' : ''}
                      {highlights.ociCr.toFixed(2)} / {highlights.totalComprehensiveCr.toFixed(2)} Cr
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Requires Revenue, Net Profit, Total Assets, and Total Equity from the quarterly filing.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Full Parsed Quarterly Financial Statement Explorer */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Full Statement Line Items ({dossier.periodLabel ?? 'No Filing'})</span>
            </h3>
            {activeTab && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeTab.unitNote} · Hover any value to inspect original filing number
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={lineQuery}
                onChange={(e) => setLineQuery(e.target.value)}
                placeholder="Filter line item…"
                className="pl-7 pr-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-40"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyKeyRows}
                onChange={(e) => setOnlyKeyRows(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Key totals only</span>
            </label>
          </div>
        </div>

        {dossier.tabs.length > 0 ? (
          <>
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center gap-1.5 text-xs">
              {dossier.tabs.map((t, idx) => (
                <button
                  key={t.tab}
                  type="button"
                  onClick={() => setSelectedTabIdx(idx)}
                  className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                    idx === safeIdx
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {t.label} ({t.rows.length})
                </button>
              ))}
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Particulars</th>
                    <th className="text-right px-4 py-2 font-semibold">Normalized</th>
                    <th className="text-right px-4 py-2 font-semibold">
                      {activeTab?.tab.toUpperCase().includes('BALANCE')
                        ? '% of Assets'
                        : activeTab?.tab.toUpperCase().includes('PROFIT')
                          ? '% of Rev'
                          : 'Raw Filing'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                        No statement lines match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => (
                      <tr
                        key={row.id}
                        className={
                          row.isTotalOrKey
                            ? 'bg-slate-50/80 dark:bg-slate-800/35 font-semibold'
                            : 'hover:bg-slate-50/40 dark:hover:bg-slate-800/20'
                        }
                      >
                        <td className="px-4 py-1.5 text-slate-800 dark:text-slate-200">
                          {row.particulars}
                        </td>
                        <td
                          title={`Raw filing: ${row.rawValue}`}
                          className="px-4 py-1.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap"
                        >
                          {row.displayValue}
                        </td>
                        <td className="px-4 py-1.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {row.commonSizePct !== null
                            ? `${row.commonSizePct.toFixed(1)}%`
                            : row.rawValue}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="p-6 text-xs text-slate-500 text-center">
            No quarterly statement lines indexed in the local database for {symbol} yet.
          </div>
        )}
      </section>

      {/* Multi-Year Q4 Trajectory (if loaded) */}
      {q4 && q4.historyPoints.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
              Multi-Year Q4 Trajectory ({q4.basisLabel})
            </span>
            <span className="font-mono text-slate-500 tabular-nums">
              {q4.historyPoints.length} fiscal years
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Period</th>
                  <th className="text-right px-3 py-2 font-semibold">EPS</th>
                  <th className="text-right px-3 py-2 font-semibold">Revenue (Cr)</th>
                  <th className="text-right px-3 py-2 font-semibold">Op Profit (Cr)</th>
                  <th className="text-right px-3 py-2 font-semibold">Net Profit (Cr)</th>
                  <th className="text-right px-3 py-2 font-semibold">ROE %</th>
                  <th className="text-right px-3 py-2 font-semibold">BVPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {q4.historyPoints.map((pt) => (
                  <tr key={pt.periodLabel}>
                    <td className="px-3 py-2 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {pt.periodLabel}
                    </td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.eps, 2)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.revenueCr, 1)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.operatingProfitCr, 1)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.netProfitCr, 1)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.roePct, 1, '%')}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(pt.bvps, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Shareholding & Dividends (when archived) */}
      {!loadingDeep &&
        comprehensive &&
        (comprehensive.profile || comprehensive.dividends.length > 0) && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {comprehensive.profile && (
              <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  Capital Structure &amp; Shareholding
                </h3>
                <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
                  <div>
                    <span className="font-sans text-[11px] text-slate-500 block">
                      Paid-Up Capital
                    </span>
                    <span className="font-semibold">
                      {asNum(comprehensive.profile.paid_up_capital) !== null
                        ? `Rs ${((asNum(comprehensive.profile.paid_up_capital) ?? 0) / 1e7).toFixed(2)} Cr`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-500 block">
                      Listed Shares
                    </span>
                    <span className="font-semibold">
                      {asNum(comprehensive.profile.listed_shares)?.toLocaleString('en-US') ?? '—'}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-500 block">
                      Promoter / Public
                    </span>
                    <span className="font-semibold">
                      {fmtNum(asNum(comprehensive.profile.promoter_holding_pct), 1, '%')} /{' '}
                      {fmtNum(asNum(comprehensive.profile.public_holding_pct), 1, '%')}
                    </span>
                  </div>
                  <div>
                    <span className="font-sans text-[11px] text-slate-500 block">Par Value</span>
                    <span className="font-semibold">
                      Rs {(asNum(comprehensive.profile.par_value) ?? 100).toFixed(0)}
                    </span>
                  </div>
                </div>
              </section>
            )}
            {comprehensive.dividends.length > 0 && (
              <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2.5">
                <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                  Dividend History ({comprehensive.dividends.length})
                </h3>
                <div className="overflow-x-auto max-h-52">
                  <table className="w-full text-xs">
                    <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left py-1 font-semibold">FY</th>
                        <th className="text-right py-1 font-semibold">Bonus</th>
                        <th className="text-right py-1 font-semibold">Cash</th>
                        <th className="text-right py-1 font-semibold">Total</th>
                        <th className="text-right py-1 font-semibold">Book Close</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                      {comprehensive.dividends.slice(0, 10).map((d, idx) => (
                        <tr key={idx}>
                          <td className="py-1">{asStr(d.fiscal_year)}</td>
                          <td className="py-1 text-right">{fmtNum(asNum(d.bonus_share_pct), 2, '%')}</td>
                          <td className="py-1 text-right">{fmtNum(asNum(d.cash_dividend_pct), 2, '%')}</td>
                          <td className="py-1 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                            {fmtNum(asNum(d.total_dividend_pct), 2, '%')}
                          </td>
                          <td className="py-1 text-right text-slate-500">
                            {asStr(d.book_closure_date)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
    </div>
  );
};
