import React from 'react';
import {
  CalendarClock,
  ExternalLink,
  FileText,
  Landmark,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ExplorerOverviewResponse } from '../../types/fundamental';
import type { CompanyRiskNewsResponse } from '../../types/tradeDeskIntel';
import type { AuditSeverity, EquityDossierAnalysis } from '../../utils/stockDossierEngine';

interface ForensicAuditPanelProps {
  symbol: string;
  dossier: EquityDossierAnalysis;
  explorer: ExplorerOverviewResponse | null;
  riskNews: CompanyRiskNewsResponse | null;
  annualReports: Array<Record<string, unknown>>;
  announcements: Array<Record<string, unknown>>;
  onOpenAnnualReports: (sym: string) => void;
}

function asStr(v: unknown, fallback = '—'): string {
  if (v === null || v === undefined || v === '') return fallback;
  return String(v);
}

function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function severityColor(sev: AuditSeverity): string {
  switch (sev) {
    case 'Critical':
      return 'text-rose-700 dark:text-rose-400';
    case 'Warning':
      return 'text-amber-700 dark:text-amber-400';
    case 'Watch':
      return 'text-amber-600 dark:text-amber-400';
    case 'Pass':
      return 'text-emerald-700 dark:text-emerald-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export const ForensicAuditPanel: React.FC<ForensicAuditPanelProps> = ({
  symbol,
  dossier,
  explorer,
  riskNews,
  annualReports,
  announcements,
  onOpenAnnualReports,
}) => {
  const reg = explorer?.fundamental?.summary?.regulatoryProfile ?? null;

  return (
    <div className="space-y-4">
      {/* Automated Forensic & Earnings-Quality Audit */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Quarterly Forensic, Data-Sanity &amp; Earnings-Quality Audit</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Rule-based analyst checks run directly against {dossier.periodLabel ?? symbol} filing lines
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {dossier.auditFlags.length} checks
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {dossier.auditFlags.map((flag) => (
            <div
              key={flag.id}
              className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-1 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {flag.title}
                </span>
                <span
                  className={`font-mono text-[10px] font-bold shrink-0 ${severityColor(flag.severity)}`}
                >
                  {flag.severity}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {flag.category}
                {flag.metric ? ` · ${flag.metric}` : ''}
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-snug">{flag.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Regulatory Standing & Trade Desk Risk Flags */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Regulatory Standing &amp; Market Risk Flags</span>
            </h3>
            <span className="font-mono text-xs text-slate-500">
              {riskNews?.identifiedRisks.length ?? 0} flags
            </span>
          </div>

          {reg && (
            <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="font-sans text-[10px] text-slate-500">Reg Risk</div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {reg.regulatoryFundamentalRiskScore.toFixed(0)}/100
                </div>
              </div>
              <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="font-sans text-[10px] text-slate-500">Opportunity</div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {reg.regulatoryOpportunityScore.toFixed(0)}/100
                </div>
              </div>
              <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="font-sans text-[10px] text-slate-500">Policy Support</div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {reg.sectorPolicySupportScore.toFixed(0)}/100
                </div>
              </div>
            </div>
          )}

          {riskNews && riskNews.identifiedRisks.length > 0 ? (
            <div className="space-y-2">
              {riskNews.identifiedRisks.map((rf, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-0.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {rf.title}
                    </span>
                    <span
                      className={`font-mono font-bold text-[10px] ${
                        rf.severity === 'High'
                          ? 'text-rose-600 dark:text-rose-400'
                          : rf.severity === 'Medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {rf.severity} · {rf.category}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-snug">{rf.detail}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">
              No elevated lock-in, distribution, or regulatory risk flags triggered.
            </p>
          )}

          {explorer?.kbEntry && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                KB Standing: {explorer.kbEntry.regulatoryStanding}
              </div>
              {explorer.kbEntry.nrbAssessment && (
                <p className="text-slate-600 dark:text-slate-400">
                  NRB: {explorer.kbEntry.nrbAssessment}
                </p>
              )}
              {explorer.kbEntry.sebonStatus && (
                <p className="text-slate-600 dark:text-slate-400">
                  SEBON: {explorer.kbEntry.sebonStatus}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Annual Reports & Lock-In Expiries */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Annual Reports &amp; Lock-In Schedule</span>
            </h3>
            <button
              type="button"
              onClick={() => onOpenAnnualReports(symbol)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Report Dissector →
            </button>
          </div>

          {annualReports.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {annualReports.slice(0, 6).map((ar, i) => {
                const url = safeExternalUrl(ar.document_url);
                return (
                  <div key={i} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        FY {asStr(ar.fiscal_year)} · {asStr(ar.title, 'Annual Report')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {asStr(ar.source_name, 'Official Filing')}
                      </div>
                    </div>
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                      >
                        <span>PDF</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              No annual report PDFs indexed yet for {symbol}.
            </p>
          )}

          {(riskNews?.lockInEvents.length ?? 0) > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5 text-amber-500" />
                <span>Lock-In Expiries</span>
              </div>
              {riskNews!.lockInEvents.slice(0, 4).map((lk) => (
                <div key={lk.id} className="text-slate-600 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {lk.unlockDate ?? 'TBD'}
                  </span>{' '}
                  · {lk.category} · {lk.headline}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* News & Disclosures */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-2.5">
        <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
          <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <span>Company News, Notices &amp; Disclosures</span>
        </h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {[
            ...(riskNews?.recentNews ?? []).map((n) => ({
              id: n.id,
              date: n.date,
              source: n.sourcePortal,
              title: n.title,
              url: safeExternalUrl(n.url),
            })),
            ...announcements.slice(0, 8).map((a, idx) => ({
              id: `ann-${idx}`,
              date: asStr(a.published_date, ''),
              source: asStr(a.announcement_type, 'Corporate Notice'),
              title: asStr(a.title, 'Corporate Disclosure'),
              url: safeExternalUrl(a.source_url),
            })),
          ]
            .slice(0, 12)
            .map((item) => (
              <div
                key={item.id}
                className="py-2 flex flex-wrap items-start justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {item.date} · {item.source}
                  </div>
                </div>
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                  >
                    <span>Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          {(riskNews?.recentNews.length ?? 0) === 0 && announcements.length === 0 && (
            <div className="py-4 text-xs text-slate-500">
              No recent corporate announcements or company news cached for {symbol}.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
