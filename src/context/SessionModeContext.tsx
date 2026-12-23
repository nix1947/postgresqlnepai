import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { TradeDeskSessionMode } from '../types/tradeDesk';

const STORAGE_KEY = 'nepse_global_session_mode_v1';

export interface SessionModeStatus {
  requestedSessionMode: TradeDeskSessionMode;
  activeSessionMode: 'LIVE' | 'EOD';
  isMarketOpenNow: boolean;
  tradingDate: string;
  latestEodDate: string | null;
  sessionElapsedPct: number | null;
  volumeProjectionFactor: number | null;
  reason: string;
}

interface SessionModeContextValue {
  sessionMode: TradeDeskSessionMode;
  setSessionMode: (mode: TradeDeskSessionMode) => void;
  status: SessionModeStatus | null;
  refreshStatus: () => Promise<void>;
}

const SessionModeContext = createContext<SessionModeContextValue | null>(null);

function readStoredMode(): TradeDeskSessionMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)?.toUpperCase();
    if (raw === 'LIVE' || raw === 'EOD' || raw === 'AUTO') return raw;
  } catch {
    // ignore storage errors
  }
  return 'AUTO';
}

let currentGlobalSessionMode: TradeDeskSessionMode = 'AUTO';

export function getGlobalSessionMode(): TradeDeskSessionMode {
  return currentGlobalSessionMode;
}

export const SessionModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sessionMode, setSessionModeState] = useState<TradeDeskSessionMode>(readStoredMode);
  const [status, setStatus] = useState<SessionModeStatus | null>(null);
  const modeRef = useRef<TradeDeskSessionMode>(sessionMode);

  useEffect(() => {
    modeRef.current = sessionMode;
    currentGlobalSessionMode = sessionMode;
  }, [sessionMode]);

  const setSessionMode = useCallback((next: TradeDeskSessionMode) => {
    setSessionModeState(next);
    modeRef.current = next;
    currentGlobalSessionMode = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const resp = await fetch(`/api/session-mode?sessionMode=${encodeURIComponent(modeRef.current)}`, {
        headers: { 'X-Nepse-Session-Mode': modeRef.current },
      });
      if (!resp.ok) return;
      const json = (await resp.json()) as SessionModeStatus;
      setStatus(json);
    } catch {
      // non-fatal status poll
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [sessionMode, refreshStatus]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  const value = useMemo<SessionModeContextValue>(
    () => ({ sessionMode, setSessionMode, status, refreshStatus }),
    [sessionMode, setSessionMode, status, refreshStatus]
  );

  return <SessionModeContext.Provider value={value}>{children}</SessionModeContext.Provider>;
};

export function useSessionMode(): SessionModeContextValue {
  const ctx = useContext(SessionModeContext);
  if (!ctx) {
    throw new Error('useSessionMode must be used inside SessionModeProvider');
  }
  return ctx;
}

export const GlobalSessionModeSwitch: React.FC = () => {
  const { sessionMode, setSessionMode, status } = useSessionMode();
  const isLive = status?.activeSessionMode === 'LIVE';
  const dateLabel = isLive
    ? status?.tradingDate || ''
    : status?.latestEodDate || status?.tradingDate || 'No prior close';
  const projLabel =
    isLive && status?.volumeProjectionFactor && status.volumeProjectionFactor > 1.05
      ? ` ×${status.volumeProjectionFactor.toFixed(1)}v`
      : '';

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {status && (
        <span
          className={`hidden sm:inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-mono font-semibold border whitespace-nowrap ${
            isLive
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
          }`}
          title={status.reason}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          <span>
            {isLive ? 'LIVE' : 'EOD'}
            {dateLabel ? ` · ${dateLabel}` : ''}
            {projLabel}
          </span>
        </span>
      )}
      <div
        className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5 text-[11px] font-sans"
        title="Global Market Data Mode — Auto uses Live LTP while NEPSE is open and last EOD Close when closed. Live or EOD overrides across Trade Desk, Intelligence, Coach Picks, and Pro Alpha."
      >
        {(['AUTO', 'LIVE', 'EOD'] as const).map((mode) => {
          const active = sessionMode === mode;
          const activeClass =
            mode === 'AUTO'
              ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
              : mode === 'LIVE'
                ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs';
          return (
            <button
              key={mode}
              type="button"
              onClick={() => setSessionMode(mode)}
              className={`px-2 py-1 rounded font-semibold transition-colors whitespace-nowrap ${
                active
                  ? activeClass
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {mode === 'AUTO' ? 'Auto' : mode === 'LIVE' ? 'Live' : 'EOD'}
            </button>
          );
        })}
      </div>
    </div>
  );
};
