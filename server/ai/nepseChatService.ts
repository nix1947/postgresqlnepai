import { GoogleGenAI } from '@google/genai';
import type { MarketStore } from '../marketStore.ts';
import type { FundamentalVault } from '../fundamental/fundamentalVault.ts';
import { buildQuarterlyReportsDigest } from '../fundamental/quarterlyReportsEngine.ts';
import type { QuarterlyReportRow } from '../../src/types/quarterlyReports.ts';

export type NepseChatModel = 'gemini-helium' | 'gemini-3.5-flash-lite';

export interface NepseChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface WebSource {
  url: string;
  title?: string;
}

export interface NepseChatRequest {
  message: string;
  history?: NepseChatMessage[];
  model?: string;
  useWebSearch?: boolean;
  activeSymbol?: string | null;
  equityOnly?: boolean;
  sessionMode: 'LIVE' | 'EOD';
  liveTradingDate: string | null;
  liveLtpBySymbol: Map<string, number>;
  dataDir: string;
}

export interface NepseChatResponse {
  reply: string;
  model: NepseChatModel;
  usedWebSearch: boolean;
  autoFallback?: boolean;
  fallbackReason?: string | null;
  searchAvailable: boolean;
  groundedSymbols: string[];
  groundedSectors: string[];
  webSources: WebSource[];
  sessionMode: 'LIVE' | 'EOD';
  asOfDate: string | null;
}

export interface ScriptVerificationResponse {
  symbol: string;
  companyName: string | null;
  dbPeriod: string | null;
  dbPublishedDate: string | null;
  reply: string;
  model: NepseChatModel;
  usedWebSearch: boolean;
  autoFallback?: boolean;
  fallbackReason?: string | null;
  searchAvailable: boolean;
  webSources: WebSource[];
  sessionMode: 'LIVE' | 'EOD';
  checkedAt: string;
}

export interface FreeSearchQuotaStatus {
  searchAvailable: boolean;
  heliumAvailable: boolean;
  lastCheckedAt: string | null;
  nextRecheckAt: string | null;
  lastError: string | null;
  checking: boolean;
}

export class NepseChatError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'NepseChatError';
    this.statusCode = statusCode;
  }
}

const ALLOWED_MODELS: ReadonlyArray<NepseChatModel> = ['gemini-helium', 'gemini-3.5-flash-lite'];
const SEARCH_FAIL_COOLDOWN_MS = 5 * 60 * 1000; // Re-check free quota automatically every 5 min when paused
const SEARCH_OK_RECHECK_MS = 10 * 60 * 1000;

let sharedClient: GoogleGenAI | null = null;
let sharedFastProbeClient: GoogleGenAI | null = null;
let sharedClientKey: string | null = null;
let probeInFlight: Promise<FreeSearchQuotaStatus> | null = null;

const quotaState: {
  searchAvailable: boolean;
  heliumAvailable: boolean;
  lastCheckedAt: number | null;
  cooldownUntil: number;
  lastError: string | null;
} = {
  searchAvailable: false,
  heliumAvailable: false,
  lastCheckedAt: null,
  cooldownUntil: 0,
  lastError: null,
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new NepseChatError(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable the NEPSE Analyst chatbot.',
      503
    );
  }
  if (!sharedClient || sharedClientKey !== apiKey) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        retryOptions: { attempts: 1 },
      },
    });
    sharedFastProbeClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 12000,
        retryOptions: { attempts: 1 },
      },
    });
    sharedClientKey = apiKey;
  }
  return sharedClient;
}

function getFastProbeClient(): GoogleGenAI {
  getGeminiClient();
  return sharedFastProbeClient!;
}

function isQuotaOrTimeoutError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('abort')
  );
}

function markSearchAvailable(): void {
  quotaState.searchAvailable = true;
  quotaState.heliumAvailable = true;
  quotaState.lastCheckedAt = Date.now();
  quotaState.cooldownUntil = Date.now() + SEARCH_OK_RECHECK_MS;
  quotaState.lastError = null;
}

function markSearchUnavailable(err: unknown): void {
  const raw = err instanceof Error ? err.message : String(err ?? 'Quota unavailable');
  quotaState.searchAvailable = false;
  quotaState.heliumAvailable = false;
  quotaState.lastCheckedAt = Date.now();
  quotaState.cooldownUntil = Date.now() + SEARCH_FAIL_COOLDOWN_MS;
  quotaState.lastError = raw.includes('429') || /quota|rate limit/i.test(raw)
    ? 'Free Google Search quota limit reached (429).'
    : /timeout|timed out|abort/i.test(raw)
      ? 'Free Google Search / Helium timed out.'
      : raw.slice(0, 140);
}

export function getFreeSearchQuotaSnapshot(): FreeSearchQuotaStatus {
  return {
    searchAvailable: quotaState.searchAvailable,
    heliumAvailable: quotaState.heliumAvailable,
    lastCheckedAt: quotaState.lastCheckedAt ? new Date(quotaState.lastCheckedAt).toISOString() : null,
    nextRecheckAt: quotaState.cooldownUntil > Date.now() ? new Date(quotaState.cooldownUntil).toISOString() : null,
    lastError: quotaState.lastError,
    checking: Boolean(probeInFlight),
  };
}

export async function checkFreeSearchAvailability(force = false): Promise<FreeSearchQuotaStatus> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    quotaState.searchAvailable = false;
    quotaState.heliumAvailable = false;
    quotaState.lastError = 'GEMINI_API_KEY not configured.';
    return getFreeSearchQuotaSnapshot();
  }
  // Never fire automatic background Google Search probes — only check when explicitly forced by user
  if (!force) {
    return getFreeSearchQuotaSnapshot();
  }
  if (probeInFlight) {
    return probeInFlight;
  }

  probeInFlight = (async () => {
    try {
      const probeAi = getFastProbeClient();
      const res = await probeAi.interactions.create(
        {
          model: 'gemini-helium',
          input: 'Search latest NEPSE index close today and reply in 5 words.',
          tools: [{ type: 'google_search' }],
          store: false,
          generation_config: { thinking_level: 'low' },
        },
        { maxRetries: 0, timeout: 12000 }
      );
      if ((res.output_text ?? '').trim().length > 0) {
        markSearchAvailable();
      } else {
        markSearchUnavailable('Empty response during free Search quota check.');
      }
    } catch (err) {
      markSearchUnavailable(err);
    } finally {
      probeInFlight = null;
    }
    return getFreeSearchQuotaSnapshot();
  })();

  return probeInFlight;
}

export function getNepseChatStatus() {
  return {
    configured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    defaultModel: 'gemini-3.5-flash-lite' as NepseChatModel,
    freeQuota: getFreeSearchQuotaSnapshot(),
    models: [
      { id: 'gemini-3.5-flash-lite' as NepseChatModel, label: 'Fast DB', description: 'Default quiet free DB analyst' },
      { id: 'gemini-helium' as NepseChatModel, label: 'Helium', description: 'Optional deep/web mode (may hit quota)' },
    ],
  };
}

function fmtNum(v: number | null | undefined, digits = 2, suffix = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'N/A';
  return `${v.toFixed(digits)}${suffix}`;
}

function isReliableTtm(r: QuarterlyReportRow): boolean {
  return (
    r.epsSource === 'reported_ttm' ||
    r.epsSource === 'computed_ttm' ||
    r.epsSource === 'annual_filing'
  );
}

function isBlockedFromTop(r: QuarterlyReportRow): boolean {
  return (
    r.coreQuality.flag === 'Data Anomaly' ||
    r.balanceSheetRisk.isHardRisk ||
    r.balanceSheetRisk.flag === 'Severe Risk' ||
    (r.eps !== null && r.eps <= 0) ||
    (r.netProfitCr !== null && r.netProfitCr <= 0) ||
    r.verdict === 'Weak / Overvalued' ||
    r.verdict === 'Insufficient Data'
  );
}

function formatStockLine(r: QuarterlyReportRow, rankText?: string): string {
  const peVsInd =
    r.pe !== null && r.pe > 0 && r.sectorAvgPe !== null && r.sectorAvgPe > 0
      ? `${r.pe.toFixed(1)}x (Ind ${r.sectorAvgPe.toFixed(1)}x, ${(((r.pe - r.sectorAvgPe) / r.sectorAvgPe) * 100).toFixed(0)}%)`
      : r.pe !== null
        ? `${r.pe.toFixed(1)}x`
        : 'N/A';
  const epsInfo =
    r.eps !== null
      ? `${r.eps.toFixed(2)} [${r.epsSourceLabel}${isReliableTtm(r) ? ' reliable' : ' seasonal-est'}${r.epsRawQuarter !== null ? `, Raw ${r.epsRawQuarter.toFixed(2)}` : ''}]`
      : 'N/A';
  return [
    `${r.symbol} (${r.sector}${rankText ? `, ${rankText}` : ''}) | ${r.periodLabel}`,
    `LTP: ${fmtNum(r.ltp, 1)}${r.isLiveLtp ? ' LIVE' : ''}`,
    `Decision: ${r.decision} | Verdict: ${r.verdict} | Score: ${r.undervaluedScore}`,
    `EPS: ${epsInfo} | P/E: ${peVsInd} | BVPS: ${fmtNum(r.bvps, 1)} | P/B: ${fmtNum(r.pb, 2, 'x')} | ROE: ${fmtNum(r.roePct, 1, '%')}`,
    `Est.Div: ${r.dividendCapacity.status === 'Blocked' ? '0% (Blocked)' : fmtNum(r.dividendCapacity.estDividendPct, 1, '%')} | Eff.Yield: ${fmtNum(r.dividendCapacity.impliedYieldPct, 2, '%')} | RE/Paid: ${fmtNum(r.dividendCapacity.retainedToCapPct, 1, '%')}`,
    `NP: ${fmtNum(r.netProfitCr, 2, ' Cr')} (YoY ${fmtNum(r.netProfitYoyPct, 1, '%')}) | Reserves: ${fmtNum(r.reservesCr, 2, ' Cr')} | Retained: ${fmtNum(r.retainedEarningsCr, 2, ' Cr')} | Paid-Up: ${fmtNum(r.paidUpCapitalCr, 2, ' Cr')}`,
    `BS Risk: ${r.balanceSheetRisk.flag}${r.balanceSheetRisk.isHardRisk ? ' [HARD RISK]' : ''} | Quality: ${r.coreQuality.flag} | BuyZone: ${r.buyZone.status} (${fmtNum(r.buyZone.buyZoneLow, 0)}-${fmtNum(r.buyZone.buyZoneHigh, 0)}) | Trend: ${r.buyZone.trendState}`,
  ].join(' | ');
}

const SECTOR_KEYWORDS: Array<{ keywords: string[]; match: (sector: string) => boolean; label: string }> = [
  { keywords: ['commercial bank', 'banking', 'bank'], match: (s) => /commercial bank/i.test(s), label: 'Commercial Banks' },
  { keywords: ['dev bank', 'development bank'], match: (s) => /development bank/i.test(s), label: 'Development Banks' },
  { keywords: ['microfinance', 'laghubitta', 'mfi'], match: (s) => /microfinance/i.test(s), label: 'Microfinance' },
  { keywords: ['finance'], match: (s) => /^finance/i.test(s), label: 'Finance' },
  { keywords: ['hydro', 'hydropower'], match: (s) => /hydro/i.test(s), label: 'Hydropower' },
  { keywords: ['life insurance'], match: (s) => /life insurance/i.test(s), label: 'Life Insurance' },
  { keywords: ['non-life', 'non life', 'general insurance'], match: (s) => /non.?life/i.test(s), label: 'Non-Life Insurance' },
  { keywords: ['insurance'], match: (s) => /insurance/i.test(s), label: 'Insurance' },
  { keywords: ['hotel', 'tourism'], match: (s) => /hotel|tourism/i.test(s), label: 'Hotels And Tourism' },
  { keywords: ['manufacturing', 'cement', 'production'], match: (s) => /manufacturing|processing/i.test(s), label: 'Manufacturing And Processing' },
  { keywords: ['investment'], match: (s) => /investment/i.test(s), label: 'Investment' },
  { keywords: ['trading'], match: (s) => /^trading/i.test(s), label: 'Trading' },
];

const STOP_TOKENS = new Set([
  'THE', 'AND', 'FOR', 'WITH', 'HOW', 'WHAT', 'WHY', 'WHO', 'CAN', 'ARE', 'WAS', 'HAS', 'HAVE',
  'THIS', 'THAT', 'BEST', 'TOP', 'LOW', 'HIGH', 'BUY', 'SELL', 'HOLD', 'WAIT', 'WATCH', 'AVOID',
  'EPS', 'ROE', 'ROA', 'ROIC', 'BVPS', 'NPL', 'CAR', 'TTM', 'QOQ', 'YOY', 'LTP', 'DIV', 'YIELD',
  'NEPSE', 'DATA', 'RISK', 'ZONE', 'FROM', 'VS', 'COMPARE', 'GARA', 'BATA', 'KO', 'MA', 'CHA',
  'HO', 'KE', 'KAI', 'KUN', 'KATI', 'RAMRO', 'SATH', 'ANI', 'BHANE', 'PANI', 'NAI', 'STOCK',
  'STOCKS', 'BANK', 'BANKS', 'HYDRO', 'FUND', 'PROFIT', 'DEBT', 'CORE', 'SAFE', 'CLEAN', 'NEW',
  'AVG', 'IND', 'MAX', 'MIN', 'PE', 'PB', 'RE', 'NP', 'FY', 'Q1', 'Q2', 'Q3', 'Q4', 'NPR', 'RS',
  'CR', 'PCT', 'ONLY', 'ALL', 'ANY', 'NOT', 'YES', 'INFO', 'TELL', 'ABOUT', 'GIVE', 'SHOW',
]);

function buildGroundingContext(
  rows: QuarterlyReportRow[],
  summary: {
    asOfDate: string | null;
    sessionMode: 'LIVE' | 'EOD';
    benchmarkFdRatePct: number;
    totalEvaluated: number;
    sniperBuyZoneCount: number;
    highDivCapacityCount: number;
    avoidRiskCount: number;
  },
  queryText: string,
  activeSymbol?: string | null
): { contextText: string; groundedSymbols: string[]; groundedSectors: string[] } {
  const rowBySym = new Map<string, QuarterlyReportRow>();
  const bySector = new Map<string, QuarterlyReportRow[]>();
  for (const r of rows) {
    rowBySym.set(r.symbol.toUpperCase(), r);
    const list = bySector.get(r.sector) ?? [];
    list.push(r);
    bySector.set(r.sector, list);
  }

  // Rank map matching Quarterly Reports view
  const rankMap = new Map<string, string>();
  for (const [sec, list] of bySector.entries()) {
    const sorted = [...list].sort((a, b) => {
      const ab = isBlockedFromTop(a) ? 1 : 0;
      const bb = isBlockedFromTop(b) ? 1 : 0;
      if (ab !== bb) return ab - bb;
      if (b.undervaluedScore !== a.undervaluedScore) return b.undervaluedScore - a.undervaluedScore;
      if (b.reportQualityScore !== a.reportQualityScore) return b.reportQualityScore - a.reportQualityScore;
      return (b.roePct ?? -999) - (a.roePct ?? -999);
    });
    sorted.forEach((r, idx) => {
      rankMap.set(r.symbol.toUpperCase(), `${sec} #${idx + 1}/${sorted.length}`);
    });
  }

  // Detect mentioned symbols
  const tokenMatches = queryText.toUpperCase().match(/\b[A-Z][A-Z0-9]{2,9}\b/g) ?? [];
  const matchedSymbols: string[] = [];
  const seenSyms = new Set<string>();
  const addSym = (sym: string) => {
    const u = sym.toUpperCase();
    if (!seenSyms.has(u) && rowBySym.has(u) && matchedSymbols.length < 8) {
      seenSyms.add(u);
      matchedSymbols.push(u);
    }
  };
  for (const tok of tokenMatches) {
    if (STOP_TOKENS.has(tok)) continue;
    addSym(tok);
  }
  if (activeSymbol && matchedSymbols.length < 8) {
    addSym(activeSymbol);
  }

  // Detect mentioned sectors
  const qLower = queryText.toLowerCase();
  const matchedSectorNames = new Set<string>();
  for (const sk of SECTOR_KEYWORDS) {
    if (sk.keywords.some((kw) => qLower.includes(kw))) {
      for (const secName of bySector.keys()) {
        if (sk.match(secName)) matchedSectorNames.add(secName);
      }
    }
  }

  const lines: string[] = [
    `LIVE NEPSE SNAPSHOT (${summary.sessionMode} mode, as of ${summary.asOfDate ?? 'latest'}, ${summary.totalEvaluated} companies, FD benchmark ${summary.benchmarkFdRatePct}%):`,
    `- Ready-to-Buy (Sniper): ${summary.sniperBuyZoneCount} | Est.Div ≥10%: ${summary.highDivCapacityCount} | Hard Risk / Avoid: ${summary.avoidRiskCount}`,
  ];

  if (matchedSymbols.length > 0) {
    lines.push('\nSPECIFIC COMPANIES MENTIONED / ACTIVE:');
    for (const sym of matchedSymbols) {
      const r = rowBySym.get(sym)!;
      lines.push(`- ${formatStockLine(r, rankMap.get(sym))}`);
    }
  }

  const groundedSectors = Array.from(matchedSectorNames);
  if (groundedSectors.length > 0) {
    for (const sec of groundedSectors.slice(0, 3)) {
      const list = bySector.get(sec) ?? [];
      const cleanTop = list
        .filter((r) => !isBlockedFromTop(r))
        .sort((a, b) => b.undervaluedScore - a.undervaluedScore)
        .slice(0, 4);
      const secPePeers = list.filter((r) => r.pe !== null && r.pe > 0 && r.pe <= 150);
      const avgPe = secPePeers.length
        ? secPePeers.reduce((a, b) => a + (b.pe ?? 0), 0) / secPePeers.length
        : null;
      lines.push(
        `\nSECTOR "${sec}" (${list.length} stocks${avgPe !== null ? `, Avg P/E ${avgPe.toFixed(1)}x` : ''}) — TOP CLEAN PICKS:`
      );
      for (const r of cleanTop) {
        lines.push(`- ${formatStockLine(r, rankMap.get(r.symbol.toUpperCase()))}`);
      }
    }
  } else if (/low\s*p\/?e|cheap|dividend|yield|best|top\s*3|undervalue|screen|pick|buy/i.test(qLower)) {
    const cleanAll = rows.filter((r) => !isBlockedFromTop(r));
    if (/dividend|yield/i.test(qLower)) {
      const topYield = cleanAll
        .filter((r) => (r.dividendCapacity.impliedYieldPct ?? 0) > 0)
        .sort((a, b) => (b.dividendCapacity.impliedYieldPct ?? 0) - (a.dividendCapacity.impliedYieldPct ?? 0))
        .slice(0, 6);
      lines.push('\nTOP CLEAN EFFECTIVE DIVIDEND YIELD STOCKS:');
      for (const r of topYield) lines.push(`- ${formatStockLine(r, rankMap.get(r.symbol.toUpperCase()))}`);
    } else if (/low\s*p\/?e|cheap/i.test(qLower)) {
      const lowPe = cleanAll
        .filter((r) => r.pe !== null && r.pe > 0 && r.pe <= 20)
        .sort((a, b) => (a.pe ?? 999) - (b.pe ?? 999))
        .slice(0, 6);
      lines.push('\nLOWEST P/E CLEAN STOCKS (≤20x):');
      for (const r of lowPe) lines.push(`- ${formatStockLine(r, rankMap.get(r.symbol.toUpperCase()))}`);
    } else {
      const topOverall = [...cleanAll]
        .sort((a, b) => b.undervaluedScore - a.undervaluedScore)
        .slice(0, 6);
      lines.push('\nTOP CLEAN OVERALL UNDERVALUED LEADERS:');
      for (const r of topOverall) lines.push(`- ${formatStockLine(r, rankMap.get(r.symbol.toUpperCase()))}`);
    }
  }

  return {
    contextText: lines.join('\n'),
    groundedSymbols: matchedSymbols,
    groundedSectors,
  };
}

const SYSTEM_INSTRUCTION = `You are a sharp, disciplined NEPSE Fundamental & Trading Analyst built into the user's quantitative stock desk.
Rules:
1. Ground every local database metric (LTP, EPS, P/E, Ind Avg P/E, BVPS, P/B, ROE, Est. Div %, Eff. Yield %, Net Profit, Reserves, Retained, Buy Zone, BS Risk) strictly in the LIVE NEPSE DB DATA provided with each turn. Never fabricate missing figures — say "data chaina" / "not available" when N/A.
2. When Google Search results are available, use them to find the latest company early info, annual report highlights, AGM/book-close notices, declared cash/bonus dividends, right shares, credit ratings, newer quarterly filings, and market news (ShareSansar, MeroLagani, NepaliPaisa, NEPSE, company notices).
3. ALWAYS verify & contradict live web findings against our local DB snapshot clearly:
   - Mark matches as ✅ Confirmed / Matches DB
   - Mark differences, newer filings, or newly declared dividends/rights/EPS changes as ⚠️ Contradiction / Newer Info (DB may be stale) — explain what changed and why.
4. Always distinguish reliable 4Q TTM / annual EPS from single-quarter annualized estimates (Ann. (1Q)), and flag hard risks honestly (Negative Reserve, Debt Stress, Severe Risk, Data Anomaly, Falling Knife).
5. Match the user's language naturally: Romanized Nepali / Nepali-English if they write in Nepali-English, English if English.
6. Keep answers practical, scannable, and concise with short bullet points. End any buy/sell framing with one brief note: "decision support only, manage position sizing & stop-loss."`;

function extractWebSources(steps: unknown): WebSource[] {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const out: WebSource[] = [];
  for (const step of steps as Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>) {
    if (step?.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block?.type !== 'text') continue;
      for (const ann of block.annotations ?? []) {
        if (ann?.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          out.push({ url: ann.url, title: ann.title });
          if (out.length >= 10) return out;
        }
      }
    }
  }
  return out;
}

function extractFriendlyError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini API error');
  const statusMatch = raw.match(/\b(400|401|403|404|429|500|503)\b/);
  const code = statusMatch ? Number(statusMatch[1]) : 500;
  if (raw.includes('API_KEY_INVALID') || code === 403 || code === 401) {
    return {
      status: code === 401 ? 401 : 403,
      message: 'API key rejected or missing. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('exceeded your current quota') || code === 429) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit reached (429). Wait a moment, or select a billing-enabled key in Settings > Secrets for higher Google Search grounding quota. You can also turn Google Search OFF and switch to Fast mode for local DB analysis.',
    };
  }
  if (code === 404) {
    return { status: 404, message: `Model not found (404): ${raw}` };
  }
  return { status: code >= 400 && code < 600 ? code : 500, message: raw };
}

export async function runNepseChatTurn(
  store: MarketStore,
  vault: FundamentalVault,
  req: NepseChatRequest
): Promise<NepseChatResponse> {
  const userMessage = (req.message || '').trim();
  if (!userMessage) {
    throw new NepseChatError('Message cannot be empty.', 400);
  }
  if (userMessage.length > 2500) {
    throw new NepseChatError('Message is too long (max 2500 characters).', 400);
  }

  const model: NepseChatModel = ALLOWED_MODELS.includes(req.model as NepseChatModel)
    ? (req.model as NepseChatModel)
    : 'gemini-3.5-flash-lite';

  const ai = getGeminiClient();

  // Pull real live NEPSE digest for accurate grounding
  const digest = buildQuarterlyReportsDigest(store, vault, {
    dataDir: req.dataDir,
    equityOnly: req.equityOnly !== false,
    sessionMode: req.sessionMode,
    liveTradingDate: req.liveTradingDate,
    liveLtpBySymbol: req.liveLtpBySymbol,
    benchmarkFdRatePct: 6.5,
    annualWeightPct: 70,
    fiscalYear: 'ALL',
    quarter: 'ALL',
    sector: 'ALL',
    verdict: 'ALL',
    search: '',
  });

  // Include recent history symbols in lookup so follow-up questions keep context
  const recentHistory = Array.isArray(req.history) ? req.history.slice(-10) : [];
  const lookupText = [
    ...recentHistory.slice(-2).map((m) => m.content),
    userMessage,
  ].join(' ');

  const { contextText, groundedSymbols, groundedSectors } = buildGroundingContext(
    digest.rows,
    digest.summary,
    lookupText,
    req.activeSymbol
  );

  // Build stateless multi-turn input steps (store: false)
  const historySteps = recentHistory
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) =>
      m.role === 'user'
        ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.content.trim() }] }
        : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.content.trim() }] }
    );

  const enrichedUserText = `${contextText}\n\nUSER QUERY:\n${userMessage}`;
  const inputPayload =
    historySteps.length > 0
      ? [
          ...historySteps,
          { type: 'user_input' as const, content: [{ type: 'text' as const, text: enrichedUserText }] },
        ]
      : enrichedUserText;

  const wantsHelium = model === 'gemini-helium';
  const wantsWebSearch = wantsHelium && req.useWebSearch === true;
  const inCooldown = quotaState.lastCheckedAt !== null && Date.now() < quotaState.cooldownUntil;
  const skipHeliumForQuota = wantsHelium && inCooldown && !quotaState.heliumAvailable;

  // 1) Try requested model (Helium + optional Google Search) when not in quota cooldown
  if (!skipHeliumForQuota) {
    try {
      const targetAi = wantsWebSearch ? getFastProbeClient() : ai;
      const interaction = await targetAi.interactions.create(
        {
          model,
          input: inputPayload,
          system_instruction: SYSTEM_INSTRUCTION,
          store: false,
          ...(wantsWebSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
          ...(wantsHelium ? { generation_config: { thinking_level: 'low' } } : {}),
        },
        wantsWebSearch ? { maxRetries: 0, timeout: 15000 } : undefined
      );

      const reply = (interaction.output_text ?? '').trim();
      if (!reply) {
        throw new NepseChatError('Model returned an empty response. Please try again.', 502);
      }
      if (wantsWebSearch) {
        markSearchAvailable();
      } else if (wantsHelium) {
        quotaState.heliumAvailable = true;
      }
      const webSources = wantsWebSearch ? extractWebSources(interaction.steps) : [];

      return {
        reply,
        model,
        usedWebSearch: wantsWebSearch,
        autoFallback: false,
        fallbackReason: null,
        searchAvailable: quotaState.searchAvailable,
        groundedSymbols,
        groundedSectors,
        webSources,
        sessionMode: digest.summary.sessionMode,
        asOfDate: digest.summary.asOfDate,
      };
    } catch (err) {
      if (err instanceof NepseChatError) throw err;
      if (wantsHelium && isQuotaOrTimeoutError(err)) {
        markSearchUnavailable(err);
        // Fall through cleanly to free Flash Lite live DB analysis below
      } else {
        const friendly = extractFriendlyError(err);
        throw new NepseChatError(friendly.message, friendly.status);
      }
    }
  }

  // 2) Free automatic fallback: gemini-3.5-flash-lite using live local DB ONLY (never fabricates web info)
  const fallbackReason = wantsWebSearch
    ? 'Free Google Search quota unavailable right now — auto-switched to Free DB mode (will auto-recheck).'
    : 'Helium free limit reached right now — auto-switched to Free Fast DB mode.';
  try {
    const dbOnlyInstruction = `${SYSTEM_INSTRUCTION}\n\nIMPORTANT: Live Google Search is currently turned OFF because the free web search quota is unavailable. Answer ONLY from the LIVE NEPSE DB DATA provided below. Do NOT claim to have searched the web or cite external articles/dates you do not have.`;
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: inputPayload,
      system_instruction: dbOnlyInstruction,
      store: false,
    });
    const reply = (interaction.output_text ?? '').trim();
    if (!reply) {
      throw new NepseChatError('Model returned an empty response. Please try again.', 502);
    }
    return {
      reply,
      model: 'gemini-3.5-flash-lite',
      usedWebSearch: false,
      autoFallback: true,
      fallbackReason,
      searchAvailable: quotaState.searchAvailable,
      groundedSymbols,
      groundedSectors,
      webSources: [],
      sessionMode: digest.summary.sessionMode,
      asOfDate: digest.summary.asOfDate,
    };
  } catch (err) {
    if (err instanceof NepseChatError) throw err;
    const friendly = extractFriendlyError(err);
    throw new NepseChatError(friendly.message, friendly.status);
  }
}

export async function verifyScriptWithWebSearch(
  store: MarketStore,
  vault: FundamentalVault,
  params: {
    symbol: string;
    equityOnly?: boolean;
    sessionMode: 'LIVE' | 'EOD';
    liveTradingDate: string | null;
    liveLtpBySymbol: Map<string, number>;
    dataDir: string;
    useWebSearch?: boolean;
  }
): Promise<ScriptVerificationResponse> {
  const sym = (params.symbol || '').trim().toUpperCase();
  if (!sym || !/^[A-Z0-9]{2,12}$/.test(sym)) {
    throw new NepseChatError('Please provide a valid NEPSE ticker symbol (e.g., EBL, MBL, NABIL).', 400);
  }

  const ai = getGeminiClient();
  const digest = buildQuarterlyReportsDigest(store, vault, {
    dataDir: params.dataDir,
    equityOnly: params.equityOnly !== false,
    sessionMode: params.sessionMode,
    liveTradingDate: params.liveTradingDate,
    liveLtpBySymbol: params.liveLtpBySymbol,
    benchmarkFdRatePct: 6.5,
    annualWeightPct: 70,
    fiscalYear: 'ALL',
    quarter: 'ALL',
    sector: 'ALL',
    verdict: 'ALL',
    search: '',
  });

  const row = digest.rows.find((r) => r.symbol.toUpperCase() === sym) ?? null;
  const dbSection = row
    ? `LOCAL DB RECORD (${digest.summary.sessionMode}, as of ${digest.summary.asOfDate ?? 'latest'}):\n` +
      `- Company: ${row.companyName} (${row.symbol}) | Sector: ${row.sector}\n` +
      `- Period: ${row.periodLabel} | Published Date: ${row.publicationDate ?? 'N/A'}\n` +
      `- ${formatStockLine(row)}\n` +
      `- Watchouts in DB: ${row.watchouts.slice(0, 4).join('; ') || 'None'}\n` +
      `- Strengths in DB: ${row.strengths.slice(0, 4).join('; ') || 'None'}`
    : `LOCAL DB RECORD: No quarterly statement record found in local DB for "${sym}".`;

  const webPrompt = `${dbSection}

TASK — Perform an up-to-date Google Search verification for NEPSE company **${sym}**${row ? ` (${row.companyName})` : ''}:
Search ShareSansar, MeroLagani, NepaliPaisa, NEPSE notices, and recent news for:
1. Latest **Annual Report**, **AGM / Book Close**, **declared cash/bonus dividend**, **right share / FPO**, or **merger/capital changes**.
2. Latest **quarterly report / early info** (any newer quarter than DB period ${row?.periodLabel ?? 'N/A'}).
3. Any material regulatory, NRB/SEBON, credit rating, or business risk news.

Format your reply clearly in **Nepali-English** (concise, scannable bullets) with these exact 3 sections:
### Latest Early Info & Annual Report
- Bullet points with dates/fiscal years found on the web.
### DB vs Web Verify & Contradict
- Compare each web finding directly against our LOCAL DB RECORD above using **✅ Confirmed** or **⚠️ Contradiction / Newer Info** (explicitly flag stale quarter, EPS/P/E differences, preference shares/dilution, declared dividend vs our Est. Div %, or uncaptured news).
### Fundamental & Trading Suggestion
- Short balanced takeaway referencing valuation (P/E vs Ind, Buy Zone, 4Q TTM vs 1Q Ann. reliability) and risk flags. End with: *Decision support only — manage position sizing & stop-loss.*`;

  const inCooldown = quotaState.lastCheckedAt !== null && Date.now() < quotaState.cooldownUntil;
  const allowWeb = params.useWebSearch === true;
  const skipWebSearch = !allowWeb || (inCooldown && !quotaState.searchAvailable);

  // 1) Try Google Search grounding ONLY when explicitly requested and not in cooldown
  if (!skipWebSearch) {
    try {
      const probeAi = getFastProbeClient();
      const interaction = await probeAi.interactions.create(
        {
          model: 'gemini-helium',
          input: webPrompt,
          system_instruction: SYSTEM_INSTRUCTION,
          tools: [{ type: 'google_search' }],
          store: false,
          generation_config: { thinking_level: 'low' },
        },
        { maxRetries: 0, timeout: 15000 }
      );
      const reply = (interaction.output_text ?? '').trim();
      if (!reply) {
        throw new NepseChatError('Search verification returned an empty response.', 502);
      }
      markSearchAvailable();
      const webSources = extractWebSources(interaction.steps);
      return {
        symbol: sym,
        companyName: row?.companyName ?? null,
        dbPeriod: row?.periodLabel ?? null,
        dbPublishedDate: row?.publicationDate ?? null,
        reply,
        model: 'gemini-helium',
        usedWebSearch: true,
        autoFallback: false,
        fallbackReason: null,
        searchAvailable: true,
        webSources,
        sessionMode: digest.summary.sessionMode,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (err instanceof NepseChatError) throw err;
      if (isQuotaOrTimeoutError(err)) {
        markSearchUnavailable(err);
      } else {
        const friendly = extractFriendlyError(err);
        throw new NepseChatError(friendly.message, friendly.status);
      }
    }
  }

  // 2) Honest Free DB-only verification fallback (never invents web findings/links)
  const dbOnlyPrompt = `${dbSection}

TASK — Live Google Search is currently AUTO-OFF because free web search quota is unavailable.
Do a strict **LOCAL DB VERIFICATION** for **${sym}**${row ? ` (${row.companyName})` : ''} in Nepali-English using ONLY the DB record above (never guess or invent web news/AGM dates):
### Web Status
- Clearly state in 1 short line that live web search is temporarily paused due to free quota limit, so newer external notices could not be fetched yet.
### Local DB Audit (${row?.periodLabel ?? 'DB'})
- Key metrics, 4Q TTM vs Ann. (1Q) reliability, P/E vs industry, ROE, Est. Div % & Eff. Yield %, Reserves / Retained / Watchouts / Strengths.
### Fundamental & Trading Suggestion
- Balanced takeaway with Buy Zone status and risk flags. End with: *Decision support only — manage position sizing & stop-loss.*`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: dbOnlyPrompt,
      system_instruction: `${SYSTEM_INSTRUCTION}\n\nIMPORTANT: Google Search is OFF right now. Never invent web news, AGM dates, or external links.`,
      store: false,
    });
    const reply = (interaction.output_text ?? '').trim();
    if (!reply) {
      throw new NepseChatError('DB verification returned an empty response.', 502);
    }
    return {
      symbol: sym,
      companyName: row?.companyName ?? null,
      dbPeriod: row?.periodLabel ?? null,
      dbPublishedDate: row?.publicationDate ?? null,
      reply,
      model: 'gemini-3.5-flash-lite',
      usedWebSearch: false,
      autoFallback: true,
      fallbackReason: 'Free Google Search quota limit reached — ran live local DB audit automatically.',
      searchAvailable: false,
      webSources: [],
      sessionMode: digest.summary.sessionMode,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    if (err instanceof NepseChatError) throw err;
    const friendly = extractFriendlyError(err);
    throw new NepseChatError(friendly.message, friendly.status);
  }
}
