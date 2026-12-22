import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  DEFAULT_BROKER_CLASSIFICATION_CONFIG,
  type BrokerClassificationConfig,
  type BrokerClassificationTier,
  type BrokerListResponse,
  type BrokerProfileResponse,
} from '../types/floorSheet';
import {
  EmptyFloorSheetState,
  FloorSheetToolbar,
  formatNprCompact,
  tierBadgeClass,
} from '../components/floorsheet/FloorSheetHelpers';
import { SmartBrokerLeaderboardPanel } from '../components/floorsheet/SmartBrokerLeaderboardPanel';

interface BrokerIntelligenceViewProps {
  initialBrokerId?: string | null;
  initialDate?: string | null;
  onInspectStockFloorSheet: (symbol: string, date?: string) => void;
}

const TIERS: Array<'ALL' | BrokerClassificationTier> = [
  'ALL',
  'Strong Accumulation',
  'Moderate Accumulation',
  'Neutral / Hold',
  'Moderate Distribution',
  'Strong Distribution',
];

export const BrokerIntelligenceView: React.FC<BrokerIntelligenceViewProps> = ({
  initialBrokerId,
  initialDate,
  onInspectStockFloorSheet,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(initialDate ?? '');
  const [rangeFrom, setRangeFrom] = useState<string>('');
  const [rangeTo, setRangeTo] = useState<string>('');
  const [appliedFrom, setAppliedFrom] = useState<string>('');
  const [appliedTo, setAppliedTo] = useState<string>('');
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [config, setConfig] = useState<BrokerClassificationConfig>(
    DEFAULT_BROKER_CLASSIFICATION_CONFIG
  );
  const [data, setData] = useState<BrokerListResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tierFilter, setTierFilter] = useState<'ALL' | BrokerClassificationTier>('ALL');
  const [search, setSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<'netValue' | 'totalTurnover' | 'txCount' | 'netRatio'>(
    'netValue'
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [activeBrokerId, setActiveBrokerId] = useState<string | null>(
    initialBrokerId ?? null
  );
  const [profile, setProfile] = useState<BrokerProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState<boolean>(false);

  const buildQueryString = useCallback(
    (
      dateOverride?: string,
      cfg: BrokerClassificationConfig = config,
      fromOverride?: string,
      toOverride?: string
    ) => {
      const p = new URLSearchParams();
      const useFrom = fromOverride !== undefined ? fromOverride : appliedFrom;
      const useTo = toOverride !== undefined ? toOverride : appliedTo;
      const target = dateOverride !== undefined ? dateOverride : selectedDate;
      if (useFrom || useTo) {
        if (useFrom) p.set('fromDate', useFrom);
        if (useTo) p.set('toDate', useTo);
      } else if (target) {
        p.set('date', target);
      }
      p.set('minNetValueStrongAccum', String(cfg.minNetValueStrongAccum));
      p.set('minNetRatioStrongAccum', String(cfg.minNetRatioStrongAccum));
      p.set('minNetValueModerateAccum', String(cfg.minNetValueModerateAccum));
      p.set('minNetRatioModerateAccum', String(cfg.minNetRatioModerateAccum));
      p.set('minNetValueModerateDist', String(cfg.minNetValueModerateDist));
      p.set('minNetRatioModerateDist', String(cfg.minNetRatioModerateDist));
      p.set('minNetValueStrongDist', String(cfg.minNetValueStrongDist));
      p.set('minNetRatioStrongDist', String(cfg.minNetRatioStrongDist));
      p.set(
        'minTotalTurnoverForClassification',
        String(cfg.minTotalTurnoverForClassification)
      );
      return p.toString();
    },
    [config, selectedDate, appliedFrom, appliedTo]
  );

  const fetchBrokers = useCallback(
    async (
      dateOverride?: string,
      cfgOverride?: BrokerClassificationConfig,
      fromOverride?: string,
      toOverride?: string
    ) => {
      setLoading(true);
      setError(null);
      try {
        const qs = buildQueryString(dateOverride, cfgOverride ?? config, fromOverride, toOverride);
        const res = await fetch(`/api/floorsheet/brokers?${qs}`);
        const json = (await res.json()) as BrokerListResponse & { error?: string };
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setData(json);
        if (
          json.tradingDate &&
          /^\d{4}-\d{2}-\d{2}$/.test(json.tradingDate) &&
          (!dateOverride || dateOverride !== json.tradingDate)
        ) {
          setSelectedDate(json.tradingDate);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load broker intelligence');
      } finally {
        setLoading(false);
      }
    },
    [buildQueryString, config]
  );

  const applyDateRange = (fromVal: string, toVal: string) => {
    const dates = data?.availableDates ?? [];
    let f = fromVal || dates[0] || '';
    let t = toVal || dates[dates.length - 1] || '';
    if (!f && !t) return;
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    setRangeFrom(f);
    setRangeTo(t);
    setAppliedFrom(f);
    setAppliedTo(t);
    void fetchBrokers('', config, f, t);
  };

  const applyQuickPreset = (preset: 'latest' | 5 | 10 | 'all') => {
    const dates = data?.availableDates ?? [];
    if (dates.length === 0) return;
    if (preset === 'latest') {
      setRangeFrom('');
      setRangeTo('');
      setAppliedFrom('');
      setAppliedTo('');
      void fetchBrokers('', config, '', '');
      return;
    }
    const end = dates[dates.length - 1];
    const start = preset === 'all' ? dates[0] : dates[Math.max(0, dates.length - preset)];
    applyDateRange(start, end);
  };

  useEffect(() => {
    void fetchBrokers(initialDate || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialBrokerId) setActiveBrokerId(initialBrokerId);
  }, [initialBrokerId]);

  useEffect(() => {
    if (!activeBrokerId) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    const qs = buildQueryString(selectedDate || undefined, config, appliedFrom, appliedTo);
    fetch(`/api/floorsheet/broker/${encodeURIComponent(activeBrokerId)}?${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: BrokerProfileResponse | null) => setProfile(d))
      .catch(() => setProfile(null))
      .finally(() => setProfileLoading(false));
  }, [activeBrokerId, selectedDate, appliedFrom, appliedTo, config, buildQueryString]);

  const filteredBrokers = useMemo(() => {
    if (!data?.brokers) return [];
    const q = search.trim().toLowerCase();
    const list = data.brokers.filter((b) => {
      if (tierFilter !== 'ALL' && b.classification !== tierFilter) return false;
      if (q) {
        const topSymbols = [...b.topBoughtStocks, ...b.topSoldStocks]
          .map((x) => x.symbol.toLowerCase())
          .join(' ');
        if (!b.brokerId.toLowerCase().includes(q) && !topSymbols.includes(q)) {
          return false;
        }
      }
      return true;
    });
    list.sort((a, b) => {
      const av =
        sortBy === 'netValue'
          ? a.netValue
          : sortBy === 'totalTurnover'
            ? a.buyValue + a.sellValue
            : sortBy === 'txCount'
              ? a.txCount
              : a.netAccumulationRatio;
      const bv =
        sortBy === 'netValue'
          ? b.netValue
          : sortBy === 'totalTurnover'
            ? b.buyValue + b.sellValue
            : sortBy === 'txCount'
              ? b.txCount
              : b.netAccumulationRatio;
      return sortDir === 'desc' ? bv - av : av - bv;
    });
    return list;
  }, [data, search, tierFilter, sortBy, sortDir]);

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  return (
    <div className="space-y-4">
      <FloorSheetToolbar
        title="Broker Intelligence Engine"
        subtitle="Multi-factor broker accumulation & distribution classification based on net rupee value, buy/sell imbalance ratio & minimum turnover floor — never transaction count alone."
        selectedDate={selectedDate}
        availableDates={data?.availableDates ?? []}
        validation={data?.validation ?? null}
        onDateChange={(d) => {
          setSelectedDate(d);
          setAppliedFrom('');
          setAppliedTo('');
          setRangeFrom('');
          setRangeTo('');
          void fetchBrokers(d, config, '', '');
        }}
        onDataUpdated={(d) => {
          if (d) setSelectedDate(d);
          void fetchBrokers(d ?? '');
        }}
        rightExtra={
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Thresholds
          </button>
        }
      />

      <SmartBrokerLeaderboardPanel onSelectSymbol={onInspectStockFloorSheet} />

      {/* Date Range Selection Bar */}
      {(data?.availableDates?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <CalendarRange className="w-3.5 h-3.5 text-indigo-500 mr-1" />
            <span className="text-[11px] font-medium text-slate-500 mr-1">Date Range:</span>
            {([
              { id: 'latest', label: 'Latest' },
              { id: 5, label: '5D' },
              { id: 10, label: '10D' },
              { id: 'all', label: `All (${data!.availableDates.length}D)` },
            ] as const).map((preset) => {
              const dates = data!.availableDates;
              const end = dates[dates.length - 1];
              const active =
                preset.id === 'latest'
                  ? !appliedFrom && !appliedTo
                  : preset.id === 'all'
                    ? appliedFrom === dates[0] && appliedTo === end
                    : appliedTo === end &&
                      appliedFrom === dates[Math.max(0, dates.length - preset.id)];
              return (
                <button
                  key={String(preset.id)}
                  type="button"
                  onClick={() => applyQuickPreset(preset.id)}
                  className={`px-2 py-1 rounded-md text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              From
              <input
                type="date"
                value={rangeFrom}
                min={data!.availableDates[0]}
                max={data!.availableDates[data!.availableDates.length - 1]}
                onChange={(e) => setRangeFrom(e.target.value)}
                aria-label="Broker intelligence from date"
                className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              To
              <input
                type="date"
                value={rangeTo}
                min={data!.availableDates[0]}
                max={data!.availableDates[data!.availableDates.length - 1]}
                onChange={(e) => setRangeTo(e.target.value)}
                aria-label="Broker intelligence to date"
                className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => applyDateRange(rangeFrom, rangeTo)}
              disabled={!rangeFrom && !rangeTo}
              className="px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-40"
            >
              Apply
            </button>
            {(appliedFrom || appliedTo) && (
              <button
                type="button"
                onClick={() => applyQuickPreset('latest')}
                className="px-2 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {configOpen && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Configurable Classification Thresholds
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Classification requires BOTH net NPR value AND buy/sell imbalance ratio to meet threshold (plus minimum turnover floor). Transaction count alone never shifts a broker tier.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setConfig(DEFAULT_BROKER_CLASSIFICATION_CONFIG);
                void fetchBrokers(selectedDate, DEFAULT_BROKER_CLASSIFICATION_CONFIG);
              }}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Reset Defaults
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="block text-slate-600 dark:text-slate-400">
                Strong Accum Min Net (Rs)
              </span>
              <input
                type="number"
                value={config.minNetValueStrongAccum}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, minNetValueStrongAccum: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-slate-600 dark:text-slate-400">
                Strong Accum Min Ratio (0-1)
              </span>
              <input
                type="number"
                step="0.02"
                min="0"
                max="1"
                value={config.minNetRatioStrongAccum}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, minNetRatioStrongAccum: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-slate-600 dark:text-slate-400">
                Moderate Min Net (Rs)
              </span>
              <input
                type="number"
                value={config.minNetValueModerateAccum}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  setConfig((c) => ({
                    ...c,
                    minNetValueModerateAccum: val,
                    minNetValueModerateDist: val,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-slate-600 dark:text-slate-400">
                Min Total Turnover Floor (Rs)
              </span>
              <input
                type="number"
                value={config.minTotalTurnoverForClassification}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    minTotalTurnoverForClassification: Number(e.target.value) || 0,
                  }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 tabular-nums"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void fetchBrokers(selectedDate, config)}
                className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white"
              >
                Re-Evaluate Tiers
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          Loading broker flow classification…
        </div>
      ) : !data || !data.tradingDate ? (
        <EmptyFloorSheetState />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className={`${activeBrokerId ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-3`}>
            {/* Tier distribution summary + filters */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {TIERS.map((tier) => {
                  const count =
                    tier === 'ALL' ? data.brokers.length : data.tierCounts[tier];
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setTierFilter(tier)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                        tierFilter === tier
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {tier} ({count})
                    </button>
                  );
                })}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Broker # or stock symbol…"
                  className="pl-7 pr-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto max-h-[620px]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Broker</th>
                      <th className="py-2.5 px-2 font-medium text-right">Buy Value</th>
                      <th className="py-2.5 px-2 font-medium text-right">Sell Value</th>
                      <th
                        onClick={() => toggleSort('netValue')}
                        className="py-2.5 px-2 font-medium text-right cursor-pointer hover:text-indigo-600"
                      >
                        Net Value {sortBy === 'netValue' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </th>
                      <th
                        onClick={() => toggleSort('netRatio')}
                        className="py-2.5 px-2 font-medium text-right cursor-pointer hover:text-indigo-600"
                      >
                        Net % {sortBy === 'netRatio' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </th>
                      <th className="py-2.5 px-2 font-medium text-right">B/S Ratio</th>
                      <th
                        onClick={() => toggleSort('txCount')}
                        className="py-2.5 px-2 font-medium text-right cursor-pointer hover:text-indigo-600"
                      >
                        Tx / Avg {sortBy === 'txCount' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </th>
                      <th className="py-2.5 px-2 font-medium">Top Bought / Sold</th>
                      <th className="py-2.5 px-3 font-medium">Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredBrokers.map((b) => (
                      <tr
                        key={b.brokerId}
                        onClick={() => setActiveBrokerId(b.brokerId)}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                          activeBrokerId === b.brokerId ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
                        }`}
                      >
                        <td className="py-2 px-3 font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
                          #{b.brokerId}
                          <div className="text-[10px] font-normal text-slate-500">
                            {b.securitiesTradedCount} scrips
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatNprCompact(b.buyValue)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatNprCompact(b.sellValue)}
                        </td>
                        <td
                          className={`py-2 px-2 text-right tabular-nums font-semibold ${
                            b.netValue >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatNprCompact(b.netValue, true)}
                          {b.netValueDeltaVsPrev !== null && (
                            <div className="text-[10px] font-normal text-slate-500">
                              Δ {formatNprCompact(b.netValueDeltaVsPrev, true)}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums">
                          {b.netAccumulationRatio >= 0 ? '+' : ''}
                          {(b.netAccumulationRatio * 100).toFixed(1)}%
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {b.buySellRatio !== null ? `${b.buySellRatio.toFixed(2)}x` : 'Buy-only'}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {b.txCount}
                          <div className="text-[10px] text-slate-500">
                            {formatNprCompact(b.avgTxSize)}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <div className="text-emerald-700 dark:text-emerald-300">
                            + {b.topBoughtStocks.slice(0, 2).map((s) => s.symbol).join(', ') || '–'}
                          </div>
                          <div className="text-rose-700 dark:text-rose-300">
                            - {b.topSoldStocks.slice(0, 2).map((s) => s.symbol).join(', ') || '–'}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[11px] border ${tierBadgeClass(b.classification)}`}
                          >
                            {b.classification}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {activeBrokerId && (
            <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4 self-start">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Broker #{activeBrokerId} Dossier
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Session {selectedDate}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveBrokerId(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Close broker profile"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {profileLoading ? (
                <div className="text-xs text-slate-500 py-6 text-center">
                  Loading Broker #{activeBrokerId} holdings & history…
                </div>
              ) : !profile ? (
                <div className="text-xs text-slate-500 py-6 text-center">
                  Broker #{activeBrokerId} had no executed trades on {selectedDate}.
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-xs font-medium border ${tierBadgeClass(profile.current.classification)}`}
                    >
                      {profile.current.classification}
                    </span>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {profile.current.classificationRationale}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                      <div className="text-slate-500">Net Qty</div>
                      <div className="font-semibold tabular-nums">
                        {profile.current.netQty >= 0 ? '+' : ''}
                        {profile.current.netQty.toLocaleString()}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                      <div className="text-slate-500">Avg Tx Size</div>
                      <div className="font-semibold tabular-nums">
                        {formatNprCompact(profile.current.avgTxSize)}
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      Top Stock Positions ({profile.positions.length})
                    </h3>
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {profile.positions.slice(0, 20).map((pos) => (
                        <div
                          key={pos.symbol}
                          className="py-1.5 flex items-center justify-between text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onInspectStockFloorSheet(pos.symbol, selectedDate)}
                            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {pos.symbol}
                          </button>
                          <div className="text-right tabular-nums">
                            <span
                              className={
                                pos.netValue >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                  : 'text-rose-600 dark:text-rose-400 font-medium'
                              }
                            >
                              {formatNprCompact(pos.netValue, true)}
                            </span>
                            <span className="text-[11px] text-slate-500 ml-1.5">
                              ({pos.netQty >= 0 ? '+' : ''}
                              {pos.netQty.toLocaleString()} sh)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {profile.history.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                        Multi-Session Net Activity
                      </h3>
                      <div className="space-y-1">
                        {profile.history.slice(-8).reverse().map((h) => (
                          <div
                            key={h.date}
                            className="flex items-center justify-between text-xs rounded border border-slate-100 dark:border-slate-800 px-2 py-1"
                          >
                            <span className="tabular-nums text-slate-600 dark:text-slate-400">
                              {h.date}
                            </span>
                            <span
                              className={`tabular-nums font-medium ${
                                h.netValue >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatNprCompact(h.netValue, true)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
