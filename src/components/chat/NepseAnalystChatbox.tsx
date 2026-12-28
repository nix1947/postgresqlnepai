import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Globe,
  Loader2,
  MessageSquare,
  SearchCheck,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useSessionMode } from '../../context/SessionModeContext';

export interface NepseAnalystChatboxProps {
  equityOnly: boolean;
  activeSymbol?: string | null;
  onInspectSymbol?: (symbol: string) => void;
}

type ChatModelId = 'gemini-helium' | 'gemini-3.5-flash-lite';

interface WebSource {
  url: string;
  title?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: ChatModelId;
  usedWebSearch?: boolean;
  autoFallback?: boolean;
  fallbackReason?: string | null;
  groundedSymbols?: string[];
  groundedSectors?: string[];
  webSources?: WebSource[];
  sessionMode?: 'LIVE' | 'EOD' | 'AUTO';
  createdAt: string;
}

interface FreeQuotaState {
  searchAvailable: boolean;
  heliumAvailable: boolean;
  lastCheckedAt: string | null;
  nextRecheckAt: string | null;
  lastError: string | null;
  checking: boolean;
}

const STORAGE_KEY = 'nepse_analyst_chat_v1';
const MODEL_STORAGE_KEY = 'nepse_analyst_chat_model_v1';
const SEARCH_STORAGE_KEY = 'nepse_analyst_chat_search_v1';
const MAX_SAVED_MESSAGES = 30;

function loadSavedMessages(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          m &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      )
      .slice(-MAX_SAVED_MESSAGES);
  } catch {
    return [];
  }
}

function loadSavedModel(): ChatModelId {
  try {
    const raw = localStorage.getItem(MODEL_STORAGE_KEY);
    return raw === 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : 'gemini-helium';
  } catch {
    return 'gemini-helium';
  }
}

function loadSavedWebSearch(): boolean {
  try {
    const raw = localStorage.getItem(SEARCH_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function shortSourceLabel(src: WebSource): string {
  if (src.title && src.title.trim()) {
    const t = src.title.trim();
    return t.length > 34 ? `${t.slice(0, 32)}…` : t;
  }
  try {
    return new URL(src.url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

function renderFormattedText(text: string): React.ReactNode[] {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const renderInline = (str: string) => {
      const parts = str.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
      return parts.map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={`${lineIdx}-b-${pIdx}`} className="font-semibold text-slate-900 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
          return (
            <em key={`${lineIdx}-i-${pIdx}`} className="italic text-slate-600 dark:text-slate-300">
              {part.slice(1, -1)}
            </em>
          );
        }
        return <React.Fragment key={`${lineIdx}-t-${pIdx}`}>{part}</React.Fragment>;
      });
    };

    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={`sp-${lineIdx}`} className="h-1.5" />;
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ') || trimmed.startsWith('* ')) {
      return (
        <div key={`li-${lineIdx}`} className="flex items-start gap-1.5 pl-1">
          <span className="text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0">•</span>
          <span className="leading-relaxed">{renderInline(trimmed.slice(2))}</span>
        </div>
      );
    }
    if (/^#{1,3}\s+/.test(trimmed)) {
      return (
        <div
          key={`h-${lineIdx}`}
          className="font-semibold text-slate-900 dark:text-white pt-1.5 pb-0.5 border-b border-slate-200/70 dark:border-slate-700/70"
        >
          {renderInline(trimmed.replace(/^#{1,3}\s+/, ''))}
        </div>
      );
    }
    return (
      <div key={`p-${lineIdx}`} className="leading-relaxed">
        {renderInline(line)}
      </div>
    );
  });
}

export const NepseAnalystChatbox: React.FC<NepseAnalystChatboxProps> = ({
  equityOnly,
  activeSymbol,
  onInspectSymbol,
}) => {
  const { sessionMode } = useSessionMode();
  const [open, setOpen] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages());
  const [model, setModel] = useState<ChatModelId>(() => loadSavedModel());
  const [useWebSearch, setUseWebSearch] = useState<boolean>(() => loadSavedWebSearch());
  const [input, setInput] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [sendingLabel, setSendingLabel] = useState<string>('Analyzing live NEPSE data…');
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [freeQuota, setFreeQuota] = useState<FreeQuotaState | null>(null);
  const [probingQuota, setProbingQuota] = useState<boolean>(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)));
    } catch {
      // ignore storage errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(MODEL_STORAGE_KEY, model);
    } catch {
      // ignore storage errors
    }
  }, [model]);

  useEffect(() => {
    try {
      localStorage.setItem(SEARCH_STORAGE_KEY, String(useWebSearch));
    } catch {
      // ignore storage errors
    }
  }, [useWebSearch]);

  const checkFreeQuota = useCallback(async (force = false) => {
    setProbingQuota(true);
    try {
      const qs = force ? '?probe=1&force=1' : '?probe=1';
      const r = await fetch(`/api/chat/nepse/status${qs}`);
      if (!r.ok) return;
      const body = (await r.json()) as {
        configured?: boolean;
        freeQuota?: FreeQuotaState;
      };
      if (typeof body.configured === 'boolean') setConfigured(body.configured);
      if (body.freeQuota) {
        setFreeQuota(body.freeQuota);
        if (body.freeQuota.searchAvailable) {
          setUseWebSearch(true);
          setModel('gemini-helium');
        }
      }
    } catch {
      // ignore transient network check error
    } finally {
      setProbingQuota(false);
    }
  }, []);

  // Auto-check free Google Search quota when chatbox opens
  useEffect(() => {
    if (!open) return;
    void checkFreeQuota(false);
  }, [open, checkFreeQuota]);

  // Periodically re-check every 5 min while open and free quota is paused
  useEffect(() => {
    if (!open || freeQuota?.searchAvailable !== false) return;
    const timer = window.setInterval(() => {
      void checkFreeQuota(false);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [open, freeQuota?.searchAvailable, checkFreeQuota]);

  useEffect(() => {
    if (!open) return;
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    inputRef.current?.focus();
  }, [open, messages, sending]);

  const verifySymbolWithWeb = useCallback(
    async (symbolRaw: string) => {
      const sym = symbolRaw.trim().toUpperCase();
      if (!sym || sending) return;
      setOpen(true);
      setError(null);
      setSending(true);
      setSendingLabel(`Searching web & verifying ${sym} vs local DB…`);

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: `Verify ${sym} latest annual report, early info & web news against local DB.`,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg].slice(-MAX_SAVED_MESSAGES));

      try {
        const res = await fetch('/api/chat/nepse/verify-script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: sym,
            equityOnly,
            sessionMode,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          symbol?: string;
          reply?: string;
          model?: ChatModelId;
          usedWebSearch?: boolean;
          autoFallback?: boolean;
          fallbackReason?: string | null;
          searchAvailable?: boolean;
          webSources?: WebSource[];
          sessionMode?: 'LIVE' | 'EOD' | 'AUTO';
          error?: string;
        };
        if (!res.ok || !body.reply) {
          throw new Error(body.error || `Verification failed with HTTP ${res.status}`);
        }
        if (typeof body.searchAvailable === 'boolean') {
          setFreeQuota((prev) => ({
            searchAvailable: Boolean(body.searchAvailable),
            heliumAvailable: Boolean(body.searchAvailable),
            lastCheckedAt: new Date().toISOString(),
            nextRecheckAt: prev?.nextRecheckAt ?? null,
            lastError: body.searchAvailable ? null : (body.fallbackReason ?? prev?.lastError ?? null),
            checking: false,
          }));
        }
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: body.reply,
          model: body.model ?? 'gemini-helium',
          usedWebSearch: Boolean(body.usedWebSearch),
          autoFallback: Boolean(body.autoFallback),
          fallbackReason: body.fallbackReason ?? null,
          groundedSymbols: [body.symbol ?? sym],
          groundedSectors: [],
          webSources: Array.isArray(body.webSources) ? body.webSources : [],
          sessionMode: body.sessionMode ?? sessionMode,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg].slice(-MAX_SAVED_MESSAGES));
      } catch (err) {
        setError(err instanceof Error ? err.message : `Failed to verify ${sym} via web search.`);
      } finally {
        setSending(false);
        setSendingLabel('Analyzing live NEPSE data…');
      }
    },
    [sending, equityOnly, sessionMode]
  );

  // Listen for 1-click "Verify vs Web" triggers from any view (e.g. Quarterly Reports)
  useEffect(() => {
    const onVerifyEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ symbol?: string }>).detail;
      if (detail?.symbol) {
        void verifySymbolWithWeb(detail.symbol);
      }
    };
    window.addEventListener('nepse-verify-symbol', onVerifyEvent);
    return () => window.removeEventListener('nepse-verify-symbol', onVerifyEvent);
  }, [verifySymbolWithWeb]);

  const starterPrompts = useMemo(() => {
    const cleanActive = activeSymbol?.trim().toUpperCase();
    const list: string[] = [];
    if (cleanActive) {
      list.push(`${cleanActive} ko latest early info, annual report, ra DB verify gara`);
    }
    list.push('Best Top 3 Commercial Banks kun kun hun?');
    list.push('Low P/E ra high effective dividend yield stocks?');
    list.push('Latest ShareSansar news ma kun banks le dividend declare gare?');
    return list.slice(0, 4);
  }, [activeSymbol]);

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? input).trim();
      if (!text || sending) return;

      const effectiveWeb = model === 'gemini-helium' && useWebSearch;
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: text,
        createdAt: new Date().toISOString(),
      };

      const historyPayload = messages.slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg].slice(-MAX_SAVED_MESSAGES));
      setInput('');
      setError(null);
      setSending(true);
      setSendingLabel(
        effectiveWeb ? 'Checking live DB + Google Search…' : 'Analyzing live NEPSE DB…'
      );

      try {
        const res = await fetch('/api/chat/nepse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            model,
            useWebSearch: effectiveWeb,
            activeSymbol: activeSymbol?.trim().toUpperCase() || null,
            equityOnly,
            sessionMode,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          reply?: string;
          model?: ChatModelId;
          usedWebSearch?: boolean;
          autoFallback?: boolean;
          fallbackReason?: string | null;
          searchAvailable?: boolean;
          groundedSymbols?: string[];
          groundedSectors?: string[];
          webSources?: WebSource[];
          sessionMode?: 'LIVE' | 'EOD' | 'AUTO';
          error?: string;
        };
        if (!res.ok || !body.reply) {
          throw new Error(body.error || `Request failed with HTTP ${res.status}`);
        }
        if (typeof body.searchAvailable === 'boolean') {
          setFreeQuota((prev) => ({
            searchAvailable: Boolean(body.searchAvailable),
            heliumAvailable: Boolean(body.searchAvailable),
            lastCheckedAt: new Date().toISOString(),
            nextRecheckAt: prev?.nextRecheckAt ?? null,
            lastError: body.searchAvailable ? null : (body.fallbackReason ?? prev?.lastError ?? null),
            checking: false,
          }));
        }
        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: body.reply,
          model: body.model ?? model,
          usedWebSearch: Boolean(body.usedWebSearch),
          autoFallback: Boolean(body.autoFallback),
          fallbackReason: body.fallbackReason ?? null,
          groundedSymbols: Array.isArray(body.groundedSymbols) ? body.groundedSymbols : [],
          groundedSectors: Array.isArray(body.groundedSectors) ? body.groundedSectors : [],
          webSources: Array.isArray(body.webSources) ? body.webSources : [],
          sessionMode: body.sessionMode ?? sessionMode,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg].slice(-MAX_SAVED_MESSAGES));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach NEPSE Analyst.');
      } finally {
        setSending(false);
        setSendingLabel('Analyzing live NEPSE data…');
      }
    },
    [input, sending, messages, model, useWebSearch, activeSymbol, equityOnly, sessionMode]
  );

  const handleClear = () => {
    setMessages([]);
    setError(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open NEPSE Analyst Chatbox"
        className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-slate-900 dark:bg-emerald-600 text-white shadow-lg hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer text-xs font-semibold border border-slate-700/60 dark:border-emerald-400/30"
      >
        <MessageSquare className="w-4 h-4" />
        <span>Ask Analyst</span>
        {activeSymbol && (
          <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-mono">
            {activeSymbol.toUpperCase()}
          </span>
        )}
      </button>
    );
  }

  const searchAutoPaused = freeQuota !== null && !freeQuota.searchAvailable;
  const effectiveSearchOn = model === 'gemini-helium' && useWebSearch && !searchAutoPaused;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[440px] h-[600px] max-h-[84vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      role="dialog"
      aria-label="NEPSE Fundamental & Trading Analyst Chat"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                NEPSE Analyst
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                  sessionMode === 'LIVE'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {sessionMode}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {activeSymbol
                ? `Context: ${activeSymbol.toUpperCase()} + DB${effectiveSearchOn ? ' + Google Search' : ''}`
                : effectiveSearchOn
                  ? 'Live DB + Google Search verification'
                  : 'Live DB fundamental & trading Q&A'}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[10px] font-medium">
              <button
                type="button"
                onClick={() => setModel('gemini-helium')}
                title="Balanced analysis + Web Search (gemini-helium)"
                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  model === 'gemini-helium'
                    ? 'bg-slate-900 text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Helium
              </button>
              <button
                type="button"
                onClick={() => setModel('gemini-3.5-flash-lite')}
                title="Fast DB answers without web search (gemini-3.5-flash-lite)"
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  model === 'gemini-3.5-flash-lite'
                    ? 'bg-slate-900 text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Zap className="w-2.5 h-2.5" />
                Fast
              </button>
            </div>
            <button
              type="button"
              onClick={handleClear}
              disabled={messages.length === 0 || sending}
              title="Clear chat history"
              className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              title="Close chatbox"
              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={probingQuota}
            onClick={() => {
              if (searchAutoPaused) {
                void checkFreeQuota(true);
              } else if (model !== 'gemini-helium') {
                setModel('gemini-helium');
                setUseWebSearch(true);
              } else {
                setUseWebSearch((v) => !v);
              }
            }}
            title={
              searchAutoPaused
                ? 'Free Google Search quota limit reached — click to re-check now (auto-rechecks every 5 min)'
                : 'Auto-uses free Google Search when available; auto-switches to Free Fast DB mode if quota hits limit'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
              effectiveSearchOn
                ? 'bg-blue-600 text-white border-blue-600'
                : searchAutoPaused
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {probingQuota ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Globe className="w-3 h-3" />
            )}
            <span>
              {probingQuota
                ? 'Checking free Search…'
                : effectiveSearchOn
                  ? 'Search: ON (Free)'
                  : searchAutoPaused
                    ? 'Search: Auto-OFF · Recheck'
                    : 'Search: OFF'}
            </span>
          </button>

          {activeSymbol && (
            <button
              type="button"
              disabled={sending}
              onClick={() => void verifySymbolWithWeb(activeSymbol)}
              title={
                searchAutoPaused
                  ? `Free web search paused — runs live local DB audit for ${activeSymbol.toUpperCase()}`
                  : `Search latest annual report, early info & notices for ${activeSymbol.toUpperCase()} and verify/contradict against local DB`
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-[10px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <SearchCheck className="w-3 h-3" />
              <span>
                {searchAutoPaused
                  ? `Audit ${activeSymbol.toUpperCase()} (DB)`
                  : `Verify ${activeSymbol.toUpperCase()} vs Web`}
              </span>
            </button>
          )}
        </div>
        {searchAutoPaused && (
          <div className="text-[10px] text-amber-700 dark:text-amber-300/90 leading-snug">
            Free web quota limit reached — auto-switched to <strong>Free Fast DB mode</strong> (zero cost). Will auto-enable when free quota returns.
          </div>
        )}
      </div>

      {/* Scrollable Message Thread */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-white dark:bg-slate-900">
        {configured === false && (
          <div className="rounded-md border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>GEMINI_API_KEY</strong> server ma set chaina. Settings &gt; Secrets ma configure garepachi chatbot chalcha.
            </span>
          </div>
        )}

        {messages.length === 0 && (
          <div className="space-y-3 pt-2">
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Stock fundamental, P/E vs industry, dividend yield, ra **latest web search** bata annual report / early info / AGM notices verify ra DB sanga contradict garna sodhnu hos.
            </div>
            <div className="space-y-1.5">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  disabled={sending}
                  className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:border-emerald-300 dark:hover:border-emerald-800 text-[11px] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-xl px-3 py-2 text-xs space-y-1 ${
                msg.role === 'user'
                  ? 'bg-slate-900 dark:bg-emerald-700 text-white rounded-br-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm border border-slate-200/70 dark:border-slate-700/70'
              }`}
            >
              {msg.role === 'user' ? (
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
              ) : (
                renderFormattedText(msg.content)
              )}
            </div>
            {msg.role === 'assistant' && msg.autoFallback && (
              <div className="mt-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 text-[9.5px] text-amber-800 dark:text-amber-300 max-w-[92%]">
                Free web search auto-paused · Answered from live local DB only
              </div>
            )}
            {msg.role === 'assistant' &&
              ((msg.groundedSymbols && msg.groundedSymbols.length > 0) ||
                (msg.groundedSectors && msg.groundedSectors.length > 0) ||
                msg.usedWebSearch) && (
                <div className="mt-1 flex flex-wrap items-center gap-1 px-1">
                  <span className="text-[9px] text-slate-400">
                    {msg.usedWebSearch ? 'DB + Web:' : 'DB:'}
                  </span>
                  {msg.groundedSymbols?.map((sym) => (
                    <button
                      key={`${msg.id}-${sym}`}
                      type="button"
                      onClick={() => onInspectSymbol?.(sym)}
                      className="text-[9px] font-mono font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {sym}
                    </button>
                  ))}
                  {msg.groundedSectors?.map((sec) => (
                    <span
                      key={`${msg.id}-${sec}`}
                      className="text-[9px] text-slate-500 dark:text-slate-400"
                    >
                      · {sec}
                    </span>
                  ))}
                </div>
              )}
            {msg.role === 'assistant' && msg.webSources && msg.webSources.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1 px-1 max-w-[92%]">
                {msg.webSources.map((src, sIdx) => (
                  <a
                    key={`${msg.id}-src-${sIdx}`}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={src.url}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200/80 dark:border-blue-900/70 text-[9.5px] text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                  >
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate max-w-[160px]">{shortSourceLabel(src)}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}

        {sending && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-2 rounded-xl rounded-bl-sm bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 px-3 py-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
              <span>{sendingLabel}</span>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/30 p-2.5 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{error}</span>
          </div>
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 shrink-0"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Ask about early info, annual report, P/E, dividend, risk…"
            disabled={sending}
            className="flex-1 resize-none max-h-24 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            aria-label="Send message"
            className="p-2 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
        <div className="mt-1 text-[9.5px] text-slate-400 dark:text-slate-500 text-center">
          Decision support only — always verify filings &amp; manage stop-loss.
        </div>
      </form>
    </div>
  );
};
