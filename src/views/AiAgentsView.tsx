import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Download,
  History,
  Layers,
  Plus,
  Printer,
  Radar,
  RefreshCw,
  Scale,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useWatchlist } from '../hooks/useWatchlist';
import type {
  AiAgentChatResponse,
  AiAgentHistoryItem,
  AiAgentHistoryResponse,
  AiAgentPersona,
  AiAgentPersonaResponse,
  AiAgentSavedRun,
  AiAgentStatusResponse,
  AiAgentToolCallTrace,
  AiAgentVerdictAction,
} from '../types/aiAgents';
import type { MasterScreenerResponse, MasterScreenerRow } from '../types/fundamental';
import type { SymbolInfo } from '../types/market';

export interface AiAgentsViewProps {
  allSymbols: SymbolInfo[];
  masterData: MasterScreenerResponse | null;
  initialSymbol?: string | null;
  initialPersona?: AiAgentPersona;
  onInspectSymbol: (symbol: string) => void;
  onInspectStockFloorSheet?: (symbol: string) => void;
}

interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  persona: AiAgentPersona;
  symbol?: string | null;
  compareSymbol?: string | null;
  content: string;
  response?: AiAgentChatResponse;
  error?: string;
  createdAt: string;
}

interface EarlyFinderCandidateView {
  symbol: string;
  companyName: string;
  sector: string;
  ltp: number | null;
  return20dPct: number | null;
  earlyFindingScore: number;
  archetype: string;
  sectorRelative: {
    pe: number | null;
    sectorMedianPe: number | null;
    peDiscountVsSectorPct: number | null;
    pb: number | null;
    sectorMedianPb: number | null;
  };
  dataAudit: {
    confidenceScore: number;
    warnings: string[];
    cashYieldPct: number | null;
    bonusPct: number | null;
    accumulatedLossFlag: boolean;
  };
  brokerFlow: {
    avgNas: number | null;
    avgDrs: number | null;
    selfMatchPct: number | null;
  } | null;
  reasons: string[];
}

interface EarlyFinderReportView {
  marketDate: string | null;
  totalEvaluated: number;
  candidates: EarlyFinderCandidateView[];
}

function archetypeBadgeStyle(archetype: string): string {
  switch (archetype) {
    case 'MF+Broker Early Base':
      return 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800';
    case 'Stealth Accumulation':
      return 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800';
    case 'Deep-Value Turnaround':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
    case 'Bonus/Reserve Catalyst':
      return 'bg-teal-100 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800';
    case 'Avoid / Trap':
      return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function verdictStyle(action: AiAgentVerdictAction | null): string {
  switch (action) {
    case 'BUY':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
    case 'ACCUMULATE':
      return 'bg-teal-100 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800';
    case 'HOLD':
      return 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800';
    case 'WATCH':
      return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
    case 'AVOID':
    case 'SELL':
      return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

function convictionBarColor(action: AiAgentVerdictAction | null, isTrader: boolean): string {
  if (action === 'BUY' || action === 'ACCUMULATE') return 'bg-emerald-500';
  if (action === 'AVOID' || action === 'SELL') return 'bg-rose-500';
  if (action === 'WATCH') return 'bg-amber-500';
  return isTrader ? 'bg-blue-500' : 'bg-emerald-500';
}

function formatTimeShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function renderInlineFormatted(
  text: string,
  knownSymbols: Set<string>,
  onInspectSymbol: (sym: string) => void
): React.ReactNode[] {
  const segments = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      const inner = seg.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-slate-100">
          {renderTickerTokens(inner, knownSymbols, onInspectSymbol, `b-${idx}`)}
        </strong>
      );
    }
    if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
      const inner = seg.slice(1, -1);
      const upper = inner.trim().toUpperCase();
      if (knownSymbols.has(upper)) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onInspectSymbol(upper)}
            className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline px-1 rounded bg-blue-50/70 dark:bg-blue-950/40"
          >
            {upper}
          </button>
        );
      }
      return (
        <code
          key={idx}
          className="font-mono text-[11px] px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
        >
          {inner}
        </code>
      );
    }
    return (
      <React.Fragment key={idx}>
        {renderTickerTokens(seg, knownSymbols, onInspectSymbol, `t-${idx}`)}
      </React.Fragment>
    );
  });
}

function renderTickerTokens(
  text: string,
  knownSymbols: Set<string>,
  onInspectSymbol: (sym: string) => void,
  keyPrefix: string
): React.ReactNode[] {
  if (knownSymbols.size === 0) return [text];
  const parts = text.split(/\b([A-Z]{2,10})\b/g);
  return parts.map((part, i) => {
    if (knownSymbols.has(part)) {
      return (
        <button
          key={`${keyPrefix}-${i}`}
          type="button"
          onClick={() => onInspectSymbol(part)}
          className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          title={`Open ${part} in Stock 360 Terminal`}
        >
          {part}
        </button>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${i}`}>{part}</React.Fragment>;
  });
}

const RichAgentText: React.FC<{
  text: string;
  knownSymbols: Set<string>;
  onInspectSymbol: (sym: string) => void;
}> = ({ text, knownSymbols, onInspectSymbol }) => {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        if (/^#{1,4}\s+/.test(line)) {
          const heading = line.replace(/^#{1,4}\s+/, '');
          return (
            <h4
              key={idx}
              className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 pt-1.5"
            >
              {renderInlineFormatted(heading, knownSymbols, onInspectSymbol)}
            </h4>
          );
        }

        if (/^[-*•]\s+/.test(line)) {
          const content = line.replace(/^[-*•]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
              <div className="min-w-0 flex-1">
                {renderInlineFormatted(content, knownSymbols, onInspectSymbol)}
              </div>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 shrink-0 w-4 text-right">
                {numMatch[1]}.
              </span>
              <div className="min-w-0 flex-1">
                {renderInlineFormatted(numMatch[2], knownSymbols, onInspectSymbol)}
              </div>
            </div>
          );
        }

        if (/^VERDICT\s*[:\-]/i.test(line) || /^CONVICTION\s*[:\-]/i.test(line)) {
          return null;
        }

        return (
          <p key={idx}>{renderInlineFormatted(line, knownSymbols, onInspectSymbol)}</p>
        );
      })}
    </div>
  );
};

const ToolTraceDrawer: React.FC<{ calls: AiAgentToolCallTrace[] }> = ({ calls }) => {
  const [open, setOpen] = useState(false);
  if (calls.length === 0) return null;

  return (
    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Database className="w-3 h-3" />
        <span>
          Checked {calls.length} live data {calls.length === 1 ? 'query' : 'queries'}
        </span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1 pl-5 text-[11px] text-slate-600 dark:text-slate-300 font-mono">
          {calls.map((c, idx) => (
            <li key={`${c.name}-${idx}`} className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-800 dark:text-slate-100">{c.name}</span>
              <span className="text-slate-400">·</span>
              <span className="font-sans text-slate-600 dark:text-slate-300">{c.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const PersonaCard: React.FC<{
  data: AiAgentPersonaResponse;
  knownSymbols: Set<string>;
  onInspectSymbol: (sym: string) => void;
}> = ({ data, knownSymbols, onInspectSymbol }) => {
  const [copied, setCopied] = useState(false);
  const isTrader = data.persona === 'trader';

  const handleCopy = () => {
    try {
      void navigator.clipboard.writeText(`${data.label}\n${data.reply}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className={`rounded-lg border p-4 bg-white dark:bg-slate-900 ${
        isTrader
          ? 'border-blue-200/90 dark:border-blue-900/70'
          : 'border-emerald-200/90 dark:border-emerald-900/70'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${
              isTrader
                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
            }`}
          >
            {isTrader ? <TrendingUp className="w-4 h-4" /> : <Scale className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {data.label}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isTrader
                ? 'Breakouts, Volume & Floor Sheet Flow'
                : 'Margin of Safety, EPS/DPS & Reserves'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {data.verdictAction && (
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${verdictStyle(
                data.verdictAction
              )}`}
            >
              {data.verdictAction}
            </span>
          )}
          {data.conviction !== null && (
            <div className="flex items-center gap-1.5" title="Conviction score">
              <div className="w-12 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${convictionBarColor(data.verdictAction, isTrader)}`}
                  style={{ width: `${Math.max(4, Math.min(100, data.conviction))}%` }}
                />
              </div>
              <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                {data.conviction}%
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Copy analysis"
            aria-label="Copy analysis"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <RichAgentText
        text={data.reply}
        knownSymbols={knownSymbols}
        onInspectSymbol={onInspectSymbol}
      />

      {data.mentionedSymbols.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wide mr-1">
            Tickers:
          </span>
          {data.mentionedSymbols.slice(0, 8).map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => onInspectSymbol(sym)}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 font-mono text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <span>{sym}</span>
              <ArrowUpRight className="w-3 h-3 opacity-60" />
            </button>
          ))}
        </div>
      )}

      <ToolTraceDrawer calls={data.toolCalls} />
    </div>
  );
};

const FocusedTickerStrip: React.FC<{
  row: MasterScreenerRow;
  label?: string;
  onInspectSymbol: (sym: string) => void;
  onInspectStockFloorSheet?: (sym: string) => void;
}> = ({ row, label, onInspectSymbol, onInspectStockFloorSheet }) => (
  <div className="px-3.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs">
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
      {label && (
        <span className="text-[10px] font-mono uppercase tracking-wide text-slate-400">{label}</span>
      )}
      <button
        type="button"
        onClick={() => onInspectSymbol(row.symbol)}
        className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
      >
        <span>{row.symbol}</span>
        <ArrowUpRight className="w-3 h-3" />
      </button>
      <span className="text-slate-500 dark:text-slate-400">{row.sector}</span>
      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
        LTP {row.ltp !== null ? `Rs ${row.ltp.toFixed(1)}` : '—'}
      </span>
      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
        P/E {row.valuation.pe !== null ? row.valuation.pe.toFixed(1) : '—'}
      </span>
      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
        EPS {row.earnings.eps !== null ? row.earnings.eps.toFixed(1) : '—'}
      </span>
      {row.dividends?.dividendYieldPct !== null &&
        row.dividends?.dividendYieldPct !== undefined && (
          <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            Div {row.dividends.dividendYieldPct.toFixed(1)}%
          </span>
        )}
      {row.mutualFund?.holdRankByValue && (
        <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
          MF #{row.mutualFund.holdRankByValue} Val
          {row.mutualFund.totalValueCr !== null
            ? ` (${row.mutualFund.totalValueCr.toFixed(1)} Cr)`
            : ''}
        </span>
      )}
      {row.mutualFund?.confluenceLabel &&
        row.mutualFund.confluenceLabel !== 'No Floor Sheet' && (
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
            {row.mutualFund.confluenceLabel}
          </span>
        )}
    </div>
    {onInspectStockFloorSheet && (
      <button
        type="button"
        onClick={() => onInspectStockFloorSheet(row.symbol)}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
      >
        <Layers className="w-3 h-3" />
        <span>Floor Sheet</span>
      </button>
    )}
  </div>
);

export const AiAgentsView: React.FC<AiAgentsViewProps> = ({
  allSymbols,
  masterData,
  initialSymbol,
  initialPersona = 'dual_debate',
  onInspectSymbol,
  onInspectStockFloorSheet,
}) => {
  const { watchlist } = useWatchlist();
  const [persona, setPersona] = useState<AiAgentPersona>(initialPersona);
  const [focusSymbol, setFocusSymbol] = useState<string>(initialSymbol ? initialSymbol.toUpperCase() : '');
  const [compareSymbol, setCompareSymbol] = useState<string>('');
  const [draft, setDraft] = useState<string>('');
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [status, setStatus] = useState<AiAgentStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [savedRuns, setSavedRuns] = useState<AiAgentSavedRun[]>([]);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [historyFilter, setHistoryFilter] = useState<string>('');
  const [radarOpen, setRadarOpen] = useState<boolean>(false);
  const [radarLoading, setRadarLoading] = useState<boolean>(false);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarReport, setRadarReport] = useState<EarlyFinderReportView | null>(null);
  const [radarArchetype, setRadarArchetype] = useState<string>('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSymbol) {
      setFocusSymbol(initialSymbol.toUpperCase());
    }
  }, [initialSymbol]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/ai-agents/history?limit=40');
      if (!res.ok) return;
      const body = (await res.json()) as AiAgentHistoryResponse;
      setSavedRuns(Array.isArray(body.runs) ? body.runs : []);
    } catch {
      // non-fatal
    }
  }, []);

  const loadEarlyFinder = useCallback(async (archetypeFilter = '') => {
    setRadarLoading(true);
    setRadarError(null);
    try {
      const params = new URLSearchParams({ minConfidence: '50', limit: '12' });
      if (archetypeFilter) params.set('archetype', archetypeFilter);
      const res = await fetch(`/api/early-finder?${params.toString()}`);
      if (!res.ok) throw new Error('Unable to load Early-Finding Radar.');
      const body = (await res.json()) as EarlyFinderReportView;
      setRadarReport(body);
    } catch (err) {
      setRadarError(err instanceof Error ? err.message : 'Failed to load radar');
    } finally {
      setRadarLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/ai-agents/status')
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load agent readiness.');
        return (await res.json()) as AiAgentStatusResponse;
      })
      .then((d) => {
        if (active) setStatus(d);
      })
      .catch((err) => {
        if (active) setStatusError(err instanceof Error ? err.message : 'Status check failed');
      });
    void loadHistory();
    return () => {
      active = false;
    };
  }, [loadHistory]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, loading]);

  const knownSymbols = useMemo(() => {
    const s = new Set<string>();
    for (const r of masterData?.rows ?? []) s.add(r.symbol.toUpperCase());
    for (const sym of allSymbols) s.add(sym.symbol.toUpperCase());
    return s;
  }, [masterData, allSymbols]);

  const focusedRow: MasterScreenerRow | null = useMemo(() => {
    const clean = focusSymbol.trim().toUpperCase();
    if (!clean || !masterData) return null;
    return masterData.rows.find((r) => r.symbol.toUpperCase() === clean) ?? null;
  }, [focusSymbol, masterData]);

  const compareRow: MasterScreenerRow | null = useMemo(() => {
    const clean = compareSymbol.trim().toUpperCase();
    if (!clean || !masterData || clean === focusSymbol.trim().toUpperCase()) return null;
    return masterData.rows.find((r) => r.symbol.toUpperCase() === clean) ?? null;
  }, [compareSymbol, focusSymbol, masterData]);

  const filteredSavedRuns = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return savedRuns;
    return savedRuns.filter(
      (r) =>
        (r.symbol ?? '').toLowerCase().includes(q) ||
        (r.compareSymbol ?? '').toLowerCase().includes(q) ||
        r.prompt.toLowerCase().includes(q) ||
        (r.consensusLabel ?? '').toLowerCase().includes(q)
    );
  }, [savedRuns, historyFilter]);

  const promptChips = useMemo(() => {
    const sym = focusSymbol.trim().toUpperCase();
    const cmp = compareSymbol.trim().toUpperCase();
    if (sym && cmp && sym !== cmp) {
      return [
        {
          label: `Head-to-head: ${sym} vs ${cmp}`,
          mode: 'dual_debate' as AiAgentPersona,
          text: `Compare ${sym} vs ${cmp} head to head. Who wins for a swing trade (tape, volume, NAS, VWAP) and who wins for long-term value (P/E, EPS, DPS, reserves, MF value)?`,
        },
        {
          label: `Better trade: ${sym} vs ${cmp}`,
          mode: 'trader' as AiAgentPersona,
          text: `Which offers the stronger swing trade setup right now: ${sym} or ${cmp}? Give exact entry, stop, and target for the winner.`,
        },
        {
          label: `Better value: ${sym} vs ${cmp}`,
          mode: 'value_investor' as AiAgentPersona,
          text: `Which is the better 3-to-5 year value investment: ${sym} or ${cmp}? Compare margin of safety, earnings durability, reserves, and dividends.`,
        },
      ];
    }
    if (sym) {
      return [
        {
          label: `Debate ${sym}`,
          mode: 'dual_debate' as AiAgentPersona,
          text: `Give me a full Trader vs Value Investor debate on ${sym}. Compare tape/floor-sheet flow against valuation, earnings quality, dividends, reserves, and mutual fund backing.`,
        },
        {
          label: `${sym} trade plan`,
          mode: 'trader' as AiAgentPersona,
          text: `Build a disciplined swing trade plan for ${sym} with entry zone, stop loss, target, and broker flow check.`,
        },
        {
          label: `${sym} intrinsic value`,
          mode: 'value_investor' as AiAgentPersona,
          text: `Evaluate ${sym} as a 3-to-5 year value investment: earnings durability, reserves, DPS sustainability, margin of safety, and risks.`,
        },
      ];
    }
    return [
      {
        label: 'Early-Finding Stealth Scan',
        mode: 'dual_debate' as AiAgentPersona,
        text: 'Run an early-finding deep research scan for pre-breakout NEPSE stocks with stealth broker accumulation, valuation discount vs live sector median P/E & P/B, clean net reserves, and flag any data-audit warnings.',
      },
      {
        label: 'Top breakout + broker flow',
        mode: 'trader' as AiAgentPersona,
        text: 'Scan for the top 5 NEPSE momentum breakout setups backed by positive Floor Sheet NAS and institutional broker accumulation. Include key levels and risk warnings.',
      },
      {
        label: 'Deep-value & dividend picks',
        mode: 'value_investor' as AiAgentPersona,
        text: 'Find the top 5 undervalued NEPSE stocks with strong EPS/ROE, solid net reserves or cash dividend yield (not just bonus shares), and acceptable regulatory/NPL risk.',
      },
      {
        label: 'Best MF + Broker confluence',
        mode: 'dual_debate' as AiAgentPersona,
        text: 'Debate the top mutual fund + broker confluence stocks right now (ranked by Rs Value deployed, not small IPO fund counts). Which ones satisfy both Trader and Value Investor?',
      },
      {
        label: 'High-risk & divergence audit',
        mode: 'dual_debate' as AiAgentPersona,
        text: 'Identify notable mutual fund vs broker divergences, accumulated losses, and high-risk stocks to avoid right now.',
      },
    ];
  }, [focusSymbol, compareSymbol]);

  const submitPrompt = useCallback(
    async (textToSend: string, modeOverride?: AiAgentPersona, symbolOverride?: string | null) => {
      const clean = textToSend.trim();
      if (!clean || loading) return;

      const activeMode = modeOverride ?? persona;
      if (modeOverride && modeOverride !== persona) {
        setPersona(modeOverride);
      }

      const activeSymbol =
        symbolOverride !== undefined
          ? symbolOverride
          : focusSymbol.trim().toUpperCase() || null;
      const activeCompare =
        symbolOverride === undefined &&
        compareSymbol.trim().toUpperCase() &&
        compareSymbol.trim().toUpperCase() !== activeSymbol
          ? compareSymbol.trim().toUpperCase()
          : null;

      const history: AiAgentHistoryItem[] = messages
        .filter((m) => !m.error)
        .slice(-6)
        .map((m) => ({
          role: m.role,
          persona: m.persona,
          content:
            m.role === 'assistant' && m.response?.dual
              ? `AI Trader: ${m.response.dual.trader.verdictAction ?? 'N/A'} | Value Investor: ${m.response.dual.valueInvestor.verdictAction ?? 'N/A'}. ${m.content}`
              : m.content,
        }));

      const userMsg: ThreadMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        persona: activeMode,
        symbol: activeSymbol,
        compareSymbol: activeCompare,
        content: clean,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setDraft('');
      setLoading(true);

      try {
        const res = await fetch('/api/ai-agents/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            persona: activeMode,
            message: clean,
            symbol: activeSymbol,
            compareSymbol: activeCompare,
            history,
          }),
        });
        const body = (await res.json()) as AiAgentChatResponse & { error?: string };
        if (!res.ok) {
          throw new Error(body.error || 'Agent request failed.');
        }

        const assistantMsg: ThreadMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          persona: activeMode,
          symbol: activeSymbol,
          compareSymbol: activeCompare,
          content: body.reply,
          response: body,
          createdAt: body.generatedAt,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        void loadHistory();
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            persona: activeMode,
            symbol: activeSymbol,
            compareSymbol: activeCompare,
            content: '',
            error: err instanceof Error ? err.message : 'Unable to reach AI agent.',
            createdAt: new Date().toISOString(),
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [loading, persona, focusSymbol, compareSymbol, messages, loadHistory]
  );

  const restoreSavedRun = useCallback((run: AiAgentSavedRun) => {
    setPersona(run.persona);
    setFocusSymbol(run.symbol ?? '');
    setCompareSymbol(run.compareSymbol ?? '');
    setMessages([
      {
        id: `ru-${run.id}`,
        role: 'user',
        persona: run.persona,
        symbol: run.symbol,
        compareSymbol: run.compareSymbol,
        content: run.prompt,
        createdAt: run.createdAt,
      },
      {
        id: `ra-${run.id}`,
        role: 'assistant',
        persona: run.persona,
        symbol: run.symbol,
        compareSymbol: run.compareSymbol,
        content: run.response.reply,
        response: run.response,
        createdAt: run.createdAt,
      },
    ]);
    setHistoryOpen(false);
  }, []);

  const handleDeleteRun = useCallback(async (id: string) => {
    try {
      await fetch(`/api/ai-agents/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setSavedRuns((prev) => prev.filter((r) => r.id !== id));
    } catch {
      // ignore
    }
  }, []);

  const handleClearAllSaved = useCallback(async () => {
    try {
      await fetch('/api/ai-agents/history', { method: 'DELETE' });
      setSavedRuns([]);
    } catch {
      // ignore
    }
  }, []);

  const coverage = status?.dataCoverage;

  return (
    <div className="space-y-5">
      {/* Header & Mode Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                AI Trader &amp; Value Investor Desk
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
              Two specialized NEPSE analysts grounded directly in your live database — combining
              Floor Sheet broker flow, Mutual Fund holdings, OHLCV breakouts, and fundamentals.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPersona('trader')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  persona === 'trader'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>AI Trader</span>
              </button>
              <button
                type="button"
                onClick={() => setPersona('value_investor')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  persona === 'value_investor'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
                <span>Value Investor</span>
              </button>
              <button
                type="button"
                onClick={() => setPersona('dual_debate')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  persona === 'dual_debate'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Dual Debate</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !radarOpen;
                setRadarOpen(next);
                if (next) setHistoryOpen(false);
                if (next && !radarReport && !radarLoading) {
                  void loadEarlyFinder(radarArchetype);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                radarOpen
                  ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Radar className="w-3.5 h-3.5" />
              <span>Early-Finding Radar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !historyOpen;
                setHistoryOpen(next);
                if (next) setRadarOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                historyOpen
                  ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
              <span className="font-mono text-[10px] opacity-75 tabular-nums">
                ({savedRuns.length})
              </span>
            </button>
          </div>
        </div>

        {/* Coverage + Ticker Focus & Compare Bar */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            {coverage ? (
              <>
                <span>
                  EOD: <strong className="font-mono text-slate-700 dark:text-slate-200">{coverage.latestMarketDate ?? '—'}</strong> ({coverage.marketSessions}d)
                </span>
                <span>
                  Screener: <strong className="font-mono text-slate-700 dark:text-slate-200">{coverage.symbolsInScreener}</strong> stocks
                </span>
                <span>
                  MF: <strong className="font-mono text-slate-700 dark:text-slate-200">{coverage.mutualFundSchemes}</strong> schemes
                  {coverage.mutualFundMonthLabel ? ` (${coverage.mutualFundMonthLabel})` : ''}
                </span>
                <span>
                  Floor Sheet: <strong className="font-mono text-slate-700 dark:text-slate-200">{coverage.floorSheetSessions}</strong> sessions
                </span>
              </>
            ) : statusError ? (
              <span className="text-rose-600 dark:text-rose-400">{statusError}</span>
            ) : (
              <span>Loading live dataset context…</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label htmlFor="ai-focus-symbol" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Focus:
            </label>
            <div className="relative">
              <input
                id="ai-focus-symbol"
                list="ai-agent-symbols"
                type="text"
                value={focusSymbol}
                onChange={(e) => setFocusSymbol(e.target.value.toUpperCase())}
                placeholder="All market (EBL)"
                className="w-32 px-2.5 py-1 text-xs font-mono uppercase rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <datalist id="ai-agent-symbols">
                {allSymbols.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.name}
                  </option>
                ))}
              </datalist>
              {focusSymbol && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusSymbol('');
                    setCompareSymbol('');
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label="Clear focus ticker"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {focusSymbol.trim() && (
              <>
                <span className="text-[11px] font-mono text-slate-400">vs</span>
                <div className="relative">
                  <input
                    id="ai-compare-symbol"
                    list="ai-agent-symbols"
                    type="text"
                    value={compareSymbol}
                    onChange={(e) => setCompareSymbol(e.target.value.toUpperCase())}
                    placeholder="Compare (NABIL)"
                    className="w-32 px-2.5 py-1 text-xs font-mono uppercase rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {compareSymbol && (
                    <button
                      type="button"
                      onClick={() => setCompareSymbol('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label="Clear compare ticker"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </>
            )}

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 transition-colors"
                title="Clear active thread"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Watchlist Quick Pills */}
        {watchlist.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-400 mr-1">Watchlist:</span>
            {watchlist.slice(0, 10).map((sym) => {
              const active = focusSymbol === sym;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setFocusSymbol(active ? '' : sym)}
                  className={`px-2 py-0.5 rounded border font-mono font-medium transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-400'
                  }`}
                >
                  {sym}
                </button>
              );
            })}
          </div>
        )}

        {/* Focused / Compared Stock Quick Strips */}
        {(focusedRow || compareRow) && (
          <div className="space-y-1.5">
            {focusedRow && (
              <FocusedTickerStrip
                row={focusedRow}
                label={compareRow ? 'Stock A' : undefined}
                onInspectSymbol={onInspectSymbol}
                onInspectStockFloorSheet={onInspectStockFloorSheet}
              />
            )}
            {compareRow && (
              <FocusedTickerStrip
                row={compareRow}
                label="Stock B"
                onInspectSymbol={onInspectSymbol}
                onInspectStockFloorSheet={onInspectStockFloorSheet}
              />
            )}
          </div>
        )}

        {/* Saved Research History Panel */}
        {historyOpen && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Saved Research Log ({filteredSavedRuns.length})
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value)}
                  placeholder="Filter by ticker or text…"
                  className="w-44 px-2.5 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                {savedRuns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearAllSaved()}
                    className="px-2 py-1 text-[11px] rounded border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {filteredSavedRuns.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                No saved analyses yet. Every AI Trader, Value Investor, and Dual Debate run is saved automatically here.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                {filteredSavedRuns.map((run) => (
                  <div
                    key={run.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs hover:bg-white/60 dark:hover:bg-slate-900/60 px-2 rounded"
                  >
                    <button
                      type="button"
                      onClick={() => restoreSavedRun(run)}
                      className="min-w-0 flex-1 text-left space-y-0.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] uppercase text-slate-500">
                          {run.persona === 'dual_debate'
                            ? 'Debate'
                            : run.persona === 'trader'
                              ? 'Trader'
                              : 'Value'}
                        </span>
                        {run.symbol && (
                          <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                            {run.symbol}
                            {run.compareSymbol ? ` vs ${run.compareSymbol}` : ''}
                          </span>
                        )}
                        {run.traderVerdict && (
                          <span
                            className={`px-1.5 py-0.2 rounded border text-[10px] font-mono font-bold ${verdictStyle(
                              run.traderVerdict
                            )}`}
                          >
                            T:{run.traderVerdict}
                          </span>
                        )}
                        {run.valueVerdict && (
                          <span
                            className={`px-1.5 py-0.2 rounded border text-[10px] font-mono font-bold ${verdictStyle(
                              run.valueVerdict
                            )}`}
                          >
                            V:{run.valueVerdict}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400 font-mono">
                          {formatTimeShort(run.createdAt)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        {run.prompt}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRun(run.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 shrink-0"
                      title="Delete saved run"
                      aria-label="Delete saved run"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Early-Finding Radar Panel */}
        {radarOpen && (
          <div className="rounded-lg border border-indigo-200/80 dark:border-indigo-900/70 bg-slate-50 dark:bg-slate-950/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Radar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Early-Finding Radar</span>
                {radarReport && (
                  <span className="font-mono text-[10px] font-normal text-slate-500">
                    ({radarReport.candidates.length} of {radarReport.totalEvaluated} stocks · min 50% conf)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={radarArchetype}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRadarArchetype(val);
                    void loadEarlyFinder(val);
                  }}
                  aria-label="Filter early-finding archetype"
                  className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                >
                  <option value="">All archetypes</option>
                  <option value="MF+Broker Early Base">MF+Broker Early Base</option>
                  <option value="Stealth Accumulation">Stealth Accumulation</option>
                  <option value="Deep-Value Turnaround">Deep-Value Turnaround</option>
                  <option value="Bonus/Reserve Catalyst">Bonus/Reserve Catalyst</option>
                  <option value="Quality Compounder">Quality Compounder</option>
                </select>
                <a
                  href={`/api/pro/export/early-finder.csv?minConfidence=50${
                    radarArchetype ? `&archetype=${encodeURIComponent(radarArchetype)}` : ''
                  }`}
                  download="nepse-early-finder.csv"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Export Early-Finding Radar to CSV"
                >
                  <Download className="w-3 h-3" />
                  <span>CSV</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void fetch('/api/pro/track-record/log-early-finder', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ limit: 5 }),
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60"
                  title="Log today's top 5 radar picks into your Track Record"
                >
                  <Plus className="w-3 h-3" />
                  <span>Log Top 5</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Print research tearsheet"
                >
                  <Printer className="w-3 h-3" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadEarlyFinder(radarArchetype)}
                  disabled={radarLoading}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${radarLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {radarError ? (
              <div className="text-xs text-rose-600 dark:text-rose-400 py-3">{radarError}</div>
            ) : radarLoading && !radarReport ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                Computing sector medians, stealth accumulation &amp; data audits…
              </div>
            ) : !radarReport || radarReport.candidates.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                No candidates match this filter right now. Try clearing the archetype filter.
              </div>
            ) : (
              <div className="max-h-72 overflow-x-auto overflow-y-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="text-left text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">Ticker</th>
                      <th className="py-1.5 pr-3 font-medium">Archetype</th>
                      <th className="py-1.5 pr-3 font-medium text-right">Score</th>
                      <th className="py-1.5 pr-3 font-medium text-right">P/E vs Sector</th>
                      <th className="py-1.5 pr-3 font-medium text-right">NAS</th>
                      <th className="py-1.5 pr-3 font-medium text-right">Conf</th>
                      <th className="py-1.5 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {radarReport.candidates.map((c) => {
                      const peText =
                        c.sectorRelative.pe !== null ? c.sectorRelative.pe.toFixed(1) : '—';
                      const medPeText =
                        c.sectorRelative.sectorMedianPe !== null
                          ? c.sectorRelative.sectorMedianPe.toFixed(1)
                          : '—';
                      const warnCount = c.dataAudit.warnings.length;
                      return (
                        <tr
                          key={c.symbol}
                          className="hover:bg-white/70 dark:hover:bg-slate-900/60"
                        >
                          <td className="py-2 pr-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(c.symbol)}
                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                              title={`${c.companyName} (${c.sector})`}
                            >
                              <span>{c.symbol}</span>
                              <ArrowUpRight className="w-3 h-3 opacity-60" />
                            </button>
                            <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                              {c.sector}
                            </div>
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${archetypeBadgeStyle(
                                c.archetype
                              )}`}
                            >
                              {c.archetype}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {c.earlyFindingScore}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="text-slate-800 dark:text-slate-200">{peText}</span>
                            <span className="text-slate-400"> / {medPeText}</span>
                            {c.sectorRelative.peDiscountVsSectorPct !== null && (
                              <span
                                className={`ml-1 text-[10px] ${
                                  c.sectorRelative.peDiscountVsSectorPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                ({c.sectorRelative.peDiscountVsSectorPct >= 0 ? '-' : '+'}
                                {Math.abs(c.sectorRelative.peDiscountVsSectorPct).toFixed(0)}%)
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-2 pr-3 text-right font-mono tabular-nums ${
                              (c.brokerFlow?.avgNas ?? 0) >= 12
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : (c.brokerFlow?.avgNas ?? 0) < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-500'
                            }`}
                          >
                            {c.brokerFlow?.avgNas !== null && c.brokerFlow?.avgNas !== undefined
                              ? c.brokerFlow.avgNas.toFixed(1)
                              : '—'}
                          </td>
                          <td className="py-2 pr-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                                c.dataAudit.confidenceScore >= 80
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : c.dataAudit.confidenceScore >= 65
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                              }`}
                              title={
                                warnCount > 0
                                  ? c.dataAudit.warnings.join('\n')
                                  : 'No data-audit warnings'
                              }
                            >
                              <span>{c.dataAudit.confidenceScore}%</span>
                              {warnCount > 0 && <AlertTriangle className="w-3 h-3" />}
                            </span>
                          </td>
                          <td className="py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => {
                                setFocusSymbol(c.symbol);
                                setCompareSymbol('');
                                setRadarOpen(false);
                                void submitPrompt(
                                  `Run a full Trader vs Value Investor deep-research debate on ${c.symbol}. Evaluate its ${c.archetype} thesis, valuation vs ${c.sector} median P/E & P/B, Floor Sheet accumulation, net reserves, cash vs bonus yield, and any data-audit warnings.`,
                                  'dual_debate',
                                  c.symbol
                                );
                              }}
                              className="px-2 py-1 rounded border border-indigo-300 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors disabled:opacity-50"
                            >
                              Debate
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Missing Key Notice */}
        {status && !status.configured && (
          <div className="px-4 py-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>GEMINI_API_KEY</strong> is not configured on the server yet. Add it under{' '}
              <strong>Settings &gt; Secrets</strong> to activate live AI Trader and Value Investor
              analysis.
            </span>
          </div>
        )}
      </div>

      {/* Conversation Thread */}
      <div className="space-y-4">
        {messages.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-blue-800 dark:text-blue-300">
                  <TrendingUp className="w-4 h-4" />
                  <span>AI Trader</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Focuses on 20-day breakouts, volume spikes, RSI, Floor Sheet NAS, Top-5 broker
                  accumulation, Broker VWAP, distribution risk (DRS), and MF + Broker confluence.
                  Delivers structured entry, stop-loss, and target plans.
                </p>
              </div>
              <div className="p-4 rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
                  <Scale className="w-4 h-4" />
                  <span>Value Investor AI</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Focuses on margin of safety vs fair value, P/E, P/B, EPS growth, ROE, reserves,
                  DPS/bonus sustainability, NPL/CAR safety, lock-in risks, and real Rs Value mutual
                  fund backing.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Try an expert research prompt
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {promptChips.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => void submitPrompt(chip.text, chip.mode)}
                    disabled={loading}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-blue-700 hover:bg-white dark:hover:bg-slate-900 transition-colors disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {chip.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 uppercase">
                        {chip.mode === 'dual_debate'
                          ? 'Debate'
                          : chip.mode === 'trader'
                            ? 'Trader'
                            : 'Value'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {chip.text}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-2xl rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-3 text-sm space-y-1">
                    <div className="flex items-center justify-between gap-3 text-[10px] opacity-70 font-mono uppercase">
                      <span>
                        {msg.persona === 'dual_debate'
                          ? 'Dual Debate'
                          : msg.persona === 'trader'
                            ? 'AI Trader'
                            : 'Value Investor'}
                        {msg.symbol ? ` · ${msg.symbol}` : ''}
                        {msg.compareSymbol ? ` vs ${msg.compareSymbol}` : ''}
                      </span>
                    </div>
                    <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                  </div>
                </div>
              );
            }

            if (msg.error) {
              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{msg.error}</span>
                </div>
              );
            }

            const resp = msg.response;
            if (!resp) return null;

            if (resp.dual) {
              return (
                <div key={msg.id} className="space-y-3">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                      <Users className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>{resp.dual.consensusLabel}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 text-xs">
                      {resp.dual.alignmentSummary}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <PersonaCard
                      data={resp.dual.trader}
                      knownSymbols={knownSymbols}
                      onInspectSymbol={onInspectSymbol}
                    />
                    <PersonaCard
                      data={resp.dual.valueInvestor}
                      knownSymbols={knownSymbols}
                      onInspectSymbol={onInspectSymbol}
                    />
                  </div>
                </div>
              );
            }

            const singleData: AiAgentPersonaResponse = {
              persona: resp.persona === 'value_investor' ? 'value_investor' : 'trader',
              label: resp.persona === 'value_investor' ? 'Value Investor AI' : 'AI Trader',
              reply: resp.reply,
              verdictAction: resp.verdictAction,
              conviction: resp.conviction,
              toolCalls: resp.toolCalls,
              mentionedSymbols: resp.mentionedSymbols,
            };

            return (
              <div key={msg.id}>
                <PersonaCard
                  data={singleData}
                  knownSymbols={knownSymbols}
                  onInspectSymbol={onInspectSymbol}
                />
              </div>
            );
          })
        )}

        {loading && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin shrink-0" />
            <span>
              {persona === 'dual_debate'
                ? 'AI Trader & Value Investor are inspecting live NEPSE data and preparing verdicts…'
                : persona === 'trader'
                  ? 'AI Trader is scanning breakouts, volume & Floor Sheet broker flow…'
                  : 'Value Investor AI is auditing fundamentals, valuation, dividends & reserves…'}
            </span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt(draft);
        }}
        className="sticky bottom-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-3 shadow-sm space-y-2"
      >
        <div className="flex flex-wrap gap-1.5">
          {messages.length > 0 &&
            promptChips.slice(0, 3).map((chip) => (
              <button
                key={`follow-${chip.label}`}
                type="button"
                onClick={() => void submitPrompt(chip.text, chip.mode)}
                disabled={loading}
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
        </div>

        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitPrompt(draft);
              }
            }}
            placeholder={
              focusSymbol && compareSymbol
                ? `Compare ${focusSymbol} vs ${compareSymbol} on trade setup, valuation, dividends, or broker flow…`
                : focusSymbol
                  ? `Ask about ${focusSymbol} (e.g. entry/stop vs intrinsic value, broker flow, MF conviction)…`
                  : persona === 'dual_debate'
                    ? 'Ask both AI Trader and Value Investor to debate a stock or screen the market…'
                    : persona === 'trader'
                      ? 'Ask AI Trader for breakout setups, broker flow, VWAP, or swing trade plans…'
                      : 'Ask Value Investor AI about EPS, P/E, P/B, DPS, reserves, or deep-value picks…'
            }
            className="flex-1 resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={loading || !draft.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors disabled:opacity-40 shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask</span>
          </button>
        </div>

        <p className="text-[10px] text-slate-400">
          Every run is saved automatically to your Research History. Analytical research grounded in
          loaded NEPSE datasets — not licensed investment advice.
        </p>
      </form>
    </div>
  );
};
