import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Lock, RefreshCw } from 'lucide-react';
import { formatCrore, formatNum } from '../../utils/format';

interface WatchlistFundamentalsBarProps {
  symbol: string;
}

interface ExplorerKeyMetrics {
  eps?: number | null;
  bvps?: number | null;
  pe?: number | null;
  pb?: number | null;
  roePct?: number | null;
  roaPct?: number | null;
  nplPct?: number | null;
  carPct?: number | null;
  netMarginPct?: number | null;
  netProfitCr?: number | null;
  intrinsicValue?: number | null;
  marginOfSafetyPct?: number | null;
  earningsYieldPct?: number | null;
  epsYoyPct?: number | null;
}

interface ExplorerLockInEvent {
  id?: string;
  symbol?: string;
  shareholderCategory?: string;
  unlockDate?: string | null;
  lockedShares?: number | null;
  pctOfTotalShares?: number | null;
  headline?: string | null;
  daysRemaining?: number | null;
  overhangTier?: string | null;
}

interface ExplorerCorporateAction {
  id?: string;
  fiscalYear?: string | null;
  actionType?: string | null;
  bonusPct?: number | null;
  cashPct?: number | null;
  rightRatioPct?: number | null;
  bookClosureDate?: string | null;
  agmDate?: string | null;
  status?: string | null;
  headline?: string | null;
}

interface ExplorerResponseLite {
  hasFundamentalData?: boolean;
  fundamental?: {
    summary?: {
      latestPeriod?: { periodLabel?: string | null; fiscalYear?: string | null; quarter?: string | null };
      keyMetrics?: ExplorerKeyMetrics;
      market?: {
        ltp?: number | null;
        w52High?: number | null;
        w52Low?: number | null;
      };
      recommendation?: { verdict?: string | null };
    };
    valuation?: {
      currentPrice?: number | null;
      livePe?: number | null;
      livePb?: number | null;
      marketCap?: number | null;
      intrinsicValue?: number | null;
      marginOfSafetyPct?: number | null;
      earningsYieldPct?: number | null;
    };
  };
  lockInEvents?: ExplorerLockInEvent[];
  corporateActions?: ExplorerCorporateAction[];
}

interface ComprehensiveResponseLite {
  profile?: {
    listed_shares?: number | null;
    paid_up_capital_npr?: number | null;
    promoter_pct?: number | null;
    public_pct?: number | null;
    promoter_shares?: number | null;
    public_shares?: number | null;
    face_value?: number | null;
    profile_json?: string | null;
  } | null;
  dividends?: Array<{
    fiscal_year?: string | null;
    bonus_pct?: number | null;
    cash_pct?: number | null;
    total_pct?: number | null;
    book_close_date?: string | null;
    status?: string | null;
  }>;
  rightShares?: Array<{
    fiscal_year?: string | null;
    ratio?: string | null;
    book_close_date?: string | null;
    status?: string | null;
  }>;
}

interface ParsedFundamentals {
  periodShort: string | null;
  pe: number | null;
  pb: number | null;
  eps: number | null;
  epsYoyPct: number | null;
  bvps: number | null;
  roePct: number | null;
  nplPct: number | null;
  carPct: number | null;
  netMarginPct: number | null;
  netProfitCr: number | null;
  marketCapNpr: number | null;
  paidUpNpr: number | null;
  sharesOut: number | null;
  sharesEstimated: boolean;
  promoterPct: number | null;
  publicPct: number | null;
  w52High: number | null;
  w52Low: number | null;
  intrinsicValue: number | null;
  mosPct: number | null;
  earningsYieldPct: number | null;
  dividendLabel: string | null;
  dividendSub: string | null;
  dividendIsUpcoming: boolean;
  rightLabel: string | null;
  lockInShort: string | null;
  lockInSub: string | null;
  lockInHeadline: string | null;
  lockInRiskTone: 'high' | 'warn' | 'clear';
  verdict: string | null;
  hasAny: boolean;
}

function parseLooseNum(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseShortPeriod(label?: string | null): string | null {
  if (!label) return null;
  return label.replace(/FY\s*/i, '').replace(/20(\d\d)\/(\d\d)/, '$1/$2').trim();
}

function formatSharesShort(shares: number | null): string {
  if (shares === null || !Number.isFinite(shares) || shares <= 0) return '—';
  if (shares >= 1e7) return `${(shares / 1e7).toFixed(2)} Cr`;
  if (shares >= 1e5) return `${(shares / 1e5).toFixed(2)} L`;
  return Math.round(shares).toLocaleString('en-US');
}

function formatDivCombo(bonus: number | null, cash: number | null): string | null {
  const parts: string[] = [];
  if (bonus !== null && bonus > 0) parts.push(`${Number(bonus.toFixed(2))}% B`);
  if (cash !== null && cash > 0) parts.push(`${Number(cash.toFixed(2))}% C`);
  if (parts.length === 0) return null;
  return parts.join(' + ');
}

function formatCompactDate(d?: string | null): string | null {
  if (!d) return null;
  return d.length >= 10 ? d.slice(0, 10) : d;
}

function extractFundamentals(
  exp: ExplorerResponseLite | null,
  comp: ComprehensiveResponseLite | null
): ParsedFundamentals {
  const sum = exp?.fundamental?.summary;
  const km = sum?.keyMetrics ?? {};
  const val = exp?.fundamental?.valuation ?? {};
  const mkt = sum?.market ?? {};
  const profile = comp?.profile ?? null;

  let pJson: Record<string, unknown> = {};
  if (profile?.profile_json) {
    try {
      const parsed = JSON.parse(profile.profile_json);
      if (parsed && typeof parsed === 'object') pJson = parsed as Record<string, unknown>;
    } catch {
      // ignore invalid JSON
    }
  }

  const ltp = val.currentPrice ?? mkt.ltp ?? null;
  const marketCapNpr = val.marketCap ?? null;

  // Exact shares from ShareSansar profile first; fallback to MarketCap / LTP if missing
  const profileShares =
    (typeof profile?.listed_shares === 'number' && profile.listed_shares > 0
      ? profile.listed_shares
      : null) ?? parseLooseNum(pJson['listed shares']);

  let sharesOut: number | null = profileShares;
  let sharesEstimated = false;
  if ((!sharesOut || sharesOut <= 0) && marketCapNpr && ltp && ltp > 0) {
    sharesOut = marketCapNpr / ltp;
    sharesEstimated = true;
  }

  const paidUpNpr =
    (typeof profile?.paid_up_capital_npr === 'number' && profile.paid_up_capital_npr > 0
      ? profile.paid_up_capital_npr
      : null) ?? parseLooseNum(pJson['total paid up value']);

  // Dividend: prefer upcoming/proposed corporateAction -> completed corporateAction -> profile_json -> dividends[]
  const corpActions = exp?.corporateActions ?? [];
  const divActions = corpActions.filter(
    (c) =>
      String(c.actionType ?? '').toLowerCase().includes('dividend') ||
      (c.bonusPct !== null && c.bonusPct !== undefined && c.bonusPct > 0) ||
      (c.cashPct !== null && c.cashPct !== undefined && c.cashPct > 0)
  );
  const upcomingDiv = divActions.find(
    (c) => !String(c.status ?? '').toLowerCase().includes('completed')
  );
  const bestCorpDiv = upcomingDiv ?? divActions[0] ?? null;

  let dividendLabel: string | null = null;
  let dividendSub: string | null = null;
  let dividendIsUpcoming = false;

  if (bestCorpDiv) {
    const combo = formatDivCombo(bestCorpDiv.bonusPct ?? null, bestCorpDiv.cashPct ?? null);
    if (combo) {
      dividendLabel = combo;
      dividendIsUpcoming = !String(bestCorpDiv.status ?? '').toLowerCase().includes('completed');
      const fy = parseShortPeriod(bestCorpDiv.fiscalYear);
      const bc = formatCompactDate(bestCorpDiv.bookClosureDate);
      dividendSub = [fy, bc ? `BC ${bc.slice(5)}` : null, dividendIsUpcoming ? 'Prop.' : null]
        .filter(Boolean)
        .join(' · ') || bestCorpDiv.status || null;
    }
  } else if (comp?.dividends && comp.dividends.length > 0) {
    const d0 = comp.dividends[0];
    const combo = formatDivCombo(d0.bonus_pct ?? null, d0.cash_pct ?? null);
    if (combo) {
      dividendLabel = combo;
      dividendIsUpcoming = !String(d0.status ?? '').toLowerCase().includes('completed');
      const fy = parseShortPeriod(d0.fiscal_year);
      const bc = formatCompactDate(d0.book_close_date);
      dividendSub = [fy, bc ? `BC ${bc.slice(5)}` : null].filter(Boolean).join(' · ') || null;
    }
  } else {
    const jBonus = parseLooseNum(pJson['bonus share']);
    const jCash = parseLooseNum(pJson['cash dividend']);
    const combo = formatDivCombo(jBonus, jCash);
    if (combo) {
      dividendLabel = combo;
      const fy = parseShortPeriod(typeof pJson['year'] === 'string' ? pJson['year'] : null);
      const bc = formatCompactDate(
        typeof pJson['book close date'] === 'string' ? pJson['book close date'] : null
      );
      dividendSub = [fy, bc ? `BC ${bc.slice(5)}` : null].filter(Boolean).join(' · ') || 'Last ann.';
    }
  }

  // Right share notice if present
  const rightAction = corpActions.find(
    (c) => String(c.actionType ?? '').toLowerCase().includes('right') || (c.rightRatioPct ?? 0) > 0
  );
  let rightLabel: string | null = null;
  if (rightAction?.rightRatioPct && rightAction.rightRatioPct > 0) {
    rightLabel = `${rightAction.rightRatioPct}% Right`;
  } else if (comp?.rightShares && comp.rightShares.length > 0 && comp.rightShares[0].ratio) {
    rightLabel = `Right ${comp.rightShares[0].ratio}`;
  }

  // Lock-in info: prioritize upcoming (daysRemaining >= 0), else most recent unlocked
  const lockIns = (exp?.lockInEvents ?? []).filter((e) => e && (e.unlockDate || e.headline));
  const upcomingLockIns = lockIns
    .filter((e) => typeof e.daysRemaining === 'number' && e.daysRemaining >= 0)
    .sort((a, b) => (a.daysRemaining ?? 9999) - (b.daysRemaining ?? 9999));
  const pastLockIns = lockIns
    .filter((e) => typeof e.daysRemaining === 'number' && e.daysRemaining < 0)
    .sort((a, b) => (b.daysRemaining ?? -9999) - (a.daysRemaining ?? -9999));

  const pickedLockIn = upcomingLockIns[0] ?? pastLockIns[0] ?? lockIns[0] ?? null;
  let lockInShort: string | null = null;
  let lockInSub: string | null = null;
  let lockInHeadline: string | null = null;
  let lockInRiskTone: 'high' | 'warn' | 'clear' = 'clear';

  if (pickedLockIn) {
    const days = typeof pickedLockIn.daysRemaining === 'number' ? pickedLockIn.daysRemaining : null;
    const pct =
      typeof pickedLockIn.pctOfTotalShares === 'number' && pickedLockIn.pctOfTotalShares > 0
        ? `${pickedLockIn.pctOfTotalShares.toFixed(1)}%`
        : null;
    const cat = pickedLockIn.shareholderCategory || 'Shares';
    if (days !== null && days >= 0) {
      lockInShort = `In ${days}d${pct ? ` (${pct})` : ''}`;
      lockInRiskTone = days <= 30 ? 'high' : 'warn';
      lockInSub = [cat, formatCompactDate(pickedLockIn.unlockDate)].filter(Boolean).join(' · ');
    } else if (days !== null && days < 0) {
      lockInShort = `Unlocked ${Math.abs(days)}d ago`;
      lockInRiskTone = 'clear';
      lockInSub = [cat, pct].filter(Boolean).join(' · ');
    } else {
      lockInShort = formatCompactDate(pickedLockIn.unlockDate) ?? 'Notice';
      lockInRiskTone = 'warn';
      lockInSub = cat;
    }
    lockInHeadline = pickedLockIn.headline ?? null;
  }

  const pe = km.pe ?? val.livePe ?? null;
  const pb = km.pb ?? val.livePb ?? null;
  const eps = km.eps ?? null;
  const bvps = km.bvps ?? null;
  const roePct = km.roePct ?? null;
  const nplPct = km.nplPct ?? null;
  const carPct = km.carPct ?? null;
  const intrinsicValue = km.intrinsicValue ?? val.intrinsicValue ?? null;
  const mosPct = km.marginOfSafetyPct ?? val.marginOfSafetyPct ?? null;
  const earningsYieldPct = km.earningsYieldPct ?? val.earningsYieldPct ?? null;

  const hasAny = Boolean(
    pe !== null ||
      eps !== null ||
      bvps !== null ||
      sharesOut !== null ||
      dividendLabel !== null ||
      lockInShort !== null ||
      mkt.w52High !== null
  );

  return {
    periodShort: parseShortPeriod(sum?.latestPeriod?.periodLabel),
    pe,
    pb,
    eps,
    epsYoyPct: km.epsYoyPct ?? null,
    bvps,
    roePct,
    nplPct,
    carPct,
    netMarginPct: km.netMarginPct ?? null,
    netProfitCr: km.netProfitCr ?? null,
    marketCapNpr,
    paidUpNpr,
    sharesOut,
    sharesEstimated,
    promoterPct: profile?.promoter_pct ?? null,
    publicPct: profile?.public_pct ?? null,
    w52High: mkt.w52High ?? null,
    w52Low: mkt.w52Low ?? null,
    intrinsicValue,
    mosPct,
    earningsYieldPct,
    dividendLabel,
    dividendSub,
    dividendIsUpcoming,
    rightLabel,
    lockInShort,
    lockInSub,
    lockInHeadline,
    lockInRiskTone,
    verdict: sum?.recommendation?.verdict ?? null,
    hasAny,
  };
}

export const WatchlistFundamentalsBar: React.FC<WatchlistFundamentalsBarProps> = ({ symbol }) => {
  const [data, setData] = useState<ParsedFundamentals | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<boolean>(false);
  const cacheRef = useRef<Map<string, ParsedFundamentals>>(new Map());

  useEffect(() => {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    const cached = cacheRef.current.get(clean);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetch(`/api/explorer/${encodeURIComponent(clean)}`)
        .then((r) => (r.ok ? (r.json() as Promise<ExplorerResponseLite>) : null))
        .catch(() => null),
      fetch(`/api/company/${encodeURIComponent(clean)}/comprehensive`)
        .then((r) => (r.ok ? (r.json() as Promise<ComprehensiveResponseLite>) : null))
        .catch(() => null),
    ])
      .then(([exp, comp]) => {
        if (cancelled) return;
        const parsed = extractFundamentals(exp, comp);
        cacheRef.current.set(clean, parsed);
        setData(parsed);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setData(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  if (loading && !data) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] text-slate-500 flex items-center gap-2">
        <RefreshCw className="w-3 h-3 animate-spin" />
        <span>Loading {symbol} key fundamentals…</span>
      </div>
    );
  }

  if (!data || !data.hasAny) return null;

  const peColor =
    data.pe === null
      ? 'text-slate-900 dark:text-slate-100'
      : data.pe < 0
        ? 'text-rose-600 dark:text-rose-400'
        : data.pe <= 18
          ? 'text-emerald-600 dark:text-emerald-400'
          : data.pe <= 30
            ? 'text-slate-900 dark:text-slate-100'
            : 'text-amber-600 dark:text-amber-400';

  const lockColor =
    data.lockInRiskTone === 'high'
      ? 'text-rose-600 dark:text-rose-400'
      : data.lockInRiskTone === 'warn'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-slate-700 dark:text-slate-300';

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-x-3 gap-y-2 text-[11px]">
          {/* P/E */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              P/E · P/B
            </div>
            <div className="font-mono font-semibold tabular-nums truncate">
              <span className={peColor}>
                {data.pe !== null ? `${formatNum(data.pe, 1)}x` : '—'}
              </span>
              <span className="text-slate-400 font-normal">
                {' · '}
                {data.pb !== null ? `${formatNum(data.pb, 2)}x` : '—'}
              </span>
            </div>
          </div>

          {/* EPS */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate">
              EPS {data.periodShort ? `(${data.periodShort})` : ''}
            </div>
            <div className="font-mono font-semibold tabular-nums truncate">
              <span
                className={
                  data.eps !== null && data.eps < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }
              >
                {data.eps !== null ? `Rs ${formatNum(data.eps, 2)}` : '—'}
              </span>
              {data.epsYoyPct !== null && (
                <span
                  className={`ml-1 text-[10px] font-medium ${
                    data.epsYoyPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {data.epsYoyPct >= 0 ? '+' : ''}
                  {data.epsYoyPct.toFixed(0)}%
                </span>
              )}
            </div>
          </div>

          {/* Book Value */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              Book Val (BVPS)
            </div>
            <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 truncate">
              {data.bvps !== null ? `Rs ${formatNum(data.bvps, 1)}` : '—'}
            </div>
          </div>

          {/* Shares Outstanding */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              Shares Out.{data.sharesEstimated ? ' (est)' : ''}
            </div>
            <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 truncate">
              {formatSharesShort(data.sharesOut)}
            </div>
          </div>

          {/* Dividend (Last Announced / Proposed) */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate">
              {data.dividendIsUpcoming ? 'Proposed Div' : 'Last / Exp. Div'}
            </div>
            <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 truncate">
              {data.dividendLabel ?? data.rightLabel ?? '—'}
              {data.dividendSub && (
                <span className="ml-1 font-sans text-[9px] font-normal text-slate-500 dark:text-slate-400">
                  {data.dividendSub}
                </span>
              )}
            </div>
          </div>

          {/* Lock-in Info */}
          <div className="min-w-0" title={data.lockInHeadline ?? undefined}>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight flex items-center gap-0.5">
              <Lock className="w-2.5 h-2.5" />
              <span>Lock-in</span>
            </div>
            <div className={`font-mono font-semibold tabular-nums truncate ${lockColor}`}>
              {data.lockInShort ?? 'None filed'}
            </div>
          </div>

          {/* Intrinsic / MoS */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              Fair Val · MoS
            </div>
            <div className="font-mono font-semibold tabular-nums truncate">
              <span className="text-slate-900 dark:text-slate-100">
                {data.intrinsicValue !== null ? `Rs ${formatNum(data.intrinsicValue, 0)}` : '—'}
              </span>
              {data.mosPct !== null && (
                <span
                  className={`ml-1 text-[10px] ${
                    data.mosPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {data.mosPct >= 0 ? '+' : ''}
                  {data.mosPct.toFixed(0)}%
                </span>
              )}
            </div>
          </div>

          {/* ROE / 52W Range */}
          <div className="min-w-0">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
              {data.roePct !== null ? 'ROE · 52W' : '52W H / L'}
            </div>
            <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 truncate">
              {data.roePct !== null ? `${data.roePct.toFixed(1)}% · ` : ''}
              {data.w52Low !== null && data.w52High !== null
                ? `${formatNum(data.w52Low, 0)}–${formatNum(data.w52High, 0)}`
                : '—'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? 'Hide details' : 'Show more fundamental details'}
          className="shrink-0 mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-1 rounded text-[10px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <span>{expanded ? 'Less' : 'More'}</span>
          {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {data.marketCapNpr !== null && (
            <span>
              <span className="font-sans text-slate-400">MCap </span>
              {formatCrore(data.marketCapNpr)}
            </span>
          )}
          {data.paidUpNpr !== null && (
            <span>
              <span className="font-sans text-slate-400">Paid-Up </span>
              {formatCrore(data.paidUpNpr)}
            </span>
          )}
          {data.promoterPct !== null && data.publicPct !== null && (
            <span>
              <span className="font-sans text-slate-400">Prom/Pub </span>
              {data.promoterPct.toFixed(0)}/{data.publicPct.toFixed(0)}%
            </span>
          )}
          {data.nplPct !== null && (
            <span>
              <span className="font-sans text-slate-400">NPL </span>
              <strong
                className={
                  data.nplPct > 5
                    ? 'text-rose-600 dark:text-rose-400'
                    : data.nplPct < 3.5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                }
              >
                {data.nplPct.toFixed(2)}%
              </strong>
            </span>
          )}
          {data.carPct !== null && (
            <span>
              <span className="font-sans text-slate-400">CAR </span>
              {data.carPct.toFixed(2)}%
            </span>
          )}
          {data.netProfitCr !== null && (
            <span>
              <span className="font-sans text-slate-400">Net Profit </span>
              Rs {data.netProfitCr.toFixed(1)}Cr
            </span>
          )}
          {data.netMarginPct !== null && (
            <span>
              <span className="font-sans text-slate-400">Margin </span>
              {data.netMarginPct.toFixed(1)}%
            </span>
          )}
          {data.earningsYieldPct !== null && (
            <span>
              <span className="font-sans text-slate-400">E.Yield </span>
              {data.earningsYieldPct.toFixed(1)}%
            </span>
          )}
          {data.rightLabel && data.dividendLabel && (
            <span className="text-blue-600 dark:text-blue-400 font-semibold">{data.rightLabel}</span>
          )}
          {data.verdict && (
            <span>
              <span className="font-sans text-slate-400">Verdict </span>
              <strong className="font-sans text-slate-900 dark:text-slate-100">{data.verdict}</strong>
            </span>
          )}
          {data.lockInHeadline && (
            <div className="w-full font-sans text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
              <strong className="text-slate-700 dark:text-slate-300">Lock-in:</strong>{' '}
              {data.lockInSub ? `[${data.lockInSub}] ` : ''}
              {data.lockInHeadline}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
