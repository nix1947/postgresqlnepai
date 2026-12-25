import type {
  QuarterlyStatementRecord,
  ScreenedCompanyRow,
  SectorGroup,
} from '../../src/types/fundamental.ts';
import type {
  QuarterlyHistoryPoint,
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlyVerdict,
} from '../../src/types/quarterlyReports.ts';
import type { MarketStore } from '../marketStore.ts';
import { computePercentileRank } from './earlyCompounderEngine.ts';
import { FundamentalVault } from './fundamentalVault.ts';
import { evaluateScreenerUniverse } from './investorScoringEngine.ts';

const CRORE = 1e7;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toCr(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  return round2(raw / CRORE);
}

function median(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 0 ? round1((clean[mid - 1] + clean[mid]) / 2) : round1(clean[mid]);
}

function isBfiOrMicro(group: SectorGroup): boolean {
  return group === 'Banking' || group === 'Microfinance';
}

function deriveEffectivePeg(row: ScreenedCompanyRow): number | null {
  const km = row.keyMetrics;
  if (km.peg !== null && km.peg > 0 && Number.isFinite(km.peg)) return round2(km.peg);
  const pe = km.pe;
  const growth =
    km.epsYoyPct !== null && km.epsYoyPct > 1
      ? km.epsYoyPct
      : km.netProfitYoyPct !== null && km.netProfitYoyPct > 1
        ? km.netProfitYoyPct
        : km.epsCagr3yPct !== null && km.epsCagr3yPct > 1
          ? km.epsCagr3yPct
          : null;
  if (pe !== null && pe > 0 && growth !== null && growth > 1) {
    return round2(pe / growth);
  }
  return null;
}

function weightedScore(items: Array<{ score: number | null; weight: number }>): {
  score: number;
  usedWeight: number;
  totalWeight: number;
} {
  let totalWeight = 0;
  let usedWeight = 0;
  let weightedSum = 0;
  for (const item of items) {
    totalWeight += item.weight;
    if (item.score !== null && Number.isFinite(item.score)) {
      usedWeight += item.weight;
      weightedSum += item.score * item.weight;
    }
  }
  if (usedWeight === 0) return { score: 0, usedWeight: 0, totalWeight };
  return {
    score: round1(clamp(weightedSum / usedWeight, 0, 100)),
    usedWeight,
    totalWeight,
  };
}

function fmtSignedPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${round1(v)}%`;
}

function mapHistory(records: QuarterlyStatementRecord[] | undefined): QuarterlyHistoryPoint[] {
  if (!records || records.length === 0) return [];
  return records.slice(0, 6).map((r) => ({
    periodLabel: r.periodLabel,
    fiscalYear: r.fiscalYear,
    quarter: r.quarter,
    publicationDate: r.publicationDate,
    revenueCr: toCr(r.metrics.revenue?.value),
    operatingProfitCr: toCr(r.metrics.operatingProfit?.value),
    netProfitCr: toCr(r.metrics.netProfit?.value),
    eps: r.metrics.eps?.value !== null && r.metrics.eps?.value !== undefined ? round2(r.metrics.eps.value) : null,
    bvps: r.metrics.bvps?.value !== null && r.metrics.bvps?.value !== undefined ? round2(r.metrics.bvps.value) : null,
    roePct: r.metrics.roePct?.value !== null && r.metrics.roePct?.value !== undefined ? round1(r.metrics.roePct.value) : null,
    netMarginPct:
      r.metrics.netProfitMarginPct?.value !== null && r.metrics.netProfitMarginPct?.value !== undefined
        ? round1(r.metrics.netProfitMarginPct.value)
        : null,
    ocfCr: toCr(r.metrics.operatingCashFlow?.value),
    nplPct: r.metrics.nplPct?.value !== null && r.metrics.nplPct?.value !== undefined ? round2(r.metrics.nplPct.value) : null,
    carPct: r.metrics.carPct?.value !== null && r.metrics.carPct?.value !== undefined ? round2(r.metrics.carPct.value) : null,
  }));
}

export interface ScoreQuarterlyReportOptions {
  asOfDate?: string | null;
  sessionMode?: 'LIVE' | 'EOD';
  benchmarkFdRatePct?: number;
  liveLtpBySymbol?: Map<string, number>;
  historyBySymbol?: Map<string, QuarterlyStatementRecord[]>;
}

/**
 * Pure, zero-hardcode Quarterly Report Analyzer.
 * Ranks every stock on TWO transparent axes:
 *   1) Report Quality Score (0–100): Operating Revenue, Operating Profit, Net Profit, EPS,
 *      BVPS, ROE, Cash Flow / Margin (or NPL / CAR for BFIs) — ranked relative to peers + growth direction.
 *   2) Valuation Score (0–100): Sector-relative P/E, P/B, PEG percentiles, Earnings Yield vs FD rate,
 *      and intrinsic Margin of Safety.
 */
export function scoreQuarterlyReportUniverse(
  screenerRows: ScreenedCompanyRow[],
  options: ScoreQuarterlyReportOptions = {}
): QuarterlyReportsResponse {
  const sessionMode = options.sessionMode ?? 'EOD';
  const benchmarkFdRatePct = options.benchmarkFdRatePct ?? 6.5;
  const liveMap = options.liveLtpBySymbol ?? new Map<string, number>();
  const historyMap = options.historyBySymbol ?? new Map<string, QuarterlyStatementRecord[]>();

  const rowsWithData = screenerRows.filter(
    (r) => r.hasFundamentalData && r.latestPeriod !== null && r.latestPeriod.quarter !== null
  );

  // Build peer pools per sectorGroup + market fallback (zero hardcoded valuation cutoffs)
  type PeerMetrics = {
    sectorGroup: SectorGroup;
    pe: number | null;
    pb: number | null;
    peg: number | null;
    eySpread: number | null;
    revenueYoy: number | null;
    opProfitYoy: number | null;
    netProfitYoy: number | null;
    epsYoy: number | null;
    roe: number | null;
    netMargin: number | null;
    bvpsYoy: number | null;
    npl: number | null;
    car: number | null;
  };

  const peerMetricsBySymbol = new Map<string, PeerMetrics>();
  const bySector = new Map<SectorGroup, PeerMetrics[]>();
  const marketPool: PeerMetrics[] = [];

  for (const row of rowsWithData) {
    const km = row.keyMetrics;
    const baseLtp = row.market?.ltp ?? null;
    const liveLtp = sessionMode === 'LIVE' ? liveMap.get(row.symbol.toUpperCase()) : undefined;
    const effectiveLtp =
      liveLtp !== undefined && liveLtp > 0 ? liveLtp : baseLtp !== null && baseLtp > 0 ? baseLtp : null;
    const effectivePe =
      effectiveLtp !== null && km.eps !== null && km.eps > 0 ? round2(effectiveLtp / km.eps) : km.pe;
    const effectivePb =
      effectiveLtp !== null && km.bvps !== null && km.bvps > 0 ? round2(effectiveLtp / km.bvps) : km.pb;
    const effectiveEy =
      effectivePe !== null && effectivePe > 0 ? round2(100 / effectivePe) : km.earningsYieldPct;

    const pm: PeerMetrics = {
      sectorGroup: row.sectorGroup,
      pe: effectivePe !== null && effectivePe > 0 ? effectivePe : null,
      pb: effectivePb !== null && effectivePb > 0 ? effectivePb : null,
      peg: deriveEffectivePeg({
        ...row,
        keyMetrics: { ...km, pe: effectivePe },
      }),
      eySpread: effectiveEy !== null ? round2(effectiveEy - benchmarkFdRatePct) : null,
      revenueYoy: km.revenueYoyPct,
      opProfitYoy: km.operatingProfitYoyPct,
      netProfitYoy: km.netProfitYoyPct,
      epsYoy: km.epsYoyPct,
      roe: km.roePct,
      netMargin: km.netMarginPct,
      bvpsYoy: km.bvpsYoyPct,
      npl: km.nplPct,
      car: km.carPct,
    };
    peerMetricsBySymbol.set(row.symbol.toUpperCase(), pm);
    marketPool.push(pm);
    const list = bySector.get(row.sectorGroup) ?? [];
    list.push(pm);
    bySector.set(row.sectorGroup, list);
  }

  const analyzedRows: QuarterlyReportRow[] = rowsWithData.map((row) => {
    const sym = row.symbol.toUpperCase();
    const km = row.keyMetrics;
    const pm = peerMetricsBySymbol.get(sym)!;
    const sectorPeers = bySector.get(row.sectorGroup) ?? [];
    const peerBasis: 'sector' | 'market_fallback' | 'insufficient' =
      sectorPeers.length >= 3 ? 'sector' : marketPool.length >= 3 ? 'market_fallback' : 'insufficient';
    const activePool = peerBasis === 'sector' ? sectorPeers : marketPool;

    const liveLtp = sessionMode === 'LIVE' ? liveMap.get(sym) : undefined;
    const isLiveLtp = liveLtp !== undefined && liveLtp > 0;
    const ltp = isLiveLtp ? round2(liveLtp) : (row.market?.ltp ?? null);

    const effectivePe = pm.pe;
    const effectivePb = pm.pb;
    const effectivePeg = pm.peg;
    const effectiveEy = effectivePe !== null && effectivePe > 0 ? round2(100 / effectivePe) : km.earningsYieldPct;

    const effectiveMos =
      ltp !== null && ltp > 0 && km.intrinsicValue !== null && km.intrinsicValue > 0
        ? round1(((km.intrinsicValue - ltp) / km.intrinsicValue) * 100)
        : km.marginOfSafetyPct;

    const pePctile = computePercentileRank(
      activePool.map((p) => p.pe).filter((v): v is number => v !== null),
      effectivePe,
      true
    );
    const pbPctile = computePercentileRank(
      activePool.map((p) => p.pb).filter((v): v is number => v !== null),
      effectivePb,
      true
    );
    const pegPctile = computePercentileRank(
      activePool.map((p) => p.peg).filter((v): v is number => v !== null),
      effectivePeg,
      true
    );
    const eyPctile = computePercentileRank(
      activePool.map((p) => p.eySpread).filter((v): v is number => v !== null),
      pm.eySpread,
      false
    );

    const mosScore =
      effectiveMos !== null && Number.isFinite(effectiveMos)
        ? clamp(50 + effectiveMos * 1.2, 0, 100)
        : null;

    const valuationResult = weightedScore([
      { score: pePctile, weight: 0.25 },
      { score: pbPctile, weight: 0.2 },
      { score: pegPctile, weight: 0.15 },
      { score: eyPctile, weight: 0.15 },
      { score: mosScore, weight: 0.25 },
    ]);

    // Report quality (peer-relative + actual sign checks)
    const revYoyScore =
      computePercentileRank(
        activePool.map((p) => p.revenueYoy).filter((v): v is number => v !== null),
        km.revenueYoyPct,
        false
      ) ?? (km.revenueYoyPct !== null ? clamp(50 + km.revenueYoyPct * 1.2, 0, 100) : null);

    const opYoyScore =
      computePercentileRank(
        activePool.map((p) => p.opProfitYoy).filter((v): v is number => v !== null),
        km.operatingProfitYoyPct,
        false
      ) ?? (km.operatingProfitYoyPct !== null ? clamp(50 + km.operatingProfitYoyPct * 1.1, 0, 100) : null);

    const npYoyScore =
      computePercentileRank(
        activePool.map((p) => p.netProfitYoy).filter((v): v is number => v !== null),
        km.netProfitYoyPct,
        false
      ) ?? (km.netProfitYoyPct !== null ? clamp(50 + km.netProfitYoyPct * 1.1, 0, 100) : null);

    const epsYoyScore =
      computePercentileRank(
        activePool.map((p) => p.epsYoy).filter((v): v is number => v !== null),
        km.epsYoyPct,
        false
      ) ?? (km.epsYoyPct !== null ? clamp(50 + km.epsYoyPct * 1.1, 0, 100) : null);

    const roeScore = computePercentileRank(
      activePool.map((p) => p.roe).filter((v): v is number => v !== null),
      km.roePct,
      false
    );
    const bvpsYoyScore =
      computePercentileRank(
        activePool.map((p) => p.bvpsYoy).filter((v): v is number => v !== null),
        km.bvpsYoyPct,
        false
      ) ?? (km.bvpsYoyPct !== null ? clamp(50 + km.bvpsYoyPct * 2, 0, 100) : null);

    const qoqBonus =
      km.netProfitQoqPct !== null && Number.isFinite(km.netProfitQoqPct)
        ? clamp(50 + km.netProfitQoqPct * 1.2, 0, 100)
        : km.epsQoqPct !== null && Number.isFinite(km.epsQoqPct)
          ? clamp(50 + km.epsQoqPct * 1.2, 0, 100)
          : null;

    const qualityInputs: Array<{ score: number | null; weight: number }> = [
      { score: revYoyScore, weight: 0.2 },
      { score: opYoyScore, weight: 0.16 },
      { score: npYoyScore, weight: 0.2 },
      { score: epsYoyScore, weight: 0.14 },
      { score: roeScore, weight: 0.1 },
      { score: bvpsYoyScore, weight: 0.08 },
      { score: qoqBonus, weight: 0.06 },
    ];

    if (isBfiOrMicro(row.sectorGroup)) {
      const nplPctile = computePercentileRank(
        activePool.map((p) => p.npl).filter((v): v is number => v !== null),
        km.nplPct,
        true
      );
      const carPctile = computePercentileRank(
        activePool.map((p) => p.car).filter((v): v is number => v !== null),
        km.carPct,
        false
      );
      qualityInputs.push({ score: nplPctile, weight: 0.06 });
      qualityInputs.push({ score: carPctile, weight: 0.04 });
    } else {
      const marginPctile = computePercentileRank(
        activePool.map((p) => p.netMargin).filter((v): v is number => v !== null),
        km.netMarginPct,
        false
      );
      const ocfQuality =
        km.ocfCr !== null && km.netProfitCr !== null && km.netProfitCr > 0
          ? clamp((km.ocfCr / km.netProfitCr) * 65, 0, 100)
          : null;
      qualityInputs.push({ score: marginPctile, weight: 0.06 });
      qualityInputs.push({ score: ocfQuality, weight: 0.04 });
    }

    const qualityResult = weightedScore(qualityInputs);

    const totalPossible = valuationResult.totalWeight + qualityResult.totalWeight;
    const totalUsed = valuationResult.usedWeight + qualityResult.usedWeight;
    const dataCoveragePct = totalPossible > 0 ? round1((totalUsed / totalPossible) * 100) : 0;

    // Combined score: balanced 55% quarterly report momentum/quality + 45% valuation
    const undervaluedScore =
      valuationResult.usedWeight > 0 && qualityResult.usedWeight > 0
        ? round1(qualityResult.score * 0.55 + valuationResult.score * 0.45)
        : qualityResult.usedWeight > 0
          ? qualityResult.score
          : valuationResult.score;

    let verdict: QuarterlyVerdict;
    if (dataCoveragePct < 30 || (qualityResult.usedWeight === 0 && valuationResult.usedWeight === 0)) {
      verdict = 'Insufficient Data';
    } else if (undervaluedScore >= 68 && qualityResult.score >= 58 && valuationResult.score >= 55) {
      verdict = 'Undervalued & Improving';
    } else if (qualityResult.score >= 60 || undervaluedScore >= 58) {
      verdict = 'Improving Watch';
    } else if (undervaluedScore >= 42) {
      verdict = 'Fair / Mixed';
    } else {
      verdict = 'Weak / Overvalued';
    }

    // Plain-language summary, strengths, and watchouts (strictly derived from real numbers)
    const strengths: string[] = [];
    const watchouts: string[] = [];

    if (km.revenueYoyPct !== null) {
      if (km.revenueYoyPct > 10) strengths.push(`Operating Revenue ${fmtSignedPct(km.revenueYoyPct)} YoY`);
      else if (km.revenueYoyPct < -5) watchouts.push(`Operating Revenue ${fmtSignedPct(km.revenueYoyPct)} YoY ghatyo`);
    }
    if (km.operatingProfitYoyPct !== null) {
      if (km.operatingProfitYoyPct > 10) strengths.push(`Operating Profit ${fmtSignedPct(km.operatingProfitYoyPct)} YoY`);
      else if (km.operatingProfitYoyPct < -5) watchouts.push(`Operating Profit ${fmtSignedPct(km.operatingProfitYoyPct)} YoY kamjor`);
    }
    if (km.netProfitYoyPct !== null) {
      if (km.netProfitYoyPct > 12) strengths.push(`Net Profit ${fmtSignedPct(km.netProfitYoyPct)} YoY badhyo`);
      else if (km.netProfitYoyPct < -8) watchouts.push(`Net Profit ${fmtSignedPct(km.netProfitYoyPct)} YoY ghatyo`);
    }
    if (km.epsYoyPct !== null && km.epsYoyPct > 10) {
      strengths.push(`EPS ${fmtSignedPct(km.epsYoyPct)} YoY`);
    } else if (km.epsYoyPct !== null && km.epsYoyPct < -10) {
      watchouts.push(`EPS ${fmtSignedPct(km.epsYoyPct)} YoY pressure`);
    }
    if (pePctile !== null && pePctile >= 70 && effectivePe !== null) {
      strengths.push(`P/E ${effectivePe.toFixed(1)}x (${peerBasis === 'sector' ? 'sector' : 'market'} ma ${pePctile.toFixed(0)}th percentile sasto)`);
    } else if (pePctile !== null && pePctile <= 25 && effectivePe !== null) {
      watchouts.push(`P/E ${effectivePe.toFixed(1)}x peer group bhanda mahango (${pePctile.toFixed(0)}th %ile)`);
    }
    if (effectiveMos !== null && effectiveMos >= 15) {
      strengths.push(`Fair value bhanda ${effectiveMos.toFixed(1)}% MoS discount`);
    } else if (effectiveMos !== null && effectiveMos <= -15) {
      watchouts.push(`Fair value bhanda ${Math.abs(effectiveMos).toFixed(1)}% mahango`);
    }
    if (km.netProfitCr !== null && km.netProfitCr < 0) {
      watchouts.unshift(`Loss-making quarter (Net Profit Rs ${km.netProfitCr.toFixed(2)} Cr)`);
    }
    if (isBfiOrMicro(row.sectorGroup) && km.nplPct !== null) {
      if (km.nplQoqDeltaPct !== null && km.nplQoqDeltaPct > 0.4) {
        watchouts.unshift(`NPL ${km.nplPct.toFixed(2)}% (QoQ +${km.nplQoqDeltaPct.toFixed(2)}% badhyo)`);
      } else if (km.nplQoqDeltaPct !== null && km.nplQoqDeltaPct < -0.2) {
        strengths.unshift(`NPL ${km.nplPct.toFixed(2)}% (QoQ ${km.nplQoqDeltaPct.toFixed(2)}% sudhriyo)`);
      }
    }
    if (!isBfiOrMicro(row.sectorGroup) && km.ocfCr !== null && km.netProfitCr !== null && km.netProfitCr > 0) {
      if (km.ocfCr < 0) {
        watchouts.unshift(`Profit positive tara Operating Cash Flow negative (Rs ${km.ocfCr.toFixed(2)} Cr)`);
      } else if (km.ocfCr >= km.netProfitCr * 0.8) {
        strengths.push(`Cash flow strong (OCF Rs ${km.ocfCr.toFixed(2)} Cr)`);
      }
    }

    const summaryParts: string[] = [];
    if (km.revenueYoyPct !== null) summaryParts.push(`Rev ${fmtSignedPct(km.revenueYoyPct)} YoY`);
    if (km.operatingProfitYoyPct !== null) summaryParts.push(`Op Profit ${fmtSignedPct(km.operatingProfitYoyPct)} YoY`);
    if (km.netProfitYoyPct !== null) summaryParts.push(`Net Profit ${fmtSignedPct(km.netProfitYoyPct)} YoY`);
    if (pePctile !== null && effectivePe !== null) {
      summaryParts.push(`P/E ${effectivePe.toFixed(1)}x (${pePctile.toFixed(0)}th %ile)`);
    }
    if (effectiveMos !== null) {
      summaryParts.push(`MoS ${fmtSignedPct(effectiveMos)}`);
    }
    const plainSummary =
      summaryParts.length > 0
        ? summaryParts.join(' · ')
        : 'Quarterly report data incomplete — full ratio comparison unavailable.';

    return {
      symbol: row.symbol,
      companyName: row.companyName,
      sector: row.sector,
      sectorGroup: row.sectorGroup,
      fiscalYear: row.latestPeriod.fiscalYear ?? '—',
      quarter: row.latestPeriod.quarter!,
      periodLabel: row.latestPeriod.periodLabel,
      publicationDate: row.latestPeriod.publicationDate,
      freshnessDays: row.latestPeriod.freshnessDays,

      ltp,
      isLiveLtp,
      pe: effectivePe,
      pb: effectivePb,
      peg: effectivePeg,
      earningsYieldPct: effectiveEy,
      intrinsicValue: km.intrinsicValue,
      marginOfSafetyPct: effectiveMos,

      sectorPeerCount: activePool.length,
      sectorPeerBasis: peerBasis,
      sectorPePercentile: pePctile,
      sectorPbPercentile: pbPctile,

      revenueCr: km.revenueCr,
      revenueYoyPct: km.revenueYoyPct,
      revenueQoqPct: km.revenueQoqPct,
      operatingProfitCr: km.operatingProfitCr,
      operatingProfitYoyPct: km.operatingProfitYoyPct,
      operatingProfitQoqPct: km.operatingProfitQoqPct,
      netProfitCr: km.netProfitCr,
      netProfitYoyPct: km.netProfitYoyPct,
      netProfitQoqPct: km.netProfitQoqPct,
      operatingMarginPct: km.operatingMarginPct,
      netMarginPct: km.netMarginPct,
      eps: km.eps,
      epsYoyPct: km.epsYoyPct,
      epsQoqPct: km.epsQoqPct,
      bvps: km.bvps,
      bvpsYoyPct: km.bvpsYoyPct,
      roePct: km.roePct,
      roeQoqDeltaPct: km.roeQoqDeltaPct,
      ocfCr: km.ocfCr,
      debtToEquity: km.debtToEquity,
      nplPct: km.nplPct,
      nplQoqDeltaPct: km.nplQoqDeltaPct,
      carPct: km.carPct,

      undervaluedScore,
      reportQualityScore: qualityResult.score,
      valuationScore: valuationResult.score,
      dataCoveragePct,
      verdict,

      plainSummary,
      strengths: strengths.slice(0, 6),
      watchouts: watchouts.slice(0, 6),
      dataQualityFlags: row.latestPeriod.dataQualityFlags,
      quarterlyHistory: mapHistory(historyMap.get(sym)),
    };
  });

  analyzedRows.sort((a, b) => b.undervaluedScore - a.undervaluedScore);

  const quarterCounts: Record<string, number> = {};
  const sectorSet = new Set<string>();
  let undervaluedImprovingCount = 0;
  let improvingWatchCount = 0;
  let fairMixedCount = 0;
  let weakOvervaluedCount = 0;
  let insufficientDataCount = 0;

  for (const r of analyzedRows) {
    quarterCounts[r.quarter] = (quarterCounts[r.quarter] ?? 0) + 1;
    sectorSet.add(r.sector);
    if (r.verdict === 'Undervalued & Improving') undervaluedImprovingCount += 1;
    else if (r.verdict === 'Improving Watch') improvingWatchCount += 1;
    else if (r.verdict === 'Fair / Mixed') fairMixedCount += 1;
    else if (r.verdict === 'Weak / Overvalued') weakOvervaluedCount += 1;
    else insufficientDataCount += 1;
  }

  return {
    summary: {
      asOfDate: options.asOfDate ?? null,
      sessionMode,
      benchmarkFdRatePct,
      totalEvaluated: analyzedRows.length,
      undervaluedImprovingCount,
      improvingWatchCount,
      fairMixedCount,
      weakOvervaluedCount,
      insufficientDataCount,
      medianRevenueYoyPct: median(
        analyzedRows.map((r) => r.revenueYoyPct).filter((v): v is number => v !== null)
      ),
      medianNetProfitYoyPct: median(
        analyzedRows.map((r) => r.netProfitYoyPct).filter((v): v is number => v !== null)
      ),
      quarterCounts,
      sectors: Array.from(sectorSet).sort(),
    },
    rows: analyzedRows,
    caveats: [
      'Valuation percentiles (P/E, P/B, PEG, Earnings Yield vs FD) are calculated relative to each sector peer group — no hardcoded P/E cutoffs.',
      'BFIs & Microfinance are evaluated with NPL% and CAR%; non-financial sectors include Operating Margin and Operating Cash Flow checks.',
      'Q4/Annual audited results carry more weight than interim Q1–Q3 reports; always verify one-off gains in the raw Quarterly Vault before buying.',
    ],
  };
}

export function buildQuarterlyReportsDigest(
  store: MarketStore,
  vault: FundamentalVault,
  options: {
    equityOnly?: boolean;
    sessionMode?: 'LIVE' | 'EOD';
    liveTradingDate?: string | null;
    liveLtpBySymbol?: Map<string, number> | null;
    benchmarkFdRatePct?: number;
    annualWeightPct?: number;
    quarter?: string;
    sector?: string;
    verdict?: string;
    search?: string;
  } = {}
): QuarterlyReportsResponse {
  const equityOnly = options.equityOnly ?? true;
  const sessionMode = options.sessionMode ?? 'EOD';
  const benchmarkFdRatePct = options.benchmarkFdRatePct ?? 6.5;
  const annualWeightPct = options.annualWeightPct ?? 70;
  const universe = evaluateScreenerUniverse(store, vault, {
    equityOnly,
    benchmarkFdRatePct,
    annualWeightPct,
  });

  const asOfDate =
    sessionMode === 'LIVE' && options.liveTradingDate
      ? options.liveTradingDate
      : store.getDates().at(-1) ?? null;

  const historyBySymbol = new Map<string, QuarterlyStatementRecord[]>();
  for (const row of universe.rows) {
    if (!row.hasFundamentalData) continue;
    const ledger = vault.getCompanyLedger(row.symbol);
    if (ledger?.records?.length) {
      historyBySymbol.set(row.symbol.toUpperCase(), ledger.records);
    }
  }

  const full = scoreQuarterlyReportUniverse(universe.rows, {
    asOfDate,
    sessionMode,
    benchmarkFdRatePct,
    liveLtpBySymbol: options.liveLtpBySymbol ?? undefined,
    historyBySymbol,
  });

  const qFilter = (options.quarter ?? 'ALL').toUpperCase();
  const sFilter = (options.sector ?? 'ALL').trim().toLowerCase();
  const vFilter = (options.verdict ?? 'ALL').trim().toLowerCase();
  const search = (options.search ?? '').trim().toLowerCase();

  const filtered = full.rows.filter((r) => {
    if (qFilter !== 'ALL' && r.quarter.toUpperCase() !== qFilter) return false;
    if (sFilter !== 'all' && r.sector.toLowerCase() !== sFilter) return false;
    if (vFilter !== 'all' && r.verdict.toLowerCase() !== vFilter) return false;
    if (
      search &&
      !r.symbol.toLowerCase().includes(search) &&
      !r.companyName.toLowerCase().includes(search) &&
      !r.sector.toLowerCase().includes(search)
    ) {
      return false;
    }
    return true;
  });

  return {
    ...full,
    rows: filtered,
  };
}
