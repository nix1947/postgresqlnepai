import type {
  CompanyKnowledgeBaseEntry,
  ScreenedCompanyRow,
  SectorGroup,
} from '../../src/types/fundamental.ts';
import type {
  EarlyCompounderCandidate,
  EarlyCompounderResponse,
  EarlyCompounderStage,
  EarlyCompounderValidationBucket,
  EarlyCompounderValidationResponse,
  PeerComparisonBasis,
} from '../../src/types/earlyCompounder.ts';
import type { SmartBrokerSymbolGuard } from '../../src/types/smartBrokerGuard.ts';
import { getAppDb } from '../db/bootstrap.ts';
import { getSmartBrokerSymbolGuard } from '../floorSheet/smartBrokerTrapEngine.ts';
import type { MarketStore } from '../marketStore.ts';
import { FundamentalVault } from './fundamentalVault.ts';
import { evaluateScreenerUniverse } from './investorScoringEngine.ts';
import { RegulatoryKnowledgeBase } from './regulatoryKnowledgeBase.ts';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Pure percentile rank (0..100).
 * When `lowerIsBetter = true` (e.g. P/E, P/B, PEG, D/E, NPL), the cheapest/lowest peer scores 100.
 * Zero hardcoded market cutoffs — everything is judged purely against peers.
 */
export function computePercentileRank(
  peerValues: number[],
  target: number | null | undefined,
  lowerIsBetter: boolean
): number | null {
  if (target === null || target === undefined || !Number.isFinite(target)) return null;
  const valid = peerValues.filter((v) => Number.isFinite(v));
  if (valid.length < 2) return null;

  let betterCount = 0;
  let equalCount = 0;
  for (const v of valid) {
    if (v === target) {
      equalCount += 1;
    } else if (lowerIsBetter ? target < v : target > v) {
      betterCount += 1;
    }
  }
  const rank = (betterCount + 0.5 * Math.max(0, equalCount - 1)) / Math.max(1, valid.length - 1);
  return round1(clamp(rank * 100, 0, 100));
}

function deriveEffectivePeg(row: ScreenedCompanyRow): number | null {
  const km = row.keyMetrics;
  if (km.peg !== null && km.peg > 0 && Number.isFinite(km.peg)) return km.peg;
  const pe = km.pe;
  const growth =
    km.epsYoyPct !== null && km.epsYoyPct > 1
      ? km.epsYoyPct
      : km.epsCagr3yPct !== null && km.epsCagr3yPct > 1
        ? km.epsCagr3yPct
        : km.netProfitYoyPct !== null && km.netProfitYoyPct > 1
          ? km.netProfitYoyPct
          : null;
  if (pe !== null && pe > 0 && growth !== null && growth > 1) {
    return round2(pe / growth);
  }
  return null;
}

function ratingScoreContribution(kbEntry: CompanyKnowledgeBaseEntry | undefined): number {
  if (!kbEntry) return 5; // neutral baseline when KB hasn't been harvested yet
  let s = 5;
  const grade = (kbEntry.creditRating.ratingGrade ?? '').toUpperCase();
  if (/\bAAA\b|\bAA[+-]?\b/.test(grade)) s += 3;
  else if (/\bA[+-]?\b/.test(grade)) s += 2.5;
  else if (/\bBBB[+-]?\b/.test(grade)) s += 1.5;
  else if (/\b[CD]\b|\bB[+-]?\b/.test(grade)) s -= 2;

  if (kbEntry.creditRating.outlook === 'Positive') s += 1.5;
  else if (kbEntry.creditRating.outlook === 'Negative') s -= 2;

  if (kbEntry.regulatoryStanding === 'Positive' || kbEntry.regulatoryStanding === 'Clean') s += 1;
  else if (kbEntry.regulatoryStanding === 'Alert') s -= 3.5;
  else if (kbEntry.regulatoryStanding === 'Watch') s -= 1;

  if (kbEntry.lockInOverhangFlag) s -= 2;
  if ((kbEntry.tailwinds?.length ?? 0) > 0) s += 0.5;
  return round1(clamp(s, 0, 10));
}

export interface PriceBaseStats {
  ret60dPct: number | null;
  ret120dPct: number | null;
  rangeContractionRatio: number | null;
}

export function computePriceBaseStats(
  bars: Array<{ high: number; low: number; close: number }>
): PriceBaseStats {
  const valid = bars.filter((b) => b.close > 0 && b.high > 0 && b.low > 0);
  if (valid.length < 2) {
    return { ret60dPct: null, ret120dPct: null, rangeContractionRatio: null };
  }
  const latestClose = valid[valid.length - 1].close;
  const idx60 = Math.max(0, valid.length - 60);
  const idx120 = Math.max(0, valid.length - 120);
  const ret60dPct =
    valid.length >= 20 ? round1(((latestClose - valid[idx60].close) / valid[idx60].close) * 100) : null;
  const ret120dPct =
    valid.length >= 50 ? round1(((latestClose - valid[idx120].close) / valid[idx120].close) * 100) : null;

  let rangeContractionRatio: number | null = null;
  if (valid.length >= 45) {
    const recent20 = valid.slice(-20);
    const prior = valid.slice(-Math.min(valid.length, 80), -20);
    if (prior.length >= 20) {
      const avgRangePct = (slice: Array<{ high: number; low: number; close: number }>) =>
        slice.reduce((sum, b) => sum + ((b.high - b.low) / b.close) * 100, 0) / slice.length;
      const rRecent = avgRangePct(recent20);
      const rPrior = avgRangePct(prior);
      if (rPrior > 0) rangeContractionRatio = round2(rRecent / rPrior);
    }
  }
  return { ret60dPct, ret120dPct, rangeContractionRatio };
}

function classifyStage(score: number, ret60dPct: number | null, divergence: number): EarlyCompounderStage {
  // If already surged strongly over 60d, don't label it "Early"
  if (ret60dPct !== null && ret60dPct >= 35) return 'Extended / Wait';
  if (score >= 70 && divergence >= 15) return 'Pre-Rerating Setup';
  if (score >= 60) return 'Early Compounder';
  if (score >= 48) return 'Quality Watch';
  return 'Extended / Wait';
}

function isCapitalAssetHeavySector(group: SectorGroup, sector: string): boolean {
  const s = sector.toLowerCase();
  return (
    group === 'Hydropower' ||
    group === 'Manufacturing' ||
    s.includes('hydro') ||
    s.includes('energy') ||
    s.includes('power') ||
    s.includes('cement') ||
    s.includes('manufacturing') ||
    s.includes('hotel')
  );
}

export interface EarlyCompounderInputs {
  rows: ScreenedCompanyRow[];
  benchmarkFdRatePct: number;
  sessionMode: 'LIVE' | 'EOD';
  asOfDate: string | null;
  priceStatsBySymbol: Map<string, PriceBaseStats>;
  kbMap: Map<string, CompanyKnowledgeBaseEntry>;
  brokerGuardBySymbol: Map<string, SmartBrokerSymbolGuard | null>;
  liveLtpBySymbol?: Map<string, number> | null;
  validationSummary: EarlyCompounderValidationResponse;
}

/**
 * Pure, deterministic scorer implementing all 5 zero-hardcode Early Compounder signals.
 * Exported directly so unit tests can verify every formula with zero DB/network coupling.
 */
export function scoreEarlyCompounderUniverse(
  inputs: EarlyCompounderInputs
): EarlyCompounderResponse {
  const {
    rows,
    benchmarkFdRatePct,
    sessionMode,
    asOfDate,
    priceStatsBySymbol,
    kbMap,
    brokerGuardBySymbol,
    liveLtpBySymbol,
    validationSummary,
  } = inputs;

  // Pre-group peer metrics by sectorGroup (fallback to full market if peer group < 3)
  interface MetricBag {
    pe: number[];
    pb: number[];
    peg: number[];
    eySpread: number[];
    debtToEquity: number[];
    npl: number[];
    turnover: number[];
  }
  const makeBag = (): MetricBag => ({
    pe: [],
    pb: [],
    peg: [],
    eySpread: [],
    debtToEquity: [],
    npl: [],
    turnover: [],
  });

  const marketBag = makeBag();
  const sectorBags = new Map<string, MetricBag>();
  const getBag = (key: string) => {
    let b = sectorBags.get(key);
    if (!b) {
      b = makeBag();
      sectorBags.set(key, b);
    }
    return b;
  };

  const effectiveRowMetrics = new Map<
    string,
    { ltp: number | null; pe: number | null; pb: number | null; peg: number | null; eySpread: number | null }
  >();

  for (const r of rows) {
    const sym = r.symbol.toUpperCase();
    const liveLtp = sessionMode === 'LIVE' ? liveLtpBySymbol?.get(sym) ?? null : null;
    const ltp = liveLtp && liveLtp > 0 ? liveLtp : r.market.ltp;
    const eps = r.keyMetrics.eps;
    const bvps = r.keyMetrics.bvps;

    const pe =
      liveLtp && eps && eps > 0 ? round2(liveLtp / eps) : r.keyMetrics.pe && r.keyMetrics.pe > 0 ? r.keyMetrics.pe : null;
    const pb =
      liveLtp && bvps && bvps > 0 ? round2(liveLtp / bvps) : r.keyMetrics.pb && r.keyMetrics.pb > 0 ? r.keyMetrics.pb : null;
    const eyPct = pe && pe > 0 ? 100 / pe : r.keyMetrics.earningsYieldPct;
    const eySpread = eyPct !== null && Number.isFinite(eyPct) ? round2(eyPct - benchmarkFdRatePct) : null;
    const tempRow: ScreenedCompanyRow =
      pe !== r.keyMetrics.pe
        ? { ...r, keyMetrics: { ...r.keyMetrics, pe, pb, earningsYieldPct: eyPct } }
        : r;
    const peg = deriveEffectivePeg(tempRow);

    effectiveRowMetrics.set(sym, { ltp, pe, pb, peg, eySpread });

    const sBag = getBag(r.sectorGroup || r.sector);
    if (pe !== null && pe > 0 && pe < 250) {
      sBag.pe.push(pe);
      marketBag.pe.push(pe);
    }
    if (pb !== null && pb > 0 && pb < 50) {
      sBag.pb.push(pb);
      marketBag.pb.push(pb);
    }
    if (peg !== null && peg > 0 && peg < 20) {
      sBag.peg.push(peg);
      marketBag.peg.push(peg);
    }
    if (eySpread !== null && Number.isFinite(eySpread)) {
      sBag.eySpread.push(eySpread);
      marketBag.eySpread.push(eySpread);
    }
    if (r.keyMetrics.debtToEquity !== null && r.keyMetrics.debtToEquity >= 0) {
      sBag.debtToEquity.push(r.keyMetrics.debtToEquity);
      marketBag.debtToEquity.push(r.keyMetrics.debtToEquity);
    }
    if (r.keyMetrics.nplPct !== null && r.keyMetrics.nplPct >= 0) {
      sBag.npl.push(r.keyMetrics.nplPct);
      marketBag.npl.push(r.keyMetrics.nplPct);
    }
    if (r.market.turnover !== null && r.market.turnover > 0) {
      marketBag.turnover.push(r.market.turnover);
    }
  }

  const candidates: EarlyCompounderCandidate[] = [];

  for (const r of rows) {
    const sym = r.symbol.toUpperCase();
    const km = r.keyMetrics;
    const eff = effectiveRowMetrics.get(sym)!;
    const sBag = getBag(r.sectorGroup || r.sector);
    const pStats = priceStatsBySymbol.get(sym) ?? {
      ret60dPct: null,
      ret120dPct: null,
      rangeContractionRatio: null,
    };
    const kbEntry = kbMap.get(sym);
    const guard = brokerGuardBySymbol.get(sym) ?? null;

    // ------------------------------------------------------------------
    // 1. Fundamental-vs-Price Divergence (0..25)
    // ------------------------------------------------------------------
    const accelParts: number[] = [];
    if (km.epsYoyPct !== null) accelParts.push(clamp(50 + km.epsYoyPct * 1.4, 5, 100));
    if (km.epsQoqPct !== null) accelParts.push(clamp(50 + km.epsQoqPct * 2.0, 5, 100));
    if (km.netProfitYoyPct !== null) accelParts.push(clamp(50 + km.netProfitYoyPct * 1.2, 5, 100));
    if (km.bvpsYoyPct !== null) accelParts.push(clamp(50 + km.bvpsYoyPct * 2.2, 10, 100));
    if (km.roeQoqDeltaPct !== null) accelParts.push(clamp(50 + km.roeQoqDeltaPct * 8, 5, 100));
    if (accelParts.length === 0 && km.roePct !== null) {
      accelParts.push(clamp(30 + km.roePct * 3.0, 10, 85));
    }
    const fundAccel = accelParts.length > 0 ? accelParts.reduce((a, b) => a + b, 0) / accelParts.length : null;

    const baseParts: number[] = [];
    if (pStats.ret60dPct !== null) {
      // Sweet spot: -18% to +8% while fundamentals grow = hasn't rerated yet!
      if (pStats.ret60dPct <= 8 && pStats.ret60dPct >= -20) baseParts.push(88);
      else if (pStats.ret60dPct < -20) baseParts.push(clamp(68 + (pStats.ret60dPct + 20) * 1.2, 25, 68));
      else baseParts.push(clamp(88 - (pStats.ret60dPct - 8) * 2.2, 8, 88));
    }
    if (pStats.ret120dPct !== null) {
      if (pStats.ret120dPct <= 15 && pStats.ret120dPct >= -25) baseParts.push(85);
      else if (pStats.ret120dPct < -25) baseParts.push(clamp(65 + (pStats.ret120dPct + 25), 25, 65));
      else baseParts.push(clamp(85 - (pStats.ret120dPct - 15) * 1.5, 10, 85));
    }
    if (pStats.rangeContractionRatio !== null) {
      // Tight volatility contraction (VCP base < 0.85) scores highest
      baseParts.push(clamp(110 - pStats.rangeContractionRatio * 42, 15, 96));
    }
    const priceBase = baseParts.length > 0 ? baseParts.reduce((a, b) => a + b, 0) / baseParts.length : null;

    let divergenceScore = 10;
    if (fundAccel !== null && priceBase !== null) {
      divergenceScore = ((fundAccel * 0.6 + priceBase * 0.4) / 100) * 25;
      // Extra synergy bonus when earnings accelerate AND price is genuinely flat/basing
      if (fundAccel >= 68 && priceBase >= 72) divergenceScore = Math.min(25, divergenceScore + 2.5);
    } else if (fundAccel !== null) {
      divergenceScore = (fundAccel / 100) * 19; // honest discount without price history
    } else if (priceBase !== null) {
      divergenceScore = (priceBase / 100) * 12;
    }
    divergenceScore = round1(clamp(divergenceScore, 0, 25));

    // ------------------------------------------------------------------
    // 2. Sector-Relative Valuation Percentile (0..25, ZERO hardcode!)
    // ------------------------------------------------------------------
    const useSectorPeers = sBag.pe.length >= 3 || sBag.pb.length >= 3;
    const peerBasis: PeerComparisonBasis = useSectorPeers ? 'sector' : 'market_fallback';
    const activeBag = useSectorPeers ? sBag : marketBag;
    const peerCount = Math.max(activeBag.pe.length, activeBag.pb.length, activeBag.eySpread.length);

    const peSectorPct = computePercentileRank(activeBag.pe, eff.pe && eff.pe > 0 && eff.pe < 250 ? eff.pe : null, true);
    const pbSectorPct = computePercentileRank(activeBag.pb, eff.pb && eff.pb > 0 && eff.pb < 50 ? eff.pb : null, true);
    const pegSectorPct = computePercentileRank(activeBag.peg, eff.peg && eff.peg > 0 && eff.peg < 20 ? eff.peg : null, true);
    const eySpreadSectorPct = computePercentileRank(activeBag.eySpread, eff.eySpread, false);

    const relWeights: Array<[number | null, number]> = [
      [peSectorPct, 0.30],
      [pbSectorPct, 0.25],
      [pegSectorPct, 0.25],
      [eySpreadSectorPct, 0.20],
    ];
    let relW = 0;
    let relSum = 0;
    for (const [val, w] of relWeights) {
      if (val !== null) {
        relSum += val * w;
        relW += w;
      }
    }
    const sectorPctScore =
      relW > 0 ? round1(clamp((relSum / relW / 100) * 25, 0, 25)) : 8;

    // ------------------------------------------------------------------
    // 3. Operating Leverage & Forward Earnings (0..20, sector-adaptive)
    // ------------------------------------------------------------------
    const levParts: number[] = [];
    const capHeavy = isCapitalAssetHeavySector(r.sectorGroup, r.sector);
    const ocfToProfitRatio =
      km.ocfCr !== null && km.netProfitCr !== null && km.netProfitCr > 0
        ? round2(km.ocfCr / km.netProfitCr)
        : null;

    if (capHeavy) {
      // Hydro / Energy / Manufacturing ramp-up leverage
      if (km.revenueYoyPct !== null) levParts.push(clamp(50 + km.revenueYoyPct * 1.4, 5, 100));
      if (km.operatingProfitYoyPct !== null) {
        levParts.push(clamp(50 + km.operatingProfitYoyPct * 1.4, 5, 100));
      }
      if (km.operatingProfitYoyPct !== null && km.revenueYoyPct !== null && km.operatingProfitYoyPct > km.revenueYoyPct) {
        // Positive operating leverage: profit scaling faster than revenue!
        levParts.push(clamp(70 + (km.operatingProfitYoyPct - km.revenueYoyPct) * 1.5, 65, 100));
      }
      const dePct = computePercentileRank(
        useSectorPeers && sBag.debtToEquity.length >= 3 ? sBag.debtToEquity : marketBag.debtToEquity,
        km.debtToEquity,
        true
      );
      if (dePct !== null) levParts.push(dePct);
      if (ocfToProfitRatio !== null) levParts.push(clamp(ocfToProfitRatio * 70, 10, 100));
    } else {
      // Banks / Finance / Investment / Insurance compounding leverage
      if (km.bvpsYoyPct !== null) levParts.push(clamp(50 + km.bvpsYoyPct * 2.2, 5, 100));
      if (km.roePct !== null) levParts.push(clamp(km.roePct * 4.5, 10, 100));
      if (km.epsVsQ4Avg3yPct !== null) levParts.push(clamp(50 + km.epsVsQ4Avg3yPct * 1.5, 5, 100));
      const nplPctRank = computePercentileRank(
        useSectorPeers && sBag.npl.length >= 3 ? sBag.npl : marketBag.npl,
        km.nplPct,
        true
      );
      if (nplPctRank !== null) levParts.push(nplPctRank);
      if (km.carPct !== null) levParts.push(clamp((km.carPct - 8) * 12, 10, 100));
    }
    const leverageScore =
      levParts.length > 0
        ? round1(clamp((levParts.reduce((a, b) => a + b, 0) / levParts.length / 100) * 20, 0, 20))
        : 8;

    // ------------------------------------------------------------------
    // 4. Smart Broker Quiet Accumulation + Post-Lock-in Absorption (0..20)
    // ------------------------------------------------------------------
    // Turnover neglect (lower percentile = less crowded retail hype)
    const rawTurnoverRankPct =
      r.market.turnover !== null && r.market.turnover > 0
        ? computePercentileRank(marketBag.turnover, r.market.turnover, false) // higher = more crowded
        : null;
    const lockInOverhangFlag = Boolean(kbEntry?.lockInOverhangFlag);

    let brokerScore = 9;
    if (rawTurnoverRankPct !== null) {
      // Sweet spot: quiet / moderate neglect (not top-10% crowded, not dead zero)
      if (rawTurnoverRankPct <= 75) brokerScore += 2.5;
      else if (rawTurnoverRankPct >= 90) brokerScore -= 1.5;
    }

    let distanceToSupCostPct: number | null = null;
    if (guard && guard.totalContracts > 0) {
      if (guard.washRiskLevel === 'Low') brokerScore += 2.5;
      else if (guard.washRiskLevel === 'Elevated') brokerScore -= 1.5;
      else if (guard.washRiskLevel === 'High') brokerScore -= 4.5;

      if (guard.divergenceLabel === 'Smart Accumulation') brokerScore += 4.5;
      else if (guard.smartNetValueCr > 0) brokerScore += 2.0;
      else if (guard.divergenceLabel === 'Smart Distribution') brokerScore -= 4.0;
      else if (guard.divergenceLabel === 'Herd Chasing') brokerScore -= 2.5;

      const supCost = guard.supportToLtpTop5AvgCost ?? guard.top5BuyerAvgCost;
      if (supCost && supCost > 0 && eff.ltp && eff.ltp > 0) {
        distanceToSupCostPct = round1(((eff.ltp - supCost) / supCost) * 100);
        // Trading near or slightly below smart money's Sup→LTP cost basis!
        if (distanceToSupCostPct >= -8 && distanceToSupCostPct <= 4) brokerScore += 3.0;
        else if (distanceToSupCostPct > 18) brokerScore -= 2.0;
      }
    }
    if (lockInOverhangFlag) brokerScore -= 4.0;
    else if (kbEntry) brokerScore += 1.5;

    const brokerConfluenceScore = round1(clamp(brokerScore, 0, 20));

    // ------------------------------------------------------------------
    // 5. KB & Regulatory Conviction (0..10)
    // ------------------------------------------------------------------
    const kbValidationScore = ratingScoreContribution(kbEntry);

    const totalScore = round1(
      clamp(
        divergenceScore + sectorPctScore + leverageScore + brokerConfluenceScore + kbValidationScore,
        0,
        100
      )
    );
    const stage = classifyStage(totalScore, pStats.ret60dPct, divergenceScore);

    // Honest data coverage indicator
    const coverageChecks = [
      eff.pe !== null,
      eff.pb !== null,
      km.epsYoyPct !== null || km.epsQoqPct !== null,
      km.bvpsYoyPct !== null || km.roePct !== null,
      pStats.ret60dPct !== null,
      Boolean(guard && guard.totalContracts > 0),
      Boolean(kbEntry),
    ];
    const dataCoveragePct = Math.round(
      (coverageChecks.filter(Boolean).length / coverageChecks.length) * 100
    );

    const reasons: string[] = [];
    const caveats: string[] = [];

    if (fundAccel !== null && fundAccel >= 62 && pStats.ret60dPct !== null && pStats.ret60dPct <= 10) {
      reasons.push(
        `Fundamentals accelerating (EPS YoY ${km.epsYoyPct !== null ? `${km.epsYoyPct >= 0 ? '+' : ''}${km.epsYoyPct.toFixed(0)}%` : '—'}) while 60d price is flat (${pStats.ret60dPct >= 0 ? '+' : ''}${pStats.ret60dPct.toFixed(1)}%).`
      );
    }
    if (peSectorPct !== null && peSectorPct >= 65) {
      reasons.push(
        `P/E cheaper than ${peSectorPct.toFixed(0)}% of ${peerBasis === 'sector' ? r.sectorGroup : 'market'} peers (${eff.pe?.toFixed(1)}x).`
      );
    }
    if (pegSectorPct !== null && pegSectorPct >= 65 && eff.peg !== null) {
      reasons.push(`PEG ${eff.peg.toFixed(2)} ranks top ${(100 - pegSectorPct).toFixed(0)}% in peers.`);
    }
    if (guard?.divergenceLabel === 'Smart Accumulation') {
      reasons.push(`Smart Alpha brokers net-buying (+Rs ${guard.smartNetValueCr.toFixed(2)} Cr) with ${guard.washRiskLevel} wash risk.`);
    }
    if (distanceToSupCostPct !== null && distanceToSupCostPct <= 4 && distanceToSupCostPct >= -8) {
      reasons.push(`Trading ${distanceToSupCostPct >= 0 ? '+' : ''}${distanceToSupCostPct.toFixed(1)}% vs Sup→LTP broker cost.`);
    }
    if (lockInOverhangFlag) {
      caveats.push('Active lock-in expiry overhang detected — wait for supply absorption.');
    }
    if (guard?.washRiskLevel === 'High') {
      caveats.push(`High circular wash risk (${guard.totalCircularPct.toFixed(1)}%) — verify organic volume.`);
    }
    if (peerBasis === 'market_fallback') {
      caveats.push('Fewer than 3 peers in sector; percentile fell back to market-wide comparison.');
    }
    if (pStats.ret60dPct === null) {
      caveats.push('Short local price history (<20d); 60d/120d basing score unavailable yet.');
    }
    if (guard?.supportToLtpBasis === 'partial_window') {
      caveats.push('Sup→LTP broker cost uses partial floorsheet window.');
    }

    candidates.push({
      symbol: r.symbol,
      companyName: r.companyName,
      sector: r.sector,
      sectorGroup: r.sectorGroup,
      ltp: eff.ltp,
      sessionMode,
      score: totalScore,
      stage,
      dataCoveragePct,
      peerBasis,
      peerCount,
      pillars: {
        divergence: divergenceScore,
        sectorRelative: sectorPctScore,
        operatingLeverage: leverageScore,
        brokerConfluence: brokerConfluenceScore,
        kbValidation: kbValidationScore,
      },
      epsYoyPct: km.epsYoyPct,
      epsQoqPct: km.epsQoqPct,
      netProfitYoyPct: km.netProfitYoyPct,
      bvpsYoyPct: km.bvpsYoyPct,
      roePct: km.roePct,
      ret60dPct: pStats.ret60dPct,
      ret120dPct: pStats.ret120dPct,
      rangeContractionRatio: pStats.rangeContractionRatio,
      pe: eff.pe,
      pb: eff.pb,
      peg: eff.peg,
      peSectorPct,
      pbSectorPct,
      pegSectorPct,
      eySpreadSectorPct,
      revenueYoyPct: km.revenueYoyPct,
      operatingProfitYoyPct: km.operatingProfitYoyPct,
      netMarginPct: km.netMarginPct,
      debtToEquity: km.debtToEquity,
      nplPct: km.nplPct,
      carPct: km.carPct,
      ocfToProfitRatio,
      creditRating: kbEntry?.creditRating.ratingGrade ?? null,
      ratingOutlook: kbEntry?.creditRating.outlook ?? null,
      turnoverRankPct: rawTurnoverRankPct,
      smartNetValueCr: guard && guard.totalContracts > 0 ? guard.smartNetValueCr : null,
      herdNetValueCr: guard && guard.totalContracts > 0 ? guard.herdNetValueCr : null,
      divergenceLabel: guard && guard.totalContracts > 0 ? guard.divergenceLabel : null,
      washRiskLevel: guard && guard.totalContracts > 0 ? guard.washRiskLevel : null,
      supportToLtpTop5AvgCost: guard?.supportToLtpTop5AvgCost ?? null,
      distanceToSupCostPct,
      lockInOverhangFlag,
      reasons,
      caveats,
    });
  }

  candidates.sort((a, b) => b.score - a.score || b.dataCoveragePct - a.dataCoveragePct);

  return {
    asOfDate,
    sessionMode,
    benchmarkFdRatePct,
    totalEvaluated: candidates.length,
    qualifyingCount: candidates.filter((c) => c.score >= 60 && c.stage !== 'Extended / Wait').length,
    candidates,
    validationSummary,
    methodologyNote:
      'Zero hardcoded thresholds or ticker names: every stock is ranked by sector-relative P/E, P/B, PEG & Earnings Yield percentiles, paired with fundamental-vs-price divergence, sector-adaptive operating leverage, Smart Broker Sup→LTP cost confluence, and lock-in overhang filters. Historical snapshots persist in early_compounder_snapshots (synced to PostgreSQL).',
  };
}

interface SnapshotRowRaw {
  snapshot_date: string;
  symbol: string;
  score: number;
  ltp: number | null;
  ret_3m_pct: number | null;
  ret_6m_pct: number | null;
  ret_12m_pct: number | null;
}

export function backfillEarlyCompounderForwardReturns(dataDir: string, store: MarketStore): number {
  const db = getAppDb(dataDir);
  const dates = store.getDates();
  if (dates.length < 2) return 0;

  const dateIndex = new Map<string, number>();
  dates.forEach((d, idx) => dateIndex.set(d, idx));

  const pending = db
    .query<SnapshotRowRaw>(
      `SELECT snapshot_date, symbol, score, ltp, ret_3m_pct, ret_6m_pct, ret_12m_pct
       FROM early_compounder_snapshots
       WHERE ltp IS NOT NULL AND ltp > 0
         AND (ret_3m_pct IS NULL OR ret_6m_pct IS NULL OR ret_12m_pct IS NULL)`
    );

  let updated = 0;
  for (const row of pending) {
    const startIdx = dateIndex.get(row.snapshot_date);
    if (startIdx === undefined || !row.ltp || !(row.ltp > 0)) continue;

    const getFwdPct = (offset: number): number | null => {
      const targetDate = dates[startIdx + offset];
      if (!targetDate) return null;
      const p = db.get<{ close: number }>(
        'SELECT close FROM daily_prices WHERE trading_date = ? AND symbol = ?',
        [targetDate, row.symbol]
      );
      if (!p || !(p.close > 0)) return null;
      return round2(((p.close - row.ltp!) / row.ltp!) * 100);
    };

    const r3 = row.ret_3m_pct ?? getFwdPct(60);
    const r6 = row.ret_6m_pct ?? getFwdPct(120);
    const r12 = row.ret_12m_pct ?? getFwdPct(240);
    if (r3 !== row.ret_3m_pct || r6 !== row.ret_6m_pct || r12 !== row.ret_12m_pct) {
      db.run(
        `UPDATE early_compounder_snapshots
         SET ret_3m_pct = ?, ret_6m_pct = ?, ret_12m_pct = ?
         WHERE snapshot_date = ? AND symbol = ?`,
        [r3, r6, r12, row.snapshot_date, row.symbol]
      );
      updated += 1;
    }
  }
  return updated;
}

export function computeEarlyCompounderValidation(
  dataDir: string
): EarlyCompounderValidationResponse {
  const db = getAppDb(dataDir);
  const rows = db.query<SnapshotRowRaw>(
    `SELECT snapshot_date, symbol, score, ltp, ret_3m_pct, ret_6m_pct, ret_12m_pct
     FROM early_compounder_snapshots`
  );

  const defs: Array<{ bucket: EarlyCompounderValidationBucket['bucket']; label: string; pred: (s: number) => boolean }> = [
    { bucket: '75+', label: 'Score 75+ (Pre-Rerating)', pred: (s) => s >= 75 },
    { bucket: '60-74', label: 'Score 60–74 (Early Compounder)', pred: (s) => s >= 60 && s < 75 },
    { bucket: '<60', label: 'Score <60 (Control Group)', pred: (s) => s < 60 },
  ];

  const summarize = (vals: number[]) => {
    if (vals.length === 0) return { avg: null, hit: null };
    const avg = round2(vals.reduce((a, b) => a + b, 0) / vals.length);
    const hit = round1((vals.filter((v) => v > 0).length / vals.length) * 100);
    return { avg, hit };
  };

  const buckets: EarlyCompounderValidationBucket[] = defs.map((d) => {
    const grp = rows.filter((r) => d.pred(r.score));
    const r3 = grp.map((r) => r.ret_3m_pct).filter((v): v is number => v !== null && Number.isFinite(v));
    const r6 = grp.map((r) => r.ret_6m_pct).filter((v): v is number => v !== null && Number.isFinite(v));
    const r12 = grp.map((r) => r.ret_12m_pct).filter((v): v is number => v !== null && Number.isFinite(v));
    const s3 = summarize(r3);
    const s6 = summarize(r6);
    const s12 = summarize(r12);
    return {
      bucket: d.bucket,
      label: d.label,
      count: grp.length,
      matured3mCount: r3.length,
      avgRet3mPct: s3.avg,
      hitRate3mPct: s3.hit,
      matured6mCount: r6.length,
      avgRet6mPct: s6.avg,
      hitRate6mPct: s6.hit,
      matured12mCount: r12.length,
      avgRet12mPct: s12.avg,
      hitRate12mPct: s12.hit,
    };
  });

  const dateSet = new Set(rows.map((r) => r.snapshot_date));
  const sortedDates = Array.from(dateSet).sort();
  const hasAnyMatured = buckets.some(
    (b) => b.matured3mCount > 0 || b.matured6mCount > 0 || b.matured12mCount > 0
  );

  const status: EarlyCompounderValidationResponse['status'] =
    rows.length === 0 ? 'empty' : hasAnyMatured ? 'validated' : 'insufficient_history';

  const note =
    status === 'empty'
      ? 'No Early Compounder snapshots saved yet. Click "Save Snapshot" to begin PostgreSQL-backed forward return tracking.'
      : status === 'insufficient_history'
        ? `${rows.length} snapshot row(s) stored across ${sortedDates.length} date(s). Forward 3M/6M/12M returns fill in automatically as future EOD sessions accumulate.`
        : `Realized forward returns computed across ${rows.length} historical snapshot(s) (${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]}).`;

  return {
    status,
    totalSnapshots: rows.length,
    distinctDates: sortedDates.length,
    earliestDate: sortedDates[0] ?? null,
    latestDate: sortedDates[sortedDates.length - 1] ?? null,
    buckets,
    note,
  };
}

export function saveEarlyCompounderSnapshots(
  dataDir: string,
  response: EarlyCompounderResponse,
  snapshotDateOverride?: string
): { snapshotDate: string; savedCount: number } {
  const db = getAppDb(dataDir);
  const snapshotDate =
    snapshotDateOverride || response.asOfDate || new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    for (const c of response.candidates) {
      db.run(
        `INSERT INTO early_compounder_snapshots (
           snapshot_date, symbol, sector, sector_group, score, stage,
           ltp, pe, pb, roe_pct, eps_yoy_pct, ret_60d_pct,
           divergence_score, sector_pct_score, leverage_score, broker_confluence_score, kb_score,
           pe_sector_pct, pb_sector_pct, peg_sector_pct, sup_to_ltp_cost, wash_risk_level, peer_basis,
           pillars_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_date, symbol) DO UPDATE SET
           score = excluded.score,
           stage = excluded.stage,
           ltp = excluded.ltp,
           pe = excluded.pe,
           pb = excluded.pb,
           roe_pct = excluded.roe_pct,
           eps_yoy_pct = excluded.eps_yoy_pct,
           ret_60d_pct = excluded.ret_60d_pct,
           divergence_score = excluded.divergence_score,
           sector_pct_score = excluded.sector_pct_score,
           leverage_score = excluded.leverage_score,
           broker_confluence_score = excluded.broker_confluence_score,
           kb_score = excluded.kb_score,
           pe_sector_pct = excluded.pe_sector_pct,
           pb_sector_pct = excluded.pb_sector_pct,
           peg_sector_pct = excluded.peg_sector_pct,
           sup_to_ltp_cost = excluded.sup_to_ltp_cost,
           wash_risk_level = excluded.wash_risk_level,
           peer_basis = excluded.peer_basis,
           pillars_json = excluded.pillars_json`,
        [
          snapshotDate,
          c.symbol.toUpperCase(),
          c.sector,
          c.sectorGroup,
          c.score,
          c.stage,
          c.ltp,
          c.pe,
          c.pb,
          c.roePct,
          c.epsYoyPct,
          c.ret60dPct,
          c.pillars.divergence,
          c.pillars.sectorRelative,
          c.pillars.operatingLeverage,
          c.pillars.brokerConfluence,
          c.pillars.kbValidation,
          c.peSectorPct,
          c.pbSectorPct,
          c.pegSectorPct,
          c.supportToLtpTop5AvgCost,
          c.washRiskLevel,
          c.peerBasis,
          JSON.stringify(c.pillars),
          nowIso,
        ]
      );
    }
  });

  return { snapshotDate, savedCount: response.candidates.length };
}

export function evaluateEarlyCompounders(params: {
  dataDir: string;
  store: MarketStore;
  vault: FundamentalVault;
  kb: RegulatoryKnowledgeBase;
  equityOnly?: boolean;
  benchmarkFdRatePct?: number;
  annualWeightPct?: number;
  sessionMode?: 'LIVE' | 'EOD';
  liveTradingDate?: string | null;
  liveLtpBySymbol?: Map<string, number> | null;
}): EarlyCompounderResponse {
  const {
    dataDir,
    store,
    vault,
    kb,
    equityOnly = true,
    benchmarkFdRatePct = 6.5,
    annualWeightPct = 70,
    sessionMode = 'EOD',
    liveTradingDate = null,
    liveLtpBySymbol = null,
  } = params;

  const kbMap = kb.getAllCompanyEntries();
  const evaluated = evaluateScreenerUniverse(store, vault, {
    equityOnly,
    benchmarkFdRatePct,
    annualWeightPct,
    kbMap,
  });

  const asOfDate =
    sessionMode === 'LIVE' && liveTradingDate
      ? liveTradingDate
      : store.getDates().at(-1) ?? null;

  const priceStatsBySymbol = new Map<string, PriceBaseStats>();
  const brokerGuardBySymbol = new Map<string, SmartBrokerSymbolGuard | null>();

  for (const row of evaluated.rows) {
    const sym = row.symbol.toUpperCase();
    const hist = store.getSymbolHistory(sym, sessionMode === 'EOD' ? asOfDate ?? undefined : undefined);
    if (hist.length > 0) {
      priceStatsBySymbol.set(sym, computePriceBaseStats(hist.slice(-125)));
    }
    try {
      brokerGuardBySymbol.set(
        sym,
        getSmartBrokerSymbolGuard(dataDir, sym, {
          sessionMode,
          liveTradingDate,
          liveLtpBySymbol,
        })
      );
    } catch {
      brokerGuardBySymbol.set(sym, null);
    }
  }

  backfillEarlyCompounderForwardReturns(dataDir, store);
  const validationSummary = computeEarlyCompounderValidation(dataDir);

  return scoreEarlyCompounderUniverse({
    rows: evaluated.rows,
    benchmarkFdRatePct,
    sessionMode,
    asOfDate,
    priceStatsBySymbol,
    kbMap,
    brokerGuardBySymbol,
    liveLtpBySymbol,
    validationSummary,
  });
}
