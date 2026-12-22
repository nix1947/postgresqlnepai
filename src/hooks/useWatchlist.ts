import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'nepse_watchlist_v1';
const ALERTS_STORAGE_KEY = 'nepse_watchlist_alerts_v1';
const COMPARE_STORAGE_KEY = 'nepse_compare_v1';
const TAGS_STORAGE_KEY = 'nepse_watchlist_tags_v1';
const NOTES_STORAGE_KEY = 'nepse_watchlist_notes_v1';

const EVENT_NAME = 'nepse-watchlist-change';
const ALERTS_EVENT_NAME = 'nepse-watchlist-alerts-change';
const COMPARE_EVENT_NAME = 'nepse-compare-change';
const TAGS_EVENT_NAME = 'nepse-watchlist-tags-change';
const NOTES_EVENT_NAME = 'nepse-watchlist-notes-change';

export type WatchlistTag = 'holding' | 'buy' | 'watch' | 'avoid';

export const WATCHLIST_TAG_META: Record<
  WatchlistTag,
  { label: string; shortLabel: string; dotClass: string; activeClass: string }
> = {
  holding: {
    label: 'Holding',
    shortLabel: 'Hold',
    dotClass: 'bg-blue-500',
    activeClass: 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  },
  buy: {
    label: 'Buy Zone',
    shortLabel: 'Buy',
    dotClass: 'bg-emerald-500',
    activeClass:
      'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
  watch: {
    label: 'Watch',
    shortLabel: 'Watch',
    dotClass: 'bg-amber-500',
    activeClass:
      'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  },
  avoid: {
    label: 'Avoid',
    shortLabel: 'Avoid',
    dotClass: 'bg-rose-500',
    activeClass: 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  },
};

export interface WatchlistAlertRule {
  targetBuyPrice?: number | null;
  targetSellPrice?: number | null;
  alertOnBuyZone?: boolean;
  alertOnBreakout?: boolean;
}

function normalizeSymbolList(rawList: unknown, maxItems?: number): string[] {
  if (!Array.isArray(rawList)) return [];
  const clean = Array.from(
    new Set(
      rawList
        .map((s) => String(s).trim().toUpperCase())
        .filter((s) => /^[A-Z0-9._-]{1,20}$/.test(s))
    )
  );
  return typeof maxItems === 'number' ? clean.slice(0, maxItems) : clean;
}

function readWatchlist(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return normalizeSymbolList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function readAlertRules(): Record<string, WatchlistAlertRule> {
  try {
    const raw = localStorage.getItem(ALERTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readCompareList(): string[] {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) return [];
    return normalizeSymbolList(JSON.parse(raw), 4);
  } catch {
    return [];
  }
}

function readTagsMap(): Record<string, WatchlistTag> {
  try {
    const raw = localStorage.getItem(TAGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readNotesMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function useWatchlist() {
  const [symbols, setSymbols] = useState<string[]>(() => readWatchlist());
  const [alertRules, setAlertRules] = useState<Record<string, WatchlistAlertRule>>(() =>
    readAlertRules()
  );
  const [tagsMap, setTagsMap] = useState<Record<string, WatchlistTag>>(() => readTagsMap());
  const [notesMap, setNotesMap] = useState<Record<string, string>>(() => readNotesMap());

  useEffect(() => {
    const onSync = () => setSymbols(readWatchlist());
    const onAlertSync = () => setAlertRules(readAlertRules());
    const onTagSync = () => setTagsMap(readTagsMap());
    const onNoteSync = () => setNotesMap(readNotesMap());
    window.addEventListener('storage', onSync);
    window.addEventListener('storage', onAlertSync);
    window.addEventListener('storage', onTagSync);
    window.addEventListener('storage', onNoteSync);
    window.addEventListener(EVENT_NAME, onSync);
    window.addEventListener(ALERTS_EVENT_NAME, onAlertSync);
    window.addEventListener(TAGS_EVENT_NAME, onTagSync);
    window.addEventListener(NOTES_EVENT_NAME, onNoteSync);
    return () => {
      window.removeEventListener('storage', onSync);
      window.removeEventListener('storage', onAlertSync);
      window.removeEventListener('storage', onTagSync);
      window.removeEventListener('storage', onNoteSync);
      window.removeEventListener(EVENT_NAME, onSync);
      window.removeEventListener(ALERTS_EVENT_NAME, onAlertSync);
      window.removeEventListener(TAGS_EVENT_NAME, onTagSync);
      window.removeEventListener(NOTES_EVENT_NAME, onNoteSync);
    };
  }, []);

  const toggleSymbol = useCallback((symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readWatchlist();
    const next = current.includes(clean)
      ? current.filter((s) => s !== clean)
      : [...current, clean].sort();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setSymbols(next);
  }, []);

  const addSymbol = useCallback((symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readWatchlist();
    if (current.includes(clean)) return;
    const next = [...current, clean].sort();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setSymbols(next);
  }, []);

  const hasSymbol = useCallback(
    (symbol: string) => symbols.includes(symbol.trim().toUpperCase()),
    [symbols]
  );

  const setAlertRule = useCallback((symbol: string, rule: WatchlistAlertRule) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readAlertRules();
    const next = { ...current, [clean]: { ...current[clean], ...rule } };
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(ALERTS_EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setAlertRules(next);
  }, []);

  const clearAlertRule = useCallback((symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    const current = readAlertRules();
    if (!(clean in current)) return;
    const next = { ...current };
    delete next[clean];
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(ALERTS_EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setAlertRules(next);
  }, []);

  const setSymbolTag = useCallback((symbol: string, tag: WatchlistTag | null) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readTagsMap();
    const next = { ...current };
    if (tag) next[clean] = tag;
    else delete next[clean];
    try {
      localStorage.setItem(TAGS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(TAGS_EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setTagsMap(next);
  }, []);

  const setSymbolNote = useCallback((symbol: string, note: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readNotesMap();
    const next = { ...current };
    const trimmed = note.slice(0, 280);
    if (trimmed.trim()) next[clean] = trimmed;
    else delete next[clean];
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(NOTES_EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setNotesMap(next);
  }, []);

  return {
    watchlist: symbols,
    hasSymbol,
    toggleSymbol,
    addSymbol,
    alertRules,
    setAlertRule,
    clearAlertRule,
    tagsMap,
    setSymbolTag,
    notesMap,
    setSymbolNote,
  };
}

export function useCompareList() {
  const [compareSymbols, setCompareState] = useState<string[]>(() => readCompareList());

  useEffect(() => {
    const onSync = () => setCompareState(readCompareList());
    window.addEventListener('storage', onSync);
    window.addEventListener(COMPARE_EVENT_NAME, onSync);
    return () => {
      window.removeEventListener('storage', onSync);
      window.removeEventListener(COMPARE_EVENT_NAME, onSync);
    };
  }, []);

  const persist = (next: string[]) => {
    const clean = normalizeSymbolList(next, 4);
    try {
      localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(clean));
      window.dispatchEvent(new Event(COMPARE_EVENT_NAME));
    } catch {
      // Ignore storage quota errors
    }
    setCompareState(clean);
  };

  const toggleCompare = useCallback((symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const current = readCompareList();
    if (current.includes(clean)) {
      persist(current.filter((s) => s !== clean));
    } else if (current.length >= 4) {
      persist([...current.slice(1), clean]);
    } else {
      persist([...current, clean]);
    }
  }, []);

  const removeCompare = useCallback((symbol: string) => {
    const clean = symbol.trim().toUpperCase();
    persist(readCompareList().filter((s) => s !== clean));
  }, []);

  const clearCompare = useCallback(() => {
    persist([]);
  }, []);

  const setCompareSymbols = useCallback((next: string[]) => {
    persist(next);
  }, []);

  const hasCompare = useCallback(
    (symbol: string) => compareSymbols.includes(symbol.trim().toUpperCase()),
    [compareSymbols]
  );

  return {
    compareSymbols,
    hasCompare,
    toggleCompare,
    removeCompare,
    clearCompare,
    setCompareSymbols,
  };
}
