import React from 'react';
import { Star } from 'lucide-react';
import { useWatchlist } from '../../hooks/useWatchlist';

export interface WatchlistStarButtonProps {
  symbol: string;
  size?: 'xs' | 'sm' | 'md';
  showLabel?: boolean;
  className?: string;
}

/**
 * Reusable star toggle backed by the shared `useWatchlist()` hook (`nepse_watchlist_v1`).
 * Stops event propagation so it can sit inside clickable rows/cards cleanly.
 */
export const WatchlistStarButton: React.FC<WatchlistStarButtonProps> = ({
  symbol,
  size = 'sm',
  showLabel = false,
  className = '',
}) => {
  const { hasSymbol, toggleSymbol } = useWatchlist();
  const clean = symbol?.trim().toUpperCase();
  if (!clean) return null;

  const starred = hasSymbol(clean);
  const iconCls =
    size === 'xs'
      ? 'w-3 h-3'
      : size === 'md'
        ? 'w-4 h-4'
        : 'w-3.5 h-3.5';

  const padCls = showLabel
    ? size === 'xs'
      ? 'px-1.5 py-0.5 text-[10px] gap-1'
      : 'px-2 py-1 text-[11px] gap-1'
    : 'p-1';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        toggleSymbol(clean);
      }}
      title={starred ? `Remove ${clean} from Watchlist` : `Add ${clean} to Watchlist`}
      aria-label={starred ? `Remove ${clean} from Watchlist` : `Add ${clean} to Watchlist`}
      aria-pressed={starred}
      className={`inline-flex items-center justify-center rounded transition-colors shrink-0 ${padCls} ${
        starred
          ? 'text-amber-500 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300'
          : 'text-slate-400 hover:text-amber-500 dark:text-slate-500 dark:hover:text-amber-400'
      } ${showLabel ? (starred ? 'border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 font-medium' : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-300 dark:hover:border-amber-700 font-medium') : 'hover:bg-amber-50 dark:hover:bg-amber-950/40'} ${className}`}
    >
      <Star className={`${iconCls} ${starred ? 'fill-amber-400 dark:fill-amber-400' : ''}`} />
      {showLabel && <span>{starred ? 'Starred' : 'Star'}</span>}
    </button>
  );
};
