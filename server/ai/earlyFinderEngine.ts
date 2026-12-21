import type { MasterScreenerResponse, MasterScreenerRow } from '../../src/types/fundamental.ts';

export type EarlyFindingArchetype =
  | 'Stealth Accumulation'
  | 'Deep-Value Turnaround'
  | 'Bonus/Reserve Catalyst'
  | 'MF+Broker Early Base'
  | 'Quality Compounder'
  | 'Watchlist'
  | 'Avoid / Trap';

export interface SectorMedianMetrics {
  sector: string;
  sampleSize: number;
  medianPe: number | null;
  medianPb: number | null;
  medianRoePct: number | null;
  medianEps: number | null;
  medianDividendYieldPct: number | null;
}

export interface FloorSheetSymbolStats {
  symbol: string;
  sessions: number;
  avgNas: number | null;
  avgBsi: number | null;
  avgDrs: number | null;
  totalTop5NetFlowCr: number | null;
  totalValueCr: number | null;
  selfMatchPct: number | null;
  brokerVwap: number | null;
}

export interface EarlyFindingCandidate {
  symbol: string;
  companyName: string;
  sector: string;
  ltp: number | null;
  changePct: number | null;
  return20dPct: number | null;
  pos52wPct: number | null;
  earlyFindingScore: number;
  archetype: EarlyFindingArchetype;
  pillars: {
    stealthAccumulation: number;
    sectorRelativeValue: number;
    earningsReserveCatalyst: number;
    institutionalAndHygiene: number;
  };
  sectorRelative: {
    pe: number | null;
    sectorMedianPe: number | null;
    peDiscountVsSectorPct: number | null;
    pb: number | null;
    sectorMedianPb: number | null;
    pbDiscountVsSectorPct: number | null;
    roePct: number | null;
    sectorMedianRoePct: number | null;
    roeSpreadVsSectorPp: number | null;
  };
  dataAudit: {
    confidenceScore: number;
    hasAnnualReport: boolean;
    warnings: string[];
    cashYieldPct: number | null;
    bonusPct: number | null;
    reserveToCapitalRatio: number | null;
    accumulatedLossFlag: boolean;
  };
  brokerFlow: {
    avgNas: number | null;
    avgDrs: number | null;
    totalTop5NetFlowCr: number | null;
    brokerVwap: number | null;
    selfMatchPct: number | null;
  } | null;
  mutualFund: {
    rankByValue: number | null;
    totalValueCr: number | null;
    fundsHoldingCount: number;
    confluenceLabel: string;
    costPriceSource: string;
  } | null;
  reasons: string[];
}

export interface EarlyFinderReport {
  generatedAt: string;
  marketDate: string | null;
  benchmarkFdRatePct: number;
  totalEvaluated: number;
  sectorMedians: SectorMedianMetrics[];
  candidates: EarlyFindingCandidate[];
}

function round(val: number | null | undefined, digits = 2): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function median(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function computeSectorMedians(rows: MasterScreenerRow[]): Map<string, SectorMedianMetrics> {
  const bySector = new Map<string, MasterScreenerRow[]>();
  for (const r of rows) {
    const arr = bySector.get(r.sector) ?? [];
    arr.push(r);
    bySector.set(r.sector, arr);
  }

  const out = new Map<string, SectorMedianMetrics>();
  for (const [sector, list] of bySector.entries()) {
    const pes = list
      .map((r) => r.valuation.pe)
      .filter((v): v is number => v !== null && v > 0 && v <= 150);
    const pbs = list
      .map((r) => r.valuation.pb)
      .filter((v): v is number => v !== null && v > 0 && v <= 30);
    const roes = list
      .map((r) => r.fundamentals.roePct)
      .filter((v): v is number => v !== null && v > -100 && v < 150);
    const epsList = list
      .map((r) => r.earnings.eps)
      .filter((v): v is number => v !== null && v > -200 && v < 500);
    const yields = list
      .map((r) => r.dividends?.dividendYieldPct ?? null)
      .filter((v): v is number => v !== null && v > 0 && v < 40);

    out.set(sector, {
      sector,
      sampleSize: list.length,
      medianPe: round(median(pes), 2),
      medianPb: round(median(pbs), 2),
      medianRoePct: round(median(roes), 2),
      medianEps: round(median(epsList), 2),
      medianDividendYieldPct: round(median(yields), 2),
    });
  }
  return out;
}

export function evaluateStockEarlyFinding(
  row: MasterScreenerRow,
  sectorMedian: SectorMedianMetrics | undefined,
  fs: FloorSheetSymbolStats | null
): EarlyFindingCandidate {
  const warnings: string[] = [];
  const reasons: string[] = [];

  // 1. Data Confidence & Financial Audit
  let confidence = 100;
  if (!row.hasFundamentalData) {
    confidence -= 40;
    warnings.push('No financial statement data loaded.');
  }
  if (!row.hasAnnualReport) {
    confidence -= 15;
    warnings.push('No audited annual report loaded (quarterly-only snapshot).');
  }
  if (row.earnings.eps !== null && row.earnings.eps <= 0) {
    confidence -= 10;
    warnings.push('Negative/zero EPS — P/E and earnings yield are not meaningful.');
  }
  if (row.earnings.bvps !== null && row.earnings.bvps <= 0) {
    confidence -= 15;
    warnings.push('Negative/zero BVPS — equity cushion depleted.');
  }
  if (row.fundamentals.accumulatedLossFlag) {
    confidence -= 12;
    warnings.push('Negative retained earnings (accumulated loss) reduces net reserve cushion.');
  }
  if (row.fundamentals.lockInOverhangFlag) {
    confidence -= 15;
    warnings.push('Lock-in expiry / promoter supply overhang flagged.');
  }
  if (row.fundamentals.regulatoryStanding === 'Alert') {
    confidence -= 20;
    warnings.push('Regulatory alert active — elevated governance/compliance risk.');
  }
  if (fs?.selfMatchPct !== null && fs?.selfMatchPct !== undefined && fs.selfMatchPct >= 10) {
    confidence -= 10;
    warnings.push(`High self-match / wash-trade share (${fs.selfMatchPct.toFixed(1)}% of turnover).`);
  }
  if (row.liquidity.avgTurnover20Cr < 0.3) {
    confidence -= 10;
    warnings.push(`Thin liquidity (avg ${row.liquidity.avgTurnover20Cr.toFixed(2)} Cr/day).`);
  }
  if (row.mutualFund && row.mutualFund.costPriceSource === 'unavailable') {
    warnings.push('Mutual fund WACC unavailable (use 10D Floor Sheet Broker VWAP as proxy only).');
  }
  if (row.dividends?.latestBonusPct && row.dividends.latestBonusPct > 0 && (row.dividends.latestCashPct ?? 0) === 0) {
    warnings.push(`Latest dividend is 100% bonus shares (${row.dividends.latestBonusPct}%), not cash income.`);
  }
  if (!fs) {
    confidence -= 8;
    warnings.push('No recent Floor Sheet broker summary available.');
  }

  // 2. Sector-Relative Valuation Math
  const pe = row.valuation.pe;
  const medPe = sectorMedian?.medianPe ?? null;
  const peDiscountPct =
    pe !== null && pe > 0 && medPe !== null && medPe > 0
      ? round(((medPe - pe) / medPe) * 100, 1)
      : null;

  const pb = row.valuation.pb;
  const medPb = sectorMedian?.medianPb ?? null;
  const pbDiscountPct =
    pb !== null && pb > 0 && medPb !== null && medPb > 0
      ? round(((medPb - pb) / medPb) * 100, 1)
      : null;

  const roe = row.fundamentals.roePct;
  const medRoe = sectorMedian?.medianRoePct ?? null;
  const roeSpreadPp = roe !== null && medRoe !== null ? round(roe - medRoe, 1) : null;

  // Pillar A: Stealth Smart-Money Accumulation (pre-breakout!)
  let stealth = 20;
  const ret20 = row.technical.return20dPct;
  const pos52 = row.technical.pos52wPct;
  const isEarlyBase =
    (ret20 === null || (ret20 >= -8 && ret20 <= 12)) &&
    (pos52 === null || pos52 <= 72);
  if (isEarlyBase) {
    stealth += 18;
    reasons.push(
      `Still near base (${ret20 !== null ? `${ret20 >= 0 ? '+' : ''}${ret20.toFixed(1)}% 20D` : 'flat'}, ${pos52 !== null ? `${pos52.toFixed(0)}% of 52W` : 'mid-range'})`
    );
  } else if ((ret20 ?? 0) > 22) {
    stealth -= 20; // already chased/extended
  }
  if (fs) {
    if ((fs.avgNas ?? 0) >= 25) {
      stealth += 28;
      reasons.push(`Strong broker accumulation (NAS ${fs.avgNas?.toFixed(1)})`);
    } else if ((fs.avgNas ?? 0) >= 12) {
      stealth += 18;
      reasons.push(`Positive broker accumulation (NAS ${fs.avgNas?.toFixed(1)})`);
    } else if ((fs.avgNas ?? 0) <= -15) {
      stealth -= 22;
    }
    if ((fs.totalTop5NetFlowCr ?? 0) >= 1.5) stealth += 14;
    else if ((fs.totalTop5NetFlowCr ?? 0) > 0) stealth += 7;
    if ((fs.avgDrs ?? 50) <= 30) stealth += 10;
    else if ((fs.avgDrs ?? 0) >= 60) stealth -= 18;
    if ((fs.selfMatchPct ?? 0) >= 10) stealth -= 10;
  }
  if (row.liquidity.accumulationFlag) stealth += 10;
  if (row.liquidity.avgTurnover20Cr < 0.25) stealth -= 12;

  // Pillar B: Sector-Relative Value Discount
  let valueScore = 20;
  if (peDiscountPct !== null) {
    if (peDiscountPct >= 25) {
      valueScore += 28;
      reasons.push(`${peDiscountPct.toFixed(0)}% P/E discount vs ${row.sector} median (${medPe?.toFixed(1)}x)`);
    } else if (peDiscountPct >= 10) {
      valueScore += 16;
      reasons.push(`${peDiscountPct.toFixed(0)}% below sector median P/E`);
    } else if (peDiscountPct < -30) {
      valueScore -= 18;
    }
  }
  if (pbDiscountPct !== null) {
    if (pbDiscountPct >= 20) valueScore += 18;
    else if (pbDiscountPct >= 8) valueScore += 10;
    else if (pbDiscountPct < -35) valueScore -= 12;
  }
  if (row.valuation.inBuyZone) {
    valueScore += 16;
    reasons.push('Trading inside fair-value buy zone');
  } else if ((row.valuation.marginOfSafetyPct ?? -99) >= 12) {
    valueScore += 14;
    reasons.push(`${row.valuation.marginOfSafetyPct?.toFixed(1)}% margin of safety`);
  } else if ((row.valuation.marginOfSafetyPct ?? 0) < -25) {
    valueScore -= 16;
  }
  if ((row.valuation.fdSpreadPct ?? -99) >= 1.5) valueScore += 12;
  else if ((row.valuation.fdSpreadPct ?? -99) >= 0) valueScore += 6;
  if (row.earnings.eps !== null && row.earnings.eps <= 0) valueScore -= 30;

  // Pillar C: Earnings & Reserve Catalyst
  let catalyst = 20;
  if ((row.earnings.epsYoyPct ?? -99) >= 20) {
    catalyst += 22;
    reasons.push(`EPS accelerating +${row.earnings.epsYoyPct?.toFixed(1)}% YoY`);
  } else if ((row.earnings.epsYoyPct ?? -99) >= 10) {
    catalyst += 12;
  } else if ((row.earnings.epsYoyPct ?? 0) < -15) {
    catalyst -= 15;
  }
  if ((row.earnings.netProfitYoyPct ?? -99) >= 20) catalyst += 12;
  if ((row.earnings.epsCagr3yPct ?? -99) >= 12) catalyst += 10;
  if (row.comingQuarterOutlook.direction === 'Blow Up') {
    catalyst += 18;
    reasons.push('Next-quarter blow-up outlook');
  } else if (row.comingQuarterOutlook.direction === 'Blow Down') {
    catalyst -= 16;
  }
  const r2c = row.fundamentals.reserveToCapitalRatio;
  if (r2c !== null && !row.fundamentals.accumulatedLossFlag) {
    if (r2c >= 0.9) {
      catalyst += 20;
      reasons.push(`Strong net reserves (${r2c.toFixed(2)}x paid-up)`);
    } else if (r2c >= 0.55) {
      catalyst += 12;
    }
  } else if (row.fundamentals.accumulatedLossFlag) {
    catalyst -= 20;
  }
  if ((roeSpreadPp ?? -99) >= 3) catalyst += 10;

  // Pillar D: Institutional Backing & Hygiene
  let hygiene = 40;
  const mf = row.mutualFund;
  if (mf) {
    if (mf.holdRankByValue !== null && mf.holdRankByValue <= 15) {
      hygiene += 20;
      reasons.push(`MF #${mf.holdRankByValue} by Rs value (${mf.totalValueCr?.toFixed(1) ?? '—'} Cr)`);
    } else if ((mf.totalValueCr ?? 0) >= 20) {
      hygiene += 10;
    }
    if (mf.confluenceLabel === 'Strong Bullish' || mf.confluenceLabel === 'MF + Broker Align') {
      hygiene += 16;
      reasons.push(`Confluence: ${mf.confluenceLabel}`);
    } else if (mf.confluenceLabel === 'Divergence (Broker Selling)') {
      hygiene -= 14;
    }
    if (mf.isMonthFav) hygiene += 12;
  }
  if (row.fundamentals.regulatoryStanding === 'Clean' || row.fundamentals.regulatoryStanding === 'Positive') {
    hygiene += 10;
  } else if (row.fundamentals.regulatoryStanding === 'Alert') {
    hygiene -= 32;
  }
  if (row.fundamentals.lockInOverhangFlag) hygiene -= 28;
  if (row.fundamentals.nplPct !== null && row.fundamentals.nplPct >= 5) hygiene -= 16;
  if (row.fundamentals.carPct !== null && row.fundamentals.carPct < 11) hygiene -= 14;

  const pStealth = clamp100(stealth);
  const pValue = clamp100(valueScore);
  const pCatalyst = clamp100(catalyst);
  const pHygiene = clamp100(hygiene);

  const earlyFindingScore = clamp100(
    pStealth * 0.28 + pValue * 0.27 + pCatalyst * 0.25 + pHygiene * 0.2
  );

  // Archetype classification
  let archetype: EarlyFindingArchetype = 'Watchlist';
  if (
    row.fundamentals.regulatoryStanding === 'Alert' ||
    row.fundamentals.lockInOverhangFlag ||
    (row.fundamentals.accumulatedLossFlag && (row.earnings.eps ?? 0) <= 0) ||
    ((fs?.avgDrs ?? 0) >= 68 && pValue < 40)
  ) {
    archetype = 'Avoid / Trap';
  } else if (pStealth >= 65 && isEarlyBase && pHygiene >= 55 && mf && (mf.totalValueCr ?? 0) >= 15 && (mf.confluenceLabel === 'Strong Bullish' || mf.confluenceLabel === 'MF + Broker Align')) {
    archetype = 'MF+Broker Early Base';
  } else if (pStealth >= 68 && isEarlyBase) {
    archetype = 'Stealth Accumulation';
  } else if (pValue >= 65 && pCatalyst >= 58 && (row.earnings.epsYoyPct ?? 0) >= 8) {
    archetype = 'Deep-Value Turnaround';
  } else if ((r2c ?? 0) >= 0.8 && !row.fundamentals.accumulatedLossFlag && pValue >= 55) {
    archetype = 'Bonus/Reserve Catalyst';
  } else if (pValue >= 55 && pCatalyst >= 55 && pHygiene >= 65) {
    archetype = 'Quality Compounder';
  }

  return {
    symbol: row.symbol,
    companyName: row.companyName,
    sector: row.sector,
    ltp: round(row.ltp, 2),
    changePct: round(row.changePct, 2),
    return20dPct: round(ret20, 2),
    pos52wPct: round(pos52, 1),
    earlyFindingScore,
    archetype,
    pillars: {
      stealthAccumulation: pStealth,
      sectorRelativeValue: pValue,
      earningsReserveCatalyst: pCatalyst,
      institutionalAndHygiene: pHygiene,
    },
    sectorRelative: {
      pe: round(pe, 2),
      sectorMedianPe: medPe,
      peDiscountVsSectorPct: peDiscountPct,
      pb: round(pb, 2),
      sectorMedianPb: medPb,
      pbDiscountVsSectorPct: pbDiscountPct,
      roePct: round(roe, 2),
      sectorMedianRoePct: medRoe,
      roeSpreadVsSectorPp: roeSpreadPp,
    },
    dataAudit: {
      confidenceScore: clamp100(confidence),
      hasAnnualReport: row.hasAnnualReport,
      warnings: warnings.slice(0, 8),
      cashYieldPct: round(row.dividends?.cashYieldPct ?? null, 2),
      bonusPct: round(row.dividends?.latestBonusPct ?? null, 2),
      reserveToCapitalRatio: round(r2c, 2),
      accumulatedLossFlag: Boolean(row.fundamentals.accumulatedLossFlag),
    },
    brokerFlow: fs
      ? {
          avgNas: round(fs.avgNas, 1),
          avgDrs: round(fs.avgDrs, 1),
          totalTop5NetFlowCr: round(fs.totalTop5NetFlowCr, 2),
          brokerVwap: round(fs.brokerVwap, 2),
          selfMatchPct: round(fs.selfMatchPct, 1),
        }
      : null,
    mutualFund: mf
      ? {
          rankByValue: mf.holdRankByValue,
          totalValueCr: round(mf.totalValueCr, 2),
          fundsHoldingCount: mf.fundsHoldingCount,
          confluenceLabel: mf.confluenceLabel,
          costPriceSource: mf.costPriceSource,
        }
      : null,
    reasons: reasons.slice(0, 5),
  };
}

export function buildEarlyFinderReport(
  screener: MasterScreenerResponse,
  fsStatsMap: Map<string, FloorSheetSymbolStats>,
  opts?: {
    archetype?: string | null;
    sector?: string | null;
    minConfidence?: number;
    limit?: number;
  }
): EarlyFinderReport {
  const sectorMediansMap = computeSectorMedians(screener.rows);
  const sectorFilter = opts?.sector?.trim().toLowerCase() || null;
  const archetypeFilter = opts?.archetype?.trim().toLowerCase() || null;
  const minConf = opts?.minConfidence ?? 0;
  const limit = Math.max(1, Math.min(50, Math.round(opts?.limit ?? 15)));

  const allEvaluated = screener.rows.map((r) =>
    evaluateStockEarlyFinding(r, sectorMediansMap.get(r.sector), fsStatsMap.get(r.symbol.toUpperCase()) ?? null)
  );

  const filtered = allEvaluated
    .filter((c) => {
      if (sectorFilter && !c.sector.toLowerCase().includes(sectorFilter)) return false;
      if (archetypeFilter && c.archetype.toLowerCase() !== archetypeFilter) return false;
      if (c.dataAudit.confidenceScore < minConf) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.archetype === 'Avoid / Trap' && b.archetype !== 'Avoid / Trap') return 1;
      if (b.archetype === 'Avoid / Trap' && a.archetype !== 'Avoid / Trap') return -1;
      if (b.earlyFindingScore !== a.earlyFindingScore) return b.earlyFindingScore - a.earlyFindingScore;
      return b.dataAudit.confidenceScore - a.dataAudit.confidenceScore;
    });

  return {
    generatedAt: new Date().toISOString(),
    marketDate: screener.marketDate,
    benchmarkFdRatePct: screener.benchmarkFdRatePct,
    totalEvaluated: allEvaluated.length,
    sectorMedians: Array.from(sectorMediansMap.values()).sort((a, b) => b.sampleSize - a.sampleSize),
    candidates: filtered.slice(0, limit),
  };
}
