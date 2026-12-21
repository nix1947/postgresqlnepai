import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  Bookmark,
  CheckCheck,
  Download,
  LineChart,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
} from 'lucide-react';
import type { SymbolInfo } from '../types/market';

interface SignalCallRow {
  id: string;
  symbol: string;
  source: string;
  archetype: string | null;
  verdict: string | null;
  conviction: number | null;
  entryPrice: number | null;
  entryDate: string;
  currentPrice: number | null;
  returnPct: number | null;
  return5dPct: number | null;
  return20dPct: number | null;
  nepseReturnPct: number | null;
  alphaPct: number | null;
  sessionsElapsed: number;
  outcome: 'Win' | 'Loss' | 'Flat' | 'Pending';
  notes: string | null;
}

interface TrackRecordPayload {
  marketDate: string | null;
  currentNepseIndex: number | null;
  summary: {
    totalCalls: number;
    scoredCalls: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
    avgAlphaPct: number | null;
    bestCall: { symbol: string; returnPct: number; source: string } | null;
    worstCall: { symbol: string; returnPct: number; source: string } | null;
  };
  bySource: Array<{
    source: string;
    total: number;
    winRatePct: number | null;
    avgReturnPct: number | null;
    avgAlphaPct: number | null;
  }>;
  calls: SignalCallRow[];
}

interface AlertRule {
  id: string;
  symbol: string | null;
  ruleType: string;
  threshold: number | null;
  label: string;
  enabled: boolean;
  lastTriggeredAt: string | null;
}

interface AlertEvent {
  id: string;
  symbol: string;
  ruleType: string;
  title: string;
  detail: string;
  severity: 'info' | 'opportunity' | 'warning';
  read: boolean;
  triggeredDate: string;
}

interface SnapshotPoint {
  snapshotDate: string;
  ltp: number | null;
  pe: number | null;
  pb: number | null;
  roePct: number | null;
  earlyScore: number | null;
  nas: number | null;
  sectorMedianPe: number | null;
  sectorMedianPb: number | null;
}

interface PresetItem {
  id: string;
  name: string;
  scope: string;
  filters: Record<string, unknown>;
  createdAt: string;
}

export interface ProCommandCenterViewProps {
  allSymbols: SymbolInfo[];
  initialTab?: 'track-record' | 'alerts' | 'presets';
  onInspectSymbol: (sym: string) => void;
  onAlertsUpdated?: (unreadCount: number) => void;
}

function fmtPct(val: number | null): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
}

function fmtSource(source: string): string {
  switch (source) {
    case 'ai_trader':
      return 'AI Trader';
    case 'value_investor':
      return 'Value AI';
    case 'early_finder':
      return 'Early Finder';
    case 'long_trend':
      return 'Long Trend';
    default:
      return 'Manual';
  }
}

export const ProCommandCenterView: React.FC<ProCommandCenterViewProps> = ({
  allSymbols,
  initialTab = 'track-record',
  onInspectSymbol,
  onAlertsUpdated,
}) => {
  const [tab, setTab] = useState<'track-record' | 'alerts' | 'presets'>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);

  // Track Record
  const [track, setTrack] = useState<TrackRecordPayload | null>(null);
  const [trackSource, setTrackSource] = useState<string>('');
  const [trackLoading, setTrackLoading] = useState<boolean>(false);

  // Alerts
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [alertLoading, setAlertLoading] = useState<boolean>(false);
  const [newAlertSymbol, setNewAlertSymbol] = useState<string>('');
  const [newAlertType, setNewAlertType] = useState<string>('nas_above');
  const [newAlertThreshold, setNewAlertThreshold] = useState<string>('25');

  // Presets & Snapshots
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [presetName, setPresetName] = useState<string>('');
  const [presetArchetype, setPresetArchetype] = useState<string>('Stealth Accumulation');
  const [presetMinConf, setPresetMinConf] = useState<string>('65');
  const [histSymbol, setHistSymbol] = useState<string>('TPC');
  const [histPoints, setHistPoints] = useState<SnapshotPoint[]>([]);
  const [snapBusy, setSnapBusy] = useState<boolean>(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const loadTrackRecord = useCallback(async (sourceFilter = '') => {
    setTrackLoading(true);
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (sourceFilter) params.set('source', sourceFilter);
      const res = await fetch(`/api/pro/track-record?${params.toString()}`);
      if (!res.ok) return;
      const body = (await res.json()) as TrackRecordPayload;
      setTrack(body);
    } finally {
      setTrackLoading(false);
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    setAlertLoading(true);
    try {
      const res = await fetch('/api/pro/alerts');
      if (!res.ok) return;
      const body = (await res.json()) as {
        rules: AlertRule[];
        events: AlertEvent[];
        unreadCount: number;
      };
      setRules(body.rules ?? []);
      setEvents(body.events ?? []);
      const count = body.unreadCount ?? 0;
      setUnreadCount(count);
      onAlertsUpdated?.(count);
    } finally {
      setAlertLoading(false);
    }
  }, [onAlertsUpdated]);

  const loadPresets = useCallback(async () => {
    try {
      const res = await fetch('/api/pro/presets');
      if (!res.ok) return;
      const body = (await res.json()) as { presets: PresetItem[] };
      setPresets(body.presets ?? []);
    } catch {
      // non-fatal
    }
  }, []);

  const loadValHistory = useCallback(async (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    try {
      const res = await fetch(`/api/pro/valuation-history/${encodeURIComponent(clean)}?limit=60`);
      if (!res.ok) return;
      const body = (await res.json()) as { points: SnapshotPoint[] };
      setHistPoints(body.points ?? []);
    } catch {
      setHistPoints([]);
    }
  }, []);

  useEffect(() => {
    void loadTrackRecord(trackSource);
    void loadAlerts();
    void loadPresets();
    void loadValHistory(histSymbol);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLogRadarTop5 = async () => {
    const res = await fetch('/api/pro/track-record/log-early-finder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 5 }),
    });
    const body = (await res.json()) as { logged?: number; symbols?: string[] };
    showNotice(
      body.logged && body.logged > 0
        ? `Logged ${body.logged} radar picks: ${(body.symbols ?? []).join(', ')}`
        : 'Today’s top radar picks are already logged.'
    );
    void loadTrackRecord(trackSource);
  };

  const handleDeleteCall = async (id: string) => {
    await fetch(`/api/pro/track-record/${encodeURIComponent(id)}`, { method: 'DELETE' });
    void loadTrackRecord(trackSource);
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const needsThreshold =
      newAlertType === 'price_below' ||
      newAlertType === 'price_above' ||
      newAlertType === 'nas_above' ||
      newAlertType === 'early_score_above' ||
      newAlertType === 'trend_rs_above' ||
      newAlertType === 'margin_risk_high' ||
      newAlertType === 'margin_opportunity';
    const res = await fetch('/api/pro/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: newAlertSymbol.trim().toUpperCase() || null,
        ruleType: newAlertType,
        threshold: needsThreshold ? Number(newAlertThreshold) : null,
      }),
    });
    if (res.ok) {
      setNewAlertSymbol('');
      showNotice('Alert rule created.');
      void loadAlerts();
    }
  };

  const handleEvaluateAlerts = async () => {
    setAlertLoading(true);
    try {
      const res = await fetch('/api/pro/alerts/evaluate', { method: 'POST' });
      const body = (await res.json()) as {
        evaluatedRules?: number;
        newEvents?: number;
        events?: AlertEvent[];
        unreadCount?: number;
      };
      setEvents(body.events ?? []);
      const count = body.unreadCount ?? 0;
      setUnreadCount(count);
      onAlertsUpdated?.(count);
      showNotice(`Checked ${body.evaluatedRules ?? 0} active rules · ${body.newEvents ?? 0} new alerts.`);
    } finally {
      setAlertLoading(false);
    }
  };

  const handleToggleAlert = async (id: string, enabled: boolean) => {
    await fetch(`/api/pro/alerts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    void loadAlerts();
  };

  const handleDeleteAlert = async (id: string) => {
    await fetch(`/api/pro/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    void loadAlerts();
  };

  const handleMarkAllRead = async () => {
    await fetch('/api/pro/alerts/events/read-all', { method: 'POST' });
    void loadAlerts();
  };

  const handleMarkOneRead = async (id: string) => {
    await fetch(`/api/pro/alerts/events/${encodeURIComponent(id)}/read`, { method: 'POST' });
    void loadAlerts();
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    const res = await fetch('/api/pro/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: presetName.trim(),
        scope: 'early_finder',
        filters: {
          archetype: presetArchetype,
          minConfidence: Number(presetMinConf) || 50,
        },
      }),
    });
    if (res.ok) {
      setPresetName('');
      showNotice('Filter preset saved.');
      void loadPresets();
    }
  };

  const handleDeletePreset = async (id: string) => {
    await fetch(`/api/pro/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    void loadPresets();
  };

  const handleCaptureSnapshot = async () => {
    setSnapBusy(true);
    try {
      const res = await fetch('/api/pro/snapshots/capture', { method: 'POST' });
      const body = (await res.json()) as { snapshotDate?: string; savedCount?: number };
      showNotice(`Captured ${body.savedCount ?? 0} stocks for ${body.snapshotDate ?? 'today'}.`);
      void loadValHistory(histSymbol);
    } finally {
      setSnapBusy(false);
    }
  };

  const needsThreshold =
    newAlertType === 'price_below' ||
    newAlertType === 'price_above' ||
    newAlertType === 'nas_above' ||
    newAlertType === 'early_score_above' ||
    newAlertType === 'trend_rs_above' ||
    newAlertType === 'margin_risk_high' ||
    newAlertType === 'margin_opportunity';

  // Simple inline SVG polyline for historical P/E vs Sector Median P/E
  const pePoints = histPoints.filter((p) => p.pe !== null && p.pe > 0);
  const renderSparkline = () => {
    if (pePoints.length === 0) {
      return (
        <div className="text-xs text-slate-500 py-6 text-center">
          No snapshot data for {histSymbol.toUpperCase()} yet. Click &ldquo;Capture Today&apos;s Snapshot&rdquo; to start recording daily P/E &amp; P/B history.
        </div>
      );
    }
    const vals = pePoints.flatMap((p) =>
      [p.pe, p.sectorMedianPe].filter((v): v is number => v !== null && Number.isFinite(v))
    );
    const minV = Math.min(...vals) * 0.9;
    const maxV = Math.max(...vals) * 1.1;
    const span = Math.max(1, maxV - minV);
    const w = 520;
    const h = 110;
    const xAt = (i: number) =>
      pePoints.length === 1 ? w / 2 : 16 + (i / (pePoints.length - 1)) * (w - 32);
    const yAt = (v: number) => h - 18 - ((v - minV) / span) * (h - 32);
    const peLine = pePoints.map((p, i) => `${xAt(i)},${yAt(p.pe ?? minV)}`).join(' ');
    const medLine = pePoints
      .filter((p) => p.sectorMedianPe !== null)
      .map((p, i) => `${xAt(i)},${yAt(p.sectorMedianPe ?? minV)}`)
      .join(' ');
    const latest = pePoints[pePoints.length - 1];

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
            {histSymbol.toUpperCase()} · {pePoints.length} daily snapshot{pePoints.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-4 text-[11px] font-mono">
            <span className="text-blue-600 dark:text-blue-400">
              P/E: {latest.pe?.toFixed(2) ?? '—'}x
            </span>
            <span className="text-slate-500">
              Sector Median: {latest.sectorMedianPe?.toFixed(2) ?? '—'}x
            </span>
            <span className="text-emerald-600 dark:text-emerald-400">
              P/B: {latest.pb?.toFixed(2) ?? '—'}x
            </span>
          </div>
        </div>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28 bg-slate-50 dark:bg-slate-950 rounded border border-slate-200 dark:border-slate-800">
          {pePoints.length > 1 && medLine && (
            <polyline fill="none" stroke="#94a3b8" strokeDasharray="4 4" strokeWidth="1.5" points={medLine} />
          )}
          {pePoints.length > 1 && (
            <polyline fill="none" stroke="#2563eb" strokeWidth="2" points={peLine} />
          )}
          {pePoints.map((p, i) => (
            <circle key={p.snapshotDate} cx={xAt(i)} cy={yAt(p.pe ?? minV)} r="3.5" fill="#2563eb">
              <title>
                {p.snapshotDate}: P/E {p.pe?.toFixed(2)}x (Sector {p.sectorMedianPe?.toFixed(2) ?? '—'}x)
              </title>
            </circle>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
              Track Record, Alerts &amp; Research Vault
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Measure every AI and Early-Finding call against NEPSE, trigger automated broker/valuation alerts, and archive daily P/E &amp; P/B history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setTab('track-record')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'track-record'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>Track Record</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'alerts'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('presets')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'presets'
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
            }`}
          >
            <LineChart className="w-3.5 h-3.5" />
            <span>History &amp; Presets</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* ---------------- TRACK RECORD TAB ---------------- */}
      {tab === 'track-record' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] text-slate-500">Logged Calls</div>
              <div className="text-xl font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {track?.summary.totalCalls ?? 0}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {track?.summary.scoredCalls ?? 0} scored (&ge;1 session)
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] text-slate-500">Win Rate</div>
              <div className="text-xl font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {track?.summary.winRatePct !== null && track?.summary.winRatePct !== undefined
                  ? `${track.summary.winRatePct.toFixed(1)}%`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">vs entry LTP</div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] text-slate-500">Avg Return</div>
              <div className="text-xl font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {fmtPct(track?.summary.avgReturnPct ?? null)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Alpha vs NEPSE: {fmtPct(track?.summary.avgAlphaPct ?? null)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] text-slate-500">Best Call</div>
              <div className="text-xl font-mono font-bold text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                {track?.summary.bestCall
                  ? `${track.summary.bestCall.symbol} ${fmtPct(track.summary.bestCall.returnPct)}`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {track?.summary.bestCall ? fmtSource(track.summary.bestCall.source) : 'Log calls to score'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={trackSource}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTrackSource(val);
                    void loadTrackRecord(val);
                  }}
                  aria-label="Filter track record source"
                  className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="">All sources</option>
                  <option value="ai_trader">AI Trader</option>
                  <option value="value_investor">Value Investor AI</option>
                  <option value="early_finder">Early Finder Radar</option>
                  <option value="long_trend">Long-Trend Catcher</option>
                  <option value="manual">Manual</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleLogRadarTop5()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log Radar Top 5</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href="/api/pro/export/track-record.csv"
                  download="nepse-track-record.csv"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </a>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadTrackRecord(trackSource)}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  aria-label="Refresh track record"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${trackLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {!track || track.calls.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                No signal calls logged yet. Every future AI Trader &amp; Value Investor verdict auto-logs here — or click &ldquo;Log Radar Top 5&rdquo; to start tracking today&apos;s Early-Finding candidates.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="text-left text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Ticker</th>
                      <th className="py-2 pr-3 font-medium">Source</th>
                      <th className="py-2 pr-3 font-medium">Verdict</th>
                      <th className="py-2 pr-3 font-medium text-right">Entry</th>
                      <th className="py-2 pr-3 font-medium text-right">Now</th>
                      <th className="py-2 pr-3 font-medium text-right">Return</th>
                      <th className="py-2 pr-3 font-medium text-right">Alpha</th>
                      <th className="py-2 pr-3 font-medium text-right">Outcome</th>
                      <th className="py-2 font-medium text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {track.calls.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(c.symbol)}
                            className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>{c.symbol}</span>
                            <ArrowUpRight className="w-3 h-3 opacity-60" />
                          </button>
                          <div className="text-[10px] text-slate-400 font-mono">{c.entryDate}</div>
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {fmtSource(c.source)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {c.verdict ?? '—'}
                          {c.conviction !== null ? ` (${c.conviction})` : ''}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {c.entryPrice !== null ? c.entryPrice.toFixed(1) : '—'}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {c.currentPrice !== null ? c.currentPrice.toFixed(1) : '—'}
                        </td>
                        <td
                          className={`py-2 pr-3 text-right font-mono tabular-nums font-semibold ${
                            (c.returnPct ?? 0) > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : (c.returnPct ?? 0) < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                          }`}
                        >
                          {fmtPct(c.returnPct)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {fmtPct(c.alphaPct)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono text-[11px]">{c.outcome}</td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteCall(c.id)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                            aria-label="Delete call"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- ALERTS & INBOX TAB ---------------- */}
      {tab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alert Rules ({rules.length})
              </h3>
              <button
                type="button"
                onClick={() => void handleEvaluateAlerts()}
                disabled={alertLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${alertLoading ? 'animate-spin' : ''}`} />
                <span>Evaluate Now</span>
              </button>
            </div>

            <form onSubmit={handleCreateAlert} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                list="pro-alert-symbols"
                value={newAlertSymbol}
                onChange={(e) => setNewAlertSymbol(e.target.value.toUpperCase())}
                placeholder="Any ticker"
                className="px-2.5 py-1.5 text-xs font-mono uppercase rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <datalist id="pro-alert-symbols">
                {allSymbols.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.name}
                  </option>
                ))}
              </datalist>
              <select
                value={newAlertType}
                onChange={(e) => setNewAlertType(e.target.value)}
                aria-label="Alert rule type"
                className="px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 sm:col-span-1"
              >
                <option value="nas_above">NAS &ge;</option>
                <option value="early_score_above">Early Score &ge;</option>
                <option value="price_below">Price &le;</option>
                <option value="price_above">Price &ge;</option>
                <option value="buy_zone">In Buy Zone</option>
                <option value="mf_divergence">MF Divergence</option>
                <option value="lockin_overhang">Lock-In Overhang</option>
                <option value="stage2_breakout">Stage 2A / 2C Clean Trend</option>
                <option value="trend_rs_above">Trend RS Rank &ge;</option>
                <option value="margin_risk_high">Margin-Call Risk &ge;</option>
                <option value="margin_opportunity">Margin Opportunity &ge;</option>
              </select>
              <input
                type="number"
                step="any"
                disabled={!needsThreshold}
                value={needsThreshold ? newAlertThreshold : ''}
                onChange={(e) => setNewAlertThreshold(e.target.value)}
                placeholder={needsThreshold ? 'Threshold' : 'Auto'}
                className="px-2.5 py-1.5 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-40"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>

            {rules.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                Add a rule like &ldquo;Any ticker · NAS &ge; 25&rdquo; or &ldquo;EBL · Price &le; 600&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {rules.map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                        {r.label}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {r.lastTriggeredAt
                          ? `Last fired ${r.lastTriggeredAt.slice(0, 10)}`
                          : 'Waiting for match'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleAlert(r.id, !r.enabled)}
                        className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                          r.enabled
                            ? 'border-emerald-300 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : 'border-slate-300 text-slate-500 dark:border-slate-700'
                        }`}
                      >
                        {r.enabled ? 'On' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAlert(r.id)}
                        className="p-1 text-slate-400 hover:text-rose-600"
                        aria-label="Delete alert rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alert Inbox ({unreadCount} unread)
              </h3>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>

            {events.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                No alert notifications yet. Create a rule and click Evaluate Now.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className={`py-2.5 flex items-start justify-between gap-3 text-xs ${
                      ev.read ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectSymbol(ev.symbol)}
                          className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {ev.symbol}
                        </button>
                        <span
                          className={`text-[10px] font-semibold uppercase ${
                            ev.severity === 'warning'
                              ? 'text-rose-600 dark:text-rose-400'
                              : ev.severity === 'opportunity'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-500'
                          }`}
                        >
                          {ev.severity}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {ev.triggeredDate}
                        </span>
                      </div>
                      <div className="font-medium text-slate-800 dark:text-slate-100">{ev.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{ev.detail}</div>
                    </div>
                    {!ev.read && (
                      <button
                        type="button"
                        onClick={() => void handleMarkOneRead(ev.id)}
                        className="text-[10px] font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                      >
                        Read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- HISTORY & PRESETS TAB ---------------- */}
      {tab === 'presets' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Historical Valuation Snapshots
              </h3>
              <button
                type="button"
                onClick={() => void handleCaptureSnapshot()}
                disabled={snapBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${snapBusy ? 'animate-spin' : ''}`} />
                <span>Capture Today&apos;s Snapshot</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                list="pro-alert-symbols"
                value={histSymbol}
                onChange={(e) => setHistSymbol(e.target.value.toUpperCase())}
                placeholder="Ticker (e.g. TPC)"
                className="w-36 px-2.5 py-1.5 text-xs font-mono uppercase rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => void loadValHistory(histSymbol)}
                className="px-3 py-1.5 text-xs font-semibold rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Load P/E &amp; P/B Trend
              </button>
              <a
                href="/api/pro/export/early-finder.csv?minConfidence=50"
                download="nepse-early-finder.csv"
                className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Radar CSV</span>
              </a>
            </div>

            {renderSparkline()}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Early-Finder Presets ({presets.length})
              </h3>
            </div>

            <form onSubmit={handleSavePreset} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name"
                className="px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <select
                value={presetArchetype}
                onChange={(e) => setPresetArchetype(e.target.value)}
                aria-label="Preset archetype"
                className="px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="">All archetypes</option>
                <option value="MF+Broker Early Base">MF+Broker Early Base</option>
                <option value="Stealth Accumulation">Stealth Accumulation</option>
                <option value="Deep-Value Turnaround">Deep-Value Turnaround</option>
                <option value="Bonus/Reserve Catalyst">Bonus/Reserve Catalyst</option>
                <option value="Quality Compounder">Quality Compounder</option>
              </select>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={presetMinConf}
                  onChange={(e) => setPresetMinConf(e.target.value)}
                  className="w-16 px-2 py-1.5 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  title="Minimum confidence %"
                />
                <button
                  type="submit"
                  className="flex-1 px-3 py-1.5 text-xs font-semibold rounded bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  Save
                </button>
              </div>
            </form>

            {presets.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                Save your favorite Early-Finding screens for one-click CSV export anytime.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {presets.map((p) => {
                  const arch = String(p.filters.archetype ?? '');
                  const minC = Number(p.filters.minConfidence ?? 50);
                  const params = new URLSearchParams({ minConfidence: String(minC) });
                  if (arch) params.set('archetype', arch);
                  return (
                    <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {arch || 'All archetypes'} · min {minC}% conf
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={`/api/pro/export/early-finder.csv?${params.toString()}`}
                          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Export CSV
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeletePreset(p.id)}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          aria-label="Delete preset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
