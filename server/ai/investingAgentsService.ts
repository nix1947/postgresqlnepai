import { randomUUID } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { DbAdapter } from '../db/types.ts';
import type { MarketStore } from '../marketStore.ts';
import type { MutualFundService } from '../fundamental/mutualFundService.ts';
import type { MasterScreenerResponse, MasterScreenerRow } from '../../src/types/fundamental.ts';
import type {
  AiAgentChatRequest,
  AiAgentChatResponse,
  AiAgentDataCoverage,
  AiAgentDualDebateResult,
  AiAgentHistoryItem,
  AiAgentHistoryResponse,
  AiAgentPersona,
  AiAgentPersonaResponse,
  AiAgentSavedRun,
  AiAgentStatusResponse,
  AiAgentToolCallTrace,
  AiAgentVerdictAction,
} from '../../src/types/aiAgents.ts';
import {
  buildEarlyFinderReport,
  computeSectorMedians,
  evaluateStockEarlyFinding,
  type EarlyFinderReport,
  type FloorSheetSymbolStats,
} from './earlyFinderEngine.ts';

export const AI_AGENT_MODEL = 'gemini-3.5-flash-lite';

export class AiAgentError extends Error {
  public readonly statusCode: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'AiAgentError';
    this.statusCode = statusCode;
  }
}

interface FloorSheetAggRow {
  symbol: string;
  sessions: number;
  avg_nas: number | null;
  avg_bsi: number | null;
  avg_drs: number | null;
  avg_uas: number | null;
  total_top5_flow: number | null;
  total_value: number | null;
  total_qty: number | null;
  avg_top5_buy_pct: number | null;
  avg_top5_sell_pct: number | null;
  self_match_value: number | null;
  large_block_pct: number | null;
  latest_date: string | null;
}

interface FloorSheetDailyRow {
  trading_date: string;
  ltp: number;
  change_pct: number | null;
  total_qty: number;
  total_value: number;
  nas: number;
  drs: number;
  bsi: number;
  net_top5_flow_value: number;
  top5_buyer_pct: number;
  top5_seller_pct: number;
}

interface AgentDeps {
  db: DbAdapter;
  store: MarketStore;
  mutualFundService: MutualFundService;
  getMasterScreener: (equityOnly: boolean, annualWeightPct: number) => MasterScreenerResponse;
  onRunSaved?: (info: {
    symbol: string | null;
    persona: AiAgentPersona;
    traderVerdict: string | null;
    traderConviction: number | null;
    valueVerdict: string | null;
    valueConviction: number | null;
    prompt: string;
  }) => void;
}

const VALID_ACTIONS = new Set<AiAgentVerdictAction>([
  'BUY',
  'ACCUMULATE',
  'HOLD',
  'WATCH',
  'AVOID',
  'SELL',
]);

function roundNum(val: number | null | undefined, digits = 2): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiAgentError(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable the AI Trader and Value Investor agents.',
      503
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function mapGeminiError(err: unknown): AiAgentError {
  if (err instanceof AiAgentError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const statusMatch =
    (err as { status?: number; statusCode?: number } | null)?.status ??
    (err as { status?: number; statusCode?: number } | null)?.statusCode;
  if (statusMatch === 429 || /429|rate limit|quota/i.test(msg)) {
    return new AiAgentError(
      'Gemini API rate limit or quota reached. Please wait a moment and try again.',
      429
    );
  }
  if (statusMatch === 403 || statusMatch === 401 || /api key|permission|unauthenticated|forbidden/i.test(msg)) {
    return new AiAgentError(
      'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
      403
    );
  }
  if (statusMatch === 400) {
    return new AiAgentError(`Gemini request error: ${msg}`, 400);
  }
  return new AiAgentError(`AI agent error: ${msg}`, 500);
}

function extractVerdictMeta(text: string): {
  action: AiAgentVerdictAction | null;
  conviction: number | null;
} {
  let action: AiAgentVerdictAction | null = null;
  let conviction: number | null = null;

  const verdictLine = text.match(
    /(?:^|\n)\s*\**\s*VERDICT(?:\s*\([^)]*\))?\s*[:\-]\s*\**\s*(?:[A-Z]{2,10}\s*[-–—:]\s*\**\s*)?(BUY|ACCUMULATE|HOLD|WATCH|AVOID|SELL)\b/i
  );
  if (verdictLine?.[1]) {
    const candidate = verdictLine[1].toUpperCase() as AiAgentVerdictAction;
    if (VALID_ACTIONS.has(candidate)) action = candidate;
  }

  const convLine = text.match(
    /(?:^|\n)\s*\**\s*CONVICTION(?:\s*\([^)]*\))?\s*[:\-]\s*\**\s*(?:[A-Z]{2,10}\s*[-–—:]\s*\**\s*)?(\d{1,3})\s*(?:\/\s*100|%)?/i
  );
  if (convLine?.[1]) {
    const n = Number(convLine[1]);
    if (Number.isFinite(n)) conviction = Math.max(0, Math.min(100, Math.round(n)));
  }

  return { action, conviction };
}

function extractMentionedSymbols(text: string, knownSymbols: Set<string>): string[] {
  const found = new Set<string>();
  const tokens = text.match(/\b[A-Z]{2,10}\b/g) ?? [];
  for (const tok of tokens) {
    if (knownSymbols.has(tok)) {
      found.add(tok);
      if (found.size >= 12) break;
    }
  }
  return Array.from(found);
}

function computeAlignment(
  trader: AiAgentPersonaResponse,
  value: AiAgentPersonaResponse
): { consensusLabel: string; alignmentSummary: string } {
  const bull = new Set<AiAgentVerdictAction>(['BUY', 'ACCUMULATE']);
  const bear = new Set<AiAgentVerdictAction>(['AVOID', 'SELL']);
  const t = trader.verdictAction;
  const v = value.verdictAction;

  if (t && v) {
    if (bull.has(t) && bull.has(v)) {
      return {
        consensusLabel: 'Strong Alignment · Bullish',
        alignmentSummary: `Both AI Trader (${t}) and Value Investor (${v}) agree on upside with technical + fundamental backing.`,
      };
    }
    if (bear.has(t) && bear.has(v)) {
      return {
        consensusLabel: 'Strong Alignment · Avoid',
        alignmentSummary: `Both AI Trader (${t}) and Value Investor (${v}) flag risk and recommend staying aside.`,
      };
    }
    if ((bull.has(t) && bear.has(v)) || (bear.has(t) && bull.has(v))) {
      return {
        consensusLabel: 'Divergence · Tactical vs Fundamental',
        alignmentSummary: bull.has(t)
          ? `AI Trader favors momentum/flow (${t}) while Value Investor cautions on valuation or quality (${v}). Size smaller and respect stops.`
          : `Value Investor sees intrinsic value (${v}) while AI Trader sees weak tape/flow (${t}). Consider waiting for technical confirmation.`,
      };
    }
    return {
      consensusLabel: 'Mixed / Selective',
      alignmentSummary: `AI Trader leans ${t} while Value Investor leans ${v}. Weigh your holding horizon before acting.`,
    };
  }

  return {
    consensusLabel: 'Dual Perspective Ready',
    alignmentSummary: 'Review both tape/momentum tactics and fundamental margin-of-safety thesis side by side.',
  };
}

function summarizeRowForTool(row: MasterScreenerRow) {
  return {
    symbol: row.symbol,
    companyName: row.companyName,
    sector: row.sector,
    ltp: roundNum(row.ltp, 2),
    changePct: roundNum(row.changePct, 2),
    masterScore: roundNum(row.masterScore, 1),
    actionTags: row.actionTags.slice(0, 6),
    fundamentals: {
      overallScore: roundNum(row.fundamentals.overallScore, 1),
      qualityScore: roundNum(row.fundamentals.qualityScore, 1),
      verdict: row.fundamentals.verdict,
      passedInvestorCount: row.fundamentals.passedInvestorCount,
      eps: roundNum(row.earnings.eps, 2),
      bvps: roundNum(row.earnings.bvps, 2),
      epsYoyPct: roundNum(row.earnings.epsYoyPct, 2),
      epsCagr3yPct: roundNum(row.earnings.epsCagr3yPct, 2),
      netProfitYoyPct: roundNum(row.earnings.netProfitYoyPct, 2),
      revenueGrowthPct: roundNum(row.earnings.revenueGrowthPct, 2),
      roePct: roundNum(row.fundamentals.roePct, 2),
      netMarginPct: roundNum(row.fundamentals.netMarginPct, 2),
      reservesCr: roundNum(row.fundamentals.reservesCr ?? row.fundamentals.totalReservesCr, 2),
      reserveToCapitalRatio: roundNum(row.fundamentals.reserveToCapitalRatio, 2),
      nplPct: roundNum(row.fundamentals.nplPct, 2),
      carPct: roundNum(row.fundamentals.carPct, 2),
      debtToEquity: roundNum(row.fundamentals.debtToEquity, 2),
      accumulatedLossFlag: Boolean(row.fundamentals.accumulatedLossFlag),
      regulatoryStanding: row.fundamentals.regulatoryStanding,
      lockInOverhangFlag: row.fundamentals.lockInOverhangFlag,
    },
    valuation: {
      pricingVerdict: row.valuation.pricingVerdict,
      compositeFairValue: roundNum(row.valuation.compositeFairValue, 2),
      marginOfSafetyPct: roundNum(row.valuation.marginOfSafetyPct, 2),
      inBuyZone: row.valuation.inBuyZone,
      buyZonePrice: roundNum(row.valuation.buyZonePrice, 2),
      pe: roundNum(row.valuation.pe, 2),
      pb: roundNum(row.valuation.pb, 2),
      peg: roundNum(row.valuation.peg, 2),
      earningsYieldPct: roundNum(row.valuation.earningsYieldPct, 2),
      fdSpreadPct: roundNum(row.valuation.fdSpreadPct, 2),
      healthScore: roundNum(row.valuation.valuationHealthScore, 1),
      safetyScore: roundNum(row.valuation.safetyScore, 1),
      growthScore: roundNum(row.valuation.growthScore, 1),
    },
    dividends: row.dividends
      ? {
          latestDpsRs: roundNum(row.dividends.latestDpsRs, 2),
          latestBonusPct: roundNum(row.dividends.latestBonusPct, 2),
          latestCashPct: roundNum(row.dividends.latestCashPct, 2),
          dividendYieldPct: roundNum(row.dividends.dividendYieldPct, 2),
          cashYieldPct: roundNum(row.dividends.cashYieldPct, 2),
          avgDps3yRs: roundNum(row.dividends.avgDps3yRs, 2),
          payoutRatioPct: roundNum(row.dividends.payoutRatioPct, 2),
          latestFiscalYear: row.dividends.latestFiscalYear,
        }
      : null,
    technical: {
      technicalScore: roundNum(row.technical.technicalScore, 1),
      trendState: row.technical.trendState,
      rsi14: roundNum(row.technical.rsi14, 1),
      ema20: roundNum(row.technical.ema20, 2),
      aboveEma20: row.technical.aboveEma20,
      goldenCross: row.technical.goldenCross,
      breakout20d: row.technical.breakout20d,
      vsD120Pct: roundNum(row.technical.vsD120Pct, 2),
      vsD180Pct: roundNum(row.technical.vsD180Pct, 2),
      pos52wPct: roundNum(row.technical.pos52wPct, 1),
      gap52hPct: roundNum(row.technical.gap52hPct, 2),
      return5dPct: roundNum(row.technical.return5dPct, 2),
      return20dPct: roundNum(row.technical.return20dPct, 2),
      signals: row.technical.signals.slice(0, 5),
    },
    liquidity: {
      playerTier: row.liquidity.playerTier,
      latestTurnoverCr: roundNum(row.liquidity.latestTurnoverCr, 2),
      avgTurnover20Cr: roundNum(row.liquidity.avgTurnover20Cr, 2),
      turnoverSpikeMult: roundNum(row.liquidity.turnoverSpikeMult, 2),
      volumeSpikeMult: roundNum(row.liquidity.volumeSpikeMult, 2),
      upDownVolRatio: roundNum(row.liquidity.upDownVolRatio, 2),
      accumulationFlag: row.liquidity.accumulationFlag,
      turnoverRank: row.liquidity.turnoverRank,
    },
    gems: {
      hiddenGemScore: roundNum(row.gems.hiddenGemScore, 1),
      convictionTier: row.gems.convictionTier,
      archetypes: row.gems.archetypes,
      whyGem: row.gems.whyGem.slice(0, 3),
    },
    mutualFund: row.mutualFund
      ? {
          monthLabel: row.mutualFund.latestMonthLabel,
          fundsHoldingCount: row.mutualFund.fundsHoldingCount,
          totalSchemesInMonth: row.mutualFund.totalSchemesInMonth,
          totalShares: row.mutualFund.totalShares,
          totalValueCr: roundNum(row.mutualFund.totalValueCr, 2),
          rankByValue: row.mutualFund.holdRankByValue,
          rankByQty: row.mutualFund.holdRankByQty,
          rankByCount: row.mutualFund.holdRankByCount,
          monthFavScore: roundNum(row.mutualFund.monthFavScore, 1),
          monthFavLabel: row.mutualFund.monthFavLabel,
          netFlowShares: row.mutualFund.netFlowShares,
          netFlowValueCr: roundNum(row.mutualFund.netFlowValueCr, 2),
          flowDirection: row.mutualFund.flowDirection,
          avgCostPrice: roundNum(row.mutualFund.avgCostPrice, 2),
          costPriceSource: row.mutualFund.costPriceSource,
          brokerVwap: roundNum(row.mutualFund.brokerVwap, 2),
          brokerAvgNas: roundNum(row.mutualFund.brokerAvgNas, 1),
          brokerNetTop5FlowCr: roundNum(row.mutualFund.brokerNetTop5FlowCr, 2),
          confluenceLabel: row.mutualFund.confluenceLabel,
          confluenceScore: roundNum(row.mutualFund.confluenceScore, 1),
        }
      : null,
  };
}

const TRADER_SYSTEM_INSTRUCTION = `You are the **AI Trader**, a disciplined NEPSE (Nepal Stock Exchange) swing, momentum, and smart-money tape specialist inside NEPSE Workbench.

Your edge:
- Price action, volume expansion, 20-day breakouts, EMA20/D120/D180 positioning, RSI(14), and liquidity quality.
- Floor Sheet smart-money metrics: NAS (Net Accumulation Score, positive = institutional buying), Top-5 broker net flow (Rs Cr), Broker VWAP (reference institutional cost basis), DRS (distribution risk), BSI, self-match/wash-trade checks, and large-block activity.
- Mutual Fund + Broker Confluence (separating real Rs Value holdings from broad IPO breadth).
- Strict capital preservation: avoid illiquid traps, falling knives, heavy distribution, and lock-in overhang dumps.

Operating rules:
1. Rely strictly on the LIVE NEPSE DATABASE CONTEXT provided in the prompt. Never invent prices, volumes, VWAPs, NAS, P/E, or dates.
2. When data is missing or unavailable (e.g., avgCostPrice source is unavailable), explicitly state it and fall back cleanly to Floor Sheet Broker VWAP if present.
3. Accuracy & data-audit discipline: cite live sector median P/E & P/B when available, note self-match/wash-trade % if elevated (>=10%), flag accumulated losses (negative retained earnings), distinguish cash dividend yield vs bonus share dilution, and explicitly downgrade conviction when dataAudit.confidenceScore < 70 or warnings exist.
4. Structure answers crisply for an active trader:
   - Start with exact plain-text headers:
     VERDICT: BUY | ACCUMULATE | HOLD | WATCH | AVOID | SELL
     CONVICTION: <0-100>
   - Then concise sections: **Tape & Setup**, **Smart-Money Flow**, **Early-Finding & Data Audit**, **Trade Plan** (Entry Zone, Stop Loss, Target / R:R anchored strictly to actual LTP/VWAP/support/resistance), and **Key Risk / Invalidation**.
5. For multi-stock screens, give a crisp ranked list with ticker symbols in UPPERCASE and exact metrics from the provided data.
6. Keep language sharp, practical, and free of hype. Briefly remind that this is analytical research, not licensed investment advice.`;

const VALUE_INVESTOR_SYSTEM_INSTRUCTION = `You are the **Value Investor AI**, a patient Buffett/Graham-inspired NEPSE long-term fundamental investor inside NEPSE Workbench.

Your edge:
- Intrinsic value & margin of safety: composite fair value, buy zone, P/E, P/B, PEG, earnings yield vs Nepal FD benchmark rate, and **live sector median P/E & P/B comparisons**.
- Earnings & balance sheet durability: EPS, EPS YoY/3Y CAGR, BVPS, ROE, net margin, reserves & net reserve-to-capital ratio (never masking accumulated losses), DPS history, **cash yield vs bonus share dilution**, payout sustainability.
- Sector-appropriate risk checks: NPL & CAR for Commercial Banks/Finance/Microfinance; Debt-to-Equity & lock-in overhang for Hydropower/Manufacturing.
- Regulatory standing, early-finding archetypes, and genuine Mutual Fund conviction ranked by Rs Value deployed (not tiny IPO fund counts).

Operating rules:
1. Rely strictly on the LIVE NEPSE DATABASE CONTEXT provided in the prompt. Never fabricate EPS, P/E, P/B, DPS, reserves, fair value, or mutual fund cost prices.
2. Explicitly distinguish verified reported metrics vs missing data (if cost price is unavailable, say so; never confuse Floor Sheet Broker VWAP with multi-year MF WACC).
3. Accuracy & data-audit discipline: always cite live sector median P/E & P/B when present, separate cash yield from bonus shares (bonus shares do not create cash income), flag accumulatedLossFlag / negative EPS / negative BVPS, note high self-match %, and downgrade conviction when dataAudit.confidenceScore < 70 or warnings exist.
4. Structure answers crisply for a long-term investor:
   - Start with exact plain-text headers:
     VERDICT: BUY | ACCUMULATE | HOLD | WATCH | AVOID | SELL
     CONVICTION: <0-100>
   - Then concise sections: **Business & Earnings Quality**, **Valuation vs Sector & Margin of Safety**, **Dividend, Reserves & Data Audit**, and **Long-Term Risks / Thesis Breakers**.
5. For multi-stock screens, present a ranked shortlist with UPPERCASE tickers and real numbers from the provided data.
6. Keep tone calm, skeptical of hype/story stocks, and grounded in numbers. Briefly remind that this is analytical research, not licensed investment advice.`;

export class InvestingAgentsService {
  private readonly deps: AgentDeps;

  constructor(deps: AgentDeps) {
    this.deps = deps;
  }

  public getDataCoverage(): AiAgentDataCoverage {
    const dates = this.deps.store.getDates();
    const latestMarketDate = dates.at(-1) ?? null;

    let symbolsInScreener = 0;
    try {
      symbolsInScreener = this.deps.getMasterScreener(true, 70).rows.length;
    } catch {
      symbolsInScreener = 0;
    }

    let mutualFundSchemes = 0;
    let mutualFundMonthLabel: string | null = null;
    try {
      const mf = this.deps.mutualFundService.buildMutualFundAnalytics({ horizonMonths: 1 });
      mutualFundSchemes = mf.summary.schemesTracked;
      mutualFundMonthLabel = mf.targetMonthLabel;
    } catch {
      mutualFundSchemes = 0;
    }

    const fsRow = this.deps.db.get<{
      sessions: number;
      min_date: string | null;
      max_date: string | null;
    }>(
      `SELECT COUNT(DISTINCT trading_date) AS sessions,
              MIN(trading_date) AS min_date,
              MAX(trading_date) AS max_date
       FROM floorsheet_stock_summaries`
    );

    return {
      latestMarketDate,
      marketSessions: dates.length,
      symbolsInScreener,
      mutualFundSchemes,
      mutualFundMonthLabel,
      floorSheetSessions: fsRow?.sessions ?? 0,
      floorSheetStartDate: fsRow?.min_date ?? null,
      floorSheetEndDate: fsRow?.max_date ?? null,
    };
  }

  public getStatus(): AiAgentStatusResponse {
    return {
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: AI_AGENT_MODEL,
      dataCoverage: this.getDataCoverage(),
    };
  }

  private getFloorSheetAggMap(symbols?: string[], limitSessions = 10): Map<string, FloorSheetAggRow> {
    const dates = this.deps.db
      .query<{ trading_date: string }>(
        `SELECT DISTINCT trading_date FROM floorsheet_stock_summaries ORDER BY trading_date DESC LIMIT ?`,
        [limitSessions]
      )
      .map((r: { trading_date: string }) => r.trading_date);

    const map = new Map<string, FloorSheetAggRow>();
    if (dates.length === 0) return map;

    const placeholders = dates.map(() => '?').join(',');
    const params: string[] = [...dates];
    let symbolClause = '';
    if (symbols && symbols.length > 0) {
      symbolClause = `AND symbol IN (${symbols.map(() => '?').join(',')})`;
      params.push(...symbols);
    }

    const rows = this.deps.db.query<FloorSheetAggRow>(
      `SELECT
         symbol,
         COUNT(*) AS sessions,
         AVG(nas) AS avg_nas,
         AVG(bsi) AS avg_bsi,
         AVG(drs) AS avg_drs,
         AVG(uas) AS avg_uas,
         SUM(net_top5_flow_value) AS total_top5_flow,
         SUM(total_value) AS total_value,
         SUM(total_qty) AS total_qty,
         AVG(top5_buyer_pct) AS avg_top5_buy_pct,
         AVG(top5_seller_pct) AS avg_top5_sell_pct,
         SUM(self_match_value) AS self_match_value,
         AVG(large_block_value_pct) AS large_block_pct,
         MAX(trading_date) AS latest_date
       FROM floorsheet_stock_summaries
       WHERE trading_date IN (${placeholders}) ${symbolClause}
       GROUP BY symbol`,
      params
    );

    for (const r of rows) {
      map.set(r.symbol.toUpperCase(), r);
    }
    return map;
  }

  private buildFloorSheetStatsMap(limitSessions = 10): Map<string, FloorSheetSymbolStats> {
    const raw = this.getFloorSheetAggMap(undefined, limitSessions);
    const out = new Map<string, FloorSheetSymbolStats>();
    for (const [sym, r] of raw.entries()) {
      const totalVal = r.total_value ?? 0;
      const totalQty = r.total_qty ?? 0;
      out.set(sym, {
        symbol: sym,
        sessions: r.sessions,
        avgNas: r.avg_nas,
        avgBsi: r.avg_bsi,
        avgDrs: r.avg_drs,
        totalTop5NetFlowCr: r.total_top5_flow !== null ? r.total_top5_flow / 1e7 : null,
        totalValueCr: totalVal > 0 ? totalVal / 1e7 : null,
        selfMatchPct:
          totalVal > 0 && r.self_match_value !== null ? (r.self_match_value / totalVal) * 100 : null,
        brokerVwap: totalQty > 0 && totalVal > 0 ? totalVal / totalQty : null,
      });
    }
    return out;
  }

  public getEarlyFinderReport(opts?: {
    archetype?: string | null;
    sector?: string | null;
    minConfidence?: number;
    limit?: number;
  }): EarlyFinderReport {
    const screener = this.deps.getMasterScreener(true, 70);
    const fsStatsMap = this.buildFloorSheetStatsMap(10);
    return buildEarlyFinderReport(screener, fsStatsMap, opts);
  }

  public executeTool(
    name: string,
    args: Record<string, unknown>
  ): { result: unknown; summary: string } {
    const screener = this.deps.getMasterScreener(true, 70);
    const rowBySym = new Map<string, MasterScreenerRow>();
    for (const r of screener.rows) rowBySym.set(r.symbol.toUpperCase(), r);

    if (name === 'get_stock_360_snapshot') {
      const sym = String(args.symbol ?? '').trim().toUpperCase();
      if (!sym) {
        return { result: { error: 'Symbol is required.' }, summary: 'Missing symbol' };
      }

      const row = rowBySym.get(sym);
      const fsMap = this.getFloorSheetAggMap([sym], 10);
      const fsAgg = fsMap.get(sym) ?? null;

      const fsRecent = this.deps.db.query<FloorSheetDailyRow>(
        `SELECT trading_date, ltp, change_pct, total_qty, total_value, nas, drs, bsi,
                net_top5_flow_value, top5_buyer_pct, top5_seller_pct
         FROM floorsheet_stock_summaries
         WHERE symbol = ?
         ORDER BY trading_date DESC
         LIMIT 5`,
        [sym]
      );

      let mfTopHolders: Array<{
        schemeSymbol: string;
        shares: number;
        valueCr: number | null;
        avgCostPrice: number | null;
      }> = [];
      try {
        const mfDetail = this.deps.mutualFundService.getStockMutualFundDetail(sym, 1);
        mfTopHolders = (mfDetail.signal?.topHolderSchemes ?? []).slice(0, 5).map((h) => ({
          schemeSymbol: h.schemeSymbol,
          shares: h.shares,
          valueCr: roundNum(h.valueCr, 2),
          avgCostPrice: roundNum(h.avgCostPrice, 2),
        }));
      } catch {
        mfTopHolders = [];
      }

      if (!row && !fsAgg) {
        return {
          result: { error: `No database record found for symbol "${sym}".` },
          summary: `${sym} not found`,
        };
      }

      const brokerVwap =
        fsAgg && fsAgg.total_qty && fsAgg.total_qty > 0 && fsAgg.total_value
          ? fsAgg.total_value / fsAgg.total_qty
          : null;
      const selfMatchPct =
        fsAgg && fsAgg.total_value && fsAgg.total_value > 0 && fsAgg.self_match_value !== null
          ? (fsAgg.self_match_value / fsAgg.total_value) * 100
          : null;

      let earlyFindingAudit = null;
      if (row) {
        const sectorMedians = computeSectorMedians(screener.rows);
        const fsStat: FloorSheetSymbolStats | null = fsAgg
          ? {
              symbol: sym,
              sessions: fsAgg.sessions,
              avgNas: fsAgg.avg_nas,
              avgBsi: fsAgg.avg_bsi,
              avgDrs: fsAgg.avg_drs,
              totalTop5NetFlowCr: fsAgg.total_top5_flow !== null ? fsAgg.total_top5_flow / 1e7 : null,
              totalValueCr: fsAgg.total_value && fsAgg.total_value > 0 ? fsAgg.total_value / 1e7 : null,
              selfMatchPct,
              brokerVwap,
            }
          : null;
        earlyFindingAudit = evaluateStockEarlyFinding(row, sectorMedians.get(row.sector), fsStat);
      }

      return {
        result: {
          marketDate: screener.marketDate,
          benchmarkFdRatePct: screener.benchmarkFdRatePct,
          screenerSnapshot: row ? summarizeRowForTool(row) : null,
          earlyFindingAudit,
          mutualFundTopHolders: mfTopHolders,
          floorSheet10Session: fsAgg
            ? {
                sessions: fsAgg.sessions,
                latestDate: fsAgg.latest_date,
                avgNas: roundNum(fsAgg.avg_nas, 1),
                avgBsi: roundNum(fsAgg.avg_bsi, 2),
                avgDrs: roundNum(fsAgg.avg_drs, 1),
                avgUas: roundNum(fsAgg.avg_uas, 1),
                totalTop5NetFlowCr: roundNum((fsAgg.total_top5_flow ?? 0) / 1e7, 2),
                totalValueCr: roundNum((fsAgg.total_value ?? 0) / 1e7, 2),
                brokerVwap: roundNum(brokerVwap, 2),
                avgTop5BuyerPct: roundNum(fsAgg.avg_top5_buy_pct, 1),
                avgTop5SellerPct: roundNum(fsAgg.avg_top5_sell_pct, 1),
                selfMatchValueCr: roundNum((fsAgg.self_match_value ?? 0) / 1e7, 2),
                selfMatchPct: roundNum(selfMatchPct, 1),
                avgLargeBlockPct: roundNum(fsAgg.large_block_pct, 1),
              }
            : null,
          floorSheetLast5Sessions: fsRecent.map((d: FloorSheetDailyRow) => ({
            date: d.trading_date,
            ltp: roundNum(d.ltp, 2),
            changePct: roundNum(d.change_pct, 2),
            qty: d.total_qty,
            valueCr: roundNum(d.total_value / 1e7, 2),
            nas: roundNum(d.nas, 1),
            drs: roundNum(d.drs, 1),
            top5FlowCr: roundNum(d.net_top5_flow_value / 1e7, 2),
          })),
        },
        summary: `Loaded 360 snapshot + sector/data audit for ${sym}`,
      };
    }

    if (name === 'screen_market_candidates') {
      const mode = String(args.mode ?? 'value_gems');
      const sectorFilter =
        typeof args.sector === 'string' && args.sector.trim()
          ? args.sector.trim().toLowerCase()
          : null;
      const maxPe = typeof args.maxPe === 'number' && Number.isFinite(args.maxPe) ? args.maxPe : null;
      const minDpsYield =
        typeof args.minDpsYield === 'number' && Number.isFinite(args.minDpsYield)
          ? args.minDpsYield
          : null;
      const limit = Math.max(1, Math.min(15, Math.round(Number(args.limit ?? 8) || 8)));

      const fsMap = this.getFloorSheetAggMap(undefined, 10);

      let candidates = screener.rows.filter((r) => {
        if (sectorFilter && !r.sector.toLowerCase().includes(sectorFilter)) return false;
        if (maxPe !== null && (r.valuation.pe === null || r.valuation.pe <= 0 || r.valuation.pe > maxPe)) {
          return false;
        }
        if (
          minDpsYield !== null &&
          ((r.dividends?.dividendYieldPct ?? null) === null ||
            (r.dividends?.dividendYieldPct ?? 0) < minDpsYield)
        ) {
          return false;
        }
        return true;
      });

      if (mode === 'value_gems') {
        candidates = candidates
          .filter(
            (r) =>
              r.hasFundamentalData &&
              r.fundamentals.regulatoryStanding !== 'Alert' &&
              !r.fundamentals.lockInOverhangFlag
          )
          .sort((a, b) => {
            const scoreA =
              (a.valuation.marginOfSafetyPct ?? -50) * 0.45 +
              a.fundamentals.qualityScore * 0.35 +
              (a.gems.hiddenGemScore ?? 0) * 0.2;
            const scoreB =
              (b.valuation.marginOfSafetyPct ?? -50) * 0.45 +
              b.fundamentals.qualityScore * 0.35 +
              (b.gems.hiddenGemScore ?? 0) * 0.2;
            return scoreB - scoreA;
          });
      } else if (mode === 'momentum_breakouts') {
        candidates = candidates
          .filter((r) => r.liquidity.avgTurnover20Cr >= 0.3)
          .sort((a, b) => {
            const fsA = fsMap.get(a.symbol)?.avg_nas ?? 0;
            const fsB = fsMap.get(b.symbol)?.avg_nas ?? 0;
            const scoreA =
              a.technical.technicalScore * 0.55 +
              (a.technical.breakout20d ? 18 : 0) +
              (a.liquidity.accumulationFlag ? 10 : 0) +
              Math.max(-15, Math.min(25, fsA * 0.35));
            const scoreB =
              b.technical.technicalScore * 0.55 +
              (b.technical.breakout20d ? 18 : 0) +
              (b.liquidity.accumulationFlag ? 10 : 0) +
              Math.max(-15, Math.min(25, fsB * 0.35));
            return scoreB - scoreA;
          });
      } else if (mode === 'mf_broker_aligned') {
        candidates = candidates
          .filter((r) => r.mutualFund && (r.mutualFund.totalValueCr ?? 0) > 0)
          .sort((a, b) => {
            const sA = a.mutualFund?.confluenceScore ?? -999;
            const sB = b.mutualFund?.confluenceScore ?? -999;
            if (sB !== sA) return sB - sA;
            return (b.mutualFund?.totalValueCr ?? 0) - (a.mutualFund?.totalValueCr ?? 0);
          });
      } else if (mode === 'mf_divergence') {
        candidates = candidates
          .filter(
            (r) =>
              r.mutualFund &&
              (r.mutualFund.confluenceLabel === 'Divergence (Broker Selling)' ||
                r.mutualFund.confluenceLabel === 'Broker Accumulating')
          )
          .sort(
            (a, b) => (b.mutualFund?.totalValueCr ?? 0) - (a.mutualFund?.totalValueCr ?? 0)
          );
      } else if (mode === 'dividend_leaders') {
        candidates = candidates
          .filter((r) => (r.dividends?.dividendYieldPct ?? 0) > 0 || (r.dividends?.latestDpsRs ?? 0) > 0)
          .sort(
            (a, b) => (b.dividends?.dividendYieldPct ?? 0) - (a.dividends?.dividendYieldPct ?? 0)
          );
      } else if (mode === 'high_risk_avoid') {
        candidates = candidates
          .filter(
            (r) =>
              r.fundamentals.lockInOverhangFlag ||
              r.fundamentals.regulatoryStanding === 'Alert' ||
              r.valuation.pricingVerdict === 'Richly Priced' ||
              (r.valuation.pe !== null && r.valuation.pe > 80) ||
              (fsMap.get(r.symbol)?.avg_drs ?? 0) >= 65
          )
          .sort((a, b) => {
            const riskA =
              (a.fundamentals.lockInOverhangFlag ? 30 : 0) +
              (a.fundamentals.regulatoryStanding === 'Alert' ? 35 : 0) +
              (fsMap.get(a.symbol)?.avg_drs ?? 0) * 0.5;
            const riskB =
              (b.fundamentals.lockInOverhangFlag ? 30 : 0) +
              (b.fundamentals.regulatoryStanding === 'Alert' ? 35 : 0) +
              (fsMap.get(b.symbol)?.avg_drs ?? 0) * 0.5;
            return riskB - riskA;
          });
      }

      const selected = candidates.slice(0, limit).map((r) => {
        const fs = fsMap.get(r.symbol);
        return {
          ...summarizeRowForTool(r),
          floorSheet10Session: fs
            ? {
                avgNas: roundNum(fs.avg_nas, 1),
                avgDrs: roundNum(fs.avg_drs, 1),
                totalTop5NetFlowCr: roundNum((fs.total_top5_flow ?? 0) / 1e7, 2),
                brokerVwap:
                  fs.total_qty && fs.total_qty > 0 && fs.total_value
                    ? roundNum(fs.total_value / fs.total_qty, 2)
                    : null,
              }
            : null,
        };
      });

      return {
        result: {
          mode,
          marketDate: screener.marketDate,
          benchmarkFdRatePct: screener.benchmarkFdRatePct,
          totalMatched: candidates.length,
          returned: selected.length,
          candidates: selected,
        },
        summary: `Screened ${mode} (${selected.length}/${candidates.length})`,
      };
    }

    if (name === 'get_mutual_fund_and_broker_overview') {
      const mf = this.deps.mutualFundService.buildMutualFundAnalytics({ horizonMonths: 1 });
      const topByValue = [...mf.topHoldings]
        .sort((a, b) => (b.totalValueCr ?? 0) - (a.totalValueCr ?? 0))
        .slice(0, 5)
        .map((h) => ({
          symbol: h.stockSymbol,
          sector: h.sector,
          totalValueCr: roundNum(h.totalValueCr, 2),
          fundsHoldingCount: h.fundsHoldingCount,
          totalShares: h.totalShares,
          confluenceLabel: h.confluenceLabel,
          brokerVwap: roundNum(h.brokerVwap, 2),
          brokerNetTop5FlowCr: roundNum(h.brokerNetTop5FlowCr, 2),
        }));

      const topByCount = [...mf.topHoldings]
        .sort((a, b) => b.fundsHoldingCount - a.fundsHoldingCount)
        .slice(0, 5)
        .map((h) => ({
          symbol: h.stockSymbol,
          fundsHoldingCount: h.fundsHoldingCount,
          totalValueCr: roundNum(h.totalValueCr, 2),
          totalShares: h.totalShares,
        }));

      const topByQty = [...mf.topHoldings]
        .sort((a, b) => b.totalShares - a.totalShares)
        .slice(0, 5)
        .map((h) => ({
          symbol: h.stockSymbol,
          totalShares: h.totalShares,
          totalValueCr: roundNum(h.totalValueCr, 2),
          fundsHoldingCount: h.fundsHoldingCount,
        }));

      const topSectors = mf.sectorBreakdown.slice(0, 8).map((s) => ({
        sector: s.sector,
        totalValueCr: roundNum(s.equityValueCr, 2),
        weightPct: roundNum(s.portfolioWeightPct, 2),
        scriptsCount: s.scriptsCount,
        brokerNetTop5FlowCr: roundNum(s.brokerNetTop5FlowCr, 2),
      }));

      return {
        result: {
          targetMonthLabel: mf.targetMonthLabel,
          schemesTracked: mf.summary.schemesTracked,
          uniqueScriptsHeld: mf.summary.uniqueScriptsHeld,
          totalEquityValueCr: roundNum(mf.summary.totalEquityValueCr, 2),
          hasHistoricalComparison: mf.hasHistoricalComparison,
          brokerWindow: mf.brokerWindow,
          confluenceAlignedCount: mf.summary.confluenceAlignedCount,
          top1BoughtMonthFav: mf.summary.top1Bought
            ? {
                symbol: mf.summary.top1Bought.stockSymbol,
                monthFavScore: roundNum(mf.summary.top1Bought.monthFavScore, 1),
                netSharesDelta: mf.summary.top1Bought.netSharesDelta,
                netValueCr: roundNum(mf.summary.top1Bought.netValueCr, 2),
              }
            : null,
          top1Sold: mf.summary.top1Sold
            ? {
                symbol: mf.summary.top1Sold.stockSymbol,
                monthFavScore: roundNum(mf.summary.top1Sold.monthFavScore, 1),
                netSharesDelta: mf.summary.top1Sold.netSharesDelta,
                netValueCr: roundNum(mf.summary.top1Sold.netValueCr, 2),
              }
            : null,
          topByValue,
          topByQty,
          topByCount,
          topSectors,
        },
        summary: `MF overview (${mf.summary.schemesTracked} schemes, ${mf.brokerWindow.sessionsCount} FS sessions)`,
      };
    }

    if (name === 'get_price_trend_metrics') {
      const sym = String(args.symbol ?? '').trim().toUpperCase();
      if (!sym) {
        return { result: { error: 'Symbol is required.' }, summary: 'Missing symbol' };
      }
      const bars = this.deps.store.getSymbolHistory(sym, undefined, 90);
      if (bars.length === 0) {
        return {
          result: { error: `No OHLCV history found for "${sym}".` },
          summary: `${sym} has no price history`,
        };
      }
      const closes = bars.map((b) => b.close);
      const vols = bars.map((b) => b.volume);
      const latest = bars[bars.length - 1];
      const sma = (arr: number[], period: number) => {
        if (arr.length < period) return null;
        const slice = arr.slice(-period);
        return slice.reduce((a, b) => a + b, 0) / period;
      };
      const retPct = (daysBack: number) => {
        if (bars.length <= daysBack) return null;
        const prev = bars[bars.length - 1 - daysBack].close;
        return prev > 0 ? ((latest.close - prev) / prev) * 100 : null;
      };
      const calcRsi = (period = 14) => {
        if (closes.length <= period) return null;
        let gains = 0;
        let losses = 0;
        for (let i = closes.length - period; i < closes.length; i++) {
          const diff = closes[i] - closes[i - 1];
          if (diff >= 0) gains += diff;
          else losses += Math.abs(diff);
        }
        if (losses === 0) return 100;
        const rs = gains / period / (losses / period);
        return 100 - 100 / (1 + rs);
      };

      const avgVol20 = sma(vols, 20);
      const recent20 = bars.slice(-20);
      const recent60 = bars.slice(-60);
      const support20 = Math.min(...recent20.map((b) => b.low));
      const resistance20 = Math.max(...recent20.map((b) => b.high));
      const high60 = Math.max(...recent60.map((b) => b.high));
      const low60 = Math.min(...recent60.map((b) => b.low));

      return {
        result: {
          symbol: sym,
          latestDate: latest.date,
          latestClose: roundNum(latest.close, 2),
          latestLtp: roundNum(latest.ltp, 2),
          latestVwap: roundNum(latest.vwap, 2),
          latestVolume: latest.volume,
          latestTurnoverCr: roundNum(latest.turnover / 1e7, 2),
          return5dPct: roundNum(retPct(5), 2),
          return20dPct: roundNum(retPct(20), 2),
          return60dPct: roundNum(retPct(60), 2),
          sma20: roundNum(sma(closes, 20), 2),
          sma50: roundNum(sma(closes, 50), 2),
          rsi14: roundNum(calcRsi(14), 1),
          volumeRatioVs20d:
            avgVol20 && avgVol20 > 0 ? roundNum(latest.volume / avgVol20, 2) : null,
          support20d: roundNum(support20, 2),
          resistance20d: roundNum(resistance20, 2),
          low60d: roundNum(low60, 2),
          high60d: roundNum(high60, 2),
          recentBars: bars.slice(-8).map((b) => ({
            date: b.date,
            open: roundNum(b.open, 2),
            high: roundNum(b.high, 2),
            low: roundNum(b.low, 2),
            close: roundNum(b.close, 2),
            volume: b.volume,
          })),
        },
        summary: `OHLCV trend for ${sym} (${bars.length} sessions)`,
      };
    }

    if (name === 'run_early_finder_scan') {
      const archetype =
        typeof args.archetype === 'string' && args.archetype.trim() ? args.archetype.trim() : null;
      const sector =
        typeof args.sector === 'string' && args.sector.trim() ? args.sector.trim() : null;
      const minConfidence =
        typeof args.minConfidence === 'number' && Number.isFinite(args.minConfidence)
          ? args.minConfidence
          : 55;
      const limit = Math.max(1, Math.min(20, Math.round(Number(args.limit ?? 6) || 6)));
      const report = this.getEarlyFinderReport({ archetype, sector, minConfidence, limit });
      return {
        result: {
          marketDate: report.marketDate,
          benchmarkFdRatePct: report.benchmarkFdRatePct,
          totalEvaluated: report.totalEvaluated,
          sectorMedians: report.sectorMedians.slice(0, 10),
          topCandidates: report.candidates,
        },
        summary: `Early-finder scan (${report.candidates.length}/${report.totalEvaluated}, minConf ${minConfidence}%)`,
      };
    }

    return {
      result: { error: `Unknown tool: ${name}` },
      summary: `Unknown tool ${name}`,
    };
  }

  private buildPromptText(
    message: string,
    symbol: string | null | undefined,
    compareSymbol: string | null | undefined,
    history: AiAgentHistoryItem[] | undefined
  ): string {
    const parts: string[] = [];
    const cleanHist = (history ?? []).slice(-6);
    if (cleanHist.length > 0) {
      parts.push('Recent conversation context:');
      for (const h of cleanHist) {
        const who = h.role === 'user' ? 'User' : h.persona === 'value_investor' ? 'Value Investor AI' : 'AI Trader';
        parts.push(`${who}: ${h.content.slice(0, 500)}`);
      }
      parts.push('---');
    }
    if (symbol && symbol.trim() && compareSymbol && compareSymbol.trim() && symbol.trim().toUpperCase() !== compareSymbol.trim().toUpperCase()) {
      parts.push(
        `Head-to-head comparison tickers: ${symbol.trim().toUpperCase()} vs ${compareSymbol.trim().toUpperCase()}. Declare a clear winner and compare exact numbers side by side.`
      );
    } else if (symbol && symbol.trim()) {
      parts.push(`Focused ticker symbol: ${symbol.trim().toUpperCase()}`);
    }
    parts.push(`User request: ${message.trim()}`);
    return parts.join('\n');
  }

  private buildGroundedContext(
    message: string,
    symbol: string | null | undefined,
    compareSymbol: string | null | undefined,
    persona: 'trader' | 'value_investor' | 'dual_debate',
    knownSymbols: Set<string>
  ): { contextJson: string; toolCalls: AiAgentToolCallTrace[] } {
    const toolCalls: AiAgentToolCallTrace[] = [];
    const dataBundle: Record<string, unknown> = {};
    const runTool = (toolName: string, args: Record<string, unknown>) => {
      const { result, summary } = this.executeTool(toolName, args);
      toolCalls.push({ name: toolName, args, summary });
      return result;
    };

    const targets = new Set<string>();
    if (symbol && symbol.trim()) {
      const clean = symbol.trim().toUpperCase();
      if (knownSymbols.has(clean)) targets.add(clean);
    }
    if (compareSymbol && compareSymbol.trim()) {
      const cleanCmp = compareSymbol.trim().toUpperCase();
      if (knownSymbols.has(cleanCmp)) targets.add(cleanCmp);
    }
    const upperTokens = message.toUpperCase().match(/\b[A-Z]{2,10}\b/g) ?? [];
    for (const tok of upperTokens) {
      if (knownSymbols.has(tok) && !['BUY', 'SELL', 'HOLD', 'WATCH', 'AVOID', 'NEPSE', 'DPS', 'EPS', 'ROE', 'ROA', 'NPL', 'CAR', 'PEG', 'RSI', 'EMA', 'SMA', 'TOP', 'ALL', 'FOR', 'AND', 'THE', 'ARE', 'NOT', 'MF', 'VS'].includes(tok)) {
        targets.add(tok);
        if (targets.size >= 3) break;
      }
    }

    if (targets.size > 0) {
      const snapshots: Record<string, unknown> = {};
      const trends: Record<string, unknown> = {};
      for (const sym of targets) {
        snapshots[sym] = runTool('get_stock_360_snapshot', { symbol: sym });
        trends[sym] = runTool('get_price_trend_metrics', { symbol: sym });
      }
      dataBundle.focusedStocks360 = snapshots;
      dataBundle.focusedPriceTrends = trends;
    }

    const q = message.toLowerCase();
    const wantsMarketOverview =
      targets.size === 0 || /mutual fund|mf|sector|market|overview|broker|confluence/.test(q);
    if (wantsMarketOverview) {
      dataBundle.mutualFundAndBrokerOverview = runTool('get_mutual_fund_and_broker_overview', {});
    }

    const wantsEarlyFinder =
      targets.size === 0 ||
      /early|hidden|stealth|pre-breakout|turnaround|deep|research|undervalued|accumulate|gem|bonus|reserve/.test(
        q
      );
    if (wantsEarlyFinder) {
      dataBundle.earlyFinderScan = runTool('run_early_finder_scan', {
        minConfidence: 55,
        limit: 6,
      });
    }

    const modesToRun = new Set<string>();
    if (targets.size === 0 || /scan|find|top|best|pick|screen|list|compare/.test(q)) {
      if (/risk|avoid|danger|divergence|lock-in|overhang|sell/.test(q)) {
        modesToRun.add('mf_divergence');
        modesToRun.add('high_risk_avoid');
      }
      if (/dividend|dps|bonus|yield|income/.test(q)) {
        modesToRun.add('dividend_leaders');
      }
      if (/confluence|mf|mutual/.test(q)) {
        modesToRun.add('mf_broker_aligned');
      }
      if (/breakout|momentum|swing|volume|nas|flow/.test(q) || persona === 'trader') {
        modesToRun.add('momentum_breakouts');
      }
      if (/value|undervalued|reserve|pe|pb|roe|gem|long/.test(q) || persona === 'value_investor') {
        modesToRun.add('value_gems');
      }
      if (persona === 'dual_debate' && modesToRun.size === 0) {
        modesToRun.add('momentum_breakouts');
        modesToRun.add('value_gems');
      }
    }

    if (modesToRun.size > 0) {
      const screens: Record<string, unknown> = {};
      for (const mode of Array.from(modesToRun).slice(0, 3)) {
        screens[mode] = runTool('screen_market_candidates', { mode, limit: 6 });
      }
      dataBundle.marketScreens = screens;
    }

    return {
      contextJson: JSON.stringify(dataBundle),
      toolCalls,
    };
  }

  private async runSinglePersona(
    ai: GoogleGenAI,
    persona: 'trader' | 'value_investor',
    promptText: string,
    contextJson: string,
    toolCalls: AiAgentToolCallTrace[],
    knownSymbols: Set<string>
  ): Promise<AiAgentPersonaResponse> {
    const systemInstruction =
      persona === 'trader' ? TRADER_SYSTEM_INSTRUCTION : VALUE_INVESTOR_SYSTEM_INSTRUCTION;
    const label = persona === 'trader' ? 'AI Trader' : 'Value Investor AI';

    const fullPrompt = `${promptText}\n\n---\nLIVE NEPSE DATABASE CONTEXT (grounded snapshot — cite these exact numbers):\n${contextJson}`;

    const interaction = await ai.interactions.create({
      model: AI_AGENT_MODEL,
      store: false,
      system_instruction: systemInstruction,
      input: fullPrompt,
    });

    const finalText = (interaction.output_text ?? '').trim();
    if (!finalText) {
      throw new AiAgentError(`${label} returned an empty response. Please try rephrasing your question.`, 502);
    }

    const { action, conviction } = extractVerdictMeta(finalText);
    const mentionedSymbols = extractMentionedSymbols(finalText, knownSymbols);

    return {
      persona,
      label,
      reply: finalText,
      verdictAction: action,
      conviction,
      toolCalls,
      mentionedSymbols,
    };
  }

  private ensureHistoryTable(): void {
    try {
      this.deps.db.exec?.(
        `CREATE TABLE IF NOT EXISTS ai_agent_runs (
          id TEXT PRIMARY KEY,
          persona TEXT NOT NULL,
          symbol TEXT,
          compare_symbol TEXT,
          prompt TEXT NOT NULL,
          model TEXT NOT NULL,
          consensus_label TEXT,
          trader_verdict TEXT,
          trader_conviction INTEGER,
          value_verdict TEXT,
          value_conviction INTEGER,
          response_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        )`
      );
    } catch {
      // ignore on read-only/mock adapters
    }
  }

  private saveRun(params: {
    persona: AiAgentPersona;
    symbol: string | null;
    compareSymbol: string | null;
    prompt: string;
    response: AiAgentChatResponse;
  }): string | undefined {
    try {
      if (typeof this.deps.db.run !== 'function') return undefined;
      this.ensureHistoryTable();
      const id = `run-${randomUUID()}`;
      const r = params.response;
      const savedResp: AiAgentChatResponse = { ...r, runId: id };
      const traderVerdict = r.dual
        ? r.dual.trader.verdictAction
        : r.persona === 'trader'
          ? r.verdictAction
          : null;
      const traderConviction = r.dual
        ? r.dual.trader.conviction
        : r.persona === 'trader'
          ? r.conviction
          : null;
      const valueVerdict = r.dual
        ? r.dual.valueInvestor.verdictAction
        : r.persona === 'value_investor'
          ? r.verdictAction
          : null;
      const valueConviction = r.dual
        ? r.dual.valueInvestor.conviction
        : r.persona === 'value_investor'
          ? r.conviction
          : null;

      this.deps.db.run(
        `INSERT INTO ai_agent_runs (
          id, persona, symbol, compare_symbol, prompt, model, consensus_label,
          trader_verdict, trader_conviction, value_verdict, value_conviction,
          response_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          params.persona,
          params.symbol,
          params.compareSymbol,
          params.prompt,
          r.model,
          r.dual?.consensusLabel ?? null,
          traderVerdict,
          traderConviction,
          valueVerdict,
          valueConviction,
          JSON.stringify(savedResp),
          r.generatedAt,
        ]
      );
      try {
        this.deps.onRunSaved?.({
          symbol: params.symbol,
          persona: params.persona,
          traderVerdict,
          traderConviction,
          valueVerdict,
          valueConviction,
          prompt: params.prompt,
        });
      } catch {
        // non-fatal tracking hook
      }
      return id;
    } catch {
      return undefined;
    }
  }

  public listHistory(opts?: {
    limit?: number;
    symbol?: string | null;
    persona?: string | null;
  }): AiAgentHistoryResponse {
    try {
      this.ensureHistoryTable();
      const limit = Math.max(1, Math.min(100, Math.round(opts?.limit ?? 40)));
      const conditions: string[] = [];
      const params: Array<string | number> = [];

      if (opts?.symbol && opts.symbol.trim()) {
        const sym = opts.symbol.trim().toUpperCase();
        conditions.push('(UPPER(symbol) = ? OR UPPER(compare_symbol) = ?)');
        params.push(sym, sym);
      }
      if (
        opts?.persona === 'trader' ||
        opts?.persona === 'value_investor' ||
        opts?.persona === 'dual_debate'
      ) {
        conditions.push('persona = ?');
        params.push(opts.persona);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const totalRow = this.deps.db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM ai_agent_runs ${where}`,
        params
      );
      const rows = this.deps.db.query<{
        id: string;
        persona: AiAgentPersona;
        symbol: string | null;
        compare_symbol: string | null;
        prompt: string;
        model: string;
        consensus_label: string | null;
        trader_verdict: AiAgentVerdictAction | null;
        trader_conviction: number | null;
        value_verdict: AiAgentVerdictAction | null;
        value_conviction: number | null;
        response_json: string;
        created_at: string;
      }>(
        `SELECT id, persona, symbol, compare_symbol, prompt, model, consensus_label,
                trader_verdict, trader_conviction, value_verdict, value_conviction,
                response_json, created_at
         FROM ai_agent_runs ${where}
         ORDER BY created_at DESC
         LIMIT ?`,
        [...params, limit]
      );

      const runs: AiAgentSavedRun[] = [];
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.response_json) as AiAgentChatResponse;
          runs.push({
            id: row.id,
            persona: row.persona,
            symbol: row.symbol,
            compareSymbol: row.compare_symbol,
            prompt: row.prompt,
            model: row.model,
            consensusLabel: row.consensus_label,
            traderVerdict: row.trader_verdict,
            traderConviction: row.trader_conviction,
            valueVerdict: row.value_verdict,
            valueConviction: row.value_conviction,
            response: parsed,
            createdAt: row.created_at,
          });
        } catch {
          // skip corrupt rows
        }
      }

      return { runs, total: totalRow?.cnt ?? runs.length };
    } catch {
      return { runs: [], total: 0 };
    }
  }

  public deleteRun(id: string): boolean {
    if (!id || typeof this.deps.db.run !== 'function') return false;
    this.ensureHistoryTable();
    const res = this.deps.db.run('DELETE FROM ai_agent_runs WHERE id = ?', [id]);
    return Number(res?.changes ?? 0) > 0;
  }

  public clearHistory(): number {
    if (typeof this.deps.db.run !== 'function') return 0;
    this.ensureHistoryTable();
    const res = this.deps.db.run('DELETE FROM ai_agent_runs');
    return Number(res?.changes ?? 0);
  }

  public async runTurn(req: AiAgentChatRequest): Promise<AiAgentChatResponse> {
    const message = String(req.message ?? '').trim();
    if (!message) {
      throw new AiAgentError('Please enter a question or ticker to analyze.', 400);
    }
    if (message.length > 2500) {
      throw new AiAgentError('Message is too long (max 2,500 characters).', 400);
    }

    const persona = req.persona;
    if (persona !== 'trader' && persona !== 'value_investor' && persona !== 'dual_debate') {
      throw new AiAgentError('Invalid agent persona requested.', 400);
    }

    const cleanSym =
      typeof req.symbol === 'string' && req.symbol.trim()
        ? req.symbol.trim().toUpperCase()
        : null;
    const cleanCompare =
      typeof req.compareSymbol === 'string' &&
      req.compareSymbol.trim() &&
      req.compareSymbol.trim().toUpperCase() !== cleanSym
        ? req.compareSymbol.trim().toUpperCase()
        : null;

    const ai = getGeminiClient();
    const coverage = this.getDataCoverage();
    const screener = this.deps.getMasterScreener(true, 70);
    const knownSymbols = new Set(screener.rows.map((r) => r.symbol.toUpperCase()));
    const promptText = this.buildPromptText(message, cleanSym, cleanCompare, req.history);
    const { contextJson, toolCalls } = this.buildGroundedContext(
      message,
      cleanSym,
      cleanCompare,
      persona,
      knownSymbols
    );

    try {
      let response: AiAgentChatResponse;
      if (persona === 'dual_debate') {
        const [trader, valueInvestor] = await Promise.all([
          this.runSinglePersona(ai, 'trader', promptText, contextJson, toolCalls, knownSymbols),
          this.runSinglePersona(ai, 'value_investor', promptText, contextJson, toolCalls, knownSymbols),
        ]);
        const { consensusLabel, alignmentSummary } = computeAlignment(trader, valueInvestor);
        const dual: AiAgentDualDebateResult = {
          trader,
          valueInvestor,
          consensusLabel,
          alignmentSummary,
        };
        const mergedSymbols = Array.from(
          new Set([...trader.mentionedSymbols, ...valueInvestor.mentionedSymbols])
        ).slice(0, 12);

        response = {
          persona,
          model: AI_AGENT_MODEL,
          generatedAt: new Date().toISOString(),
          reply: `${consensusLabel}: ${alignmentSummary}`,
          verdictAction:
            trader.verdictAction && trader.verdictAction === valueInvestor.verdictAction
              ? trader.verdictAction
              : null,
          conviction:
            trader.conviction !== null && valueInvestor.conviction !== null
              ? Math.round((trader.conviction + valueInvestor.conviction) / 2)
              : null,
          toolCalls,
          mentionedSymbols: mergedSymbols,
          dual,
          dataCoverage: coverage,
        };
      } else {
        const result = await this.runSinglePersona(ai, persona, promptText, contextJson, toolCalls, knownSymbols);
        response = {
          persona,
          model: AI_AGENT_MODEL,
          generatedAt: new Date().toISOString(),
          reply: result.reply,
          verdictAction: result.verdictAction,
          conviction: result.conviction,
          toolCalls,
          mentionedSymbols: result.mentionedSymbols,
          dual: null,
          dataCoverage: coverage,
        };
      }

      const runId = this.saveRun({
        persona,
        symbol: cleanSym,
        compareSymbol: cleanCompare,
        prompt: message,
        response,
      });
      if (runId) response.runId = runId;
      return response;
    } catch (err) {
      throw mapGeminiError(err);
    }
  }
}
