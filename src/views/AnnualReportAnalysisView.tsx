import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  Search,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { AnnualScreenerPanel } from '../components/annual/AnnualScreenerPanel';
import type {
  AnnualAvailabilityRow,
  AnnualBalanceSheetRecord,
  AnnualCashFlowRecord,
  AnnualChangesInEquityRecord,
  AnnualCompanyValuationRecord,
  AnnualDashboardSummary,
  AnnualFinancialNotesRecord,
  AnnualFinancialRatiosRecord,
  AnnualIncomeStatementRecord,
  AnnualMonitorStatusResponse,
  AnnualReportDocumentRecord,
  AnnualReportSubmenu,
  AnnualValidationCheckRecord,
} from '../types/annualReportSuite';

interface AnnualReportAnalysisViewProps {
  defaultSymbol?: string;
  onInspectSymbol?: (symbol: string) => void;
}

const SUBMENUS: Array<{
  id: AnnualReportSubmenu;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Annual Report Dashboard', shortLabel: 'Dashboard', icon: BarChart3 },
  { id: 'screener', label: 'Annual Multi-Year Stock Screener', shortLabel: 'Screener', icon: Filter },
  { id: 'availability', label: 'Annual Report Availability', shortLabel: 'Availability', icon: CheckCircle2 },
  { id: 'statements', label: 'Annual Financial Statements', shortLabel: 'Statements', icon: FileSpreadsheet },
  { id: 'ratios', label: 'Annual Financial Ratios', shortLabel: 'Ratios', icon: Activity },
  { id: 'valuation', label: 'Annual Company Valuation', shortLabel: 'Valuation', icon: Scale },
  { id: 'sector', label: 'Annual Sector Comparison', shortLabel: 'Sector Comp', icon: Building2 },
  { id: 'historical', label: 'Annual Historical Performance', shortLabel: 'Historical', icon: TrendingUp },
  { id: 'status', label: 'Download & Extraction Status', shortLabel: 'Status & Logs', icon: Clock },
];

function fmtCr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v / 1e7).toFixed(2)} Cr`;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

function fmtPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}

function StatusBadge({ status }: { status: string }) {
  const s = (status || '').toLowerCase();
  const cls =
    s === 'downloaded' || s === 'extracted' || s === 'valid' || s === 'success'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : s === 'failed' || s === 'error'
        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
        : s === 'warning' || s === 'manual_review'
          ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
          : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-300 dark:border-zinc-700';
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase font-semibold ${cls}`}>
      {status === 'pending' ? 'Pending' : status.replace(/_/g, ' ')}
    </span>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}) {
  const cls =
    tone === 'good'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warn'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'bad'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-slate-900 dark:text-white';
  return (
    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
        {label}
      </div>
      <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${cls}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-slate-500 dark:text-zinc-500">{sub}</div>}
    </div>
  );
}

export const AnnualReportAnalysisView: React.FC<AnnualReportAnalysisViewProps> = ({
  defaultSymbol = 'NABIL',
  onInspectSymbol,
}) => {
  const [submenu, setSubmenu] = useState<AnnualReportSubmenu>('dashboard');
  const [symbolInput, setSymbolInput] = useState(defaultSymbol);
  const [activeSymbol, setActiveSymbol] = useState(defaultSymbol);
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Dashboard / Availability / Status
  const [dashboard, setDashboard] = useState<AnnualDashboardSummary | null>(null);
  const [availability, setAvailability] = useState<AnnualAvailabilityRow[]>([]);
  const [availSearch, setAvailSearch] = useState('');
  const [availSector, setAvailSector] = useState('ALL');
  const [availFy, setAvailFy] = useState('ALL');
  const [selectedScanFy, setSelectedScanFy] = useState<string>('2081/82');
  const [monitorStatus, setMonitorStatus] = useState<AnnualMonitorStatusResponse | null>(null);

  // Statements / Ratios / Valuation / Sector / Historical
  const [stmtPack, setStmtPack] = useState<{
    symbol: string;
    sector: string;
    balanceSheets: AnnualBalanceSheetRecord[];
    incomeStatements: AnnualIncomeStatementRecord[];
    cashFlows: AnnualCashFlowRecord[];
    changesInEquity: AnnualChangesInEquityRecord[];
    notes: AnnualFinancialNotesRecord[];
    documents: AnnualReportDocumentRecord[];
    validations: AnnualValidationCheckRecord[];
  } | null>(null);
  const [stmtTab, setStmtTab] = useState<'bs' | 'is' | 'cf' | 'eq' | 'notes'>('bs');
  const [ratios, setRatios] = useState<AnnualFinancialRatiosRecord[]>([]);
  const [valuations, setValuations] = useState<AnnualCompanyValuationRecord[]>([]);
  const [valAssumptions, setValAssumptions] = useState({
    discountRatePct: 12,
    terminalGrowthPct: 5,
    projectionYears: 5,
    costOfEquityPct: 12,
    payoutRatioPct: 40,
  });
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [sectorRows, setSectorRows] = useState<
    Array<{
      symbol: string;
      sector: string;
      fiscalYear: string;
      roePct: number | null;
      roaPct: number | null;
      netMarginPct: number | null;
      peRatio: number | null;
      pbRatio: number | null;
      dividendYieldPct: number | null;
      marginOfSafetyPct: number | null;
    }>
  >([]);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [csvImportText, setCsvImportText] = useState(
    'SN,Company Name,Symbol,Sector,Fiscal Year,Publication Date,Document Title,Annual Report PDF URL,Source,Verification Status,Remarks\n1,Api Power Company Limited,API,Hydro Power,2080/81,,Annual Report / Financial Statements,https://www.apipower.com.np/uploads/notice/1730080833.pdf,Company website,Link found – verify PDF contents,Sample tracker row'
  );
  const [syncingRowKey, setSyncingRowKey] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/annual-analysis/dashboard');
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setDashboard(j as AnnualDashboardSummary);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load dashboard');
    } finally {
      setBusy(false);
    }
  }, []);

  const loadAvailability = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ search: availSearch, sector: availSector, fiscalYear: availFy });
      const r = await fetch(`/api/annual-analysis/availability?${qs}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setAvailability((j.rows ?? []) as AnnualAvailabilityRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load availability');
    } finally {
      setBusy(false);
    }
  }, [availSearch, availSector, availFy]);

  const loadCompanyData = useCallback(
    async (symRaw: string) => {
      const sym = symRaw.trim().toUpperCase();
      if (!sym) return;
      setBusy(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          discountRatePct: String(valAssumptions.discountRatePct),
          terminalGrowthPct: String(valAssumptions.terminalGrowthPct),
          projectionYears: String(valAssumptions.projectionYears),
          costOfEquityPct: String(valAssumptions.costOfEquityPct),
          payoutRatioPct: String(valAssumptions.payoutRatioPct),
        });
        const [stRes, ratRes, valRes] = await Promise.all([
          fetch(`/api/annual-analysis/statements/${encodeURIComponent(sym)}`),
          fetch(`/api/annual-analysis/ratios/${encodeURIComponent(sym)}`),
          fetch(`/api/annual-analysis/valuation/${encodeURIComponent(sym)}?${qs}`),
        ]);
        const [stJson, ratJson, valJson] = await Promise.all([stRes.json(), ratRes.json(), valRes.json()]);
        if (stRes.ok) setStmtPack(stJson);
        if (ratRes.ok) setRatios(ratJson.ratios ?? []);
        if (valRes.ok) setValuations(valJson.valuations ?? []);
        setActiveSymbol(sym);
        setSymbolInput(sym);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load company annual data');
      } finally {
        setBusy(false);
      }
    },
    [valAssumptions]
  );

  const loadSectorComp = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch(`/api/annual-analysis/sector-comparison?sector=${encodeURIComponent(sectorFilter)}`);
      const j = await r.json();
      if (r.ok) setSectorRows(j.rows ?? []);
    } finally {
      setBusy(false);
    }
  }, [sectorFilter]);

  const loadStatus = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/annual-analysis/status');
      const j = await r.json();
      if (r.ok) setMonitorStatus(j as AnnualMonitorStatusResponse);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (submenu === 'dashboard') void loadDashboard();
    else if (submenu === 'availability') void loadAvailability();
    else if (submenu === 'statements' || submenu === 'ratios' || submenu === 'valuation' || submenu === 'historical') {
      void loadCompanyData(activeSymbol);
    } else if (submenu === 'sector') void loadSectorComp();
    else if (submenu === 'status') void loadStatus();
  }, [submenu, loadDashboard, loadAvailability, loadCompanyData, activeSymbol, loadSectorComp, loadStatus]);

  const triggerSyncDirectory = async () => {
    setBusy(true);
    setActionMsg(null);
    try {
      const r = await fetch('/api/annual-analysis/sync-company-directory', { method: 'POST' });
      const j = await r.json();
      setActionMsg(`Company directory synced: ${j.discovered ?? 0} listed companies (NEPSE API: ${j.fromNepseApi ?? 0}, Master: ${j.fromExistingMaster ?? 0}).`);
      void loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const STANDARD_FYS = useMemo(
    () => [
      '2082/83',
      '2081/82',
      '2080/81',
      '2079/80',
      '2078/79',
      '2077/78',
      '2076/77',
      '2075/76',
      '2074/75',
      '2073/74',
      '2072/73',
    ],
    []
  );

  const triggerScan = async (symbols?: string[], fyOverride?: string) => {
    setBusy(true);
    setActionMsg(null);
    setError(null);
    try {
      const target = fyOverride ?? selectedScanFy;
      const bodyPayload: {
        limit: number;
        symbols?: string[];
        fiscalYear?: string;
        fiscalYears?: string[];
      } = symbols ? { symbols, limit: symbols.length } : { limit: 20 };

      if (target === 'LAST_5') {
        bodyPayload.fiscalYears = ['2082/83', '2081/82', '2080/81', '2079/80', '2078/79'];
      } else if (target && target !== 'ALL') {
        bodyPayload.fiscalYear = target;
      }

      const r = await fetch('/api/annual-analysis/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const j = await r.json();
      const fyLabel =
        Array.isArray(j.targetFiscalYears) && j.targetFiscalYears.length > 0
          ? j.targetFiscalYears.join(', ')
          : target === 'ALL'
            ? 'ALL FYs'
            : target;
      setActionMsg(
        `Scan [${fyLabel}] (Merolagani + Company Web): ${j.scannedCompanies ?? 0} companies · ${j.newlyDownloaded ?? 0} new · ${j.skippedAlreadySynced ?? 0} already synced (skipped) · ${j.skippedDuplicates ?? 0} dupes · ${j.pendingCount ?? 0} pending · ${j.failedCount ?? 0} failed.`
      );
      if (target && target !== 'LAST_5' && target !== 'ALL') {
        setAvailFy(target);
      }
      void loadStatus();
      void loadDashboard();
      if (submenu === 'availability') void loadAvailability();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed');
    } finally {
      setBusy(false);
    }
  };

  const triggerSyncMissingRow = async (row: AnnualAvailabilityRow) => {
    if (row.isSynced) return; // Ignore already-synced FY rows
    const key = `${row.symbol}|${row.fiscalYear}`;
    setSyncingRowKey(key);
    setActionMsg(null);
    setError(null);
    try {
      const r = await fetch('/api/annual-analysis/sync-missing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: row.symbol,
          fiscalYear: row.fiscalYear,
          pdfUrl: row.sourceUrl || undefined,
          source: row.sourceType || undefined,
          publicationDate: row.publicationDate,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setActionMsg(`${row.symbol} ${row.fiscalYear}: ${j.message || j.status}`);
      void loadAvailability();
      void loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync missing failed');
    } finally {
      setSyncingRowKey(null);
    }
  };

  const triggerImportCsv = async () => {
    if (!csvImportText.trim()) return;
    setBusy(true);
    setActionMsg(null);
    setError(null);
    try {
      const r = await fetch('/api/annual-analysis/import-tracker-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText: csvImportText }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setActionMsg(
        `CSV import done: ${j.downloaded ?? 0} downloaded/parsed/analyzed · ${j.skippedAlreadySynced ?? 0} already synced (ignored) · ${j.skippedInvalid ?? 0} invalid · ${j.failed ?? 0} failed.`
      );
      void loadDashboard();
      if (submenu === 'availability') void loadAvailability();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'CSV import failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvFileUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvImportText(reader.result);
    };
    reader.readAsText(file);
  };

  const sectorsList = useMemo(() => {
    const s = new Set<string>(dashboard?.sectorBreakdown.map((x) => x.sector) ?? []);
    return ['ALL', ...[...s].sort()];
  }, [dashboard]);

  const fyList = useMemo(() => {
    const f = new Set<string>(STANDARD_FYS);
    for (const x of dashboard?.fiscalYearCoverage ?? []) {
      if (x.fiscalYear) f.add(x.fiscalYear);
    }
    return ['ALL', ...[...f].sort().reverse()];
  }, [dashboard, STANDARD_FYS]);

  return (
    <div className="space-y-3 text-slate-900 dark:text-zinc-100">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center rounded-md bg-emerald-600 text-white font-mono font-black text-xs px-2 py-1">
              AR
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">
                Annual Report Analysis (Isolated from Quarterly)
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                Audited Annual Reports · <code className="text-[10px]">annual_report/</code> Archive · Daily 06:30 AM Asia/Kathmandu Monitor · Separate Annual DB Tables
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (symbolInput.trim()) void loadCompanyData(symbolInput);
              }}
              className="flex items-center gap-1"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={symbolInput}
                  onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                  placeholder="SYMBOL..."
                  className="w-28 pl-7 pr-2 py-1 text-xs font-mono font-semibold uppercase rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer hover:opacity-90"
              >
                Load
              </button>
            </form>
            <a
              href="/api/annual-analysis/export-tracker-csv"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800"
              title="Export Excel-compatible CSV tracker"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Bulk import annual report PDF URLs from CSV tracker"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void triggerSyncDirectory()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
            >
              <Building2 className="w-3.5 h-3.5" />
              Sync Directory
            </button>
            <select
              value={selectedScanFy}
              onChange={(e) => setSelectedScanFy(e.target.value)}
              title="Select Fiscal Year to backfill (already-synced reports are skipped automatically)"
              className="px-2 py-1 text-xs font-mono font-semibold rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
            >
              {STANDARD_FYS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
              <option value="LAST_5">Last 5 FYs (2078/79–2082/83)</option>
              <option value="ALL">ALL Available FYs</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void triggerScan()}
              title="Pulls selected Fiscal Year from BOTH Merolagani (?type=ANNUAL) and official company websites; skips any report already synced"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Pull FY (Skip Existing)
            </button>
          </div>
        </div>

        {showImportPanel && (
          <div className="mt-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900/60 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold">
                Bulk Import Annual Report Tracker CSV{' '}
                <span className="font-normal text-slate-500">
                  (matches your Excel columns; already-synced FYs are automatically ignored)
                </span>
              </div>
              <label className="text-[11px] font-semibold px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 cursor-pointer hover:bg-slate-100 dark:hover:bg-zinc-800">
                Choose .csv File
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  onChange={(e) => handleCsvFileUpload(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <textarea
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              rows={4}
              className="w-full p-2 text-[11px] font-mono rounded border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              placeholder="Paste CSV rows with Symbol, Fiscal Year, Annual Report PDF URL..."
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={busy || !csvImportText.trim()}
                onClick={() => void triggerImportCsv()}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Download, Parse & Analyze Missing FYs
              </button>
            </div>
          </div>
        )}

        {/* 8 Required Submenus */}
        <div className="mt-3 flex flex-wrap gap-1">
          {SUBMENUS.map((m) => {
            const Icon = m.icon;
            const active = submenu === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSubmenu(m.id)}
                title={m.label}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{m.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {actionMsg}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Multi-Year Annual Screener */}
      {submenu === 'screener' && (
        <AnnualScreenerPanel
          onLoadStatements={(sym) => {
            setSubmenu('statements');
            void loadCompanyData(sym);
          }}
          onGoToAvailability={() => setSubmenu('availability')}
        />
      )}

      {/* 1. Dashboard */}
      {submenu === 'dashboard' && dashboard && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
            <KpiCard label="Listed Companies" value={dashboard.totalListedCompanies} />
            <KpiCard label="With Reports" value={dashboard.companiesWithReports} tone="good" />
            <KpiCard label="Pending / Not Yet" value={dashboard.companiesPendingReports} tone="warn" />
            <KpiCard label="Downloaded PDFs" value={dashboard.totalDownloadedReports} tone="good" />
            <KpiCard label="Awaiting Extract" value={dashboard.reportsAwaitingExtraction} tone="warn" />
            <KpiCard label="Extract Failures" value={dashboard.extractionFailures} tone={dashboard.extractionFailures > 0 ? 'bad' : 'default'} />
            <KpiCard label="Latest FY" value={dashboard.latestFiscalYear} sub={dashboard.nextScheduledScan} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Fiscal-Year Coverage</h2>
              {dashboard.fiscalYearCoverage.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No annual reports indexed yet. Click <b>Sync Directory</b> or <b>Scan New Reports</b>.</p>
              ) : (
                <table className="w-full text-xs font-mono">
                  <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-zinc-800">
                    <tr>
                      <th className="py-1.5 text-left">FY</th>
                      <th className="py-1.5 text-right">Companies</th>
                      <th className="py-1.5 text-right">Downloaded</th>
                      <th className="py-1.5 text-right">Extracted</th>
                      <th className="py-1.5 text-right">Pending</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.fiscalYearCoverage.map((r) => (
                      <tr key={r.fiscalYear} className="border-b border-slate-100 dark:border-zinc-900">
                        <td className="py-1.5 font-bold">{r.fiscalYear}</td>
                        <td className="py-1.5 text-right">{r.companiesCovered}</td>
                        <td className="py-1.5 text-right text-emerald-600">{r.downloadedCount}</td>
                        <td className="py-1.5 text-right">{r.extractedCount}</td>
                        <td className="py-1.5 text-right text-amber-600">{r.pendingCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Sector Coverage</h2>
              <div className="max-h-64 overflow-y-auto space-y-1.5">
                {dashboard.sectorBreakdown.map((s) => (
                  <div key={s.sector} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium w-44">{s.sector}</span>
                    <div className="flex-1 h-2 rounded bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div className="h-full bg-emerald-500" style={{ width: `${s.coveragePct}%` }} />
                    </div>
                    <span className="font-mono text-[11px] w-20 text-right">{s.withReports}/{s.totalCompanies}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Availability Matrix */}
      {submenu === 'availability' && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={availSearch}
              onChange={(e) => setAvailSearch(e.target.value)}
              placeholder="Search symbol or company..."
              className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
            />
            <select
              value={availSector}
              onChange={(e) => setAvailSector(e.target.value)}
              className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
            >
              {sectorsList.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={availFy}
              onChange={(e) => setAvailFy(e.target.value)}
              className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
            >
              {fyList.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <button
              type="button"
              onClick={() => void loadAvailability()}
              className="px-2.5 py-1 rounded bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              Apply Filters
            </button>
            <span className="ml-auto text-[11px] font-mono text-slate-500">{availability.length} rows</span>
          </div>

          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-900 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-zinc-800">
                <tr>
                  <th className="py-1.5 px-2 text-left">Symbol</th>
                  <th className="py-1.5 px-2 text-left">Sector</th>
                  <th className="py-1.5 px-2 text-left">FY</th>
                  <th className="py-1.5 px-2 text-left">Published</th>
                  <th className="py-1.5 px-2 text-left">Download</th>
                  <th className="py-1.5 px-2 text-left">Extraction</th>
                  <th className="py-1.5 px-2 text-left">PDF / Actions</th>
                </tr>
              </thead>
              <tbody>
                {availability.map((r, i) => (
                  <tr key={`${r.symbol}-${r.fiscalYear}-${i}`} className="border-b border-slate-100 dark:border-zinc-900">
                    <td className="py-1.5 px-2 font-mono font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSymbol(r.symbol);
                          setSymbolInput(r.symbol);
                          setSubmenu('statements');
                        }}
                        className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        {r.symbol}
                      </button>
                    </td>
                    <td className="py-1.5 px-2 text-slate-500 truncate max-w-[140px]">{r.sector}</td>
                    <td className="py-1.5 px-2 font-mono">{r.fiscalYear}</td>
                    <td className="py-1.5 px-2 font-mono text-slate-500">{r.publicationDate ?? '—'}</td>
                    <td className="py-1.5 px-2"><StatusBadge status={r.downloadStatus} /></td>
                    <td className="py-1.5 px-2"><StatusBadge status={r.extractionStatus} /></td>
                    <td className="py-1.5 px-2 flex items-center gap-2">
                      {r.hasLocalPdf && r.documentId ? (
                        <a
                          href={`/api/annual-analysis/pdf/${encodeURIComponent(r.documentId)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-600 hover:underline font-semibold"
                        >
                          <FileDown className="w-3 h-3" /> Open PDF
                        </a>
                      ) : r.sourceUrl ? (
                        <a
                          href={r.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" /> Source
                        </a>
                      ) : (
                        <span className="text-[11px] text-amber-600">Pending / Not Yet Available</span>
                      )}
                      {r.isSynced ? (
                        <button
                          type="button"
                          disabled
                          title="Already downloaded, extracted & analyzed — sync ignored"
                          className="text-[10px] px-2 py-0.5 rounded border border-emerald-300/60 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold cursor-not-allowed opacity-80"
                        >
                          Synced
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={syncingRowKey === `${r.symbol}|${r.fiscalYear}`}
                          onClick={() => void triggerSyncMissingRow(r)}
                          title="Download, parse, extract & analyze this missing FY from Merolagani + company web"
                          className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                        >
                          {syncingRowKey === `${r.symbol}|${r.fiscalYear}` ? (
                            <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-2.5 h-2.5" />
                          )}
                          Download & Sync
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Annual Financial Statements */}
      {submenu === 'statements' && stmtPack && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['bs', 'Balance Sheet'],
                  ['is', 'Income Statement'],
                  ['cf', 'Cash Flow'],
                  ['eq', 'Changes in Equity'],
                  ['notes', 'Notes & Auditor'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStmtTab(k)}
                  className={`px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
                    stmtTab === k
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white border-transparent'
                      : 'border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="text-xs font-mono text-slate-500">
              {stmtPack.symbol} · {stmtPack.sector}
              {onInspectSymbol && (
                <button
                  type="button"
                  onClick={() => onInspectSymbol(stmtPack.symbol)}
                  className="ml-2 text-blue-600 hover:underline font-sans cursor-pointer"
                >
                  Stock 360 →
                </button>
              )}
            </div>
          </div>

          {stmtTab === 'bs' && (
            stmtPack.balanceSheets.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No extracted Annual Balance Sheets yet for {stmtPack.symbol}. Download & extract a PDF via Scan.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 text-left">Metric</th>
                      {stmtPack.balanceSheets.map((b) => <th key={b.id} className="py-1.5 text-right">{b.fiscalYear}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Total Assets', 'totalAssets'],
                        ['Current Assets', 'currentAssets'],
                        ['Cash & Equivalents', 'cashAndEquivalents'],
                        ['Investments', 'investments'],
                        ['Loans & Receivables', 'loansAndReceivables'],
                        ['PPE', 'propertyPlantEquipment'],
                        ['Total Liabilities', 'totalLiabilities'],
                        ['Borrowings', 'borrowings'],
                        ['Deposits', 'deposits'],
                        ['Share Capital', 'shareCapital'],
                        ['Reserves', 'reserves'],
                        ['Retained Earnings', 'retainedEarnings'],
                        ['Total Equity', 'totalEquity'],
                      ] as const
                    ).map(([lbl, field]) => (
                      <tr key={field} className="border-b border-slate-100 dark:border-zinc-900">
                        <td className="py-1.5 font-sans font-medium">{lbl}</td>
                        {stmtPack.balanceSheets.map((b) => (
                          <td key={b.id} className="py-1.5 text-right">{fmtCr(b[field] as number | null)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {stmtTab === 'is' && (
            stmtPack.incomeStatements.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No extracted Annual Income Statements yet for {stmtPack.symbol}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 text-left">Metric</th>
                      {stmtPack.incomeStatements.map((r) => <th key={r.id} className="py-1.5 text-right">{r.fiscalYear}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Revenue', 'revenue', fmtCr],
                        ['Interest Income', 'interestIncome', fmtCr],
                        ['Net Interest Income', 'netInterestIncome', fmtCr],
                        ['Premium Income', 'premiumIncome', fmtCr],
                        ['Operating Expenses', 'operatingExpenses', fmtCr],
                        ['Finance Costs', 'financeCosts', fmtCr],
                        ['Depreciation', 'depreciation', fmtCr],
                        ['Profit Before Tax', 'profitBeforeTax', fmtCr],
                        ['Tax Expenses', 'taxExpenses', fmtCr],
                        ['Profit After Tax', 'profitAfterTax', fmtCr],
                        ['Annual EPS (Rs)', 'eps', (v: number | null) => fmtNum(v, 2)],
                      ] as const
                    ).map(([lbl, field, fmt]) => (
                      <tr key={field} className="border-b border-slate-100 dark:border-zinc-900">
                        <td className="py-1.5 font-sans font-medium">{lbl}</td>
                        {stmtPack.incomeStatements.map((r) => (
                          <td key={r.id} className="py-1.5 text-right">{fmt(r[field] as number | null)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {stmtTab === 'cf' && (
            stmtPack.cashFlows.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No extracted Cash Flow statements yet for {stmtPack.symbol}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 text-left">Metric</th>
                      {stmtPack.cashFlows.map((r) => <th key={r.id} className="py-1.5 text-right">{r.fiscalYear}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ['Operating Cash Flow', 'operatingCashFlow'],
                        ['Investing Cash Flow', 'investingCashFlow'],
                        ['Financing Cash Flow', 'financingCashFlow'],
                        ['Net Cash Change', 'netCashChange'],
                        ['Opening Cash', 'openingCash'],
                        ['Closing Cash', 'closingCash'],
                      ] as const
                    ).map(([lbl, field]) => (
                      <tr key={field} className="border-b border-slate-100 dark:border-zinc-900">
                        <td className="py-1.5 font-sans font-medium">{lbl}</td>
                        {stmtPack.cashFlows.map((r) => (
                          <td key={r.id} className="py-1.5 text-right">{fmtCr(r[field] as number | null)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {stmtTab === 'eq' && (
            stmtPack.changesInEquity.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No Changes in Equity statements extracted yet for {stmtPack.symbol}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 text-left">FY</th>
                      <th className="py-1.5 text-right">Opening Capital</th>
                      <th className="py-1.5 text-right">Bonus</th>
                      <th className="py-1.5 text-right">Rights</th>
                      <th className="py-1.5 text-right">Dividends</th>
                      <th className="py-1.5 text-right">PAT</th>
                      <th className="py-1.5 text-right">Closing Equity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stmtPack.changesInEquity.map((r) => (
                      <tr key={r.id} className="border-b border-slate-100 dark:border-zinc-900">
                        <td className="py-1.5 font-bold">{r.fiscalYear}</td>
                        <td className="py-1.5 text-right">{fmtCr(r.openingShareCapital)}</td>
                        <td className="py-1.5 text-right">{fmtCr(r.bonusShares)}</td>
                        <td className="py-1.5 text-right">{fmtCr(r.rightsShares)}</td>
                        <td className="py-1.5 text-right">{fmtCr(r.dividendDistribution)}</td>
                        <td className="py-1.5 text-right">{fmtCr(r.profitForYear)}</td>
                        <td className="py-1.5 text-right font-bold">{fmtCr(r.closingEquity)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {stmtTab === 'notes' && (
            stmtPack.notes.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No extracted notes or auditor reports yet for {stmtPack.symbol}.</p>
            ) : (
              <div className="space-y-2.5">
                {stmtPack.notes.map((n) => (
                  <div key={n.id} className="rounded-lg border border-slate-200 dark:border-zinc-800 p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">FY {n.fiscalYear}</span>
                      <span className="font-mono text-[11px]">{n.auditorName ?? 'Auditor —'} · <b>{n.auditOpinion ?? 'Opinion —'}</b></span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-600 dark:text-zinc-300">
                      {n.nplPct != null && <span>NPL: {n.nplPct}%</span>}
                      {n.carPct != null && <span>CAR: {n.carPct}%</span>}
                      {n.costOfFundsPct != null && <span>CoF: {n.costOfFundsPct}%</span>}
                      {n.netInterestMarginPct != null && <span>NIM: {n.netInterestMarginPct}%</span>}
                      {n.claimsRatioPct != null && <span>Claims: {n.claimsRatioPct}%</span>}
                      {n.solvencyRatio != null && <span>Solvency: {n.solvencyRatio}</span>}
                      {n.generationCapacityMw != null && <span>Capacity: {n.generationCapacityMw} MW</span>}
                    </div>
                    {n.emphasisOfMatter && <p className="text-[11px]"><b>Emphasis of Matter:</b> {n.emphasisOfMatter}</p>}
                    {n.keyAuditMatters && <p className="text-[11px]"><b>Key Audit Matters:</b> {n.keyAuditMatters}</p>}
                    {n.goingConcernObs && <p className="text-[11px] text-amber-600"><b>Going Concern:</b> {n.goingConcernObs}</p>}
                    {n.relatedPartyNote && <p className="text-[11px]"><b>Related Party:</b> {n.relatedPartyNote}</p>}
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      )}

      {/* 4. Annual Financial Ratios */}
      {submenu === 'ratios' && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Annual Financial Ratios — {activeSymbol}
            </h2>
            {ratios[0]?.notApplicableFields.length ? (
              <span className="text-[10px] text-amber-600">
                Sector N/A: {ratios[0].notApplicableFields.join(', ')}
              </span>
            ) : null}
          </div>
          {ratios.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No annual ratios computed yet for {activeSymbol}.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 text-left">FY</th>
                    <th className="py-1.5 text-right">ROE</th>
                    <th className="py-1.5 text-right">ROA</th>
                    <th className="py-1.5 text-right">Net Mgn</th>
                    <th className="py-1.5 text-right">Rev Gr</th>
                    <th className="py-1.5 text-right">PAT Gr</th>
                    <th className="py-1.5 text-right">3Y CAGR</th>
                    <th className="py-1.5 text-right">5Y CAGR</th>
                    <th className="py-1.5 text-right">D/E</th>
                    <th className="py-1.5 text-right">OCF/PAT</th>
                  </tr>
                </thead>
                <tbody>
                  {ratios.map((r) => (
                    <tr key={r.fiscalYear} className="border-b border-slate-100 dark:border-zinc-900">
                      <td className="py-1.5 font-bold">{r.fiscalYear}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.roePct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.roaPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.netMarginPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.revenueGrowthPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.netProfitGrowthPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.cagr3yProfitPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.cagr5yProfitPct)}</td>
                      <td className="py-1.5 text-right">{r.notApplicableFields.includes('debtToEquity') ? 'N/A' : fmtNum(r.debtToEquity)}</td>
                      <td className="py-1.5 text-right">{fmtNum(r.ocfToNetProfit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. Annual Company Valuation */}
      {submenu === 'valuation' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 flex flex-wrap items-end gap-3 text-xs">
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Discount Rate %</span>
              <input
                type="number"
                step="0.5"
                value={valAssumptions.discountRatePct}
                onChange={(e) => setValAssumptions((a) => ({ ...a, discountRatePct: Number(e.target.value) || 12 }))}
                className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Terminal Growth %</span>
              <input
                type="number"
                step="0.5"
                value={valAssumptions.terminalGrowthPct}
                onChange={(e) => setValAssumptions((a) => ({ ...a, terminalGrowthPct: Number(e.target.value) || 5 }))}
                className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Cost of Equity %</span>
              <input
                type="number"
                step="0.5"
                value={valAssumptions.costOfEquityPct}
                onChange={(e) => setValAssumptions((a) => ({ ...a, costOfEquityPct: Number(e.target.value) || 12 }))}
                className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Horizon (Yrs)</span>
              <input
                type="number"
                value={valAssumptions.projectionYears}
                onChange={(e) => setValAssumptions((a) => ({ ...a, projectionYears: Math.max(3, Math.min(10, Number(e.target.value) || 5)) }))}
                className="w-16 px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadCompanyData(activeSymbol)}
              className="px-3 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer"
            >
              Recalculate
            </button>
            {valuations[0] && (
              <span className="ml-auto text-[11px] text-slate-500">{valuations[0].sectorMethod}</span>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 overflow-x-auto">
            {valuations.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No annual valuation data yet for {activeSymbol}.</p>
            ) : (
              <table className="w-full text-xs font-mono">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 text-left">FY</th>
                    <th className="py-1.5 text-left">Price Date</th>
                    <th className="py-1.5 text-right">Price</th>
                    <th className="py-1.5 text-right">EPS</th>
                    <th className="py-1.5 text-right">BVPS</th>
                    <th className="py-1.5 text-right">P/E</th>
                    <th className="py-1.5 text-right">P/B</th>
                    <th className="py-1.5 text-right">DCF</th>
                    <th className="py-1.5 text-right">DDM</th>
                    <th className="py-1.5 text-right">RI</th>
                    <th className="py-1.5 text-right">Intrinsic</th>
                    <th className="py-1.5 text-right">MoS %</th>
                  </tr>
                </thead>
                <tbody>
                  {valuations.map((v) => (
                    <tr key={v.fiscalYear} className="border-b border-slate-100 dark:border-zinc-900">
                      <td className="py-1.5 font-bold">{v.fiscalYear}</td>
                      <td className="py-1.5 text-slate-500">{v.marketPriceDate ?? '—'}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.marketPrice, 1)}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.eps)}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.bvps)}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.peRatio, 1)}x</td>
                      <td className="py-1.5 text-right">{fmtNum(v.pbRatio)}x</td>
                      <td className="py-1.5 text-right">{fmtNum(v.dcfValue, 0)}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.ddmValue, 0)}</td>
                      <td className="py-1.5 text-right">{fmtNum(v.residualIncomeValue, 0)}</td>
                      <td className="py-1.5 text-right font-bold">{fmtNum(v.intrinsicValue, 0)}</td>
                      <td className={`py-1.5 text-right font-bold ${(v.marginOfSafetyPct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {fmtPct(v.marginOfSafetyPct, 1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 6. Annual Sector Comparison */}
      {submenu === 'sector' && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900"
            >
              {sectorsList.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button
              type="button"
              onClick={() => void loadSectorComp()}
              className="px-2.5 py-1 rounded bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              Compare
            </button>
          </div>
          {sectorRows.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No extracted peer annual data yet for this sector.</p>
          ) : (
            <table className="w-full text-xs font-mono">
              <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                <tr>
                  <th className="py-1.5 text-left">Symbol</th>
                  <th className="py-1.5 text-left">Sector</th>
                  <th className="py-1.5 text-left">FY</th>
                  <th className="py-1.5 text-right">ROE</th>
                  <th className="py-1.5 text-right">ROA</th>
                  <th className="py-1.5 text-right">Net Mgn</th>
                  <th className="py-1.5 text-right">P/E</th>
                  <th className="py-1.5 text-right">P/B</th>
                  <th className="py-1.5 text-right">Div Yld</th>
                  <th className="py-1.5 text-right">MoS</th>
                </tr>
              </thead>
              <tbody>
                {sectorRows.map((r) => (
                  <tr key={r.symbol} className="border-b border-slate-100 dark:border-zinc-900">
                    <td className="py-1.5 font-bold">{r.symbol}</td>
                    <td className="py-1.5 font-sans text-slate-500">{r.sector}</td>
                    <td className="py-1.5">{r.fiscalYear}</td>
                    <td className="py-1.5 text-right">{fmtPct(r.roePct)}</td>
                    <td className="py-1.5 text-right">{fmtPct(r.roaPct)}</td>
                    <td className="py-1.5 text-right">{fmtPct(r.netMarginPct)}</td>
                    <td className="py-1.5 text-right">{fmtNum(r.peRatio, 1)}</td>
                    <td className="py-1.5 text-right">{fmtNum(r.pbRatio)}</td>
                    <td className="py-1.5 text-right">{fmtPct(r.dividendYieldPct)}</td>
                    <td className="py-1.5 text-right">{fmtPct(r.marginOfSafetyPct, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* 7. Historical Performance (3Y / 5Y / 10Y) */}
      {submenu === 'historical' && (
        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Historical Performance & CAGRs — {activeSymbol}
          </h2>
          {ratios.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No multi-year historical annual records yet for {activeSymbol}.</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <KpiCard label="3Y Profit CAGR" value={fmtPct(ratios[ratios.length - 1]?.cagr3yProfitPct)} />
                <KpiCard label="5Y Profit CAGR" value={fmtPct(ratios[ratios.length - 1]?.cagr5yProfitPct)} />
                <KpiCard label="10Y Profit CAGR" value={fmtPct(ratios[ratios.length - 1]?.cagr10yProfitPct)} />
              </div>
              <table className="w-full text-xs font-mono">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 text-left">FY</th>
                    <th className="py-1.5 text-right">ROE %</th>
                    <th className="py-1.5 text-right">Net Margin %</th>
                    <th className="py-1.5 text-right">PAT Growth %</th>
                    <th className="py-1.5 text-right">BV Growth %</th>
                    <th className="py-1.5 text-right">Div Growth %</th>
                  </tr>
                </thead>
                <tbody>
                  {ratios.map((r) => (
                    <tr key={r.fiscalYear} className="border-b border-slate-100 dark:border-zinc-900">
                      <td className="py-1.5 font-bold">{r.fiscalYear}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.roePct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.netMarginPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.netProfitGrowthPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.bookValueGrowthPct)}</td>
                      <td className="py-1.5 text-right">{fmtPct(r.dividendGrowthPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      {/* 8. Download & Extraction Status */}
      {submenu === 'status' && monitorStatus && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <KpiCard label="Scheduler" value={monitorStatus.isRunning ? 'Running' : 'Active'} sub={monitorStatus.nextScheduledScan} tone="good" />
            <KpiCard label="Pending Reports" value={monitorStatus.summary.pendingCount} tone="warn" />
            <KpiCard label="Failed Downloads" value={monitorStatus.summary.failedDownloadCount} tone={monitorStatus.summary.failedDownloadCount > 0 ? 'bad' : 'default'} />
            <KpiCard label="Manual Review" value={monitorStatus.summary.manualReviewCount} tone="warn" />
            <KpiCard label="Validation Errors" value={monitorStatus.summary.validationErrorCount} tone={monitorStatus.summary.validationErrorCount > 0 ? 'bad' : 'default'} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> Recent Scan & Download Logs
              </h2>
              <div className="max-h-72 overflow-y-auto space-y-1 text-[11px] font-mono">
                {monitorStatus.recentLogs.length === 0 ? (
                  <p className="text-slate-500 py-6 text-center font-sans">No logs yet. Run a scan to begin monitoring.</p>
                ) : (
                  monitorStatus.recentLogs.map((l) => (
                    <div key={l.id} className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-zinc-900 py-1">
                      <div className="min-w-0">
                        <span className="font-bold">{l.symbol ?? 'ALL'}</span> · <span>{l.action}</span>
                        {l.message && <div className="text-[10px] font-sans text-slate-500 truncate">{l.message}</div>}
                      </div>
                      <StatusBadge status={l.status} />
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/90 p-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Validation Warnings & Errors
              </h2>
              <div className="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                {monitorStatus.validationIssues.length === 0 ? (
                  <p className="text-slate-500 py-6 text-center">No validation discrepancies flagged.</p>
                ) : (
                  monitorStatus.validationIssues.map((v) => (
                    <div key={v.id} className="rounded border border-amber-300/40 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-2">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <b>{v.symbol} ({v.fiscalYear}) — {v.checkName}</b>
                        <StatusBadge status={v.status} />
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-zinc-300 mt-0.5">{v.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/40 p-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-zinc-400">
              <Layers className="w-3.5 h-3.5" />
              Last Successful Scan: <b className="font-mono">{monitorStatus.lastSuccessfulScanAt ?? 'Never'}</b> · Last Download: <b className="font-mono">{monitorStatus.lastDownloadedLabel ?? 'None'}</b>
            </span>
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
              <BookOpen className="w-3.5 h-3.5" /> Quarterly Analysis remains untouched
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
