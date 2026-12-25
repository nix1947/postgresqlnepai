import type {
  QuarterlyStatementRecord,
  ScreenedCompanyRow,
  SectorGroup,
} from '../../src/types/fundamental.ts';
import type { PriceRow } from '../../src/types/market.ts';
import type {
  MarketCapCategory,
  OwnHistoricalValuationBand,
  QuarterlyCoreQualitySignal,
  QuarterlyDilutionSignal,
  QuarterlyHistoryPoint,
  QuarterlyInflectionSignal,
  QuarterlyReactionAndBrokerSignal,
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlySectorDrivers,
  QuarterlyValidationBucket,
  QuarterlyValidationResponse,
  QuarterlyVerdict,
} from '../../src/types/quarterlyReports.ts';
import type { SmartBrokerSymbolGuard } from '../../src/types/smartBrokerGuard.ts';
import { getAppDb } from '../db/bootstrap.ts';
import { getSmartBrokerSymbolGuard } from '../floorSheet/smartBrokerTrapEngine.ts';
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

function metricVal(rec: QuarterlyStatementRecord | undefined, key: keyof QuarterlyStatementRecord['metrics']): number | null {
  if (!rec) return null;
  const m = rec.metrics[key];
  return m && m.value !== null && m.value !== undefined && Number.isFinite(m.value) ? m.value : null;
}

function mapHistory(records: QuarterlyStatementRecord[] | undefined): QuarterlyHistoryPoint[] {
  if (!records || records.length === 0) return [];
  return records.slice(0, 6).map((r) => ({
    periodLabel: r.periodLabel,
    fiscalYear: r.fiscalYear,
    quarter: r.quarter,
    publicationDate: r.publicationDate,
    revenueCr: toCr(metricVal(r, 'revenue')),
    operatingProfitCr: toCr(metricVal(r, 'operatingProfit')),
    netProfitCr: toCr(metricVal(r, 'netProfit')),
    eps: metricVal(r, 'eps') !== null ? round2(metricVal(r, 'eps')!) : null,
    bvps: metricVal(r, 'bvps') !== null ? round2(metricVal(r, 'bvps')!) : null,
    roePct: metricVal(r, 'roePct') !== null ? round1(metricVal(r, 'roePct')!) : null,
    netMarginPct: metricVal(r, 'netProfitMarginPct') !== null ? round1(metricVal(r, 'netProfitMarginPct')!) : null,
    ocfCr: toCr(metricVal(r, 'operatingCashFlow')),
    nplPct: metricVal(r, 'nplPct') !== null ? round2(metricVal(r, 'nplPct')!) : null,
    carPct: metricVal(r, 'carPct') !== null ? round2(metricVal(r, 'carPct')!) : null,
  }));
}

/** 1) Core Profit vs One-Off Trap Detector */
export function computeCoreQualitySignal(row: ScreenedCompanyRow): QuarterlyCoreQualitySignal {
  const km = row.keyMetrics;
  const npYoy = km.netProfitYoyPct;
  const opYoy = km.operatingProfitYoyPct;
  const oneOffGapPct =
    npYoy !== null && opYoy !== null && Number.isFinite(npYoy) && Number.isFinite(opYoy)
      ? round1(npYoy - opYoy)
      : null;

  const ocfToProfitRatio =
    !isBfiOrMicro(row.sectorGroup) &&
    km.ocfCr !== null &&
    km.netProfitCr !== null &&
    km.netProfitCr > 0
      ? round2(km.ocfCr / km.netProfitCr)
      : null;

  // Sanity guard: Net Profit dramatically exceeding Operating Revenue flags non-operating gain or parsing mismatch
  if (
    km.revenueCr !== null &&
    km.revenueCr > 0 &&
    km.netProfitCr !== null &&
    km.netProfitCr > km.revenueCr * 1.15
  ) {
    return {
      flag: 'Data Anomaly',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Net Profit (${km.netProfitCr.toFixed(2)} Cr) > Op. Revenue (${km.revenueCr.toFixed(2)} Cr) — non-operating income or incomplete/mismatched filing parse.`,
    };
  }

  if (km.revenueCr === null || (!isBfiOrMicro(row.sectorGroup) && row.sectorGroup !== 'Insurance' && km.operatingProfitCr === null)) {
    return {
      flag: 'Unavailable',
      oneOffGapPct,
      ocfToProfitRatio,
      note:
        km.revenueCr === null
          ? 'Operating Revenue missing — cannot verify core earnings quality.'
          : 'Operating Profit missing — cannot rule out non-operating or one-off gains.',
    };
  }

  if (oneOffGapPct === null && ocfToProfitRatio === null) {
    return {
      flag: 'Unavailable',
      oneOffGapPct: null,
      ocfToProfitRatio: null,
      note: 'Core vs non-core comparison unavailable (missing Op. Profit YoY or OCF).',
    };
  }

  if (ocfToProfitRatio !== null && ocfToProfitRatio < 0) {
    return {
      flag: 'Cash-Flow Alert',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Profit positive tara Operating Cash Flow negative (OCF/NP ${ocfToProfitRatio}x) — cash conversion check garnuhos.`,
    };
  }

  if (oneOffGapPct !== null && oneOffGapPct >= 25 && (npYoy ?? 0) > 15) {
    return {
      flag: 'One-Off Risk',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Net Profit YoY Operating Profit bhanda +${oneOffGapPct}% le dherai uchhliyo — one-off gain / write-back check garnuhos.`,
    };
  }

  if (
    (opYoy !== null && opYoy > 5 && (oneOffGapPct === null || oneOffGapPct < 20)) &&
    (ocfToProfitRatio === null || ocfToProfitRatio >= 0.7)
  ) {
    return {
      flag: 'Core-Driven',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Core Operating Profit (${fmtSignedPct(opYoy)} YoY) le real earnings jump support gareko chha.`,
    };
  }

  return {
    flag: 'Mixed',
    oneOffGapPct,
    ocfToProfitRatio,
    note: 'Core operating profit ra net profit trend mixed chha; Vault ma line items hernus.',
  };
}

/** 2) Quarter-over-Quarter Inflection / Turnaround Detector */
export function computeInflectionSignal(
  records: QuarterlyStatementRecord[] | undefined
): QuarterlyInflectionSignal {
  if (!records || records.length < 2) {
    return {
      label: 'Insufficient History',
      periodsAnalyzed: records?.length ?? 0,
      revenueStreak: 0,
      epsStreak: 0,
      marginTrendDeltaPct: null,
      turnaroundFromLoss: false,
      note: 'Need at least 2–3 quarterly reports to detect acceleration or turnaround.',
    };
  }

  // Sort oldest -> newest, prefer same-type (interim quarters only or all if mixed)
  const interim = records.filter((r) => r.quarter === 'Q1' || r.quarter === 'Q2' || r.quarter === 'Q3' || r.quarter === 'Q4');
  const seq = (interim.length >= 2 ? interim : records)
    .slice(0, 6)
    .sort((a, b) => a.sortKey - b.sortKey);

  let revenueStreak = 0;
  let epsStreak = 0;
  let revNegStreak = 0;
  let epsNegStreak = 0;

  for (let i = seq.length - 1; i > 0; i--) {
    const rCur = metricVal(seq[i], 'revenue');
    const rPrev = metricVal(seq[i - 1], 'revenue');
    if (rCur !== null && rPrev !== null && rCur > rPrev) revenueStreak++;
    else break;
  }
  for (let i = seq.length - 1; i > 0; i--) {
    const eCur = metricVal(seq[i], 'eps');
    const ePrev = metricVal(seq[i - 1], 'eps');
    if (eCur !== null && ePrev !== null && eCur > ePrev) epsStreak++;
    else break;
  }
  for (let i = seq.length - 1; i > 0; i--) {
    const rCur = metricVal(seq[i], 'revenue');
    const rPrev = metricVal(seq[i - 1], 'revenue');
    if (rCur !== null && rPrev !== null && rCur < rPrev) revNegStreak++;
    else break;
  }
  for (let i = seq.length - 1; i > 0; i--) {
    const eCur = metricVal(seq[i], 'eps');
    const ePrev = metricVal(seq[i - 1], 'eps');
    if (eCur !== null && ePrev !== null && eCur < ePrev) epsNegStreak++;
    else break;
  }

  const first = seq[0];
  const last = seq[seq.length - 1];
  const prev = seq[seq.length - 2];

  const mFirst = metricVal(first, 'netProfitMarginPct');
  const mLast = metricVal(last, 'netProfitMarginPct');
  const marginTrendDeltaPct =
    mFirst !== null && mLast !== null ? round1(mLast - mFirst) : null;

  const npLast = metricVal(last, 'netProfit');
  const hadPriorLoss = seq.slice(0, -1).some((r) => {
    const np = metricVal(r, 'netProfit');
    return np !== null && np < 0;
  });
  const turnaroundFromLoss = hadPriorLoss && npLast !== null && npLast > 0;

  if (turnaroundFromLoss || (epsStreak >= 2 && (revenueStreak >= 2 || (marginTrendDeltaPct ?? 0) > 2))) {
    return {
      label: 'Turnaround Accelerating',
      periodsAnalyzed: seq.length,
      revenueStreak,
      epsStreak,
      marginTrendDeltaPct,
      turnaroundFromLoss,
      note: turnaroundFromLoss
        ? `Loss bata profit ma turnaround (${prev.periodLabel} → ${last.periodLabel}).`
        : `Last ${Math.max(epsStreak, revenueStreak)} quarters consecutive climb; margin ${marginTrendDeltaPct !== null ? fmtSignedPct(marginTrendDeltaPct) : '—'}.`,
    };
  }

  if (epsStreak >= 1 && revenueStreak >= 1 && (marginTrendDeltaPct === null || marginTrendDeltaPct >= 0)) {
    return {
      label: 'Steady Climb',
      periodsAnalyzed: seq.length,
      revenueStreak,
      epsStreak,
      marginTrendDeltaPct,
      turnaroundFromLoss: false,
      note: `Revenue ra EPS dubai latest quarter ma mathi badheko (${seq.length} quarters tracked).`,
    };
  }

  if (epsNegStreak >= 2 || (revNegStreak >= 2 && epsNegStreak >= 1)) {
    return {
      label: 'Decelerating',
      periodsAnalyzed: seq.length,
      revenueStreak,
      epsStreak,
      marginTrendDeltaPct,
      turnaroundFromLoss: false,
      note: `Consecutive ${Math.max(epsNegStreak, revNegStreak)} quarters slowdown dekhinchha.`,
    };
  }

  return {
    label: 'Mixed / Flat',
    periodsAnalyzed: seq.length,
    revenueStreak,
    epsStreak,
    marginTrendDeltaPct,
    turnaroundFromLoss: false,
    note: `No clear multi-quarter acceleration streak across ${seq.length} quarters.`,
  };
}

/** 3) Paid-Up Capital Dilution Check (Bonus/Right-Share Trap) */
export function computeDilutionSignal(
  row: ScreenedCompanyRow,
  records: QuarterlyStatementRecord[] | undefined
): QuarterlyDilutionSignal {
  const km = row.keyMetrics;
  let shareCapitalYoyPct: number | null = null;

  if (records && records.length >= 2) {
    const latest = records[0];
    const yoyPeer = records.find(
      (r) => r !== latest && r.quarter === latest.quarter && r.fiscalYear !== latest.fiscalYear
    );
    const capCur = metricVal(latest, 'shareCapital');
    const capPrev = metricVal(yoyPeer, 'shareCapital');
    if (capCur !== null && capPrev !== null && capPrev > 0) {
      shareCapitalYoyPct = round1(((capCur - capPrev) / capPrev) * 100);
    }
  }

  const profitVsEpsGapPct =
    km.netProfitYoyPct !== null && km.epsYoyPct !== null
      ? round1(km.netProfitYoyPct - km.epsYoyPct)
      : null;

  if (shareCapitalYoyPct === null && profitVsEpsGapPct === null) {
    return {
      status: 'Unavailable',
      shareCapitalYoyPct: null,
      profitVsEpsGapPct: null,
      note: 'Share capital YoY or EPS YoY unavailable for dilution check.',
    };
  }

  const dilutedByCapital =
    shareCapitalYoyPct !== null &&
    shareCapitalYoyPct > 12 &&
    (km.epsYoyPct === null || km.epsYoyPct < (km.netProfitYoyPct ?? 0) - 8);
  const dilutedByGap = profitVsEpsGapPct !== null && profitVsEpsGapPct >= 15;

  if (dilutedByCapital || dilutedByGap) {
    return {
      status: 'Diluted',
      shareCapitalYoyPct,
      profitVsEpsGapPct,
      note:
        shareCapitalYoyPct !== null
          ? `Paid-up capital ${fmtSignedPct(shareCapitalYoyPct)} YoY badheko — Net Profit bhanda EPS growth kam chha.`
          : `Net Profit YoY ra EPS YoY bich ${fmtSignedPct(profitVsEpsGapPct!)} gap — share dilution check garnuhos.`,
    };
  }

  if (
    (shareCapitalYoyPct !== null && shareCapitalYoyPct <= 2) &&
    km.epsYoyPct !== null &&
    km.epsYoyPct > 8
  ) {
    return {
      status: 'Accretive',
      shareCapitalYoyPct,
      profitVsEpsGapPct,
      note: `Low dilution (${fmtSignedPct(shareCapitalYoyPct)}) — EPS growth sidhai shareholder lai faida.`,
    };
  }

  return {
    status: 'Neutral',
    shareCapitalYoyPct,
    profitVsEpsGapPct,
    note:
      shareCapitalYoyPct !== null
        ? `Paid-up capital change ${fmtSignedPct(shareCapitalYoyPct)} YoY.`
        : `Profit vs EPS gap ${fmtSignedPct(profitVsEpsGapPct ?? 0)}.`,
  };
}

/** 4) Sector-Specific Real Value Drivers */
export function computeSectorDrivers(
  sectorGroup: SectorGroup,
  records: QuarterlyStatementRecord[] | undefined
): QuarterlySectorDrivers {
  const latest = records?.[0];
  const prev = records && records.length >= 2 ? records[1] : undefined;
  const yoyRec =
    latest && records
      ? records.find((r) => r !== latest && r.quarter === latest.quarter && r.fiscalYear !== latest.fiscalYear)
      : undefined;

  const cofCur = metricVal(latest, 'costOfFundsPct');
  const cofPrev = metricVal(prev, 'costOfFundsPct');
  const cofDelta = cofCur !== null && cofPrev !== null ? round2(cofCur - cofPrev) : null;
  const cdRatioPct = metricVal(latest, 'cdRatioPct');

  const loansCur = metricVal(latest, 'loans');
  const loansYoy = metricVal(yoyRec, 'loans');
  const loanYoyPct =
    loansCur !== null && loansYoy !== null && loansYoy > 0
      ? round1(((loansCur - loansYoy) / loansYoy) * 100)
      : null;

  const depCur = metricVal(latest, 'deposits');
  const depYoy = metricVal(yoyRec, 'deposits');
  const depositYoyPct =
    depCur !== null && depYoy !== null && depYoy > 0
      ? round1(((depCur - depYoy) / depYoy) * 100)
      : null;

  const retained = metricVal(latest, 'retainedEarnings');
  const shares = metricVal(latest, 'outstandingShares');
  const shareCapital = metricVal(latest, 'shareCapital');
  const effShares =
    shares !== null && shares > 0
      ? shares
      : shareCapital !== null && shareCapital > 0
        ? shareCapital / 100
        : null;
  const retainedPerShareRs =
    retained !== null && effShares !== null && effShares > 0
      ? round2(retained / effShares)
      : null;

  const mw = metricVal(latest, 'installedCapacityMw');
  const rev = metricVal(latest, 'revenue');
  const revPerMwCr =
    mw !== null && mw > 0 && rev !== null ? round2(rev / CRORE / mw) : null;

  const intExp = metricVal(latest, 'interestExpense');
  const intToRevCur =
    intExp !== null && rev !== null && rev > 0 ? round1((intExp / rev) * 100) : null;
  const intExpYoy = metricVal(yoyRec, 'interestExpense');
  const revYoy = metricVal(yoyRec, 'revenue');
  const intToRevYoy =
    intExpYoy !== null && revYoy !== null && revYoy > 0
      ? round1((intExpYoy / revYoy) * 100)
      : null;
  const intToRevDelta =
    intToRevCur !== null && intToRevYoy !== null ? round1(intToRevCur - intToRevYoy) : null;

  const netPremiumCr = toCr(metricVal(latest, 'netPremium'));
  const claimRatioPct = metricVal(latest, 'claimRatioPct');
  const solvencyRatio = metricVal(latest, 'solvencyRatio');

  let note = 'Standard profitability & cash-flow ratios applied.';
  if (isBfiOrMicro(sectorGroup)) {
    const parts: string[] = [];
    if (retainedPerShareRs !== null) parts.push(`Retained/sh Rs ${retainedPerShareRs}`);
    if (cofCur !== null) parts.push(`CoF ${cofCur.toFixed(2)}%${cofDelta !== null ? ` (${cofDelta >= 0 ? '+' : ''}${cofDelta.toFixed(2)}%)` : ''}`);
    if (cdRatioPct !== null) parts.push(`CD ${cdRatioPct.toFixed(1)}%`);
    if (loanYoyPct !== null) parts.push(`Loan YoY ${fmtSignedPct(loanYoyPct)}`);
    note = parts.length > 0 ? parts.join(' · ') : 'BFI drivers pending CoF/CD/Retained earnings data.';
  } else if (sectorGroup === 'Hydropower') {
    const parts: string[] = [];
    if (revPerMwCr !== null) parts.push(`Rev/MW Rs ${revPerMwCr.toFixed(2)} Cr`);
    if (intToRevCur !== null) {
      parts.push(`Interest/Rev ${intToRevCur.toFixed(1)}%${intToRevDelta !== null ? ` (YoY ${fmtSignedPct(intToRevDelta)})` : ''}`);
    }
    note = parts.length > 0 ? parts.join(' · ') : 'Hydropower MW / Interest coverage pending in Vault.';
  } else if (sectorGroup === 'Insurance') {
    const parts: string[] = [];
    if (netPremiumCr !== null) parts.push(`Net Premium Rs ${netPremiumCr.toFixed(2)} Cr`);
    if (claimRatioPct !== null) parts.push(`Claim Ratio ${claimRatioPct.toFixed(1)}%`);
    if (solvencyRatio !== null) parts.push(`Solvency ${solvencyRatio.toFixed(2)}x`);
    note = parts.length > 0 ? parts.join(' · ') : 'Insurance premium / claim / solvency pending in Vault.';
  }

  return {
    costOfFundsPct: cofCur !== null ? round2(cofCur) : null,
    costOfFundsDeltaPct: cofDelta,
    cdRatioPct: cdRatioPct !== null ? round1(cdRatioPct) : null,
    loanYoyPct,
    depositYoyPct,
    retainedPerShareRs,
    installedCapacityMw: mw !== null ? round1(mw) : null,
    revenuePerMwCr: revPerMwCr,
    interestToRevenuePct: intToRevCur,
    interestToRevenueDeltaPct: intToRevDelta,
    netPremiumCr,
    claimRatioPct: claimRatioPct !== null ? round1(claimRatioPct) : null,
    solvencyRatio: solvencyRatio !== null ? round2(solvencyRatio) : null,
    note,
  };
}

/** 5) Post-Report Price Gap + Smart Broker Confluence */
export function computeReactionAndBrokerSignal(
  row: ScreenedCompanyRow,
  effectiveLtp: number | null,
  history: PriceRow[] | undefined,
  guard: SmartBrokerSymbolGuard | null | undefined
): QuarterlyReactionAndBrokerSignal {
  const retAt = (lookback: number): number | null => {
    if (!history || history.length <= lookback || effectiveLtp === null || effectiveLtp <= 0) return null;
    const base = history[history.length - 1 - lookback]?.close;
    if (!base || base <= 0) return null;
    return round1(((effectiveLtp - base) / base) * 100);
  };

  const priceRet30dPct = retAt(20);
  const priceRet60dPct = retAt(42);
  const priceRet90dPct = retAt(63);

  const earningsGrowth = row.keyMetrics.netProfitYoyPct ?? row.keyMetrics.epsYoyPct;
  const reactionGapPct =
    earningsGrowth !== null && priceRet60dPct !== null
      ? round1(earningsGrowth - priceRet60dPct)
      : null;
  const uncrowdedSetup =
    reactionGapPct !== null &&
    reactionGapPct >= 15 &&
    (priceRet60dPct ?? 0) <= 12 &&
    (earningsGrowth ?? 0) > 10;

  const supSmart = guard?.supportToLtpSmartAvgCost ?? null;
  const supTop5 = guard?.supportToLtpTop5AvgCost ?? null;
  const refCost = supSmart ?? supTop5;
  const distanceFromSupCostPct =
    effectiveLtp !== null && refCost !== null && refCost > 0
      ? round1(((effectiveLtp - refCost) / refCost) * 100)
      : null;

  const parts: string[] = [];
  if (priceRet60dPct !== null) parts.push(`60d Price ${fmtSignedPct(priceRet60dPct)}`);
  if (reactionGapPct !== null && uncrowdedSetup) parts.push(`Uncrowded gap ${fmtSignedPct(reactionGapPct)}`);
  if (guard?.divergenceLabel) parts.push(`Brokers: ${guard.divergenceLabel}`);
  if (distanceFromSupCostPct !== null) parts.push(`vs Sup→LTP ${fmtSignedPct(distanceFromSupCostPct)}`);

  return {
    priceRet30dPct,
    priceRet60dPct,
    priceRet90dPct,
    reactionGapPct,
    uncrowdedSetup,
    smartBrokerLabel: guard?.divergenceLabel ?? null,
    smartNetValueCr: guard ? round2(guard.smartNetValueCr) : null,
    supportToLtpSmartAvgCost: supSmart,
    supportToLtpTop5AvgCost: supTop5,
    distanceFromSupCostPct,
    washRiskLevel: guard?.washRiskLevel ?? null,
    note: parts.length > 0 ? parts.join(' · ') : 'Price history or floorsheet broker data pending.',
  };
}

/** 6a) Own Historical P/E & P/B Band (vs company's own past filings) */
export function computeOwnHistoricalBand(
  effectivePe: number | null,
  effectivePb: number | null,
  records: QuarterlyStatementRecord[] | undefined,
  history: PriceRow[] | undefined
): OwnHistoricalValuationBand {
  if (!records || records.length < 2 || !history || history.length < 5) {
    return {
      status: 'Insufficient History',
      sampleCount: 0,
      ownPeMedian: null,
      ownPeMin: null,
      ownPeMax: null,
      ownPeDiscountPct: null,
      ownPbMedian: null,
      ownPbDiscountPct: null,
      note: 'Needs 3+ historical reports paired with price history to build own valuation band.',
    };
  }

  const findCloseNear = (dateStr: string | null): number | null => {
    if (!dateStr) return null;
    // Find latest bar on or before publicationDate, else earliest bar within ~10 days
    let candidate: PriceRow | null = null;
    for (const bar of history) {
      if (bar.date <= dateStr) candidate = bar;
      else break;
    }
    if (candidate && candidate.close > 0) return candidate.close;
    const firstAfter = history.find((b) => b.date >= dateStr && b.close > 0);
    return firstAfter ? firstAfter.close : null;
  };

  const peSamples: number[] = [];
  const pbSamples: number[] = [];

  for (const r of records) {
    const reportedPe = metricVal(r, 'reportedPe');
    const reportedPb = metricVal(r, 'reportedPb');
    const eps = metricVal(r, 'eps');
    const bvps = metricVal(r, 'bvps');
    const closeAtPub = findCloseNear(r.publicationDate);

    if (reportedPe !== null && reportedPe > 0 && reportedPe < 250) {
      peSamples.push(reportedPe);
    } else if (closeAtPub !== null && eps !== null && eps > 0) {
      const calc = closeAtPub / eps;
      if (calc > 0 && calc < 250) peSamples.push(calc);
    }

    if (reportedPb !== null && reportedPb > 0 && reportedPb < 50) {
      pbSamples.push(reportedPb);
    } else if (closeAtPub !== null && bvps !== null && bvps > 0) {
      const calc = closeAtPub / bvps;
      if (calc > 0 && calc < 50) pbSamples.push(calc);
    }
  }

  const sampleCount = Math.max(peSamples.length, pbSamples.length);
  if (sampleCount < 3) {
    return {
      status: 'Insufficient History',
      sampleCount,
      ownPeMedian: peSamples.length > 0 ? median(peSamples) : null,
      ownPeMin: peSamples.length > 0 ? round1(Math.min(...peSamples)) : null,
      ownPeMax: peSamples.length > 0 ? round1(Math.max(...peSamples)) : null,
      ownPeDiscountPct: null,
      ownPbMedian: pbSamples.length > 0 ? median(pbSamples) : null,
      ownPbDiscountPct: null,
      note: `Only ${sampleCount} historical valuation point(s) available (need ≥3).`,
    };
  }

  const ownPeMedian = peSamples.length >= 2 ? median(peSamples) : null;
  const ownPeMin = peSamples.length >= 2 ? round1(Math.min(...peSamples)) : null;
  const ownPeMax = peSamples.length >= 2 ? round1(Math.max(...peSamples)) : null;
  const ownPeDiscountPct =
    ownPeMedian !== null && ownPeMedian > 0 && effectivePe !== null && effectivePe > 0
      ? round1(((ownPeMedian - effectivePe) / ownPeMedian) * 100)
      : null;

  const ownPbMedian = pbSamples.length >= 2 ? median(pbSamples) : null;
  const ownPbDiscountPct =
    ownPbMedian !== null && ownPbMedian > 0 && effectivePb !== null && effectivePb > 0
      ? round1(((ownPbMedian - effectivePb) / ownPbMedian) * 100)
      : null;

  let status: OwnHistoricalValuationBand['status'] = 'Near Own Median';
  if ((ownPeDiscountPct !== null && ownPeDiscountPct >= 15) || (ownPbDiscountPct !== null && ownPbDiscountPct >= 15)) {
    status = 'Below Own History';
  } else if ((ownPeDiscountPct !== null && ownPeDiscountPct <= -15) || (ownPbDiscountPct !== null && ownPbDiscountPct <= -15)) {
    status = 'Above Own History';
  }

  const parts: string[] = [];
  if (ownPeMedian !== null) {
    parts.push(`Own median P/E ${ownPeMedian.toFixed(1)}x${ownPeDiscountPct !== null ? ` (${fmtSignedPct(ownPeDiscountPct)} disc)` : ''}`);
  }
  if (ownPbMedian !== null) {
    parts.push(`Own median P/B ${ownPbMedian.toFixed(2)}x`);
  }

  return {
    status,
    sampleCount,
    ownPeMedian,
    ownPeMin,
    ownPeMax,
    ownPeDiscountPct,
    ownPbMedian,
    ownPbDiscountPct,
    note: `${parts.join(' · ')} (${sampleCount} filings).`,
  };
}

function emptyValidationSummary(): QuarterlyValidationResponse {
  return {
    status: 'empty',
    totalSnapshots: 0,
    distinctDates: 0,
    earliestDate: null,
    latestDate: null,
    buckets: [],
    note: 'No quarterly report snapshots saved yet. Click "Save Snapshot (PG)" to start forward-return validation.',
  };
}

export interface ScoreQuarterlyReportOptions {
  asOfDate?: string | null;
  sessionMode?: 'LIVE' | 'EOD';
  benchmarkFdRatePct?: number;
  selectedFiscalYear?: string;
  availableFiscalYears?: string[];
  liveLtpBySymbol?: Map<string, number>;
  historyBySymbol?: Map<string, QuarterlyStatementRecord[]>;
  priceHistoryBySymbol?: Map<string, PriceRow[]>;
  brokerGuardBySymbol?: Map<string, SmartBrokerSymbolGuard | null>;
  validationSummary?: QuarterlyValidationResponse;
}

/**
 * Pure, zero-hardcode Quarterly Report Analyzer with all 6 expert signals.
 */
export function scoreQuarterlyReportUniverse(
  screenerRows: ScreenedCompanyRow[],
  options: ScoreQuarterlyReportOptions = {}
): QuarterlyReportsResponse {
  const sessionMode = options.sessionMode ?? 'EOD';
  const benchmarkFdRatePct = options.benchmarkFdRatePct ?? 6.5;
  const liveMap = options.liveLtpBySymbol ?? new Map<string, number>();
  const historyMap = options.historyBySymbol ?? new Map<string, QuarterlyStatementRecord[]>();
  const priceHistoryMap = options.priceHistoryBySymbol ?? new Map<string, PriceRow[]>();
  const brokerGuardMap = options.brokerGuardBySymbol ?? new Map<string, SmartBrokerSymbolGuard | null>();

  const rowsWithData = screenerRows.filter(
    (r) => r.hasFundamentalData && r.latestPeriod !== null && r.latestPeriod.quarter !== null
  );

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
      peg: deriveEffectivePeg({ ...row, keyMetrics: { ...km, pe: effectivePe } }),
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
    const records = historyMap.get(sym);
    const priceHistory = priceHistoryMap.get(sym);
    const guard = brokerGuardMap.get(sym);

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

    // 6 Expert Signals
    const coreQuality = computeCoreQualitySignal(row);
    const inflection = computeInflectionSignal(records);
    const dilution = computeDilutionSignal(row, records);
    const sectorDrivers = computeSectorDrivers(row.sectorGroup, records);
    const reactionBroker = computeReactionAndBrokerSignal(row, ltp, priceHistory, guard);
    const ownValuationBand = computeOwnHistoricalBand(effectivePe, effectivePb, records, priceHistory);

    // Valuation score (peer-relative + MoS + own historical band)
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
    const ownBandScore =
      ownValuationBand.ownPeDiscountPct !== null
        ? clamp(50 + ownValuationBand.ownPeDiscountPct * 1.2, 0, 100)
        : ownValuationBand.ownPbDiscountPct !== null
          ? clamp(50 + ownValuationBand.ownPbDiscountPct * 1.2, 0, 100)
          : null;

    const valuationResult = weightedScore([
      { score: pePctile, weight: 0.22 },
      { score: pbPctile, weight: 0.16 },
      { score: pegPctile, weight: 0.14 },
      { score: eyPctile, weight: 0.14 },
      { score: mosScore, weight: 0.22 },
      { score: ownBandScore, weight: 0.12 },
    ]);

    // Report quality score (core growth + inflection + sector health + anti-trap adjustments)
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

    const inflectionScore =
      inflection.label === 'Turnaround Accelerating'
        ? 95
        : inflection.label === 'Steady Climb'
          ? 75
          : inflection.label === 'Mixed / Flat'
            ? 50
            : inflection.label === 'Decelerating'
              ? 25
              : null;

    const qualityInputs: Array<{ score: number | null; weight: number }> = [
      { score: revYoyScore, weight: 0.18 },
      { score: opYoyScore, weight: 0.18 },
      { score: npYoyScore, weight: 0.18 },
      { score: epsYoyScore, weight: 0.14 },
      { score: roeScore, weight: 0.08 },
      { score: bvpsYoyScore, weight: 0.06 },
      { score: inflectionScore, weight: 0.08 },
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

    // Confidence shrinkage so a single metric (e.g. ROE alone with all YoY missing) never scores 95/100
    const qualityConfidence = Math.min(1, qualityResult.usedWeight / 0.6);
    const valuationConfidence = Math.min(1, valuationResult.usedWeight / 0.6);
    const shrunkValuationScore = round1(valuationResult.score * valuationConfidence);

    // Subtle, transparent adjustments for value traps vs uncrowded confluence
    let adjustedQuality = round1(qualityResult.score * qualityConfidence);
    if (coreQuality.flag === 'One-Off Risk') adjustedQuality = Math.max(0, adjustedQuality - 8);
    if (coreQuality.flag === 'Cash-Flow Alert') adjustedQuality = Math.max(0, adjustedQuality - 8);
    if (coreQuality.flag === 'Data Anomaly') adjustedQuality = Math.max(0, adjustedQuality - 18);
    if (dilution.status === 'Diluted') adjustedQuality = Math.max(0, adjustedQuality - 6);
    if (reactionBroker.smartBrokerLabel === 'Smart Accumulation' && reactionBroker.washRiskLevel === 'Low') {
      adjustedQuality = Math.min(100, adjustedQuality + 4);
    }

    const totalPossible = valuationResult.totalWeight + qualityResult.totalWeight;
    const totalUsed = valuationResult.usedWeight + qualityResult.usedWeight;
    const dataCoveragePct = totalPossible > 0 ? round1((totalUsed / totalPossible) * 100) : 0;

    // Hard data-integrity gate reasons — transparent so user sees WHY a row cannot be called "Undervalued & Improving"
    const missingGateReasons: string[] = [];
    const requiresOpProfit = !isBfiOrMicro(row.sectorGroup) && row.sectorGroup !== 'Insurance';
    if (km.revenueCr === null || km.revenueCr <= 0) missingGateReasons.push('Missing Op. Revenue');
    if (requiresOpProfit && km.operatingProfitCr === null) missingGateReasons.push('Missing Op. Profit');
    const hasAnyYoy =
      km.revenueYoyPct !== null ||
      km.operatingProfitYoyPct !== null ||
      km.netProfitYoyPct !== null ||
      km.epsYoyPct !== null;
    if (!hasAnyYoy) missingGateReasons.push('No YoY growth data');
    if (coreQuality.flag === 'Data Anomaly') missingGateReasons.push('NP > Rev anomaly');

    const hasPositiveGrowth =
      (km.operatingProfitYoyPct !== null && km.operatingProfitYoyPct > 0) ||
      (km.netProfitYoyPct !== null && km.netProfitYoyPct > 0) ||
      (km.epsYoyPct !== null && km.epsYoyPct > 0);

    const undervaluedScore =
      valuationResult.usedWeight > 0 && qualityResult.usedWeight > 0
        ? round1(adjustedQuality * 0.55 + shrunkValuationScore * 0.45)
        : qualityResult.usedWeight > 0
          ? round1(adjustedQuality)
          : shrunkValuationScore;

    const mosBlocksUndervalued = effectiveMos !== null && effectiveMos < 0;

    let verdict: QuarterlyVerdict;
    if (
      dataCoveragePct < 30 ||
      (qualityResult.usedWeight === 0 && valuationResult.usedWeight === 0) ||
      ((km.revenueCr === null || km.revenueCr <= 0) && (km.operatingProfitCr === null || !hasAnyYoy)) ||
      (requiresOpProfit && km.operatingProfitCr === null && !hasAnyYoy)
    ) {
      verdict = 'Insufficient Data';
    } else if (
      missingGateReasons.length === 0 &&
      hasPositiveGrowth &&
      !mosBlocksUndervalued &&
      undervaluedScore >= 68 &&
      adjustedQuality >= 58 &&
      shrunkValuationScore >= 55 &&
      coreQuality.flag !== 'One-Off Risk' &&
      coreQuality.flag !== 'Cash-Flow Alert' &&
      coreQuality.flag !== 'Data Anomaly'
    ) {
      verdict = 'Undervalued & Improving';
    } else if (
      missingGateReasons.length === 0 &&
      (adjustedQuality >= 60 || undervaluedScore >= 58)
    ) {
      verdict = 'Improving Watch';
    } else if (
      coreQuality.flag === 'Data Anomaly' ||
      (undervaluedScore >= 42 && !mosBlocksUndervalued) ||
      (missingGateReasons.length > 0 && undervaluedScore >= 35)
    ) {
      verdict = 'Fair / Mixed';
    } else {
      verdict = 'Weak / Overvalued';
    }

    // Strengths & Watchouts
    const strengths: string[] = [];
    const watchouts: string[] = [];

    if (coreQuality.flag === 'Data Anomaly') watchouts.unshift(coreQuality.note);
    if (missingGateReasons.length > 0) {
      watchouts.unshift(`Blocked from Undervalued verdict: ${missingGateReasons.join(', ')}`);
    }
    if (mosBlocksUndervalued && effectiveMos !== null) {
      watchouts.push(`Negative Margin of Safety (${effectiveMos.toFixed(1)}%) — trading above intrinsic fair value`);
    }
    if (coreQuality.flag === 'Cash-Flow Alert') watchouts.unshift(coreQuality.note);
    if (coreQuality.flag === 'One-Off Risk') watchouts.unshift(coreQuality.note);
    if (coreQuality.flag === 'Core-Driven') strengths.push(`Core-driven earnings (${coreQuality.note})`);
    if (dilution.status === 'Diluted') watchouts.push(dilution.note);
    if (dilution.status === 'Accretive') strengths.push(dilution.note);
    if (inflection.label === 'Turnaround Accelerating') strengths.unshift(inflection.note);
    if (ownValuationBand.status === 'Below Own History') strengths.push(ownValuationBand.note);
    if (ownValuationBand.status === 'Above Own History') watchouts.push(ownValuationBand.note);
    if (reactionBroker.uncrowdedSetup) {
      strengths.push(`Uncrowded reaction gap (${fmtSignedPct(reactionBroker.reactionGapPct!)}) — price le report pachhi jump gareko chhaina`);
    }
    if (reactionBroker.smartBrokerLabel === 'Smart Accumulation') {
      strengths.push(`Smart Alpha brokers accumulating (wash risk: ${reactionBroker.washRiskLevel ?? '—'})`);
    }
    if (reactionBroker.washRiskLevel === 'High') {
      watchouts.push('High wash-trade / circular ring risk detected in floorsheet');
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
    if (km.revenueYoyPct !== null && km.revenueYoyPct > 10) {
      strengths.push(`Operating Revenue ${fmtSignedPct(km.revenueYoyPct)} YoY`);
    } else if (km.revenueYoyPct !== null && km.revenueYoyPct < -5) {
      watchouts.push(`Operating Revenue ${fmtSignedPct(km.revenueYoyPct)} YoY ghatyo`);
    }
    if (pePctile !== null && pePctile >= 70 && effectivePe !== null) {
      strengths.push(`P/E ${effectivePe.toFixed(1)}x (${peerBasis === 'sector' ? 'sector' : 'market'} ma ${pePctile.toFixed(0)}th %ile sasto)`);
    } else if (pePctile !== null && pePctile <= 25 && effectivePe !== null) {
      watchouts.push(`P/E ${effectivePe.toFixed(1)}x peer group bhanda mahango (${pePctile.toFixed(0)}th %ile)`);
    }
    if (effectiveMos !== null && effectiveMos >= 15) {
      strengths.push(`Fair value bhanda ${effectiveMos.toFixed(1)}% MoS discount`);
    }

    const summaryParts: string[] = [];
    if (km.revenueYoyPct !== null) summaryParts.push(`Rev ${fmtSignedPct(km.revenueYoyPct)} YoY`);
    if (km.operatingProfitYoyPct !== null) summaryParts.push(`Op Profit ${fmtSignedPct(km.operatingProfitYoyPct)} YoY`);
    if (km.netProfitYoyPct !== null) summaryParts.push(`Net Profit ${fmtSignedPct(km.netProfitYoyPct)} YoY`);
    if (pePctile !== null && effectivePe !== null) summaryParts.push(`P/E ${effectivePe.toFixed(1)}x (${pePctile.toFixed(0)}th %ile)`);
    if (effectiveMos !== null) summaryParts.push(`MoS ${fmtSignedPct(effectiveMos)}`);
    const plainSummary =
      summaryParts.length > 0
        ? summaryParts.join(' · ')
        : 'Quarterly report data incomplete — full ratio comparison unavailable.';

    const latestRec = records?.[0];
    const shareCapitalRaw = metricVal(latestRec, 'shareCapital');
    const outstandingSharesRaw = metricVal(latestRec, 'outstandingShares');
    const paidUpCapitalCr =
      shareCapitalRaw !== null && shareCapitalRaw > 0
        ? toCr(shareCapitalRaw)
        : outstandingSharesRaw !== null && outstandingSharesRaw > 0
          ? toCr(outstandingSharesRaw * 100)
          : null;

    let marketCapCr: number | null = null;
    let capBasis: 'shares' | 'paid_up_proxy' | 'unavailable' = 'unavailable';
    if (ltp !== null && ltp > 0) {
      if (outstandingSharesRaw !== null && outstandingSharesRaw > 0) {
        marketCapCr = round2((outstandingSharesRaw * ltp) / CRORE);
        capBasis = 'shares';
      } else if (shareCapitalRaw !== null && shareCapitalRaw > 0) {
        marketCapCr = round2(((shareCapitalRaw / 100) * ltp) / CRORE);
        capBasis = 'paid_up_proxy';
      }
    }

    // Balance Sheet & P&L statement extracts (direct from active filing record, zero fabrication)
    const ebitCr = toCr(metricVal(latestRec, 'ebit'));
    const depreciationCr = toCr(metricVal(latestRec, 'depreciation'));
    const interestExpenseCr = toCr(metricVal(latestRec, 'interestExpense'));
    const roaPct = metricVal(latestRec, 'roaPct') !== null ? round1(metricVal(latestRec, 'roaPct')!) : km.roaPct;
    const roicPct = metricVal(latestRec, 'roicPct') !== null ? round1(metricVal(latestRec, 'roicPct')!) : km.roicPct;
    const capexCr = toCr(metricVal(latestRec, 'capex'));
    const fcfCr = toCr(metricVal(latestRec, 'freeCashFlow')) ?? km.fcfCr;
    const ownerEarningsCr = toCr(metricVal(latestRec, 'ownerEarnings'));
    const divRaw = metricVal(latestRec, 'dividendYieldPct');
    const dividendYieldPct = divRaw !== null ? round2(divRaw) : null;
    const payoutRaw = metricVal(latestRec, 'payoutRatioPct');
    const payoutRatioPct = payoutRaw !== null ? round1(payoutRaw) : null;

    const netWorthCr = toCr(metricVal(latestRec, 'netWorth'));
    const totalAssetsCr = toCr(metricVal(latestRec, 'totalAssets'));
    const totalLiabilitiesCr = toCr(metricVal(latestRec, 'totalLiabilities'));
    const reservesCr = toCr(metricVal(latestRec, 'reserves'));
    const retainedEarningsCr = toCr(metricVal(latestRec, 'retainedEarnings'));
    const totalDebtCr = toCr(metricVal(latestRec, 'totalDebt'));
    const cashCr = toCr(metricVal(latestRec, 'cashAndEquivalents'));
    const currentAssetsRaw = metricVal(latestRec, 'currentAssets');
    const currentLiabRaw = metricVal(latestRec, 'currentLiabilities');
    const currentAssetsCr = toCr(currentAssetsRaw);
    const currentLiabilitiesCr = toCr(currentLiabRaw);
    const currentRatio =
      currentAssetsRaw !== null && currentLiabRaw !== null && currentLiabRaw > 0
        ? round2(currentAssetsRaw / currentLiabRaw)
        : null;
    const depositsCr = toCr(metricVal(latestRec, 'deposits'));
    const loansCr = toCr(metricVal(latestRec, 'loans'));
    const cdRatioPct = metricVal(latestRec, 'cdRatioPct') !== null ? round1(metricVal(latestRec, 'cdRatioPct')!) : null;
    const netPremiumCr = toCr(metricVal(latestRec, 'netPremium'));
    const claimRatioPct = metricVal(latestRec, 'claimRatioPct') !== null ? round1(metricVal(latestRec, 'claimRatioPct')!) : null;
    const solvencyRatio = metricVal(latestRec, 'solvencyRatio') !== null ? round2(metricVal(latestRec, 'solvencyRatio')!) : null;

    const revCrFinal = km.revenueCr ?? toCr(metricVal(latestRec, 'revenue'));
    const opProfCrFinal = km.operatingProfitCr ?? toCr(metricVal(latestRec, 'operatingProfit'));
    const netProfCrFinal = km.netProfitCr ?? toCr(metricVal(latestRec, 'netProfit'));
    const ocfCrFinal = km.ocfCr ?? toCr(metricVal(latestRec, 'operatingCashFlow'));

    return {
      symbol: row.symbol,
      companyName: row.companyName,
      sector: row.sector,
      sectorGroup: row.sectorGroup,
      fiscalYear: latestRec?.fiscalYear ?? row.latestPeriod.fiscalYear ?? '—',
      quarter: latestRec?.quarter ?? row.latestPeriod.quarter!,
      periodLabel: latestRec?.periodLabel ?? row.latestPeriod.periodLabel,
      publicationDate: latestRec?.publicationDate ?? row.latestPeriod.publicationDate,
      freshnessDays: row.latestPeriod.freshnessDays,

      ltp,
      isLiveLtp,
      paidUpCapitalCr,
      marketCapCr,
      capBasis,
      capCategory: 'Unknown' as MarketCapCategory,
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

      revenueCr: revCrFinal,
      revenueYoyPct: km.revenueYoyPct,
      revenueQoqPct: km.revenueQoqPct,
      operatingProfitCr: opProfCrFinal,
      operatingProfitYoyPct: km.operatingProfitYoyPct,
      operatingProfitQoqPct: km.operatingProfitQoqPct,
      netProfitCr: netProfCrFinal,
      netProfitYoyPct: km.netProfitYoyPct,
      netProfitQoqPct: km.netProfitQoqPct,
      operatingMarginPct: km.operatingMarginPct,
      netMarginPct: km.netMarginPct,
      ebitCr,
      depreciationCr,
      interestExpenseCr,
      eps: km.eps,
      epsYoyPct: km.epsYoyPct,
      epsQoqPct: km.epsQoqPct,
      bvps: km.bvps,
      bvpsYoyPct: km.bvpsYoyPct,
      roePct: km.roePct,
      roaPct,
      roicPct,
      roeQoqDeltaPct: km.roeQoqDeltaPct,
      ocfCr: ocfCrFinal,
      capexCr,
      fcfCr,
      ownerEarningsCr,
      dividendYieldPct,
      payoutRatioPct,

      netWorthCr,
      totalAssetsCr,
      totalLiabilitiesCr,
      reservesCr,
      retainedEarningsCr,
      outstandingShares: outstandingSharesRaw !== null ? Math.round(outstandingSharesRaw) : null,
      totalDebtCr,
      cashCr,
      currentAssetsCr,
      currentLiabilitiesCr,
      currentRatio,
      debtToEquity: km.debtToEquity,
      depositsCr,
      loansCr,
      cdRatioPct,
      nplPct: km.nplPct,
      nplQoqDeltaPct: km.nplQoqDeltaPct,
      carPct: km.carPct,
      netPremiumCr,
      claimRatioPct,
      solvencyRatio,

      undervaluedScore,
      reportQualityScore: round1(adjustedQuality),
      valuationScore: shrunkValuationScore,
      dataCoveragePct,
      verdict,

      coreQuality,
      inflection,
      dilution,
      sectorDrivers,
      reactionBroker,
      ownValuationBand,

      missingGateReasons,
      plainSummary,
      strengths: strengths.slice(0, 6),
      watchouts: watchouts.slice(0, 6),
      dataQualityFlags: row.latestPeriod.dataQualityFlags,
      quarterlyHistory: mapHistory(records),
    };
  });

  // Assign zero-hardcode Low / Mid / High Cap tertiles strictly from loaded universe Market Caps
  const mcapValues = analyzedRows
    .map((r) => r.marketCapCr)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  let capThresholds: { lowMaxCr: number; midMaxCr: number; sampleCount: number } | null = null;
  if (mcapValues.length >= 3) {
    const lowIdx = Math.floor((mcapValues.length - 1) / 3);
    const midIdx = Math.floor(((mcapValues.length - 1) * 2) / 3);
    capThresholds = {
      lowMaxCr: round1(mcapValues[lowIdx]),
      midMaxCr: round1(mcapValues[midIdx]),
      sampleCount: mcapValues.length,
    };
    for (const r of analyzedRows) {
      if (r.marketCapCr !== null && r.marketCapCr > 0) {
        if (r.marketCapCr <= capThresholds.lowMaxCr) r.capCategory = 'Low Cap';
        else if (r.marketCapCr <= capThresholds.midMaxCr) r.capCategory = 'Mid Cap';
        else r.capCategory = 'High Cap';
      }
    }
  }

  analyzedRows.sort((a, b) => b.undervaluedScore - a.undervaluedScore);

  const quarterCounts: Record<string, number> = {};
  const sectorSet = new Set<string>();
  let undervaluedImprovingCount = 0;
  let improvingWatchCount = 0;
  let fairMixedCount = 0;
  let weakOvervaluedCount = 0;
  let insufficientDataCount = 0;
  let oneOffRiskCount = 0;
  let dilutedCount = 0;
  let turnaroundCount = 0;
  let uncrowdedCount = 0;
  let lowCapCount = 0;
  let midCapCount = 0;
  let highCapCount = 0;

  for (const r of analyzedRows) {
    quarterCounts[r.quarter] = (quarterCounts[r.quarter] ?? 0) + 1;
    sectorSet.add(r.sector);
    if (r.verdict === 'Undervalued & Improving') undervaluedImprovingCount += 1;
    else if (r.verdict === 'Improving Watch') improvingWatchCount += 1;
    else if (r.verdict === 'Fair / Mixed') fairMixedCount += 1;
    else if (r.verdict === 'Weak / Overvalued') weakOvervaluedCount += 1;
    else insufficientDataCount += 1;
    if (r.coreQuality.flag === 'One-Off Risk' || r.coreQuality.flag === 'Cash-Flow Alert') oneOffRiskCount += 1;
    if (r.dilution.status === 'Diluted') dilutedCount += 1;
    if (r.inflection.label === 'Turnaround Accelerating') turnaroundCount += 1;
    if (r.reactionBroker.uncrowdedSetup) uncrowdedCount += 1;
    if (r.capCategory === 'Low Cap') lowCapCount += 1;
    else if (r.capCategory === 'Mid Cap') midCapCount += 1;
    else if (r.capCategory === 'High Cap') highCapCount += 1;
  }

  const fySet = new Set<string>(options.availableFiscalYears ?? []);
  for (const r of analyzedRows) {
    if (r.fiscalYear && r.fiscalYear !== '—') fySet.add(r.fiscalYear);
  }
  const fiscalYears = Array.from(fySet).sort((a, b) => b.localeCompare(a));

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
      oneOffRiskCount,
      dilutedCount,
      turnaroundCount,
      uncrowdedCount,
      lowCapCount,
      midCapCount,
      highCapCount,
      capThresholds,
      medianRevenueYoyPct: median(analyzedRows.map((r) => r.revenueYoyPct).filter((v): v is number => v !== null)),
      medianNetProfitYoyPct: median(analyzedRows.map((r) => r.netProfitYoyPct).filter((v): v is number => v !== null)),
      quarterCounts,
      fiscalYears,
      selectedFiscalYear: options.selectedFiscalYear ?? 'ALL',
      sectors: Array.from(sectorSet).sort(),
    },
    rows: analyzedRows,
    validationSummary: options.validationSummary ?? emptyValidationSummary(),
    caveats: [
      'Valuation percentiles (P/E, P/B, PEG, Earnings Yield vs FD) are calculated relative to each sector peer group plus each company’s own historical filing band — zero hardcoded P/E cutoffs.',
      'Value-Trap Shield penalizes One-Off Gain gaps (Net Profit YoY far ahead of Operating Profit YoY), negative OCF on positive profit, and high paid-up capital dilution.',
      'Snapshot validation rows sync to PostgreSQL (`quarterly_report_snapshots`) and auto-backfill 3M/6M/12M forward returns as new EOD sessions arrive.',
    ],
  };
}

function addCalendarDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Auto-backfills 3M/6M/12M forward returns on saved quarterly_report_snapshots */
export function backfillQuarterlyReportForwardReturns(dataDir: string, store: MarketStore): number {
  const db = getAppDb(dataDir);
  const pending = db.query<{
    snapshot_date: string;
    symbol: string;
    entry_ltp: number | null;
    ret_3m_pct: number | null;
    ret_6m_pct: number | null;
    ret_12m_pct: number | null;
  }>(
    `SELECT snapshot_date, symbol, entry_ltp, ret_3m_pct, ret_6m_pct, ret_12m_pct
     FROM quarterly_report_snapshots
     WHERE entry_ltp IS NOT NULL AND entry_ltp > 0
       AND (ret_3m_pct IS NULL OR ret_6m_pct IS NULL OR ret_12m_pct IS NULL)`
  );
  if (pending.length === 0) return 0;

  let updated = 0;
  const cache = new Map<string, PriceRow[]>();

  db.transaction(() => {
    for (const row of pending) {
      const sym = row.symbol.toUpperCase();
      let hist = cache.get(sym);
      if (!hist) {
        hist = store.getSymbolHistory(sym);
        cache.set(sym, hist);
      }
      if (hist.length === 0 || !row.entry_ltp) continue;

      const forwardRet = (targetDays: number): number | null => {
        const target = addCalendarDays(row.snapshot_date, targetDays);
        const match = hist!.find((b) => b.date >= target && b.close > 0);
        if (!match) return null;
        return round2(((match.close - row.entry_ltp!) / row.entry_ltp!) * 100);
      };

      const r3 = row.ret_3m_pct ?? forwardRet(90);
      const r6 = row.ret_6m_pct ?? forwardRet(180);
      const r12 = row.ret_12m_pct ?? forwardRet(365);

      if (r3 !== row.ret_3m_pct || r6 !== row.ret_6m_pct || r12 !== row.ret_12m_pct) {
        db.run(
          `UPDATE quarterly_report_snapshots
           SET ret_3m_pct = ?, ret_6m_pct = ?, ret_12m_pct = ?
           WHERE snapshot_date = ? AND symbol = ?`,
          [r3, r6, r12, row.snapshot_date, row.symbol]
        );
        updated += 1;
      }
    }
  });
  return updated;
}

export function computeQuarterlyReportValidation(dataDir: string): QuarterlyValidationResponse {
  const db = getAppDb(dataDir);
  const rows = db.query<{
    snapshot_date: string;
    verdict: string;
    ret_3m_pct: number | null;
    ret_6m_pct: number | null;
    ret_12m_pct: number | null;
  }>(
    `SELECT snapshot_date, verdict, ret_3m_pct, ret_6m_pct, ret_12m_pct
     FROM quarterly_report_snapshots`
  );

  if (rows.length === 0) return emptyValidationSummary();

  const stats = (vals: Array<number | null>) => {
    const clean = vals.filter((v): v is number => v !== null && Number.isFinite(v));
    if (clean.length === 0) return { count: 0, avg: null, hit: null };
    const avg = round2(clean.reduce((s, v) => s + v, 0) / clean.length);
    const hit = round1((clean.filter((v) => v > 0).length / clean.length) * 100);
    return { count: clean.length, avg, hit };
  };

  const bucketDefs = [
    { verdict: 'Undervalued & Improving', label: 'Undervalued & Improving' },
    { verdict: 'Improving Watch', label: 'Improving Watch' },
    { verdict: 'Fair / Mixed', label: 'Fair / Mixed' },
    { verdict: 'Weak / Overvalued', label: 'Weak / Overvalued' },
  ];

  const buckets: QuarterlyValidationBucket[] = bucketDefs.map((b) => {
    const group = rows.filter((r) => r.verdict === b.verdict);
    const s3 = stats(group.map((g) => g.ret_3m_pct));
    const s6 = stats(group.map((g) => g.ret_6m_pct));
    const s12 = stats(group.map((g) => g.ret_12m_pct));
    return {
      verdict: b.verdict,
      label: b.label,
      count: group.length,
      matured3mCount: s3.count,
      avgRet3mPct: s3.avg,
      hitRate3mPct: s3.hit,
      matured6mCount: s6.count,
      avgRet6mPct: s6.avg,
      hitRate6mPct: s6.hit,
      matured12mCount: s12.count,
      avgRet12mPct: s12.avg,
      hitRate12mPct: s12.hit,
    };
  });

  const sortedDates = Array.from(new Set(rows.map((r) => r.snapshot_date))).sort();
  const hasMatured = buckets.some((b) => b.matured3mCount > 0 || b.matured6mCount > 0 || b.matured12mCount > 0);
  const status: QuarterlyValidationResponse['status'] = hasMatured ? 'validated' : 'insufficient_history';

  return {
    status,
    totalSnapshots: rows.length,
    distinctDates: sortedDates.length,
    earliestDate: sortedDates[0] ?? null,
    latestDate: sortedDates[sortedDates.length - 1] ?? null,
    buckets,
    note: hasMatured
      ? `Realized forward returns computed across ${rows.length} snapshot(s) (${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]}).`
      : `${rows.length} snapshot row(s) saved across ${sortedDates.length} date(s). Forward 3M/6M/12M returns backfill automatically as future EOD bars load.`,
  };
}

export function saveQuarterlyReportSnapshots(
  dataDir: string,
  response: QuarterlyReportsResponse,
  snapshotDateOverride?: string
): { snapshotDate: string; savedCount: number } {
  const db = getAppDb(dataDir);
  const snapshotDate = snapshotDateOverride || response.summary.asOfDate || new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    for (const r of response.rows) {
      db.run(
        `INSERT INTO quarterly_report_snapshots (
           snapshot_date, symbol, sector, sector_group, period_label, quarter,
           verdict, undervalued_score, report_quality_score, valuation_score,
           earnings_quality_flag, dilution_status, inflection_label,
           entry_ltp, pe, pb, margin_of_safety_pct, price_ret_60d_pct, reaction_gap_pct,
           smart_broker_label, own_pe_discount_pct, session_mode, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(snapshot_date, symbol) DO UPDATE SET
           period_label = excluded.period_label,
           quarter = excluded.quarter,
           verdict = excluded.verdict,
           undervalued_score = excluded.undervalued_score,
           report_quality_score = excluded.report_quality_score,
           valuation_score = excluded.valuation_score,
           earnings_quality_flag = excluded.earnings_quality_flag,
           dilution_status = excluded.dilution_status,
           inflection_label = excluded.inflection_label,
           entry_ltp = excluded.entry_ltp,
           pe = excluded.pe,
           pb = excluded.pb,
           margin_of_safety_pct = excluded.margin_of_safety_pct,
           price_ret_60d_pct = excluded.price_ret_60d_pct,
           reaction_gap_pct = excluded.reaction_gap_pct,
           smart_broker_label = excluded.smart_broker_label,
           own_pe_discount_pct = excluded.own_pe_discount_pct,
           session_mode = excluded.session_mode`,
        [
          snapshotDate,
          r.symbol.toUpperCase(),
          r.sector,
          r.sectorGroup,
          r.periodLabel,
          r.quarter,
          r.verdict,
          r.undervaluedScore,
          r.reportQualityScore,
          r.valuationScore,
          r.coreQuality.flag,
          r.dilution.status,
          r.inflection.label,
          r.ltp,
          r.pe,
          r.pb,
          r.marginOfSafetyPct,
          r.reactionBroker.priceRet60dPct,
          r.reactionBroker.reactionGapPct,
          r.reactionBroker.smartBrokerLabel,
          r.ownValuationBand.ownPeDiscountPct,
          response.summary.sessionMode,
          nowIso,
        ]
      );
    }
  });

  return { snapshotDate, savedCount: response.rows.length };
}

export function buildQuarterlyReportsDigest(
  store: MarketStore,
  vault: FundamentalVault,
  options: {
    dataDir?: string;
    equityOnly?: boolean;
    sessionMode?: 'LIVE' | 'EOD';
    liveTradingDate?: string | null;
    liveLtpBySymbol?: Map<string, number> | null;
    benchmarkFdRatePct?: number;
    annualWeightPct?: number;
    fiscalYear?: string;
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
  const requestedFy = (options.fiscalYear ?? 'ALL').trim();
  const isSpecificFy = requestedFy !== '' && requestedFy.toUpperCase() !== 'ALL';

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
  const priceHistoryBySymbol = new Map<string, PriceRow[]>();
  const brokerGuardBySymbol = new Map<string, SmartBrokerSymbolGuard | null>();
  const allFySet = new Set<string>();
  const effectiveScreenerRows: ScreenedCompanyRow[] = [];

  for (const row of universe.rows) {
    if (!row.hasFundamentalData) continue;
    const sym = row.symbol.toUpperCase();
    const ledger = vault.getCompanyLedger(row.symbol);
    const records = ledger?.records ?? [];
    for (const r of records) {
      if (r.fiscalYear) allFySet.add(r.fiscalYear);
    }

    if (isSpecificFy) {
      const fyRecords = records.filter((r) => r.fiscalYear === requestedFy);
      if (fyRecords.length === 0) continue;
      // Prefer Q4 / Annual when inspecting a historical FY, else latest available quarter in that FY
      const preferred =
        fyRecords.find((r) => r.quarter === 'Q4') ??
        fyRecords.find((r) => r.quarter === 'Annual') ??
        fyRecords.sort((a, b) => b.sortKey - a.sortKey)[0];
      const priorSameFy = records.filter((r) => r.sortKey <= preferred.sortKey);
      historyBySymbol.set(sym, [preferred, ...priorSameFy.filter((r) => r !== preferred)]);

      const m = preferred.metrics;
      const yoyPeer = records.find(
        (r) =>
          r !== preferred &&
          r.quarter === preferred.quarter &&
          r.sortKey < preferred.sortKey
      );
      const yoyPct = (cur: number | null, prev: number | null): number | null => {
        if (cur === null || prev === null || prev === 0 || !Number.isFinite(cur) || !Number.isFinite(prev)) {
          return null;
        }
        return round1(((cur - prev) / Math.abs(prev)) * 100);
      };
      const effEps = m.eps?.value ?? null;
      const effBvps = m.bvps?.value ?? null;
      const ltp = row.market?.ltp ?? null;
      const adjustedRow: ScreenedCompanyRow = {
        ...row,
        latestPeriod: {
          ...row.latestPeriod,
          fiscalYear: preferred.fiscalYear,
          quarter: preferred.quarter,
          periodLabel: preferred.periodLabel,
          publicationDate: preferred.publicationDate,
        },
        keyMetrics: {
          ...row.keyMetrics,
          revenueCr: toCr(m.revenue?.value),
          operatingProfitCr: toCr(m.operatingProfit?.value),
          netProfitCr: toCr(m.netProfit?.value),
          netMarginPct: m.netProfitMarginPct?.value ?? null,
          roePct: m.roePct?.value ?? null,
          roaPct: m.roaPct?.value ?? null,
          roicPct: m.roicPct?.value ?? null,
          eps: effEps,
          bvps: effBvps,
          revenueYoyPct: yoyPct(metricVal(preferred, 'revenue'), metricVal(yoyPeer, 'revenue')),
          operatingProfitYoyPct: yoyPct(metricVal(preferred, 'operatingProfit'), metricVal(yoyPeer, 'operatingProfit')),
          netProfitYoyPct: yoyPct(metricVal(preferred, 'netProfit'), metricVal(yoyPeer, 'netProfit')),
          epsYoyPct: yoyPct(metricVal(preferred, 'eps'), metricVal(yoyPeer, 'eps')),
          bvpsYoyPct: yoyPct(metricVal(preferred, 'bvps'), metricVal(yoyPeer, 'bvps')),
          pe: ltp !== null && effEps !== null && effEps > 0 ? round2(ltp / effEps) : m.reportedPe?.value ?? null,
          pb: ltp !== null && effBvps !== null && effBvps > 0 ? round2(ltp / effBvps) : m.reportedPb?.value ?? null,
          debtToEquity: m.debtToEquity?.value ?? null,
          nplPct: m.nplPct?.value ?? null,
          carPct: m.carPct?.value ?? null,
          ocfCr: toCr(m.operatingCashFlow?.value),
          fcfCr: toCr(m.freeCashFlow?.value),
        },
      };
      effectiveScreenerRows.push(adjustedRow);
    } else {
      if (records.length > 0) historyBySymbol.set(sym, records);
      effectiveScreenerRows.push(row);
    }

    const hist = store.getSymbolHistory(sym, sessionMode === 'EOD' ? asOfDate ?? undefined : undefined);
    if (hist.length > 0) priceHistoryBySymbol.set(sym, hist);

    if (options.dataDir) {
      try {
        brokerGuardBySymbol.set(
          sym,
          getSmartBrokerSymbolGuard(options.dataDir, sym, {
            sessionMode,
            liveTradingDate: options.liveTradingDate ?? null,
            liveLtpBySymbol: options.liveLtpBySymbol ?? null,
          })
        );
      } catch {
        brokerGuardBySymbol.set(sym, null);
      }
    }
  }

  let validationSummary = emptyValidationSummary();
  if (options.dataDir) {
    try {
      backfillQuarterlyReportForwardReturns(options.dataDir, store);
      validationSummary = computeQuarterlyReportValidation(options.dataDir);
    } catch {
      validationSummary = emptyValidationSummary();
    }
  }

  const full = scoreQuarterlyReportUniverse(effectiveScreenerRows, {
    asOfDate,
    sessionMode,
    benchmarkFdRatePct,
    selectedFiscalYear: isSpecificFy ? requestedFy : 'ALL',
    availableFiscalYears: Array.from(allFySet),
    liveLtpBySymbol: options.liveLtpBySymbol ?? undefined,
    historyBySymbol,
    priceHistoryBySymbol,
    brokerGuardBySymbol,
    validationSummary,
  });

  const qFilter = (options.quarter ?? 'ALL').toUpperCase();
  const sFilter = (options.sector ?? 'ALL').trim().toLowerCase();
  const vFilter = (options.verdict ?? 'ALL').trim().toLowerCase();
  const search = (options.search ?? '').trim().toLowerCase();

  const filtered = full.rows.filter((r) => {
    if (isSpecificFy && r.fiscalYear !== requestedFy) return false;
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
