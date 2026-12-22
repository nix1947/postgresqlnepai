import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Database,
  Download,
  Landmark,
  Layers,
  PieChart,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import type {
  MutualFundAnalyticsResponse,
  MutualFundCommonStockAgg,
  MutualFundConfluenceLabel,
  MutualFundSchemeHoldingRow,
} from '../types/mutualFund';
import { WatchlistStarButton } from '../components/common/WatchlistStarButton';

interface MutualFundHoldingsViewProps {
  onInspectSymbol: (symbol: string) => void;
  onDataSynced?: () => void;
  onAskAiAgents?: (symbol?: string) => void;
}

type ViewSection = 'common' | 'scheme' | 'sector' | 'timeline';
type CommonSortKey =
  | 'value'
  | 'qty'
  | 'count'
  | 'confluence'
  | 'favScore'
  | 'netDelta'
  | 'netValue';

function fmtShares(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('en-US');
}

function fmtSignedShares(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const sign = n > 0 ? '+' : '';
  return `${sign}${Math.round(n).toLocaleString('en-US')}`;
}

function fmtCr(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `Rs ${n.toFixed(2)} Cr`;
}

function fmtPct(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${signed && n > 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function actionColor(action: MutualFundSchemeHoldingRow['action']): string {
  switch (action) {
    case 'New Entry':
      return 'text-emerald-600 dark:text-emerald-400 font-semibold';
    case 'Increased':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'Full Exit':
      return 'text-rose-600 dark:text-rose-400 font-semibold';
    case 'Reduced':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function confluenceTone(label: MutualFundConfluenceLabel): string {
  switch (label) {
    case 'Strong Bullish':
      return 'text-emerald-700 dark:text-emerald-300 font-semibold';
    case 'MF + Broker Align':
      return 'text-blue-700 dark:text-blue-300 font-medium';
    case 'Divergence (Broker Selling)':
      return 'text-rose-700 dark:text-rose-300 font-semibold';
    case 'Broker Accumulating':
      return 'text-teal-700 dark:text-teal-300';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

function fmtPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `Rs ${n.toFixed(1)}`;
}

export const MutualFundHoldingsView: React.FC<MutualFundHoldingsViewProps> = ({
  onInspectSymbol,
  onDataSynced,
  onAskAiAgents,
}) => {
  const [data, setData] = useState<MutualFundAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [section, setSection] = useState<ViewSection>('common');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [horizonMonths, setHorizonMonths] = useState<number>(1);
  const [customNMonths, setCustomNMonths] = useState<string>('3');
  const [selectedSchemeSymbol, setSelectedSchemeSymbol] = useState<string>('');
  const [schemeSearch, setSchemeSearch] = useState<string>('');
  const [stockSearch, setStockSearch] = useState<string>('');
  const [commonTab, setCommonTab] = useState<'holdings' | 'bought' | 'sold'>('holdings');
  const [commonSort, setCommonSort] = useState<CommonSortKey>('value');
  const [commonSortDir, setCommonSortDir] = useState<'desc' | 'asc'>('desc');
  const [confluenceFilter, setConfluenceFilter] = useState<'all' | 'aligned' | 'divergence'>('all');
  const [schemeTab, setSchemeTab] = useState<'holdings' | 'bought' | 'sold'>('holdings');

  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [csvText, setCsvText] = useState<string>('');
  const [importing, setImporting] = useState<boolean>(false);

  const fetchAnalytics = useCallback(
    async (opts?: { monthKey?: string; horizon?: number; scheme?: string }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        const mk = opts?.monthKey ?? selectedMonthKey;
        const hz = opts?.horizon ?? horizonMonths;
        const sc = opts?.scheme ?? selectedSchemeSymbol;
        if (mk) params.set('monthKey', mk);
        params.set('horizonMonths', String(hz));
        if (sc) params.set('schemeSymbol', sc);
        const res = await fetch(`/api/mutual-funds/analytics?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as MutualFundAnalyticsResponse;
        setData(json);
        if (!selectedMonthKey && json.targetMonthKey) setSelectedMonthKey(json.targetMonthKey);
        if (!selectedSchemeSymbol && json.selectedScheme?.scheme.schemeSymbol) {
          setSelectedSchemeSymbol(json.selectedScheme.scheme.schemeSymbol);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load mutual fund analytics');
      } finally {
        setLoading(false);
      }
    },
    [selectedMonthKey, horizonMonths, selectedSchemeSymbol]
  );

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const handleSyncLive = async (onlyMissing = false) => {
    setSyncing(true);
    setError(null);
    setSyncNotice(null);
    try {
      const res = await fetch('/api/mutual-funds/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onlyMissing }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Mutual fund sync failed');
      const run = body.run as MutualFundAnalyticsResponse['lastScrapeRun'];
      setSyncNotice(
        `Synced ${run?.schemesSucceeded ?? 0}/${run?.schemesTotal ?? 0} funds (${run?.holdingsUpserted ?? 0} holdings saved permanently for ${
          run?.monthsDetected?.join(', ') || 'latest month'
        }).`
      );
      await fetchAnalytics({ monthKey: '' });
      onDataSynced?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mutual fund sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    setImporting(true);
    setError(null);
    setSyncNotice(null);
    try {
      const res = await fetch('/api/mutual-funds/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Import failed');
      setSyncNotice(
        `Imported ${body.inserted ?? 0} historical rows across ${body.schemesTouched ?? 0} schemes (${
          Array.isArray(body.monthsDetected) ? body.monthsDetected.join(', ') : ''
        }).`
      );
      setCsvText('');
      setImportOpen(false);
      await fetchAnalytics();
      onDataSynced?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import monthly CSV');
    } finally {
      setImporting(false);
    }
  };

  const filteredSchemes = useMemo(() => {
    const q = schemeSearch.trim().toLowerCase();
    const list = data?.schemes ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.schemeSymbol.toLowerCase().includes(q) || s.schemeName.toLowerCase().includes(q)
    );
  }, [data?.schemes, schemeSearch]);

  const toggleCommonSort = (key: CommonSortKey) => {
    if (commonSort === key) {
      setCommonSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setCommonSort(key);
      setCommonSortDir('desc');
    }
  };

  const filteredCommonRows = useMemo(() => {
    if (!data) return [];
    let base: MutualFundCommonStockAgg[] =
      commonTab === 'bought'
        ? [...data.topBoughtStocks]
        : commonTab === 'sold'
          ? [...data.topSoldStocks]
          : [...data.topHoldings];

    if (confluenceFilter === 'aligned') {
      base = base.filter(
        (r) => r.confluenceLabel === 'Strong Bullish' || r.confluenceLabel === 'MF + Broker Align'
      );
    } else if (confluenceFilter === 'divergence') {
      base = base.filter((r) => r.confluenceLabel === 'Divergence (Broker Selling)');
    }

    const q = stockSearch.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (r) =>
          r.stockSymbol.toLowerCase().includes(q) ||
          r.stockName.toLowerCase().includes(q) ||
          (r.sector || '').toLowerCase().includes(q)
      );
    }

    const mul = commonSortDir === 'desc' ? -1 : 1;
    base.sort((a, b) => {
      const val = (r: MutualFundCommonStockAgg): number => {
        switch (commonSort) {
          case 'value':
            return r.totalValueCr ?? -1;
          case 'qty':
            return r.totalShares ?? -1;
          case 'count':
            return r.fundsHoldingCount ?? -1;
          case 'confluence':
            return r.confluenceScore ?? -1;
          case 'favScore':
            return commonTab === 'sold'
              ? r.sellWeightScore ?? -1
              : r.buyWeightScore ?? r.monthFavScore ?? -1;
          case 'netDelta':
            return r.netSharesDelta ?? -1e12;
          case 'netValue':
            return r.netValueCr ?? -1e12;
        }
      };
      return (val(a) - val(b)) * mul;
    });
    return base;
  }, [data, commonTab, stockSearch, commonSort, commonSortDir, confluenceFilter]);

  const filteredSchemeRows = useMemo(() => {
    if (!data?.selectedScheme) return [];
    const base =
      schemeTab === 'bought'
        ? data.selectedScheme.bought
        : schemeTab === 'sold'
          ? data.selectedScheme.sold
          : data.selectedScheme.holdings;
    const q = stockSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.stockSymbol.toLowerCase().includes(q) ||
        r.stockName.toLowerCase().includes(q) ||
        (r.sector || '').toLowerCase().includes(q)
    );
  }, [data?.selectedScheme, schemeTab, stockSearch]);

  const exportCommonCsv = () => {
    if (!filteredCommonRows.length) return;
    const headers = [
      'Stock',
      'Name',
      'Sector',
      'RankByValue',
      'RankByQty',
      'RankByCount',
      'ValueLabel',
      'FundsHolding',
      'TotalShares',
      'TotalValueCr',
      'AvgCostPrice',
      'CostSource',
      'BrokerVWAP',
      'BrokerNAS',
      'BrokerTop5FlowCr',
      'Confluence',
      'ConfluenceScore',
      'MonthFavScore',
      'NetDeltaShares',
      'NetDeltaValueCr',
      'FundsBuying',
      'FundsSelling',
    ];
    const lines = [
      headers.join(','),
      ...filteredCommonRows.map((r) =>
        [
          r.stockSymbol,
          `"${r.stockName.replace(/"/g, '""')}"`,
          `"${(r.sector || '').replace(/"/g, '""')}"`,
          r.holdRankByValue ?? '',
          r.holdRankByQty ?? '',
          r.holdRankByCount ?? '',
          `"${r.valueTopLabel || r.topHoldingLabel || ''}"`,
          r.fundsHoldingCount,
          r.totalShares,
          r.totalValueCr ?? '',
          r.avgCostPrice ?? '',
          r.costPriceSource,
          r.brokerVwap ?? '',
          r.brokerAvgNas ?? '',
          r.brokerNetTop5FlowCr ?? '',
          `"${r.confluenceLabel}"`,
          r.confluenceScore ?? '',
          r.monthFavScore ?? '',
          r.netSharesDelta ?? '',
          r.netValueCr ?? '',
          r.fundsBuyingCount,
          r.fundsSellingCount,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nepse-mutual-fund-${commonTab}-${data?.targetMonthKey || 'latest'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header Controls Bar */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Landmark className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
                Mutual Fund Monthly Holdings &amp; Accumulation Tracker
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-3xl">
              Permanently archives monthly portfolio disclosures from{' '}
              <a
                href="https://nepsealpha.com/mutual-fund-navs"
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                nepsealpha.com/mutual-fund-navs
              </a>{' '}
              across all NEPSE schemes. Tracks specific fund buys &amp; sells plus total common-script
              Top #1 Bought, Top #1 Sold, and Top Holding consensus across 1M, 2M, N-month, and yearly horizons.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Prior Month CSV</span>
            </button>
            {data &&
              data.availableMonths.length > 0 &&
              (() => {
                const missingCount = data.schemes.filter((s) => s.holdingsCount === 0).length;
                return missingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleSyncLive(true)}
                    disabled={syncing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Backfilling…' : `Retry Missing (${missingCount})`}</span>
                  </button>
                ) : null;
              })()}
            {onAskAiAgents && data?.summary.top1HoldingByValue && (
              <button
                type="button"
                onClick={() => onAskAiAgents(data.summary.top1HoldingByValue!.stockSymbol)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 whitespace-nowrap"
                title={`Debate ${data.summary.top1HoldingByValue.stockSymbol} with AI Trader & Value Investor`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Debate {data.summary.top1HoldingByValue.stockSymbol}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSyncLive(false)}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Scraping 61 Schemes…' : 'Sync Monthly Data (NepseAlpha)'}</span>
            </button>
          </div>
        </div>

        {syncNotice && (
          <div className="px-3 py-2 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
            {syncNotice}
          </div>
        )}
        {error && (
          <div className="px-3 py-2 rounded-md border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {importOpen && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50 dark:bg-slate-950 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Permanent Monthly CSV Import (Format: <span className="font-mono">scheme_symbol,month_label,stock_symbol,shares</span>)
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Example: NIBLSF,Ashwin 82-83,NABIL,750000
              </span>
            </div>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={4}
              placeholder="scheme_symbol,month_label,stock_symbol,shares,stock_name,avg_cost_price&#10;NIBLSF,Ashwin 82-83,NABIL,760000,Nabil Bank,510.5&#10;SEF,Ashwin 82-83,NABIL,310000,Nabil Bank,495.0"
              className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportCsv}
                disabled={importing || !csvText.trim()}
                className="px-3 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
              >
                {importing ? 'Saving…' : 'Save Permanently to Archive'}
              </button>
            </div>
          </div>
        )}

        {/* Filter & Horizon Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>Month:</span>
              <select
                value={selectedMonthKey || data?.targetMonthKey || ''}
                onChange={(e) => setSelectedMonthKey(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {(data?.availableMonths ?? []).length === 0 ? (
                  <option value="">No archived month yet</option>
                ) : (
                  (data?.availableMonths ?? []).map((m) => (
                    <option key={m.monthKey} value={m.monthKey}>
                      {m.monthLabel} ({m.schemesCount} funds)
                    </option>
                  ))
                )}
              </select>
            </label>

            <div className="flex items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <span className="px-1.5 text-[11px] font-medium text-slate-500">Horizon:</span>
              {[
                { label: '1M', value: 1 },
                { label: '2M', value: 2 },
                { label: '3M', value: 3 },
                { label: '6M', value: 6 },
                { label: '1 Year (12M)', value: 12 },
              ].map((h) => (
                <button
                  key={h.value}
                  type="button"
                  onClick={() => setHorizonMonths(h.value)}
                  className={`px-2 py-1 text-[11px] font-mono font-medium rounded whitespace-nowrap transition-colors ${
                    horizonMonths === h.value
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {h.label}
                </button>
              ))}
              <div className="inline-flex items-center gap-1 pl-1.5 border-l border-slate-200 dark:border-slate-800">
                <input
                  type="number"
                  min={1}
                  max={36}
                  value={customNMonths}
                  onChange={(e) => setCustomNMonths(e.target.value)}
                  className="w-12 px-1.5 py-0.5 text-[11px] font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  aria-label="Custom N months"
                />
                <button
                  type="button"
                  onClick={() => {
                    const n = Number(customNMonths);
                    if (Number.isFinite(n) && n >= 1) {
                      setHorizonMonths(Math.min(36, Math.max(1, Math.round(n))));
                    }
                  }}
                  className="px-2 py-0.5 text-[11px] font-medium rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  Apply N-M
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            {(
              [
                ['common', 'All-Fund Consensus', Sparkles],
                ['scheme', 'Specific Fund Buy & Sell', Layers],
                ['sector', 'Sector & Broker Confluence', PieChart],
                ['timeline', 'Month & Year Archive', Database],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded whitespace-nowrap transition-colors ${
                  section === id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Empty State / Initial Scrape CTA */}
      {!loading && (!data || data.summary.monthsArchived === 0) ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <Landmark className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
              No Monthly Mutual Fund Archive Saved Yet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
              Click <strong>Sync Monthly Data (NepseAlpha)</strong> to fetch all mutual funds from
              nepsealpha.com/mutual-fund-navs, store every scheme&apos;s equity holdings permanently by
              Nepali BS month, and activate <strong>MF Top Holding</strong> indicators across the platform.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSyncLive(false)}
            disabled={syncing}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Scraping NepseAlpha Mutual Funds…' : 'Sync All Mutual Funds Now'}</span>
          </button>
        </div>
      ) : data && (
        <>
          {/* Headline KPI Cards — Separate Value, Qty, Breadth & Month Fav / Sell */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-1">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Archive ({data.targetMonthLabel || 'Latest'})
              </div>
              <div className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {data.summary.schemesTracked} Funds · {data.summary.monthsArchived}M
              </div>
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {data.summary.uniqueScriptsHeld} scripts · {fmtCr(data.summary.totalEquityValueCr)}
              </div>
            </div>

            <div className="border border-blue-200 dark:border-blue-900/60 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-blue-600 dark:text-blue-400">
                <span>MF #1 By Value (Rs Cr)</span>
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              {data.summary.top1HoldingByValue ? (
                <>
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(data.summary.top1HoldingByValue!.stockSymbol)}
                    className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-left"
                  >
                    {data.summary.top1HoldingByValue.stockSymbol}
                  </button>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {fmtCr(data.summary.top1HoldingByValue.totalValueCr)} ·{' '}
                    {data.summary.top1HoldingByValue.fundsHoldingCount}/{data.summary.top1HoldingByValue.fundsTotalCount} funds
                  </div>
                </>
              ) : (
                <div className="text-sm font-mono text-slate-400">—</div>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-1">
              <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                MF #1 By Qty / Breadth
              </div>
              {data.summary.top1HoldingByQty ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectSymbol(data.summary.top1HoldingByQty!.stockSymbol)}
                      className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100 hover:text-indigo-600 text-left"
                    >
                      {data.summary.top1HoldingByQty.stockSymbol}
                    </button>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {fmtShares(data.summary.top1HoldingByQty.totalShares)} sh
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Breadth #1:{' '}
                    {data.summary.top1Holding ? (
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(data.summary.top1Holding!.stockSymbol)}
                        className="font-semibold text-slate-700 dark:text-slate-200 hover:underline"
                      >
                        {data.summary.top1Holding.stockSymbol} ({data.summary.top1Holding.fundsHoldingCount}/{data.summary.top1Holding.fundsTotalCount})
                      </button>
                    ) : '—'}
                  </div>
                </>
              ) : (
                <div className="text-sm font-mono text-slate-400">—</div>
              )}
            </div>

            <div className="border border-emerald-200 dark:border-emerald-900/60 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <span>Month Fav (#1 Buy · {data.horizonMonths}M)</span>
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
              {data.hasHistoricalComparison && data.summary.top1Bought ? (
                <>
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(data.summary.top1Bought!.stockSymbol)}
                    className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 hover:underline text-left"
                  >
                    {data.summary.top1Bought.stockSymbol}
                  </button>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {fmtSignedShares(data.summary.top1Bought.netSharesDelta)} sh ·{' '}
                    {fmtCr(data.summary.top1Bought.netValueCr)}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Needs ≥2 Months
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Weighted qty + Rs value buy score
                  </div>
                </>
              )}
            </div>

            <div className="border border-rose-200 dark:border-rose-900/60 rounded-lg bg-white dark:bg-slate-900 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-rose-600 dark:text-rose-400">
                <span>Month Top Sell ({data.horizonMonths}M)</span>
                <TrendingDown className="w-3.5 h-3.5" />
              </div>
              {data.hasHistoricalComparison && data.summary.top1Sold ? (
                <>
                  <button
                    type="button"
                    onClick={() => onInspectSymbol(data.summary.top1Sold!.stockSymbol)}
                    className="font-mono text-lg font-bold text-rose-600 dark:text-rose-400 hover:underline text-left"
                  >
                    {data.summary.top1Sold.stockSymbol}
                  </button>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {fmtSignedShares(data.summary.top1Sold.netSharesDelta)} sh ·{' '}
                    {fmtCr(data.summary.top1Sold.netValueCr)}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {data.summary.confluenceAlignedCount} Broker-Aligned
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Floor Sheet: {data.brokerWindow.sessionsCount} sessions
                  </div>
                </>
              )}
            </div>
          </section>

          {!data.hasHistoricalComparison && (
            <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>1 Monthly Snapshot Permanently Saved ({data.targetMonthLabel}):</strong> Month-over-month, 2M, N-month, and 1-Year Buy/Sell rankings unlock automatically once a second monthly disclosure is published &amp; synced (or when you import a previous month&apos;s CSV above).
              </span>
            </div>
          )}

          {/* SECTION 1: ALL MUTUAL FUNDS COMMON CONSENSUS */}
          {section === 'common' && (
            <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  {(
                    [
                      ['holdings', `Top Common Holdings (${data.topHoldings.length})`],
                      ['bought', `Top #1..N Bought (${data.topBoughtStocks.length})`],
                      ['sold', `Top #1..N Sold (${data.topSoldStocks.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCommonTab(id)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded whitespace-nowrap transition-colors ${
                        commonTab === id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]">
                    <span className="px-1.5 text-slate-500">Rank:</span>
                    {(
                      [
                        ['value', 'Value (Cr)'],
                        ['qty', 'Share Qty'],
                        ['count', 'Breadth'],
                        ['confluence', 'Broker Align'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setCommonSort(k);
                          setCommonSortDir('desc');
                        }}
                        className={`px-2 py-1 rounded font-medium whitespace-nowrap ${
                          commonSort === k
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <select
                    value={confluenceFilter}
                    onChange={(e) => setConfluenceFilter(e.target.value as 'all' | 'aligned' | 'divergence')}
                    className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    aria-label="Filter by broker confluence"
                  >
                    <option value="all">All Confluence</option>
                    <option value="aligned">MF + Broker Aligned</option>
                    <option value="divergence">Divergence (Broker Selling)</option>
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={stockSearch}
                      onChange={(e) => setStockSearch(e.target.value)}
                      placeholder="Filter stock or sector…"
                      className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={exportCommonCsv}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              <div className="px-4 py-1.5 bg-slate-50/70 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span>
                  NepseAlpha discloses ticker &amp; share count only (no WACC/cost price). <strong>Avg Cost</strong> shows imported CSV cost or multi-month delta entry avg; <strong>Broker VWAP</strong> reflects actual Floor Sheet trades ({data.brokerWindow.sessionsCount} sessions{data.brokerWindow.startDate ? `: ${data.brokerWindow.startDate} → ${data.brokerWindow.endDate}` : ''}).
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 w-12">Rank</th>
                      <th className="py-2.5 px-3">Script &amp; MF Labels</th>
                      <th className="py-2.5 px-3 text-right">LTP / Avg Cost</th>
                      <th className="py-2.5 px-3 text-right">
                        <button type="button" onClick={() => toggleCommonSort('count')} className="hover:text-slate-900 dark:hover:text-slate-100">
                          Funds {commonSort === 'count' ? (commonSortDir === 'desc' ? '↓' : '↑') : ''}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button type="button" onClick={() => toggleCommonSort('qty')} className="hover:text-slate-900 dark:hover:text-slate-100">
                          Total Shares {commonSort === 'qty' ? (commonSortDir === 'desc' ? '↓' : '↑') : ''}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button type="button" onClick={() => toggleCommonSort('value')} className="hover:text-slate-900 dark:hover:text-slate-100">
                          Total Value {commonSort === 'value' ? (commonSortDir === 'desc' ? '↓' : '↑') : ''}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button type="button" onClick={() => toggleCommonSort('confluence')} className="hover:text-slate-900 dark:hover:text-slate-100">
                          Broker VWAP &amp; Align {commonSort === 'confluence' ? (commonSortDir === 'desc' ? '↓' : '↑') : ''}
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button type="button" onClick={() => toggleCommonSort('netDelta')} className="hover:text-slate-900 dark:hover:text-slate-100">
                          Net Flow ({data.horizonMonths}M) {commonSort === 'netDelta' ? (commonSortDir === 'desc' ? '↓' : '↑') : ''}
                        </button>
                      </th>
                      <th className="py-2.5 px-3">Top Funds</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredCommonRows.slice(0, 150).map((row, idx) => {
                      const netDelta = row.netSharesDelta ?? 0;
                      return (
                        <tr
                          key={row.stockSymbol}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-500 tabular-nums">
                            #{idx + 1}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <WatchlistStarButton symbol={row.stockSymbol} size="xs" />
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(row.stockSymbol)}
                                className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {row.stockSymbol}
                              </button>
                              {row.valueTopLabel && (
                                <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                                  {row.valueTopLabel}
                                </span>
                              )}
                              {row.countTopLabel && (
                                <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                                  · {row.countTopLabel}
                                </span>
                              )}
                              {row.isMonthFav && (
                                <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                  · Month Fav
                                </span>
                              )}
                              {row.isTop1Sold && (
                                <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                                  · Top Sell
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                              {row.stockName}
                              {row.sector ? ` · ${row.sector}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtPrice(row.ltp)}</div>
                            <div
                              className="text-[10px] text-slate-500 dark:text-slate-400"
                              title={
                                row.costPriceSource === 'imported'
                                  ? 'Imported cost price from CSV'
                                  : row.costPriceSource === 'est_delta_avg'
                                    ? 'Estimated avg entry across positive monthly share deltas'
                                    : 'Cost price not disclosed by NepseAlpha'
                              }
                            >
                              Cost: {fmtPrice(row.avgCostPrice)}
                              {row.unrealizedPnlPct !== null ? ` (${fmtPct(row.unrealizedPnlPct, true)})` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.fundsHoldingCount}/{row.fundsTotalCount}
                            </span>
                            <span className="block text-[10px] text-slate-400">
                              #{row.holdRankByCount ?? '—'} · {row.fundBreadthPct}%
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-slate-900 dark:text-slate-100">{fmtShares(row.totalShares)}</div>
                            <div className="text-[10px] text-slate-400">#{row.holdRankByQty ?? '—'} Qty</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{fmtCr(row.totalValueCr)}</div>
                            <div className="text-[10px] text-slate-400">#{row.holdRankByValue ?? '—'} Val · {fmtPct(row.avgWeightPct)} wt</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className={`text-[11px] ${confluenceTone(row.confluenceLabel)}`}>
                              {row.confluenceLabel}
                              {row.confluenceScore !== null ? ` (${row.confluenceScore})` : ''}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              VWAP {fmtPrice(row.brokerVwap)}
                              {row.brokerAvgNas !== null ? ` · NAS ${row.brokerAvgNas}` : ''}
                              {row.brokerNetTop5FlowCr !== null
                                ? ` · ${row.brokerNetTop5FlowCr > 0 ? '+' : ''}${row.brokerNetTop5FlowCr.toFixed(1)}Cr`
                                : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.netSharesDelta === null ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <div>
                                <span
                                  className={
                                    netDelta > 0
                                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                      : netDelta < 0
                                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                        : 'text-slate-500'
                                  }
                                >
                                  {fmtSignedShares(row.netSharesDelta)}
                                </span>
                                <span className="block text-[10px] text-slate-400">
                                  {row.netValueCr !== null ? `${row.netValueCr > 0 ? '+' : ''}${row.netValueCr.toFixed(2)}Cr · ` : ''}
                                  {row.fundsBuyingCount}B/{row.fundsSellingCount}S
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                            {commonTab === 'bought' && row.topBuyerScheme ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSchemeSymbol(row.topBuyerScheme!.schemeSymbol);
                                  setSection('scheme');
                                }}
                                className="text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                              >
                                <ArrowUpRight className="w-3 h-3" />
                                <span>
                                  {row.topBuyerScheme.schemeSymbol} ({fmtSignedShares(row.topBuyerScheme.deltaShares)})
                                </span>
                              </button>
                            ) : commonTab === 'sold' && row.topSellerScheme ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSchemeSymbol(row.topSellerScheme!.schemeSymbol);
                                  setSection('scheme');
                                }}
                                className="text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1"
                              >
                                <ArrowDownRight className="w-3 h-3" />
                                <span>
                                  {row.topSellerScheme.schemeSymbol} ({fmtSignedShares(row.topSellerScheme.deltaShares)})
                                </span>
                              </button>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {row.topHolderSchemes.slice(0, 3).map((h) => (
                                  <button
                                    key={h.schemeSymbol}
                                    type="button"
                                    onClick={() => {
                                      setSelectedSchemeSymbol(h.schemeSymbol);
                                      setSection('scheme');
                                    }}
                                    className="text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline"
                                  >
                                    {h.schemeSymbol}
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredCommonRows.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-xs text-slate-500">
                          {commonTab === 'holdings'
                            ? 'No common holding rows matched your filter.'
                            : 'No net buy/sell changes detected for the selected month & horizon yet.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* SECTION 2: SPECIFIC MUTUAL FUND BUY / SELL & HOLDINGS */}
          {section === 'scheme' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Scheme Selector Sidebar */}
              <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col max-h-[680px]">
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Mutual Fund Schemes ({filteredSchemes.length})
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={schemeSearch}
                      onChange={(e) => setSchemeSearch(e.target.value)}
                      placeholder="Search scheme (e.g. NIBLSF, SEF)…"
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredSchemes.map((s) => {
                    const active = data.selectedScheme?.scheme.schemeSymbol === s.schemeSymbol;
                    return (
                      <button
                        key={s.schemeSymbol}
                        type="button"
                        onClick={() => setSelectedSchemeSymbol(s.schemeSymbol)}
                        className={`w-full text-left px-3 py-2.5 transition-colors ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-950/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono text-xs font-bold ${
                              active
                                ? 'text-blue-700 dark:text-blue-300'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {s.schemeSymbol}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                            {s.holdingsCount} stocks · {fmtCr(s.equityPortfolioValueCr)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {s.schemeName}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                          <span>NAV {s.weeklyNav ?? s.monthlyNav ?? '—'}</span>
                          <span>
                            Eq {s.assetStockMarketPct ?? '—'}% · Cash {s.assetCashPct ?? '—'}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Scheme Detail */}
              <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
                {data.selectedScheme ? (
                  <>
                    <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-base font-bold text-blue-600 dark:text-blue-400">
                              {data.selectedScheme.scheme.schemeSymbol}
                            </span>
                            <h3 className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                              {data.selectedScheme.scheme.schemeName}
                            </h3>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {data.selectedScheme.scheme.fundType || 'Mutual Fund'} · Monthly NAV Rs{' '}
                            {data.selectedScheme.scheme.monthlyNav ?? '—'} · Weekly NAV Rs{' '}
                            {data.selectedScheme.scheme.weeklyNav ?? '—'} · Market Rs{' '}
                            {data.selectedScheme.scheme.marketPrice ?? '—'}
                            {data.selectedScheme.scheme.discountPremiumPct !== null &&
                              ` (${fmtPct(data.selectedScheme.scheme.discountPremiumPct, true)} vs NAV)`}
                          </div>
                        </div>

                        <div className="text-right font-mono text-xs tabular-nums">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {fmtCr(data.selectedScheme.scheme.equityPortfolioValueCr)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {data.selectedScheme.scheme.holdingsCount} holdings ·{' '}
                            {data.selectedScheme.scheme.monthsStoredCount} mo saved
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 p-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                          {(
                            [
                              ['holdings', `Full Portfolio (${data.selectedScheme.holdings.length})`],
                              ['bought', `Bought in ${data.horizonMonths}M (${data.selectedScheme.bought.length})`],
                              ['sold', `Sold in ${data.horizonMonths}M (${data.selectedScheme.sold.length})`],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setSchemeTab(id)}
                              className={`px-2.5 py-1 text-xs font-semibold rounded whitespace-nowrap transition-colors ${
                                schemeTab === id
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={stockSearch}
                            onChange={(e) => setStockSearch(e.target.value)}
                            placeholder="Filter stock…"
                            className="pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2.5 px-3">Stock</th>
                            <th className="py-2.5 px-3 text-right">Shares Held</th>
                            <th className="py-2.5 px-3 text-right">Prev ({data.horizonMonths}M)</th>
                            <th className="py-2.5 px-3 text-right">Buy / Sell Delta</th>
                            <th className="py-2.5 px-3 text-right">Avg Cost / VWAP</th>
                            <th className="py-2.5 px-3 text-right">Market Value</th>
                            <th className="py-2.5 px-3 text-right">Weight %</th>
                            <th className="py-2.5 px-3">Action / Broker</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {filteredSchemeRows.map((row) => (
                            <tr
                              key={`${row.schemeSymbol}-${row.stockSymbol}`}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1">
                                  <WatchlistStarButton symbol={row.stockSymbol} size="xs" />
                                  <button
                                    type="button"
                                    onClick={() => onInspectSymbol(row.stockSymbol)}
                                    className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    {row.stockSymbol}
                                  </button>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate max-w-[210px]">
                                  {row.stockName}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {fmtShares(row.shares)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                                {fmtShares(row.prevShares)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {row.deltaShares === null ? (
                                  <span className="text-slate-400">—</span>
                                ) : (
                                  <span
                                    className={
                                      row.deltaShares > 0
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : row.deltaShares < 0
                                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                          : 'text-slate-400'
                                    }
                                  >
                                    {fmtSignedShares(row.deltaShares)}
                                    {row.deltaPct !== null ? ` (${fmtPct(row.deltaPct, true)})` : ''}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                <div className="text-slate-800 dark:text-slate-200">{fmtPrice(row.avgCostPrice)}</div>
                                <div className="text-[10px] text-slate-400">VWAP {fmtPrice(row.brokerVwap)}</div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                {fmtCr(row.marketValueCr)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                {fmtPct(row.portfolioWeightPct)}
                              </td>
                              <td className="py-2 px-3 text-[11px]">
                                <div className={actionColor(row.action)}>{row.action}</div>
                                <div className={`text-[10px] ${confluenceTone(row.confluenceLabel)}`}>
                                  {row.confluenceLabel}
                                </div>
                              </td>
                            </tr>
                          ))}
                          {filteredSchemeRows.length === 0 && (
                            <tr>
                              <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                                {schemeTab === 'holdings'
                                  ? 'No holdings recorded for this scheme in the selected month.'
                                  : `No ${schemeTab} changes recorded yet for ${data.selectedScheme.scheme.schemeSymbol}.`}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Select a mutual fund scheme on the left to inspect its monthly holdings &amp; trades.
                  </div>
                )}
              </div>
            </section>
          )}

          {/* SECTION 3: SECTOR BREAKDOWN & FLOOR SHEET BROKER CONFLUENCE */}
          {section === 'sector' && (
            <div className="space-y-4">
              <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                      Sector Allocation &amp; Institutional Broker Flow ({data.targetMonthLabel})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Total rupee value deployed per sector fused with recent Floor Sheet Top-5 broker net flow ({data.brokerWindow.sessionsCount} sessions).
                    </p>
                  </div>
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    {fmtCr(data.summary.totalEquityValueCr)} Total Equity
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Sector</th>
                        <th className="py-2.5 px-3 text-right">Deployed Value</th>
                        <th className="py-2.5 px-3 w-44">Portfolio Share</th>
                        <th className="py-2.5 px-3 text-right">Scripts</th>
                        <th className="py-2.5 px-3 text-right">Avg Funds / Script</th>
                        <th className="py-2.5 px-3">Top Script (by Value)</th>
                        <th className="py-2.5 px-3 text-right">Broker Avg NAS</th>
                        <th className="py-2.5 px-3 text-right">Broker Top-5 Flow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {data.sectorBreakdown.map((sec) => (
                        <tr key={sec.sector} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                            {sec.sector}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {fmtCr(sec.equityValueCr)}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-blue-600 dark:bg-blue-500 rounded-full"
                                  style={{ width: `${Math.min(100, Math.max(2, sec.portfolioWeightPct))}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] tabular-nums w-10 text-right text-slate-600 dark:text-slate-300">
                                {sec.portfolioWeightPct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {sec.scriptsCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {sec.avgFundsPerScript.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(sec.topScriptSymbol)}
                              className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {sec.topScriptSymbol}
                            </button>{' '}
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              ({fmtCr(sec.topScriptValueCr)})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {sec.brokerAvgNas !== null ? sec.brokerAvgNas.toFixed(1) : '—'}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                              sec.brokerNetTop5FlowCr === null
                                ? 'text-slate-400'
                                : sec.brokerNetTop5FlowCr > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : sec.brokerNetTop5FlowCr < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-500'
                            }`}
                          >
                            {sec.brokerNetTop5FlowCr === null
                              ? '—'
                              : `${sec.brokerNetTop5FlowCr > 0 ? '+' : ''}${sec.brokerNetTop5FlowCr.toFixed(2)} Cr`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="border border-emerald-200 dark:border-emerald-900/60 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="font-display font-bold text-sm text-emerald-700 dark:text-emerald-400">
                      Strongest MF + Broker Bullish Alignment
                    </h4>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                    {[...data.topHoldings]
                      .filter((r) => r.confluenceLabel === 'Strong Bullish' || r.confluenceLabel === 'MF + Broker Align')
                      .sort((a, b) => (b.confluenceScore ?? 0) - (a.confluenceScore ?? 0))
                      .slice(0, 12)
                      .map((r) => (
                        <div key={r.stockSymbol} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(r.stockSymbol)}
                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {r.stockSymbol}
                            </button>{' '}
                            <span className="text-[11px] text-slate-500">
                              {fmtCr(r.totalValueCr)} · {r.fundsHoldingCount} MFs · VWAP {fmtPrice(r.brokerVwap)}
                            </span>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Score {r.confluenceScore}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              NAS {r.brokerAvgNas ?? '—'} · {r.brokerNetTop5FlowCr !== null ? `${r.brokerNetTop5FlowCr > 0 ? '+' : ''}${r.brokerNetTop5FlowCr.toFixed(1)}Cr` : '—'}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                <div className="border border-rose-200 dark:border-rose-900/60 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                    <h4 className="font-display font-bold text-sm text-rose-700 dark:text-rose-400">
                      Divergence Watch (MF Held · Brokers Selling)
                    </h4>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                    {[...data.topHoldings]
                      .filter((r) => r.confluenceLabel === 'Divergence (Broker Selling)')
                      .sort((a, b) => (a.brokerNetTop5FlowCr ?? 0) - (b.brokerNetTop5FlowCr ?? 0))
                      .slice(0, 12)
                      .map((r) => (
                        <div key={r.stockSymbol} className="px-4 py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(r.stockSymbol)}
                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {r.stockSymbol}
                            </button>{' '}
                            <span className="text-[11px] text-slate-500">
                              {fmtCr(r.totalValueCr)} · {r.fundsHoldingCount} MFs · VWAP {fmtPrice(r.brokerVwap)}
                            </span>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-rose-600 dark:text-rose-400 font-semibold">
                              {r.brokerNetTop5FlowCr !== null ? `${r.brokerNetTop5FlowCr.toFixed(1)} Cr` : '—'}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              DRS {r.brokerAvgDrs ?? '—'} · NAS {r.brokerAvgNas ?? '—'}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* SECTION 3: MONTH-WISE & YEAR-WISE ARCHIVE TIMELINE */}
          {section === 'timeline' && (
            <div className="space-y-4">
              {/* Fiscal Year-Wise Rollup */}
              <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Fiscal Year-Wise Mutual Fund Summary
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Fiscal Year</th>
                        <th className="py-2.5 px-3">Months Archived</th>
                        <th className="py-2.5 px-3">Range</th>
                        <th className="py-2.5 px-3 text-right">Avg Equity Deployed</th>
                        <th className="py-2.5 px-3">Top #1 Holding</th>
                        <th className="py-2.5 px-3">FY Top #1 Net Bought</th>
                        <th className="py-2.5 px-3">FY Top #1 Net Sold</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {data.fiscalYearSummaries.map((fy) => (
                        <tr key={fy.fiscalYear} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100">
                            FY {fy.fiscalYear}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">{fy.monthsCount}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {fy.startMonthLabel} → {fy.endMonthLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtCr(fy.avgEquityValueCr)}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {fy.top1Holding ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(fy.top1Holding!.stockSymbol)}
                                className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                {fy.top1Holding.stockSymbol} ({fy.top1Holding.fundsCount} funds)
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-600 dark:text-emerald-400">
                            {fy.top1NetBought ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(fy.top1NetBought!.stockSymbol)}
                                className="font-bold hover:underline"
                              >
                                {fy.top1NetBought.stockSymbol} ({fmtSignedShares(fy.top1NetBought.netShares)})
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-rose-600 dark:text-rose-400">
                            {fy.top1NetSold ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(fy.top1NetSold!.stockSymbol)}
                                className="font-bold hover:underline"
                              >
                                {fy.top1NetSold.stockSymbol} ({fmtSignedShares(fy.top1NetSold.netShares)})
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Month-by-Month Ledger */}
              <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-slate-100">
                    Month-Wise Permanent Archive ({data.monthlyTimeline.length} Months)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Nepali BS Month</th>
                        <th className="py-2.5 px-3 text-right">Schemes</th>
                        <th className="py-2.5 px-3 text-right">Stocks</th>
                        <th className="py-2.5 px-3 text-right">Equity Value</th>
                        <th className="py-2.5 px-3">MF Top #1 Holding</th>
                        <th className="py-2.5 px-3">Top #1 Common Bought</th>
                        <th className="py-2.5 px-3">Top #1 Common Sold</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {data.monthlyTimeline.map((m) => (
                        <tr key={m.monthKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedMonthKey(m.monthKey);
                                setSection('common');
                              }}
                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              {m.monthLabel}
                            </button>
                            <span className="ml-2 text-[10px] font-mono text-slate-400">{m.monthKey}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.schemesCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.uniqueStocksCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {fmtCr(m.totalEquityValueCr)}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {m.top1Holding ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(m.top1Holding!.stockSymbol)}
                                className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600"
                              >
                                {m.top1Holding.stockSymbol} ({m.top1Holding.fundsCount} funds)
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-600 dark:text-emerald-400">
                            {m.top1Bought ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(m.top1Bought!.stockSymbol)}
                                className="font-bold hover:underline"
                              >
                                {m.top1Bought.stockSymbol} ({fmtSignedShares(m.top1Bought.netShares)})
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-rose-600 dark:text-rose-400">
                            {m.top1Sold ? (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(m.top1Sold!.stockSymbol)}
                                className="font-bold hover:underline"
                              >
                                {m.top1Sold.stockSymbol} ({fmtSignedShares(m.top1Sold.netShares)})
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
};
