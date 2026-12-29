import type {
  QuarterlyStatementRecord,
  ScreenedCompanyRow,
  SectorGroup,
} from '../../src/types/fundamental.ts';
import type { PriceRow } from '../../src/types/market.ts';
import type {
  BalanceSheetRiskFlag,
  BuyZoneStatus,
  DecisionTag,
  DividendCapacityBasis,
  DividendCapacityStatus,
  EarlyArchetypeId,
  EpsSourceKind,
  GrowthMetricComparison,
  GrowthMomentumLabel,
  MarketCapCategory,
  OwnHistoricalValuationBand,
  QoqCalculationBasis,
  QuarterlyBalanceSheetRisk,
  QuarterlyBuyZoneSignal,
  QuarterlyCoreQualitySignal,
  QuarterlyDerivedRatios,
  QuarterlyDilutionSignal,
  QuarterlyDividendCapacity,
  QuarterlyEarlySignal,
  QuarterlyHistoryPoint,
  QuarterlyInflectionSignal,
  QuarterlyPeriodGrowth,
  QuarterlyReactionAndBrokerSignal,
  QuarterlyReportRow,
  QuarterlyReportsResponse,
  QuarterlySectorDrivers,
  QuarterlyValidationBucket,
  QuarterlyValidationResponse,
  QuarterlyVerdict,
  SniperActionTag,
  SniperWatchItem,
  TrendGuardState,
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
export function computeCoreQualitySignal(
  row: ScreenedCompanyRow,
  ctx?: { reservesCr?: number | null; paidUpCapitalCr?: number | null; effectiveEps?: number | null }
): QuarterlyCoreQualitySignal {
  const km = row.keyMetrics;
  const activeEps = ctx?.effectiveEps !== undefined ? ctx.effectiveEps : km.eps;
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

  // Sanity guard 1: Net Profit dramatically exceeding Operating Revenue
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

  // Sanity guard 2: Reported Revenue is exactly 0 despite positive Net Profit or EPS (e.g. ENL/HATHY parse gap)
  if (
    km.revenueCr !== null &&
    km.revenueCr === 0 &&
    ((km.netProfitCr !== null && km.netProfitCr > 0) || (activeEps !== null && activeEps > 0))
  ) {
    return {
      flag: 'Data Anomaly',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Op. Revenue is 0 despite positive Net Profit/EPS — incomplete filing parse; blocked from Buy signals.`,
    };
  }

  // Sanity guard 3: Opposite sign between Net Profit and EPS (e.g. ADBL +NP / -EPS contradiction)
  if (
    km.netProfitCr !== null &&
    activeEps !== null &&
    Math.abs(km.netProfitCr) > 0.05 &&
    Math.abs(activeEps) > 0.05 &&
    Math.sign(km.netProfitCr) !== Math.sign(activeEps)
  ) {
    return {
      flag: 'Data Anomaly',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Net Profit (${km.netProfitCr.toFixed(2)} Cr) and EPS (${activeEps.toFixed(2)}) have opposite signs — verify preference dividend / filing parse.`,
    };
  }

  // Sanity guard 4: Share-count / unit scale anomaly (e.g. CIT Res/Cap >25x or BVPS >2500 without revenue verification)
  const resToCap =
    ctx?.reservesCr !== null &&
    ctx?.reservesCr !== undefined &&
    ctx?.paidUpCapitalCr !== null &&
    ctx?.paidUpCapitalCr !== undefined &&
    ctx.paidUpCapitalCr > 0
      ? ctx.reservesCr / ctx.paidUpCapitalCr
      : null;
  if (
    (resToCap !== null && resToCap > 25) ||
    (km.revenueCr === null && km.bvps !== null && km.bvps > 2500)
  ) {
    return {
      flag: 'Data Anomaly',
      oneOffGapPct,
      ocfToProfitRatio,
      note: `Possible share-unit/scale anomaly (Res/Cap ${resToCap !== null ? `${resToCap.toFixed(1)}x` : '—'}, BVPS Rs ${km.bvps !== null ? km.bvps.toFixed(0) : '—'}) — blocked from false Sniper Buy Zone.`,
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

export interface DerivedRatioInputs {
  sectorGroup: SectorGroup;
  marketCapCr: number | null;
  paidUpCapitalCr: number | null;
  outstandingShares: number | null;
  operatingProfitCr: number | null;
  ebitCr: number | null;
  depreciationCr: number | null;
  interestExpenseCr: number | null;
  netProfitCr: number | null;
  revenueCr: number | null;
  netWorthCr: number | null;
  totalAssetsCr: number | null;
  reservesCr: number | null;
  retainedEarningsCr: number | null;
  totalDebtCr: number | null;
  cashCr: number | null;
  fcfCr: number | null;
  ownerEarningsCr: number | null;
}

/** Computes transparent Balance Sheet, P&L, and Cash Flow derived ratios (zero fabrication). */
export function computeDerivedRatios(inp: DerivedRatioInputs): QuarterlyDerivedRatios {
  const bfi = isBfiOrMicro(inp.sectorGroup);

  const operatingBase = inp.ebitCr ?? (!bfi ? inp.operatingProfitCr : null);
  const ebitdaCr =
    !bfi && operatingBase !== null && inp.depreciationCr !== null
      ? round2(operatingBase + inp.depreciationCr)
      : null;

  const interestCoverage =
    !bfi &&
    operatingBase !== null &&
    inp.interestExpenseCr !== null &&
    inp.interestExpenseCr > 0
      ? round2(operatingBase / inp.interestExpenseCr)
      : null;

  const effShares =
    inp.outstandingShares !== null && inp.outstandingShares > 0
      ? inp.outstandingShares
      : inp.paidUpCapitalCr !== null && inp.paidUpCapitalCr > 0
        ? (inp.paidUpCapitalCr * CRORE) / 100
        : null;

  const cashEarningsPerShare =
    !bfi &&
    inp.netProfitCr !== null &&
    inp.depreciationCr !== null &&
    effShares !== null &&
    effShares > 0
      ? round2(((inp.netProfitCr + inp.depreciationCr) * CRORE) / effShares)
      : null;

  const priceToEbitda =
    ebitdaCr !== null && ebitdaCr > 0 && inp.marketCapCr !== null && inp.marketCapCr > 0
      ? round2(inp.marketCapCr / ebitdaCr)
      : null;

  const reserveToCapitalRatio =
    inp.reservesCr !== null && inp.paidUpCapitalCr !== null && inp.paidUpCapitalCr > 0
      ? round2(inp.reservesCr / inp.paidUpCapitalCr)
      : null;

  const retainedToCapitalPct =
    inp.retainedEarningsCr !== null && inp.paidUpCapitalCr !== null && inp.paidUpCapitalCr > 0
      ? round1((inp.retainedEarningsCr / inp.paidUpCapitalCr) * 100)
      : null;

  const netDebtCr =
    inp.totalDebtCr !== null && inp.cashCr !== null
      ? round2(inp.totalDebtCr - inp.cashCr)
      : null;

  const netDebtToEquity =
    netDebtCr !== null && inp.netWorthCr !== null && inp.netWorthCr > 0
      ? round2(netDebtCr / inp.netWorthCr)
      : null;

  const fcfYieldPct =
    inp.fcfCr !== null && inp.marketCapCr !== null && inp.marketCapCr > 0
      ? round2((inp.fcfCr / inp.marketCapCr) * 100)
      : null;

  const ownerEarningsYieldPct =
    inp.ownerEarningsCr !== null && inp.marketCapCr !== null && inp.marketCapCr > 0
      ? round2((inp.ownerEarningsCr / inp.marketCapCr) * 100)
      : null;

  const assetTurnover =
    inp.revenueCr !== null && inp.totalAssetsCr !== null && inp.totalAssetsCr > 0
      ? round2(inp.revenueCr / inp.totalAssetsCr)
      : null;

  const leverageRatio =
    inp.totalAssetsCr !== null && inp.netWorthCr !== null && inp.netWorthCr > 0
      ? round2(inp.totalAssetsCr / inp.netWorthCr)
      : null;

  return {
    ebitdaCr,
    interestCoverage,
    cashEarningsPerShare,
    priceToEbitda,
    reserveToCapitalRatio,
    retainedToCapitalPct,
    netDebtCr,
    netDebtToEquity,
    fcfYieldPct,
    ownerEarningsYieldPct,
    assetTurnover,
    leverageRatio,
  };
}

export interface BalanceSheetRiskInputs {
  sectorGroup: SectorGroup;
  paidUpCapitalCr: number | null;
  reservesCr: number | null;
  retainedEarningsCr: number | null;
  netWorthCr: number | null;
  debtToEquity: number | null;
  interestCoverage: number | null;
  netDebtToEquity: number | null;
  currentRatio: number | null;
  nplPct: number | null;
  carPct: number | null;
  cdRatioPct: number | null;
  solvencyRatio: number | null;
}

/**
 * Balance-Sheet Solvency, Negative Reserve & Debt Risk Guard.
 * Catches companies like negative-reserve / heavy-debt hydro/industrial names
 * before they can ever appear as "Undervalued & Improving" or "SNIPER BUY ZONE".
 */
export function computeBalanceSheetRiskSignal(inp: BalanceSheetRiskInputs): QuarterlyBalanceSheetRisk {
  const bfi = isBfiOrMicro(inp.sectorGroup);
  const isIns = inp.sectorGroup === 'Insurance';
  const riskReasons: string[] = [];
  const watchReasons: string[] = [];

  const hasAnyMetric =
    inp.reservesCr !== null ||
    inp.retainedEarningsCr !== null ||
    inp.netWorthCr !== null ||
    inp.debtToEquity !== null ||
    inp.interestCoverage !== null ||
    inp.netDebtToEquity !== null ||
    inp.currentRatio !== null ||
    (bfi && (inp.nplPct !== null || inp.carPct !== null || inp.cdRatioPct !== null)) ||
    (isIns && inp.solvencyRatio !== null);

  if (!hasAnyMetric) {
    return {
      flag: 'Unavailable',
      isHardRisk: false,
      hasNegativeReserve: false,
      hasNegativeRetained: false,
      hasHighDebt: false,
      hasWeakCoverage: false,
      riskReasons: [],
      note: 'Reserves, debt, and solvency metrics missing — balance-sheet risk unverified.',
    };
  }

  let hasNegativeReserve = false;
  let hasNegativeRetained = false;
  let hasHighDebt = false;
  let hasWeakCoverage = false;
  let severe = false;

  if (inp.netWorthCr !== null && inp.netWorthCr <= 0) {
    severe = true;
    hasNegativeReserve = true;
    riskReasons.push(`Negative Net Worth (${inp.netWorthCr.toFixed(1)} Cr)`);
  }
  if (inp.reservesCr !== null && inp.reservesCr < 0) {
    hasNegativeReserve = true;
    riskReasons.push(`Neg. Reserves (${inp.reservesCr.toFixed(1)} Cr)`);
  }
  if (inp.retainedEarningsCr !== null && inp.retainedEarningsCr < 0) {
    hasNegativeRetained = true;
    const capRef = inp.paidUpCapitalCr;
    if (capRef === null || capRef <= 0 || Math.abs(inp.retainedEarningsCr) >= capRef * 0.1) {
      riskReasons.push(`Neg. Retained (${inp.retainedEarningsCr.toFixed(1)} Cr)`);
    } else {
      watchReasons.push(`Small Neg. Retained (${inp.retainedEarningsCr.toFixed(1)} Cr)`);
    }
  }

  if (bfi) {
    if (inp.carPct !== null && inp.carPct < 11.0) {
      severe = true;
      riskReasons.push(`Low CAR ${inp.carPct.toFixed(1)}% (<11%)`);
    }
    if (inp.nplPct !== null && inp.nplPct >= 5.0) {
      hasHighDebt = true;
      riskReasons.push(`High NPL ${inp.nplPct.toFixed(2)}% (≥5%)`);
    } else if (inp.nplPct !== null && inp.nplPct >= 3.5) {
      watchReasons.push(`Elevated NPL ${inp.nplPct.toFixed(2)}%`);
    }
    if (inp.cdRatioPct !== null && inp.cdRatioPct > 90) {
      watchReasons.push(`High CD Ratio ${inp.cdRatioPct.toFixed(1)}%`);
    }
  } else if (isIns) {
    if (inp.solvencyRatio !== null && inp.solvencyRatio < 1.3) {
      hasHighDebt = true;
      riskReasons.push(`Low Solvency ${inp.solvencyRatio.toFixed(2)}x (<1.3x)`);
    }
  } else {
    if (inp.debtToEquity !== null && inp.debtToEquity > 2.5) {
      hasHighDebt = true;
      riskReasons.push(`High D/E ${inp.debtToEquity.toFixed(2)}x (>2.5x)`);
    } else if (inp.debtToEquity !== null && inp.debtToEquity > 1.5) {
      watchReasons.push(`Elevated D/E ${inp.debtToEquity.toFixed(2)}x`);
    }

    if (inp.netDebtToEquity !== null && inp.netDebtToEquity > 2.0) {
      hasHighDebt = true;
      riskReasons.push(`Heavy Net Debt/Eq ${inp.netDebtToEquity.toFixed(2)}x`);
    }

    if (inp.interestCoverage !== null && inp.interestCoverage < 1.2) {
      hasWeakCoverage = true;
      riskReasons.push(`Weak Int. Cov ${inp.interestCoverage.toFixed(2)}x (<1.2x)`);
    } else if (inp.interestCoverage !== null && inp.interestCoverage < 2.0) {
      watchReasons.push(`Tight Int. Cov ${inp.interestCoverage.toFixed(2)}x`);
    }

    if (inp.currentRatio !== null && inp.currentRatio < 0.8) {
      watchReasons.push(`Low Liquidity ${inp.currentRatio.toFixed(2)}x`);
    }
  }

  const allReasons = [...riskReasons, ...watchReasons];
  const isHardRisk = severe || hasNegativeReserve || hasHighDebt || hasWeakCoverage || riskReasons.length > 0;

  let flag: BalanceSheetRiskFlag = 'Healthy';
  if (severe || ((hasNegativeReserve || riskReasons.some((r) => r.startsWith('Neg. Retained'))) && (hasHighDebt || hasWeakCoverage))) {
    flag = 'Severe Risk';
  } else if (hasNegativeReserve || riskReasons.some((r) => r.startsWith('Neg. Retained'))) {
    flag = 'Negative Reserve';
  } else if (hasHighDebt || hasWeakCoverage) {
    flag = 'Debt Stress';
  } else if (watchReasons.length > 0) {
    flag = 'Watch';
  }

  const note =
    allReasons.length > 0
      ? allReasons.join(' · ')
      : bfi
        ? 'Healthy reserves, NPL & capital buffer.'
        : 'Positive reserves with manageable debt & coverage.';

  return {
    flag,
    isHardRisk,
    hasNegativeReserve,
    hasNegativeRetained,
    hasHighDebt,
    hasWeakCoverage,
    riskReasons: allReasons,
    note,
  };
}

export interface DividendCapacityInputs {
  sectorGroup: SectorGroup;
  quarter: string;
  paidUpCapitalCr: number | null;
  retainedEarningsCr: number | null;
  reservesCr: number | null;
  netWorthCr: number | null;
  netProfitCr: number | null;
  payoutRatioPct: number | null;
  debtToEquity: number | null;
  ltp: number | null;
  balanceSheetRisk: QuarterlyBalanceSheetRisk;
}

/**
 * Estimates distributable dividend % on Paid-Up Capital (face value Rs 100)
 * using Retained Earnings + remaining FY annualized Net Profit (no double-counting YTD profit).
 * Blocked to 0% when reserves/equity are negative or severe risk flags fire.
 */
export function computeDividendCapacitySignal(inp: DividendCapacityInputs): QuarterlyDividendCapacity {
  const cap = inp.paidUpCapitalCr;
  if (cap === null || cap <= 0) {
    return {
      status: 'Unavailable',
      basis: 'unavailable',
      estDividendPct: null,
      distributablePoolPct: null,
      rePlusRemNpToCapPct: null,
      rePlusNpToCapPct: null,
      retainedToCapPct: null,
      annualizedNpToCapPct: null,
      impliedYieldPct: null,
      note: 'Paid-Up Capital missing — cannot estimate dividend %.',
    };
  }

  const q = inp.quarter.toUpperCase();
  const annualizeFactor = q === 'Q1' ? 4 : q === 'Q2' ? 2 : q === 'Q3' ? 4 / 3 : 1;
  // Remaining fraction of FY not yet inside period-end Balance Sheet Retained Earnings
  const remainingFactor = q === 'Q1' ? 0.75 : q === 'Q2' ? 0.5 : q === 'Q3' ? 0.25 : 0;

  const bfi = isBfiOrMicro(inp.sectorGroup);
  // NRB directive requires BFIs to appropriate 20% to General Reserve + 1% CSR before distribution
  const netToReFactor = bfi ? 0.79 : 1;

  const retained = inp.retainedEarningsCr;
  const annNp = inp.netProfitCr !== null ? round2(inp.netProfitCr * annualizeFactor) : null;
  const remNpRaw = annNp !== null ? annNp * remainingFactor : 0;
  // Do NOT clamp negative remNp to 0 — projected losses erode positive Retained Earnings
  const remNp = remNpRaw > 0 ? remNpRaw * netToReFactor : remNpRaw;

  const retainedToCapPct = retained !== null ? round1((retained / cap) * 100) : null;
  const rePlusRemNpToCapPct =
    retained !== null ? round1(((retained + remNp) / cap) * 100) : null;
  const rePlusNpToCapPct =
    retained !== null && inp.netProfitCr !== null
      ? round1(((retained + inp.netProfitCr) / cap) * 100)
      : null;
  const annualizedNpToCapPct = annNp !== null ? round1((annNp / cap) * 100) : null;

  // Hard block when company has negative reserves / equity / accumulated loss exceeding profit
  const negativeResOrEquity =
    (inp.reservesCr !== null && inp.reservesCr < 0) ||
    (inp.netWorthCr !== null && inp.netWorthCr <= 0) ||
    inp.balanceSheetRisk.flag === 'Severe Risk';
  const unrecoverableLoss =
    retained !== null && retained < 0 && retained + remNp <= 0;

  if (negativeResOrEquity || unrecoverableLoss) {
    return {
      status: 'Blocked',
      basis: 'blocked',
      estDividendPct: 0,
      distributablePoolPct: round1(Math.min(0, ((retained ?? 0) + remNp) / cap * 100)),
      rePlusRemNpToCapPct,
      rePlusNpToCapPct,
      retainedToCapPct,
      annualizedNpToCapPct,
      impliedYieldPct: 0,
      note: negativeResOrEquity
        ? 'Dividend blocked: Negative reserves / equity or severe solvency risk.'
        : 'Dividend blocked: Accumulated loss exceeds remaining FY profit.',
    };
  }

  if (retained === null && annNp === null) {
    return {
      status: 'Unavailable',
      basis: 'unavailable',
      estDividendPct: null,
      distributablePoolPct: null,
      rePlusRemNpToCapPct: null,
      rePlusNpToCapPct: null,
      retainedToCapPct: null,
      annualizedNpToCapPct: null,
      impliedYieldPct: null,
      note: 'Retained Earnings and Net Profit both missing.',
    };
  }

  let basis: DividendCapacityBasis;
  let poolCr: number;

  if (retained !== null && annNp !== null) {
    basis = 're_plus_rem_np';
    poolCr = Math.max(0, retained + remNp);
  } else if (retained !== null) {
    basis = 'retained_only';
    poolCr = Math.max(0, retained);
  } else {
    basis = 'np_proxy';
    const proxyNp = annNp ?? 0;
    poolCr = Math.max(0, proxyNp > 0 ? proxyNp * netToReFactor : 0);
  }

  const distributablePoolPct = round1((poolCr / cap) * 100);

  let conservativeFactor = bfi ? 0.65 : 0.6;
  if (!bfi && inp.balanceSheetRisk.hasWeakCoverage) {
    conservativeFactor = 0;
  } else if (!bfi && (inp.balanceSheetRisk.hasHighDebt || (inp.debtToEquity !== null && inp.debtToEquity > 1.5))) {
    conservativeFactor = 0.3;
  }

  let estPct: number;
  if (
    conservativeFactor > 0 &&
    inp.payoutRatioPct !== null &&
    inp.payoutRatioPct > 0 &&
    inp.payoutRatioPct <= 100 &&
    annualizedNpToCapPct !== null &&
    annualizedNpToCapPct > 0
  ) {
    estPct = Math.min(distributablePoolPct, annualizedNpToCapPct * (inp.payoutRatioPct / 100));
  } else {
    estPct = distributablePoolPct * conservativeFactor;
  }

  estPct = round1(clamp(estPct, 0, 150));
  const impliedYieldPct =
    inp.ltp !== null && inp.ltp > 0 ? round2((estPct * 100) / inp.ltp) : null;

  let status: DividendCapacityStatus;
  if (estPct >= 15) status = 'Strong (≥15%)';
  else if (estPct >= 5) status = 'Moderate (5–15%)';
  else status = 'Low (<5%)';

  const basisLabel =
    basis === 're_plus_rem_np'
      ? remainingFactor === 0
        ? 'RE only (Q4 already includes FY NP)'
        : bfi
          ? 'RE + Rem. FY NP (after 21% NRB res.)'
          : 'RE + Rem. FY NP'
      : basis === 'retained_only'
        ? 'Retained only'
        : bfi
          ? 'Ann. NP proxy after 21% NRB res. (RE missing)'
          : 'Ann. NP proxy (RE missing)';

  const debtNote =
    inp.balanceSheetRisk.hasHighDebt || inp.balanceSheetRisk.hasWeakCoverage
      ? ' · Capped for debt stress'
      : '';

  return {
    status,
    basis,
    estDividendPct: estPct,
    distributablePoolPct,
    rePlusRemNpToCapPct,
    rePlusNpToCapPct,
    retainedToCapPct,
    annualizedNpToCapPct,
    impliedYieldPct,
    note: `Est. ~${estPct.toFixed(1)}% on Paid-Up (Pool ${distributablePoolPct.toFixed(1)}% · ${basisLabel})${debtNote} — projection only, not declared.`,
  };
}

function parseBsStartYear(fy: string | null | undefined): number | null {
  if (!fy) return null;
  const m = String(fy).match(/(\d{2,4})/);
  if (!m) return null;
  const y = Number(m[1]);
  if (!Number.isFinite(y)) return null;
  return y < 100 ? 2000 + y : y;
}

function normQuarter(q: string | null | undefined): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
  const s = String(q ?? '').toUpperCase();
  if (s === 'Q1') return 'Q1';
  if (s === 'Q2') return 'Q2';
  if (s === 'Q3') return 'Q3';
  return 'Q4';
}

function safeGrowthCalc(cur: number | null, prev: number | null): {
  pct: number | null;
  delta: number | null;
  turnaround: boolean;
} {
  if (cur === null || prev === null || !Number.isFinite(cur) || !Number.isFinite(prev)) {
    return { pct: null, delta: null, turnaround: false };
  }
  const delta = round2(cur - prev);
  if (prev === 0) return { pct: null, delta, turnaround: false };
  const pct = round1(((cur - prev) / Math.abs(prev)) * 100);
  return { pct, delta, turnaround: prev < 0 && cur > 0 };
}

function emptyGrowthMetric(current: number | null = null): GrowthMetricComparison {
  return {
    current,
    prevQuarter: null,
    prevYearSameQ: null,
    qoqPct: null,
    qoqDelta: null,
    yoyPct: null,
    yoyDelta: null,
  };
}

/**
 * Computes true Previous-Quarter (QoQ) and Same-Quarter-Last-Year (YoY) comparisons.
 * For NEPSE cumulative YTD flow items (Revenue, Op. Profit, Net Profit), subtracts the
 * prior same-FY cumulative filing to derive standalone-quarter QoQ whenever available
 * (so Q2 isn't falsely +100% vs Q1 and Q1 isn't falsely -75% vs Q4).
 * EPS is compared directly (NEPSE filings typically report annualized EPS).
 * Balance-sheet stock items (Reserves, Retained Earnings, BVPS, Net Worth, Debt) are compared filing-to-filing.
 */
export interface TtmEpsSignal {
  epsTtm: number | null; // strictly real TTM / 12M (null if unavailable)
  epsRawQuarter: number | null; // non-annualized actual Q1/Q2/Q3 EPS (stored separately for reference)
  epsAnnualized: number | null; // reported/implied annualized EPS
  epsEffective: number | null; // 12M-basis EPS for P/E: reported TTM -> Q4 12M -> 4Q TTM -> annualized fallback
  epsSource: EpsSourceKind;
  epsSourceLabel: string;
  epsTtmPeriod: string | null;
}

const QUARTER_ANNUALIZE_MULT: Record<string, number> = {
  Q1: 4,
  Q2: 2,
  Q3: 4 / 3,
  Q4: 1,
  Annual: 1,
};

const QUARTER_YTD_FRACTION: Record<string, number> = {
  Q1: 0.25,
  Q2: 0.5,
  Q3: 0.75,
  Q4: 1,
  Annual: 1,
};

function hasAnnualizedEpsLabel(rec: QuarterlyStatementRecord | undefined): boolean {
  const lines = rec?.rawLineItems;
  if (!Array.isArray(lines)) return false;
  return lines.some(
    (li) =>
      /eps|earning\s*per\s*share|earnings\s*per\s*share/i.test(li.particulars ?? '') &&
      /annualiz/i.test(li.particulars ?? '')
  );
}

/**
 * Keeps P/E on an accurate 12-month basis (e.g. EBL ~20.0x TTM instead of 82x Q1-only):
 * 1) Reported EPS TTM (NepseAlpha)
 * 2) Q4 / Annual 12-month filing EPS
 * 3) Computed true 4-quarter rolling TTM from ShareSansar history (curYTD + prevFY_Q4 - prevFY_sameQ_YTD)
 * 4) Reported Annualized EPS fallback (single-quarter companies awaiting backfill)
 *
 * Also computes `epsRawQuarter` separately (non-annualized actual Q1/Q2/Q3 EPS, without double-dividing already-raw filings).
 */
export function computeTtmEpsSignal(
  records: QuarterlyStatementRecord[] | undefined,
  latestRec: QuarterlyStatementRecord | undefined,
  fallbackEps: number | null,
  reportedEpsTtm?: { epsTtm: number; period: string | null } | null,
  fallbackQuarter?: string | null
): TtmEpsSignal {
  const q = latestRec?.quarter ?? fallbackQuarter ?? null;
  const reportedRaw =
    metricVal(latestRec, 'eps') !== null
      ? round2(metricVal(latestRec, 'eps')!)
      : fallbackEps !== null && Number.isFinite(fallbackEps)
        ? round2(fallbackEps)
        : null;

  // Separately calculate non-annualized Q1/Q2/Q3 EPS for transparency (never inflates P/E to 4x!)
  let epsRawQuarter: number | null = null;
  let impliedAnnEps: number | null = reportedRaw;
  if (q === 'Q1' || q === 'Q2' || q === 'Q3') {
    const mult = QUARTER_ANNUALIZE_MULT[q] ?? 1;
    const np = metricVal(latestRec, 'netProfit');
    const shares = metricVal(latestRec, 'outstandingShares');
    const shareCap = metricVal(latestRec, 'shareCapital');
    const rawFromPl =
      np !== null && shares !== null && shares > 0
        ? np / shares
        : np !== null && shareCap !== null && shareCap > 0
          ? np / (shareCap / 100)
          : null;

    if (reportedRaw !== null) {
      const labeledAnn = hasAnnualizedEpsLabel(latestRec);
      if (rawFromPl !== null && Number.isFinite(rawFromPl) && Math.abs(rawFromPl) >= 0.05) {
        const ratio = reportedRaw / rawFromPl;
        const looksAnnualized = ratio > 0 && Math.abs(ratio - mult) / mult <= 0.25;
        const looksAlreadyRaw = ratio > 0 && Math.abs(ratio - 1) <= 0.25;
        if (looksAnnualized) {
          epsRawQuarter = round2(reportedRaw / mult);
          impliedAnnEps = reportedRaw;
        } else if (looksAlreadyRaw) {
          epsRawQuarter = reportedRaw;
          impliedAnnEps = round2(reportedRaw * mult);
        } else if (labeledAnn) {
          epsRawQuarter = round2(reportedRaw / mult);
          impliedAnnEps = reportedRaw;
        } else {
          epsRawQuarter = reportedRaw;
          impliedAnnEps = reportedRaw;
        }
      } else if (labeledAnn) {
        epsRawQuarter = round2(reportedRaw / mult);
        impliedAnnEps = reportedRaw;
      } else {
        epsRawQuarter = reportedRaw;
        impliedAnnEps = reportedRaw;
      }
    } else if (rawFromPl !== null && Number.isFinite(rawFromPl)) {
      epsRawQuarter = round2(rawFromPl);
      impliedAnnEps = round2(rawFromPl * mult);
    }
  }

  // Priority 1: Reported TTM (NepseAlpha)
  if (reportedEpsTtm && Number.isFinite(reportedEpsTtm.epsTtm)) {
    const val = round2(reportedEpsTtm.epsTtm);
    return {
      epsTtm: val,
      epsRawQuarter,
      epsAnnualized: impliedAnnEps,
      epsEffective: val,
      epsSource: 'reported_ttm',
      epsSourceLabel: 'TTM (Rep.)',
      epsTtmPeriod: reportedEpsTtm.period ?? latestRec?.periodLabel ?? null,
    };
  }

  // Priority 2: Full-year Q4 / Annual filing (already 12 months)
  if ((q === 'Q4' || q === 'Annual') && reportedRaw !== null) {
    return {
      epsTtm: reportedRaw,
      epsRawQuarter: null,
      epsAnnualized: reportedRaw,
      epsEffective: reportedRaw,
      epsSource: 'annual_filing',
      epsSourceLabel: 'Q4 TTM (12M)',
      epsTtmPeriod: latestRec?.periodLabel ?? null,
    };
  }

  // Priority 3: True 4-quarter rolling TTM from ShareSansar history
  if (latestRec && records && records.length >= 3 && (q === 'Q1' || q === 'Q2' || q === 'Q3')) {
    const curStartYear = parseBsStartYear(latestRec.fiscalYear);
    const curFrac = QUARTER_YTD_FRACTION[q] ?? null;
    if (curStartYear !== null && curFrac !== null && curFrac < 1) {
      const prevYear = curStartYear - 1;
      const prevAnnual = records.find(
        (r) =>
          parseBsStartYear(r.fiscalYear) === prevYear &&
          (r.quarter === 'Q4' || r.quarter === 'Annual')
      );
      const prevSameQ = records.find(
        (r) => parseBsStartYear(r.fiscalYear) === prevYear && r.quarter === q
      );

      if (prevAnnual && prevSameQ) {
        const curNp = metricVal(latestRec, 'netProfit');
        const prevAnnNp = metricVal(prevAnnual, 'netProfit');
        const prevSameNp = metricVal(prevSameQ, 'netProfit');
        const shares = metricVal(latestRec, 'outstandingShares');

        if (
          curNp !== null &&
          prevAnnNp !== null &&
          prevSameNp !== null &&
          shares !== null &&
          shares > 0
        ) {
          const val = round2((curNp + prevAnnNp - prevSameNp) / shares);
          if (Number.isFinite(val)) {
            return {
              epsTtm: val,
              epsRawQuarter,
              epsAnnualized: impliedAnnEps,
              epsEffective: val,
              epsSource: 'computed_ttm',
              epsSourceLabel: '4Q TTM',
              epsTtmPeriod: latestRec.periodLabel,
            };
          }
        }

        const curEps = metricVal(latestRec, 'eps');
        const prevAnnEps = metricVal(prevAnnual, 'eps');
        const prevSameEps = metricVal(prevSameQ, 'eps');
        if (curEps !== null && prevAnnEps !== null && prevSameEps !== null) {
          const val = round2(curEps * curFrac + prevAnnEps - prevSameEps * curFrac);
          if (Number.isFinite(val)) {
            return {
              epsTtm: val,
              epsRawQuarter,
              epsAnnualized: impliedAnnEps,
              epsEffective: val,
              epsSource: 'computed_ttm',
              epsSourceLabel: '4Q TTM',
              epsTtmPeriod: latestRec.periodLabel,
            };
          }
        }
      }
    }
  }

  // Priority 4: 12M annualized fallback (for single-quarter companies awaiting ShareSansar backfill)
  if (impliedAnnEps !== null && Number.isFinite(impliedAnnEps)) {
    return {
      epsTtm: null,
      epsRawQuarter,
      epsAnnualized: impliedAnnEps,
      epsEffective: impliedAnnEps,
      epsSource: 'annualized_fallback',
      epsSourceLabel: 'Ann. (1Q)',
      epsTtmPeriod: null,
    };
  }

  return {
    epsTtm: null,
    epsRawQuarter,
    epsAnnualized: null,
    epsEffective: null,
    epsSource: 'unavailable',
    epsSourceLabel: 'N/A',
    epsTtmPeriod: null,
  };
}

function loadNepseAlphaEpsTtmMap(
  dataDir: string
): Map<string, { epsTtm: number; period: string | null }> {
  const out = new Map<string, { epsTtm: number; period: string | null }>();
  try {
    const db = getAppDb(dataDir);
    const rows = db.query<{ symbol: string; nepse_alpha_json: string | null }>(
      'SELECT symbol, nepse_alpha_json FROM company_intel_snapshots WHERE nepse_alpha_json IS NOT NULL'
    );
    for (const r of rows) {
      if (!r.nepse_alpha_json) continue;
      try {
        const na = JSON.parse(r.nepse_alpha_json) as {
          epsTtm?: unknown;
          epsReportedPeriod?: string | null;
          asOfDate?: string | null;
          quarterlyPerformance?: Array<{ epsTtm?: unknown; period?: string | null }>;
        };
        const direct = typeof na?.epsTtm === 'number' && Number.isFinite(na.epsTtm) ? na.epsTtm : null;
        if (direct !== null) {
          out.set(r.symbol.toUpperCase(), {
            epsTtm: round2(direct),
            period: na.asOfDate ?? na.epsReportedPeriod ?? null,
          });
          continue;
        }
        const qp = Array.isArray(na?.quarterlyPerformance) ? na.quarterlyPerformance : [];
        const latestQp = qp.find((q) => typeof q?.epsTtm === 'number' && Number.isFinite(q.epsTtm));
        if (latestQp && typeof latestQp.epsTtm === 'number') {
          out.set(r.symbol.toUpperCase(), {
            epsTtm: round2(latestQp.epsTtm),
            period: latestQp.period ?? null,
          });
        }
      } catch {
        // ignore malformed json snapshot
      }
    }
  } catch {
    // table may not exist in isolated tests
  }
  return out;
}

export function computePeriodGrowthSignal(
  recordsInput: QuarterlyStatementRecord[] | undefined,
  fallbackPeriodLabel = '—'
): QuarterlyPeriodGrowth {
  const sorted = [...(recordsInput ?? [])].sort((a, b) => b.sortKey - a.sortKey);
  const cur = sorted[0];
  if (!cur) {
    return {
      currentPeriodLabel: fallbackPeriodLabel,
      prevPeriodLabel: null,
      yoyPeriodLabel: null,
      qoqBasis: 'unavailable',
      momentum: 'Unavailable',
      note: 'No multi-quarter filing history available for QoQ / YoY comparison.',
      revenue: emptyGrowthMetric(),
      operatingProfit: emptyGrowthMetric(),
      netProfit: emptyGrowthMetric(),
      eps: emptyGrowthMetric(),
      reserves: emptyGrowthMetric(),
      retainedEarnings: emptyGrowthMetric(),
      bvps: emptyGrowthMetric(),
      netWorth: emptyGrowthMetric(),
      debt: emptyGrowthMetric(),
      roePct: emptyGrowthMetric(),
      nplPct: emptyGrowthMetric(),
    };
  }

  const findRec = (yr: number | null, q: 'Q1' | 'Q2' | 'Q3' | 'Q4'): QuarterlyStatementRecord | null => {
    if (yr === null) return null;
    const exact = sorted.find((r) => parseBsStartYear(r.fiscalYear) === yr && r.quarter === q);
    if (exact) return exact;
    if (q === 'Q4') {
      return sorted.find((r) => parseBsStartYear(r.fiscalYear) === yr && r.quarter === 'Annual') ?? null;
    }
    return null;
  };

  const curYr = parseBsStartYear(cur.fiscalYear);
  const curQ = normQuarter(cur.quarter);
  const prevChronRec =
    curQ === 'Q2'
      ? findRec(curYr, 'Q1')
      : curQ === 'Q3'
        ? findRec(curYr, 'Q2')
        : curQ === 'Q4'
          ? findRec(curYr, 'Q3')
          : findRec(curYr !== null ? curYr - 1 : null, 'Q4');
  // Fallback strictly to earlier period if exact adjacent quarter is missing (for balance-sheet stocks & raw display)
  const prevRec = prevChronRec ?? sorted.find((r) => r !== cur && r.sortKey < cur.sortKey) ?? null;
  const yoyRec = findRec(curYr !== null ? curYr - 1 : null, curQ);

  // Extract standalone single-quarter flow value (in Cr) ONLY if cumulative subtraction is valid
  const getStandaloneFlowCr = (
    rec: QuarterlyStatementRecord | null,
    key: 'revenue' | 'operatingProfit' | 'netProfit'
  ): { val: number | null; standalone: boolean } => {
    if (!rec) return { val: null, standalone: false };
    const rawCr = toCr(metricVal(rec, key));
    if (rawCr === null) return { val: null, standalone: false };
    const rq = normQuarter(rec.quarter);
    if (rq === 'Q1') return { val: rawCr, standalone: true };
    const ry = parseBsStartYear(rec.fiscalYear);
    const sameFyPrevQ: 'Q1' | 'Q2' | 'Q3' = rq === 'Q2' ? 'Q1' : rq === 'Q3' ? 'Q2' : 'Q3';
    const sameFyPrev = findRec(ry, sameFyPrevQ);
    if (!sameFyPrev) return { val: null, standalone: false };
    const prevRawCr = toCr(metricVal(sameFyPrev, key));
    if (prevRawCr === null) return { val: null, standalone: false };
    // Guard: if a portal already stored standalone quarter (< 85% of prior cumulative on positive prior), don't subtract
    if (prevRawCr > 0 && rawCr < prevRawCr * 0.85 && key === 'revenue') {
      return { val: null, standalone: false };
    }
    return { val: round2(rawCr - prevRawCr), standalone: true };
  };

  let usedStandaloneFlow = false;

  const buildFlowMetric = (key: 'revenue' | 'operatingProfit' | 'netProfit'): GrowthMetricComparison => {
    const curRawCr = toCr(metricVal(cur, key));
    const prevRawCr = prevRec ? toCr(metricVal(prevRec, key)) : null;
    const yoyRawCr = yoyRec ? toCr(metricVal(yoyRec, key)) : null;

    const rawQoq = safeGrowthCalc(curRawCr, prevRawCr);
    const yoy = safeGrowthCalc(curRawCr, yoyRawCr);

    const curSA = prevChronRec ? getStandaloneFlowCr(cur, key) : { val: null, standalone: false };
    const prevSA = prevChronRec ? getStandaloneFlowCr(prevChronRec, key) : { val: null, standalone: false };

    if (curSA.standalone && prevSA.standalone && curSA.val !== null && prevSA.val !== null) {
      usedStandaloneFlow = true;
      const saQoq = safeGrowthCalc(curSA.val, prevSA.val);
      return {
        current: curRawCr,
        prevQuarter: prevRawCr,
        prevYearSameQ: yoyRawCr,
        qoqPct: saQoq.pct,
        qoqDelta: saQoq.delta,
        yoyPct: yoy.pct,
        yoyDelta: yoy.delta,
        rawFilingQoqPct: rawQoq.pct,
        turnaroundQoq: saQoq.turnaround,
        turnaroundYoy: yoy.turnaround,
      };
    }

    return {
      current: curRawCr,
      prevQuarter: prevRawCr,
      prevYearSameQ: yoyRawCr,
      qoqPct: rawQoq.pct,
      qoqDelta: rawQoq.delta,
      yoyPct: yoy.pct,
      yoyDelta: yoy.delta,
      rawFilingQoqPct: rawQoq.pct,
      turnaroundQoq: rawQoq.turnaround,
      turnaroundYoy: yoy.turnaround,
    };
  };

  const buildDirectMetric = (
    key: 'eps' | 'bvps' | 'reserves' | 'retainedEarnings' | 'netWorth' | 'totalDebt' | 'roePct' | 'nplPct',
    asCrore: boolean
  ): GrowthMetricComparison => {
    const conv = (r: QuarterlyStatementRecord | null): number | null => {
      if (!r) return null;
      const v = metricVal(r, key);
      if (v === null) return null;
      return asCrore ? toCr(v) : round2(v);
    };
    const c = conv(cur);
    const p = conv(prevRec);
    const y = conv(yoyRec);
    const qoq = safeGrowthCalc(c, p);
    const yoy = safeGrowthCalc(c, y);
    return {
      current: c,
      prevQuarter: p,
      prevYearSameQ: y,
      qoqPct: qoq.pct,
      qoqDelta: qoq.delta,
      yoyPct: yoy.pct,
      yoyDelta: yoy.delta,
      turnaroundQoq: qoq.turnaround,
      turnaroundYoy: yoy.turnaround,
    };
  };

  const revenue = buildFlowMetric('revenue');
  const operatingProfit = buildFlowMetric('operatingProfit');
  const netProfit = buildFlowMetric('netProfit');
  const eps = buildDirectMetric('eps', false);
  const reserves = buildDirectMetric('reserves', true);
  const retainedEarnings = buildDirectMetric('retainedEarnings', true);
  const bvps = buildDirectMetric('bvps', false);
  const netWorth = buildDirectMetric('netWorth', true);
  const debt = buildDirectMetric('totalDebt', true);
  const roePct = buildDirectMetric('roePct', false);
  const nplPct = buildDirectMetric('nplPct', false);

  const qoqBasis: QoqCalculationBasis = !prevRec
    ? 'unavailable'
    : usedStandaloneFlow
      ? 'standalone'
      : 'raw_filing';

  const primary = netProfit.qoqPct !== null || netProfit.yoyPct !== null
    ? netProfit
    : eps.qoqPct !== null || eps.yoyPct !== null
      ? eps
      : revenue;

  let momentum: GrowthMomentumLabel = 'Unavailable';
  if (primary.turnaroundQoq || primary.turnaroundYoy) {
    momentum = 'Turnaround';
  } else if (primary.qoqPct !== null && primary.yoyPct !== null) {
    if (primary.qoqPct > 0 && primary.yoyPct > 0) momentum = 'Accelerating';
    else if (primary.qoqPct > 0 && primary.yoyPct <= 0) momentum = 'Recovering';
    else if (primary.qoqPct <= 0 && primary.yoyPct > 0) momentum = 'Slowing';
    else momentum = 'Contracting';
  } else if (primary.qoqPct !== null || primary.yoyPct !== null) {
    momentum = 'Mixed';
  }

  const basisText =
    qoqBasis === 'standalone'
      ? 'Standalone Qtr QoQ (YTD-adjusted)'
      : qoqBasis === 'raw_filing'
        ? 'Raw filing QoQ (check YTD seasonality)'
        : 'No prior quarter available';

  const noteParts = [basisText];
  if (prevRec) noteParts.push(`Prev: ${prevRec.periodLabel}`);
  if (yoyRec) noteParts.push(`YoY: ${yoyRec.periodLabel}`);

  return {
    currentPeriodLabel: cur.periodLabel,
    prevPeriodLabel: prevRec?.periodLabel ?? null,
    yoyPeriodLabel: yoyRec?.periodLabel ?? null,
    qoqBasis,
    momentum,
    note: noteParts.join(' · '),
    revenue,
    operatingProfit,
    netProfit,
    eps,
    reserves,
    retainedEarnings,
    bvps,
    netWorth,
    debt,
    roePct,
    nplPct,
  };
}

interface EarlyCheck {
  label: string;
  available: boolean;
  passed: boolean;
  reason?: string;
}

function finalizeArchetype(
  id: EarlyArchetypeId,
  label: string,
  shortLabel: string,
  checks: EarlyCheck[],
  blockedByAnomaly: boolean,
  minChecksRequired = 3
): QuarterlyEarlySignal {
  const available = checks.filter((c) => c.available);
  const met = available.filter((c) => c.passed);
  const missing = checks.filter((c) => !c.available).map((c) => c.label);
  const reasons = Array.from(new Set(met.map((c) => c.reason || c.label)));

  if (available.length < minChecksRequired) {
    return {
      id,
      label,
      shortLabel,
      status: 'Unavailable',
      score: 0,
      evidenceMet: met.length,
      evidenceTotal: checks.length,
      availableChecks: available.length,
      reasons,
      missing,
    };
  }

  const hitRate = met.length / available.length;
  const coverageFactor = Math.min(1, available.length / checks.length);
  // Confidence-adjusted score: needs breadth of real BS/PL metrics to reach Strong
  let score = round1(clamp(hitRate * 85 + coverageFactor * 15, 0, 100));
  if (blockedByAnomaly) score = Math.max(0, round1(score - 35));

  let status: QuarterlyEarlySignal['status'];
  if (!blockedByAnomaly && met.length >= 3 && hitRate >= 0.72) {
    status = 'Strong';
  } else if (!blockedByAnomaly && met.length >= 2 && hitRate >= 0.45) {
    status = 'Developing';
  } else {
    status = 'Weak';
  }

  return {
    id,
    label,
    shortLabel,
    status,
    score,
    evidenceMet: met.length,
    evidenceTotal: checks.length,
    availableChecks: available.length,
    reasons,
    missing,
  };
}

export interface EarlyArchetypeContext {
  sectorGroup: SectorGroup;
  benchmarkFdRatePct: number;
  revenueYoyPct: number | null;
  operatingProfitYoyPct: number | null;
  netProfitYoyPct: number | null;
  operatingMarginPct: number | null;
  netProfitCr: number | null;
  depreciationCr: number | null;
  ocfCr: number | null;
  fcfCr: number | null;
  ownerEarningsCr: number | null;
  roePct: number | null;
  roaPct: number | null;
  roicPct: number | null;
  bvpsYoyPct: number | null;
  dividendYieldPct: number | null;
  payoutRatioPct: number | null;
  retainedEarningsCr: number | null;
  totalDebtCr: number | null;
  cashCr: number | null;
  currentRatio: number | null;
  debtToEquity: number | null;
  nplPct: number | null;
  nplQoqDeltaPct: number | null;
  carPct: number | null;
  cdRatioPct: number | null;
  claimRatioPct: number | null;
  solvencyRatio: number | null;
  earningsYieldPct: number | null;
  marginOfSafetyPct: number | null;
  pePctile: number | null;
  pbPctile: number | null;
  sectorRoePctile: number | null;
  sectorReservePctile: number | null;
  sectorDePctile: number | null;
  sectorPriceToEbitdaPctile: number | null;
  sectorNplPctile: number | null;
  sectorCarPctile: number | null;
  derived: QuarterlyDerivedRatios;
  coreQuality: QuarterlyCoreQualitySignal;
  balanceSheetRisk?: QuarterlyBalanceSheetRisk;
  dilution: QuarterlyDilutionSignal;
  sectorDrivers: QuarterlySectorDrivers;
  reactionBroker: QuarterlyReactionAndBrokerSignal;
  ownValuationBand: OwnHistoricalValuationBand;
}

/**
 * Zero-hardcode BS/PL/CF Early-Entry Undervalued Archetype Signals.
 * Uses sector-relative percentiles, balance-sheet resilience, and cash-flow leverage
 * to spot undervalued setups before full market re-rating.
 */
export function computeEarlyArchetypeSignals(ctx: EarlyArchetypeContext): {
  earlySignals: QuarterlyEarlySignal[];
  earlySignalScore: number;
  earlySignalCount: number;
  primaryArchetype: string;
  primaryArchetypeId: EarlyArchetypeId | null;
} {
  const bfi = isBfiOrMicro(ctx.sectorGroup);
  const isIns = ctx.sectorGroup === 'Insurance';
  const d = ctx.derived;
  const blockedByAnomaly = ctx.coreQuality.flag === 'Data Anomaly';
  const bsHardRisk = Boolean(ctx.balanceSheetRisk?.isHardRisk);
  const blocked = blockedByAnomaly || bsHardRisk;

  // 1) Operating Leverage / Ramp-Up (Hydro, Manufacturing, Infra — EBITDA & interest coverage unmask forward EPS)
  const opLevChecks: EarlyCheck[] = !bfi && !isIns
    ? [
        {
          label: 'Revenue / Op. Margin',
          available: ctx.revenueYoyPct !== null || ctx.operatingMarginPct !== null,
          passed: (ctx.revenueYoyPct !== null && ctx.revenueYoyPct >= 5) || (ctx.operatingMarginPct !== null && ctx.operatingMarginPct >= 20),
          reason:
            ctx.revenueYoyPct !== null && ctx.revenueYoyPct >= 5
              ? `Op. Revenue ${fmtSignedPct(ctx.revenueYoyPct)} YoY`
              : ctx.operatingMarginPct !== null
                ? `Op. Margin ${ctx.operatingMarginPct.toFixed(1)}%`
                : undefined,
        },
        {
          label: 'Interest Coverage / Cost Trend',
          available: d.interestCoverage !== null || ctx.sectorDrivers.interestToRevenueDeltaPct !== null,
          passed:
            (d.interestCoverage !== null && d.interestCoverage >= 1.8) ||
            (ctx.sectorDrivers.interestToRevenueDeltaPct !== null && ctx.sectorDrivers.interestToRevenueDeltaPct <= -1),
          reason:
            d.interestCoverage !== null && d.interestCoverage >= 1.8
              ? `Interest Coverage ${d.interestCoverage.toFixed(2)}x`
              : ctx.sectorDrivers.interestToRevenueDeltaPct !== null
                ? `Interest/Rev Δ ${fmtSignedPct(ctx.sectorDrivers.interestToRevenueDeltaPct)}`
                : undefined,
        },
        {
          label: 'EBITDA > Net Profit (Depr. Shield)',
          available: d.ebitdaCr !== null && ctx.netProfitCr !== null && ctx.depreciationCr !== null,
          passed:
            d.ebitdaCr !== null &&
            ctx.netProfitCr !== null &&
            ctx.netProfitCr > 0 &&
            d.ebitdaCr >= ctx.netProfitCr * 1.25 &&
            (ctx.depreciationCr ?? 0) > 0,
          reason:
            d.ebitdaCr !== null && ctx.netProfitCr !== null
              ? `EBITDA ${d.ebitdaCr.toFixed(1)} Cr vs NP ${ctx.netProfitCr.toFixed(1)} Cr (heavy depr. hides cash earnings)`
              : undefined,
        },
        {
          label: 'Debt / Balance-Sheet Comfort',
          available: ctx.sectorDePctile !== null || d.netDebtCr !== null || ctx.debtToEquity !== null,
          passed:
            (ctx.sectorDePctile !== null && ctx.sectorDePctile >= 50) ||
            (d.netDebtCr !== null && d.netDebtCr <= 0) ||
            (ctx.debtToEquity !== null && ctx.debtToEquity <= 1.5),
          reason:
            d.netDebtCr !== null && d.netDebtCr <= 0
              ? `Net-cash BS (${d.netDebtCr.toFixed(1)} Cr net debt)`
              : ctx.debtToEquity !== null
                ? `D/E ${ctx.debtToEquity.toFixed(2)}x${ctx.sectorDePctile !== null ? ` (${ctx.sectorDePctile.toFixed(0)}th %ile safer)` : ''}`
                : undefined,
        },
        {
          label: 'Cheap Valuation (P/EBITDA, P/B, MoS)',
          available:
            ctx.sectorPriceToEbitdaPctile !== null ||
            ctx.pePctile !== null ||
            ctx.pbPctile !== null ||
            ctx.marginOfSafetyPct !== null,
          passed:
            (ctx.sectorPriceToEbitdaPctile !== null && ctx.sectorPriceToEbitdaPctile >= 55) ||
            (ctx.pePctile !== null && ctx.pePctile >= 55) ||
            (ctx.pbPctile !== null && ctx.pbPctile >= 55) ||
            (ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 5),
          reason:
            d.priceToEbitda !== null && ctx.sectorPriceToEbitdaPctile !== null && ctx.sectorPriceToEbitdaPctile >= 55
              ? `P/EBITDA ${d.priceToEbitda.toFixed(1)}x (${ctx.sectorPriceToEbitdaPctile.toFixed(0)}th %ile cheap)`
              : ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 5
                ? `MoS ${fmtSignedPct(ctx.marginOfSafetyPct)}`
                : ctx.pePctile !== null && ctx.pePctile >= 55
                  ? `P/E ${ctx.pePctile.toFixed(0)}th %ile in sector`
                  : ctx.pbPctile !== null && ctx.pbPctile >= 55
                    ? `P/B ${ctx.pbPctile.toFixed(0)}th %ile in sector`
                    : undefined,
        },
      ]
    : [];

  const opLevSignal = !bfi && !isIns
    ? finalizeArchetype('operating_leverage', 'Operating Leverage Setup', 'Op. Leverage', opLevChecks, blocked, 3)
    : finalizeArchetype('operating_leverage', 'Operating Leverage Setup', 'Op. Leverage', [], false, 3);

  // 2) Reserve & BVPS Compounder (strong reserves/capital, retained earnings, compounding book, low leverage, cheap vs book/band)
  const reserveChecks: EarlyCheck[] = [
    {
      label: 'Reserves / Paid-Up Cushion',
      available: d.reserveToCapitalRatio !== null,
      passed:
        (ctx.sectorReservePctile !== null && ctx.sectorReservePctile >= 55) ||
        (d.reserveToCapitalRatio !== null && d.reserveToCapitalRatio >= 0.5),
      reason:
        d.reserveToCapitalRatio !== null
          ? `Reserves ${d.reserveToCapitalRatio.toFixed(2)}x Paid-Up${ctx.sectorReservePctile !== null ? ` (${ctx.sectorReservePctile.toFixed(0)}th %ile)` : ''}`
          : undefined,
    },
    {
      label: 'Retained Earnings Positive',
      available: ctx.retainedEarningsCr !== null || d.retainedToCapitalPct !== null,
      passed: (ctx.retainedEarningsCr ?? 0) > 0,
      reason:
        d.retainedToCapitalPct !== null && d.retainedToCapitalPct > 0
          ? `Retained ${d.retainedToCapitalPct.toFixed(1)}% of Paid-Up`
          : ctx.retainedEarningsCr !== null && ctx.retainedEarningsCr > 0
            ? `Retained Rs ${ctx.retainedEarningsCr.toFixed(1)} Cr`
            : undefined,
    },
    {
      label: 'BVPS / ROE Compounding',
      available: ctx.bvpsYoyPct !== null || ctx.sectorRoePctile !== null || ctx.roePct !== null,
      passed:
        (ctx.bvpsYoyPct !== null && ctx.bvpsYoyPct >= 5) ||
        (ctx.sectorRoePctile !== null && ctx.sectorRoePctile >= 55),
      reason:
        ctx.bvpsYoyPct !== null && ctx.bvpsYoyPct >= 5
          ? `BVPS ${fmtSignedPct(ctx.bvpsYoyPct)} YoY`
          : ctx.roePct !== null && ctx.sectorRoePctile !== null
            ? `ROE ${ctx.roePct.toFixed(1)}% (${ctx.sectorRoePctile.toFixed(0)}th %ile)`
            : undefined,
    },
    {
      label: 'Conservative Debt / Liquidity',
      available: ctx.debtToEquity !== null || d.netDebtCr !== null || ctx.currentRatio !== null || (bfi && ctx.carPct !== null),
      passed: bfi
        ? (ctx.sectorCarPctile !== null && ctx.sectorCarPctile >= 50) || (ctx.carPct !== null && ctx.carPct >= 12)
        : (d.netDebtCr !== null && d.netDebtCr <= 0) ||
          (ctx.debtToEquity !== null && ctx.debtToEquity <= 0.7) ||
          (ctx.currentRatio !== null && ctx.currentRatio >= 1.3),
      reason: bfi
        ? ctx.carPct !== null ? `CAR ${ctx.carPct.toFixed(1)}%` : undefined
        : d.netDebtCr !== null && d.netDebtCr <= 0
          ? `Net Cash Balance Sheet`
          : ctx.debtToEquity !== null && ctx.debtToEquity <= 0.7
            ? `Low D/E ${ctx.debtToEquity.toFixed(2)}x`
            : ctx.currentRatio !== null
              ? `Current Ratio ${ctx.currentRatio.toFixed(2)}x`
              : undefined,
    },
    {
      label: 'Below Book / History / Fair Value',
      available:
        ctx.pbPctile !== null ||
        ctx.marginOfSafetyPct !== null ||
        ctx.ownValuationBand.status !== 'Insufficient History',
      passed:
        (ctx.pbPctile !== null && ctx.pbPctile >= 55) ||
        (ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 5) ||
        ctx.ownValuationBand.status === 'Below Own History',
      reason:
        ctx.ownValuationBand.status === 'Below Own History'
          ? 'Trading below own historical valuation band'
          : ctx.pbPctile !== null && ctx.pbPctile >= 55
            ? `P/B ${ctx.pbPctile.toFixed(0)}th %ile cheap in sector`
            : ctx.marginOfSafetyPct !== null
              ? `MoS ${fmtSignedPct(ctx.marginOfSafetyPct)}`
              : undefined,
    },
  ];
  const reserveSignal = finalizeArchetype(
    'reserve_compounder',
    'Reserve & BVPS Compounder',
    'Reserve Comp.',
    reserveChecks,
    blocked,
    3
  );

  // 3) Quality Franchise at Low Band (BFI low NPL/high CAR/CD discipline, Insurance solvency, or high ROE/ROA leader at low band)
  const qualityChecks: EarlyCheck[] = [
    bfi
      ? {
          label: 'Asset Quality (NPL & Trend)',
          available: ctx.nplPct !== null,
          passed:
            (ctx.sectorNplPctile !== null && ctx.sectorNplPctile >= 55) ||
            (ctx.nplQoqDeltaPct !== null && ctx.nplQoqDeltaPct <= 0),
          reason:
            ctx.nplPct !== null
              ? `NPL ${ctx.nplPct.toFixed(2)}%${ctx.sectorNplPctile !== null ? ` (${ctx.sectorNplPctile.toFixed(0)}th %ile cleaner)` : ''}`
              : undefined,
        }
      : isIns
        ? {
            label: 'Solvency & Claim Discipline',
            available: ctx.solvencyRatio !== null || ctx.claimRatioPct !== null,
            passed:
              (ctx.solvencyRatio !== null && ctx.solvencyRatio >= 1.5) &&
              (ctx.claimRatioPct === null || ctx.claimRatioPct <= 75),
            reason:
              ctx.solvencyRatio !== null
                ? `Solvency ${ctx.solvencyRatio.toFixed(2)}x${ctx.claimRatioPct !== null ? ` · Claims ${ctx.claimRatioPct.toFixed(1)}%` : ''}`
                : undefined,
          }
        : {
            label: 'Capital Return (ROA / ROIC / ROE)',
            available: ctx.sectorRoePctile !== null || ctx.roaPct !== null || ctx.roicPct !== null,
            passed:
              (ctx.sectorRoePctile !== null && ctx.sectorRoePctile >= 60) ||
              (ctx.roicPct !== null && ctx.roicPct >= ctx.benchmarkFdRatePct * 1.5) ||
              (ctx.roaPct !== null && ctx.roaPct >= 6),
            reason:
              ctx.roicPct !== null
                ? `ROIC ${ctx.roicPct.toFixed(1)}%`
                : ctx.roaPct !== null
                  ? `ROA ${ctx.roaPct.toFixed(1)}%`
                  : ctx.roePct !== null
                    ? `ROE ${ctx.roePct.toFixed(1)}%`
                    : undefined,
          },
    bfi
      ? {
          label: 'Capital Adequacy & CD Ratio',
          available: ctx.carPct !== null || ctx.cdRatioPct !== null,
          passed:
            ((ctx.sectorCarPctile !== null && ctx.sectorCarPctile >= 50) || (ctx.carPct !== null && ctx.carPct >= 12)) &&
            (ctx.cdRatioPct === null || (ctx.cdRatioPct >= 65 && ctx.cdRatioPct <= 88)),
          reason: [
            ctx.carPct !== null ? `CAR ${ctx.carPct.toFixed(1)}%` : null,
            ctx.cdRatioPct !== null ? `CD ${ctx.cdRatioPct.toFixed(1)}%` : null,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
        }
      : {
          label: 'Liquidity / Solvency Buffer',
          available: ctx.currentRatio !== null || d.leverageRatio !== null || ctx.solvencyRatio !== null,
          passed:
            (ctx.currentRatio !== null && ctx.currentRatio >= 1.2) ||
            (ctx.solvencyRatio !== null && ctx.solvencyRatio >= 1.5) ||
            (d.leverageRatio !== null && d.leverageRatio <= 2.5),
          reason:
            ctx.currentRatio !== null
              ? `Current Ratio ${ctx.currentRatio.toFixed(2)}x`
              : ctx.solvencyRatio !== null
                ? `Solvency ${ctx.solvencyRatio.toFixed(2)}x`
                : d.leverageRatio !== null
                  ? `Assets/Equity ${d.leverageRatio.toFixed(2)}x`
                  : undefined,
        },
    {
      label: 'Profit / Dividend Sustainability',
      available: ctx.retainedEarningsCr !== null || ctx.dividendYieldPct !== null || ctx.payoutRatioPct !== null,
      passed:
        (ctx.retainedEarningsCr !== null && ctx.retainedEarningsCr > 0) ||
        ((ctx.dividendYieldPct ?? 0) > 0 && (ctx.payoutRatioPct === null || ctx.payoutRatioPct <= 95)),
      reason:
        ctx.dividendYieldPct !== null && ctx.dividendYieldPct > 0
          ? `Div Yield ${ctx.dividendYieldPct.toFixed(2)}%${ctx.payoutRatioPct !== null ? ` (${ctx.payoutRatioPct.toFixed(0)}% payout)` : ''}`
          : ctx.retainedEarningsCr !== null && ctx.retainedEarningsCr > 0
            ? `Positive retained buffer Rs ${ctx.retainedEarningsCr.toFixed(1)} Cr`
            : undefined,
    },
    {
      label: 'Low Historical / Sector Band',
      available:
        ctx.ownValuationBand.status !== 'Insufficient History' ||
        ctx.pePctile !== null ||
        ctx.pbPctile !== null ||
        ctx.marginOfSafetyPct !== null,
      passed:
        ctx.ownValuationBand.status === 'Below Own History' ||
        (ctx.pePctile !== null && ctx.pePctile >= 65) ||
        (ctx.pbPctile !== null && ctx.pbPctile >= 65) ||
        (ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 10),
      reason:
        ctx.ownValuationBand.status === 'Below Own History'
          ? 'Below own multi-year P/E–P/B band'
          : ctx.pePctile !== null && ctx.pePctile >= 65
            ? `P/E top cheap (${ctx.pePctile.toFixed(0)}th %ile)`
            : ctx.pbPctile !== null && ctx.pbPctile >= 65
              ? `P/B top cheap (${ctx.pbPctile.toFixed(0)}th %ile)`
              : ctx.marginOfSafetyPct !== null
                ? `MoS ${fmtSignedPct(ctx.marginOfSafetyPct)}`
                : undefined,
    },
  ];
  const qualitySignal = finalizeArchetype(
    'quality_low_band',
    'Quality Franchise (Low Band)',
    'Quality Low',
    qualityChecks,
    blocked,
    3
  );

  // 4) Cash-Flow Fortress (cross-sector real cash earnings & cash yield vs FD benchmark)
  const cfChecks: EarlyCheck[] = [
    {
      label: 'OCF Conversion (OCF ≥ 80% NP)',
      available: ctx.ocfCr !== null && ctx.netProfitCr !== null && ctx.netProfitCr > 0,
      passed: ctx.ocfCr !== null && ctx.netProfitCr !== null && ctx.netProfitCr > 0 && ctx.ocfCr >= ctx.netProfitCr * 0.8,
      reason:
        ctx.ocfCr !== null && ctx.netProfitCr !== null && ctx.netProfitCr > 0
          ? `OCF/NP ${(ctx.ocfCr / ctx.netProfitCr).toFixed(2)}x`
          : undefined,
    },
    {
      label: 'Positive FCF / Owner Earnings',
      available: ctx.fcfCr !== null || ctx.ownerEarningsCr !== null,
      passed: (ctx.fcfCr !== null && ctx.fcfCr > 0) || (ctx.ownerEarningsCr !== null && ctx.ownerEarningsCr > 0),
      reason:
        ctx.fcfCr !== null && ctx.fcfCr > 0
          ? `FCF Rs ${ctx.fcfCr.toFixed(2)} Cr`
          : ctx.ownerEarningsCr !== null && ctx.ownerEarningsCr > 0
            ? `Owner Earnings Rs ${ctx.ownerEarningsCr.toFixed(2)} Cr`
            : undefined,
    },
    {
      label: 'Cash Buffer vs Debt / Liquidity',
      available: (ctx.cashCr !== null && ctx.totalDebtCr !== null) || ctx.currentRatio !== null,
      passed:
        (ctx.cashCr !== null && ctx.totalDebtCr !== null && ctx.cashCr >= ctx.totalDebtCr * 0.5) ||
        (ctx.currentRatio !== null && ctx.currentRatio >= 1.5),
      reason:
        ctx.cashCr !== null && ctx.totalDebtCr !== null && ctx.cashCr >= ctx.totalDebtCr * 0.5
          ? `Cash Rs ${ctx.cashCr.toFixed(1)} Cr covers ≥50% debt`
          : ctx.currentRatio !== null
            ? `Current Ratio ${ctx.currentRatio.toFixed(2)}x`
            : undefined,
    },
    {
      label: 'Cash / Earnings Yield vs FD Rate',
      available: d.fcfYieldPct !== null || d.ownerEarningsYieldPct !== null || ctx.earningsYieldPct !== null,
      passed:
        (d.fcfYieldPct !== null && d.fcfYieldPct >= ctx.benchmarkFdRatePct * 0.8) ||
        (d.ownerEarningsYieldPct !== null && d.ownerEarningsYieldPct >= ctx.benchmarkFdRatePct) ||
        (ctx.earningsYieldPct !== null && ctx.earningsYieldPct >= ctx.benchmarkFdRatePct),
      reason:
        d.fcfYieldPct !== null && d.fcfYieldPct >= ctx.benchmarkFdRatePct * 0.8
          ? `FCF Yield ${d.fcfYieldPct.toFixed(2)}% vs FD ${ctx.benchmarkFdRatePct}%`
          : d.ownerEarningsYieldPct !== null && d.ownerEarningsYieldPct >= ctx.benchmarkFdRatePct
            ? `Owner Yield ${d.ownerEarningsYieldPct.toFixed(2)}%`
            : ctx.earningsYieldPct !== null
              ? `Earnings Yield ${ctx.earningsYieldPct.toFixed(2)}% vs FD ${ctx.benchmarkFdRatePct}%`
              : undefined,
    },
  ];
  const cfSignal = finalizeArchetype(
    'cash_flow_fortress',
    'Cash-Flow Fortress',
    'Cash Fortress',
    cfChecks,
    blocked,
    3
  );

  // 5) Quiet Deep-Value Divergence (core growth + low dilution + lagging price + broker/MoS confluence)
  const divChecks: EarlyCheck[] = [
    {
      label: 'Fundamental Growth (Rev/Op/NP/BVPS)',
      available:
        ctx.operatingProfitYoyPct !== null ||
        ctx.netProfitYoyPct !== null ||
        ctx.bvpsYoyPct !== null ||
        ctx.revenueYoyPct !== null,
      passed:
        (ctx.operatingProfitYoyPct !== null && ctx.operatingProfitYoyPct >= 10) ||
        (ctx.netProfitYoyPct !== null && ctx.netProfitYoyPct >= 10) ||
        (ctx.bvpsYoyPct !== null && ctx.bvpsYoyPct >= 8),
      reason:
        ctx.operatingProfitYoyPct !== null && ctx.operatingProfitYoyPct >= 10
          ? `Op. Profit ${fmtSignedPct(ctx.operatingProfitYoyPct)} YoY`
          : ctx.netProfitYoyPct !== null && ctx.netProfitYoyPct >= 10
            ? `Net Profit ${fmtSignedPct(ctx.netProfitYoyPct)} YoY`
            : ctx.bvpsYoyPct !== null
              ? `BVPS ${fmtSignedPct(ctx.bvpsYoyPct)} YoY`
              : undefined,
    },
    {
      label: 'Clean Quality & Non-Diluted',
      available: ctx.coreQuality.flag !== 'Unavailable' || ctx.dilution.status !== 'Unavailable',
      passed:
        ctx.coreQuality.flag === 'Core-Driven' &&
        ctx.dilution.status !== 'Diluted',
      reason: 'Core-driven profit with no capital dilution trap',
    },
    {
      label: 'Price Lagging Fundamentals',
      available:
        ctx.reactionBroker.priceRet60dPct !== null ||
        ctx.ownValuationBand.status !== 'Insufficient History',
      passed:
        ctx.reactionBroker.uncrowdedSetup ||
        (ctx.reactionBroker.priceRet60dPct !== null && ctx.reactionBroker.priceRet60dPct <= 8) ||
        ctx.ownValuationBand.status === 'Below Own History',
      reason:
        ctx.reactionBroker.uncrowdedSetup && ctx.reactionBroker.reactionGapPct !== null
          ? `Uncrowded reaction gap ${fmtSignedPct(ctx.reactionBroker.reactionGapPct)}`
          : ctx.reactionBroker.priceRet60dPct !== null
            ? `60d price return ${fmtSignedPct(ctx.reactionBroker.priceRet60dPct)} (quiet base)`
            : 'Trading below own historical valuation band',
    },
    {
      label: 'Smart Broker / MoS Confluence',
      available: ctx.reactionBroker.smartBrokerLabel !== null || ctx.marginOfSafetyPct !== null,
      passed:
        (ctx.reactionBroker.smartBrokerLabel === 'Smart Accumulation' && ctx.reactionBroker.washRiskLevel !== 'High') ||
        (ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 10),
      reason:
        ctx.reactionBroker.smartBrokerLabel === 'Smart Accumulation'
          ? 'Smart Alpha brokers net-accumulating (wash risk clean)'
          : ctx.marginOfSafetyPct !== null
            ? `MoS ${fmtSignedPct(ctx.marginOfSafetyPct)}`
            : undefined,
    },
  ];
  const divSignal = finalizeArchetype(
    'deep_value_divergence',
    'Quiet Deep-Value Divergence',
    'Deep-Value Div.',
    divChecks,
    blocked,
    3
  );

  const earlySignals = [opLevSignal, reserveSignal, qualitySignal, cfSignal, divSignal];
  const strongSignals = earlySignals.filter((s) => s.status === 'Strong');
  const developingSignals = earlySignals.filter((s) => s.status === 'Developing');

  const ranked = [...earlySignals]
    .filter((s) => s.status !== 'Unavailable')
    .sort((a, b) => {
      const rank = (st: QuarterlyEarlySignal['status']) =>
        st === 'Strong' ? 3 : st === 'Developing' ? 2 : 1;
      if (rank(b.status) !== rank(a.status)) return rank(b.status) - rank(a.status);
      return b.score - a.score;
    });

  const best = ranked[0] ?? null;
  let earlySignalScore = best ? best.score : 0;
  // Gentle convergence bonus when 2+ distinct BS/PL archetypes agree
  if (strongSignals.length >= 2) {
    earlySignalScore = Math.min(100, round1(earlySignalScore + (strongSignals.length - 1) * 6));
  } else if (strongSignals.length === 1 && developingSignals.length >= 1) {
    earlySignalScore = Math.min(100, round1(earlySignalScore + 3));
  }
  if (ctx.coreQuality.flag === 'One-Off Risk' || ctx.coreQuality.flag === 'Cash-Flow Alert') {
    earlySignalScore = Math.max(0, round1(earlySignalScore - 10));
  }
  if (ctx.dilution.status === 'Diluted') {
    earlySignalScore = Math.max(0, round1(earlySignalScore - 8));
  }
  if (blocked) {
    earlySignalScore = Math.min(35, earlySignalScore);
  }

  const primary = strongSignals.length > 0 ? strongSignals.sort((a, b) => b.score - a.score)[0] : null;

  return {
    earlySignals,
    earlySignalScore,
    earlySignalCount: strongSignals.length,
    primaryArchetype: primary ? primary.shortLabel : developingSignals.length > 0 ? 'Developing' : 'None',
    primaryArchetypeId: primary ? primary.id : null,
  };
}

function calcSma(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  return round2(slice.reduce((s, v) => s + v, 0) / period);
}

function calcWilderRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round1(100 - 100 / (1 + rs));
}

function percentileVal(sorted: number[], pct: number): number | null {
  if (sorted.length === 0) return null;
  const idx = clamp(Math.floor((sorted.length - 1) * pct), 0, sorted.length - 1);
  return round2(sorted[idx]);
}

export interface BuyZoneContext {
  ltp: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;
  eps: number | null;
  ownValuationBand: OwnHistoricalValuationBand;
  reactionBroker: QuarterlyReactionAndBrokerSignal;
  coreQuality: QuarterlyCoreQualitySignal;
  balanceSheetRisk?: QuarterlyBalanceSheetRisk;
  verdict: QuarterlyVerdict;
  earlySignalCount: number;
  priceHistory: PriceRow[] | undefined;
}

/**
 * Zero-hardcode Dynamic Buy-Zone & 52W Falling-Knife Guard.
 * Combines Fair Value MoS anchor, own historical P/E band, Smart Broker Sup->LTP cost,
 * and 120d statistical support into a concrete entry band + trend stabilization check.
 */
export function computeBuyZoneAndRiskSignal(ctx: BuyZoneContext): QuarterlyBuyZoneSignal {
  const closes = (ctx.priceHistory ?? [])
    .map((b) => b.close)
    .filter((c) => Number.isFinite(c) && c > 0);
  const effectiveCloses =
    ctx.ltp !== null && ctx.ltp > 0 && closes.length > 0 && closes[closes.length - 1] !== ctx.ltp
      ? [...closes, ctx.ltp]
      : closes;

  const last252 = effectiveCloses.slice(-252);
  const last120 = effectiveCloses.slice(-120);
  const high52w = last252.length >= 20 ? round2(Math.max(...last252)) : null;
  const low52w = last252.length >= 20 ? round2(Math.min(...last252)) : null;
  const drawdown52wPct =
    high52w !== null && high52w > 0 && ctx.ltp !== null && ctx.ltp > 0
      ? round1(((ctx.ltp - high52w) / high52w) * 100)
      : null;

  const sorted120 = [...last120].sort((a, b) => a - b);
  const support120d = last120.length >= 30 ? percentileVal(sorted120, 0.2) : null;
  const sma20 = calcSma(effectiveCloses, 20);
  const sma50 = calcSma(effectiveCloses, 50);
  const rsi14 = calcWilderRsi(effectiveCloses, 14);

  // Build value/cost/support anchors honestly
  const anchors: Array<{ label: string; price: number }> = [];
  if (ctx.intrinsicValue !== null && ctx.intrinsicValue > 0) {
    anchors.push({ label: 'MoS 15% Anchor', price: round1(ctx.intrinsicValue * 0.85) });
  }
  if (
    ctx.ownValuationBand.ownPeMedian !== null &&
    ctx.ownValuationBand.ownPeMedian > 0 &&
    ctx.eps !== null &&
    ctx.eps > 0
  ) {
    anchors.push({
      label: 'Own Med P/E -10%',
      price: round1(ctx.ownValuationBand.ownPeMedian * ctx.eps * 0.9),
    });
  }
  const supCost = ctx.reactionBroker.supportToLtpSmartAvgCost ?? ctx.reactionBroker.supportToLtpTop5AvgCost;
  if (supCost !== null && supCost > 0) {
    anchors.push({ label: 'Sup->LTP Cost', price: round1(supCost) });
  }
  if (support120d !== null && support120d > 0) {
    anchors.push({ label: '120d Support', price: round1(support120d) });
  }

  let buyZoneLow: number | null = null;
  let buyZoneHigh: number | null = null;
  if (anchors.length === 1) {
    buyZoneLow = round1(anchors[0].price * 0.94);
    buyZoneHigh = round1(anchors[0].price * 1.02);
  } else if (anchors.length >= 2) {
    const vals = anchors.map((a) => a.price).sort((a, b) => a - b);
    buyZoneLow = round1(vals[0]);
    buyZoneHigh = round1(median(vals) ?? vals[vals.length - 1]);
    if (buyZoneHigh < buyZoneLow) buyZoneHigh = buyZoneLow;
  }

  const distanceToZonePct =
    ctx.ltp !== null && ctx.ltp > 0 && buyZoneHigh !== null && buyZoneHigh > 0
      ? round1(((ctx.ltp - buyZoneHigh) / buyZoneHigh) * 100)
      : null;

  // Trend / Falling-Knife Guard
  let trendState: TrendGuardState = 'Unavailable';
  const ret30 = ctx.reactionBroker.priceRet30dPct;
  if (effectiveCloses.length >= 20 && ctx.ltp !== null && ctx.ltp > 0) {
    if (rsi14 !== null && rsi14 > 68 || (ret30 !== null && ret30 >= 18)) {
      trendState = 'Extended';
    } else if (
      sma20 !== null &&
      sma50 !== null &&
      ctx.ltp < sma20 &&
      sma20 < sma50 &&
      ret30 !== null &&
      ret30 <= -8
    ) {
      trendState = 'Falling Knife';
    } else if (
      rsi14 !== null &&
      rsi14 < 34 &&
      (sma20 === null || ctx.ltp < sma20)
    ) {
      trendState = 'Deep Oversold';
    } else if (
      (support120d !== null && ctx.ltp <= support120d * 1.12) ||
      (sma20 !== null && ctx.ltp >= sma20 * 0.96 && (rsi14 === null || (rsi14 >= 34 && rsi14 <= 62)))
    ) {
      trendState = 'Base / Stabilizing';
    } else {
      trendState = 'Neutral';
    }
  }

  const isTrap =
    ctx.coreQuality.flag === 'Data Anomaly' ||
    ctx.coreQuality.flag === 'One-Off Risk' ||
    ctx.coreQuality.flag === 'Cash-Flow Alert' ||
    Boolean(ctx.balanceSheetRisk?.isHardRisk);

  let status: BuyZoneStatus = 'Unavailable';
  if (isTrap) {
    status = 'Blocked (Trap)';
  } else if (distanceToZonePct !== null) {
    if (distanceToZonePct <= 0) status = 'In Buy Zone';
    else if (distanceToZonePct <= 8) status = 'Near Buy Zone';
    else status = 'Above Zone';
  }

  const hasValueEdge =
    ctx.earlySignalCount >= 1 ||
    ctx.verdict === 'Undervalued & Improving' ||
    (ctx.marginOfSafetyPct !== null && ctx.marginOfSafetyPct >= 10);

  let actionTag: SniperActionTag = 'WAIT';
  if (
    status === 'In Buy Zone' &&
    hasValueEdge &&
    trendState !== 'Falling Knife' &&
    trendState !== 'Deep Oversold' &&
    trendState !== 'Extended'
  ) {
    actionTag = 'SNIPER BUY ZONE';
  } else if (
    (status === 'Near Buy Zone' && hasValueEdge && trendState !== 'Extended') ||
    (status === 'In Buy Zone' && (trendState === 'Falling Knife' || trendState === 'Deep Oversold'))
  ) {
    actionTag = 'DIP WATCH';
  }

  const parts: string[] = [];
  if (buyZoneLow !== null && buyZoneHigh !== null) {
    parts.push(`Zone Rs ${buyZoneLow}–${buyZoneHigh}`);
  }
  if (distanceToZonePct !== null) {
    parts.push(
      distanceToZonePct <= 0
        ? `At/below target (${distanceToZonePct.toFixed(1)}%)`
        : `${distanceToZonePct.toFixed(1)}% above zone`
    );
  }
  if (drawdown52wPct !== null) parts.push(`52W DD ${drawdown52wPct.toFixed(1)}%`);
  if (rsi14 !== null) parts.push(`RSI ${rsi14.toFixed(0)}`);
  if (trendState !== 'Unavailable') parts.push(trendState);

  return {
    status,
    actionTag,
    buyZoneLow,
    buyZoneHigh,
    distanceToZonePct,
    anchorsUsed: anchors.map((a) => a.label),
    high52w,
    low52w,
    drawdown52wPct,
    support120d,
    sma20,
    sma50,
    rsi14,
    trendState,
    note: parts.length > 0 ? parts.join(' · ') : 'Price history or fair-value anchors pending.',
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
  epsTtmBySymbol?: Map<string, { epsTtm: number; period: string | null }>;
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
  const epsTtmMap = options.epsTtmBySymbol ?? new Map<string, { epsTtm: number; period: string | null }>();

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
    debtToEquity: number | null;
    reserveToCap: number | null;
    priceToEbitda: number | null;
  };

  const peerMetricsBySymbol = new Map<string, PeerMetrics>();
  const ttmEpsBySymbol = new Map<string, TtmEpsSignal>();
  const bySector = new Map<SectorGroup, PeerMetrics[]>();
  const marketPool: PeerMetrics[] = [];

  for (const row of rowsWithData) {
    const sym = row.symbol.toUpperCase();
    const km = row.keyMetrics;
    const records = historyMap.get(sym);
    const latestRec = records?.[0];
    const ttmSig = computeTtmEpsSignal(
      records,
      latestRec,
      km.eps,
      epsTtmMap.get(sym) ?? null,
      row.latestPeriod?.quarter ?? null
    );
    ttmEpsBySymbol.set(sym, ttmSig);
    const effectiveEps = ttmSig.epsEffective;

    const baseLtp = row.market?.ltp ?? null;
    const liveLtp = sessionMode === 'LIVE' ? liveMap.get(sym) : undefined;
    const effectiveLtp =
      liveLtp !== undefined && liveLtp > 0 ? liveLtp : baseLtp !== null && baseLtp > 0 ? baseLtp : null;
    const effectivePe =
      effectiveLtp !== null && effectiveEps !== null && effectiveEps > 0 ? round2(effectiveLtp / effectiveEps) : km.pe;
    const effectivePb =
      effectiveLtp !== null && km.bvps !== null && km.bvps > 0 ? round2(effectiveLtp / km.bvps) : km.pb;
    const effectiveEy =
      effectivePe !== null && effectivePe > 0 ? round2(100 / effectivePe) : km.earningsYieldPct;

    const shareCapitalRaw = metricVal(latestRec, 'shareCapital');
    const outstandingSharesRaw = metricVal(latestRec, 'outstandingShares');
    const paidUpCr =
      shareCapitalRaw !== null && shareCapitalRaw > 0
        ? toCr(shareCapitalRaw)
        : outstandingSharesRaw !== null && outstandingSharesRaw > 0
          ? toCr(outstandingSharesRaw * 100)
          : null;
    const mcapCr =
      effectiveLtp !== null && effectiveLtp > 0
        ? outstandingSharesRaw !== null && outstandingSharesRaw > 0
          ? round2((outstandingSharesRaw * effectiveLtp) / CRORE)
          : shareCapitalRaw !== null && shareCapitalRaw > 0
            ? round2(((shareCapitalRaw / 100) * effectiveLtp) / CRORE)
            : null
        : null;
    const reservesCr = toCr(metricVal(latestRec, 'reserves'));
    const reserveToCap = reservesCr !== null && paidUpCr !== null && paidUpCr > 0 ? round2(reservesCr / paidUpCr) : null;
    const ebitCr = toCr(metricVal(latestRec, 'ebit'));
    const opCr = km.operatingProfitCr ?? toCr(metricVal(latestRec, 'operatingProfit'));
    const deprCr = toCr(metricVal(latestRec, 'depreciation'));
    const opBase = ebitCr ?? (!isBfiOrMicro(row.sectorGroup) ? opCr : null);
    const ebitdaCr = !isBfiOrMicro(row.sectorGroup) && opBase !== null && deprCr !== null ? opBase + deprCr : null;
    const priceToEbitda =
      ebitdaCr !== null && ebitdaCr > 0 && mcapCr !== null && mcapCr > 0 ? round2(mcapCr / ebitdaCr) : null;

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
      debtToEquity: km.debtToEquity,
      reserveToCap,
      priceToEbitda,
    };
    peerMetricsBySymbol.set(sym, pm);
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
    const ttmSig =
      ttmEpsBySymbol.get(sym) ??
      computeTtmEpsSignal(records, records?.[0], km.eps, null, row.latestPeriod?.quarter ?? null);
    const effectiveEps = ttmSig.epsEffective;
    const peTtm =
      ltp !== null && ltp > 0 && ttmSig.epsTtm !== null && ttmSig.epsTtm > 0
        ? round2(ltp / ttmSig.epsTtm)
        : null;
    const effectivePb = pm.pb;
    const effectivePeg = pm.peg;
    const effectiveEy = effectivePe !== null && effectivePe > 0 ? round2(100 / effectivePe) : km.earningsYieldPct;

    const effectiveMos =
      ltp !== null && ltp > 0 && km.intrinsicValue !== null && km.intrinsicValue > 0
        ? round1(((km.intrinsicValue - ltp) / km.intrinsicValue) * 100)
        : km.marginOfSafetyPct;

    // 6 Expert Signals
    const preRec = records?.[0];
    const preShareCapRaw = metricVal(preRec, 'shareCapital');
    const preSharesRaw = metricVal(preRec, 'outstandingShares');
    const prePaidUpCr =
      preShareCapRaw !== null && preShareCapRaw > 0
        ? toCr(preShareCapRaw)
        : preSharesRaw !== null && preSharesRaw > 0
          ? toCr(preSharesRaw * 100)
          : null;
    const preReservesCr = toCr(metricVal(preRec, 'reserves'));
    const coreQuality = computeCoreQualitySignal(row, {
      reservesCr: preReservesCr,
      paidUpCapitalCr: prePaidUpCr,
      effectiveEps,
    });
    const inflection = computeInflectionSignal(records);
    const dilution = computeDilutionSignal(row, records);
    const sectorDrivers = computeSectorDrivers(row.sectorGroup, records);
    const reactionBroker = computeReactionAndBrokerSignal(row, ltp, priceHistory, guard);
    const ownValuationBand = computeOwnHistoricalBand(effectivePe, effectivePb, records, priceHistory);

    // Valuation score (peer-relative + MoS + own historical band)
    const pePctile = computePercentileRank(
      activePool.map((p) => p.pe).filter((v): v is number => v !== null && Number.isFinite(v) && v > 0),
      effectivePe,
      true
    );
    const sectorPeValues = sectorPeers
      .map((p) => p.pe)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
    const cleanSectorPeValues = sectorPeValues.filter((v) => v <= 150);
    const avgPoolPe = cleanSectorPeValues.length > 0 ? cleanSectorPeValues : sectorPeValues;
    const sectorAvgPe =
      avgPoolPe.length > 0
        ? round1(avgPoolPe.reduce((acc, v) => acc + v, 0) / avgPoolPe.length)
        : null;
    const sectorMedianPe = sectorPeValues.length > 0 ? round1(median(sectorPeValues)!) : null;
    const sectorPePeerCount = sectorPeValues.length;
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

    // Extract filing statement items BEFORE scoring BS risk & verdict gates (fixes UPPER negative-reserve/debt blind spot)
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

    const derivedRatios = computeDerivedRatios({
      sectorGroup: row.sectorGroup,
      marketCapCr,
      paidUpCapitalCr,
      outstandingShares: outstandingSharesRaw !== null ? Math.round(outstandingSharesRaw) : null,
      operatingProfitCr: opProfCrFinal,
      ebitCr,
      depreciationCr,
      interestExpenseCr,
      netProfitCr: netProfCrFinal,
      revenueCr: revCrFinal,
      netWorthCr,
      totalAssetsCr,
      reservesCr,
      retainedEarningsCr,
      totalDebtCr,
      cashCr,
      fcfCr,
      ownerEarningsCr,
    });

    const effectiveDe = km.debtToEquity ?? metricVal(latestRec, 'debtToEquity');
    const balanceSheetRisk = computeBalanceSheetRiskSignal({
      sectorGroup: row.sectorGroup,
      paidUpCapitalCr,
      reservesCr,
      retainedEarningsCr,
      netWorthCr,
      debtToEquity: effectiveDe,
      interestCoverage: derivedRatios.interestCoverage,
      netDebtToEquity: derivedRatios.netDebtToEquity,
      currentRatio,
      nplPct: km.nplPct,
      carPct: km.carPct,
      cdRatioPct,
      solvencyRatio,
    });

    const dividendCapacity = computeDividendCapacitySignal({
      sectorGroup: row.sectorGroup,
      quarter: latestRec?.quarter ?? row.latestPeriod.quarter!,
      paidUpCapitalCr,
      retainedEarningsCr,
      reservesCr,
      netWorthCr,
      netProfitCr: netProfCrFinal,
      payoutRatioPct,
      debtToEquity: effectiveDe,
      ltp,
      balanceSheetRisk,
    });

    const periodGrowth = computePeriodGrowthSignal(records, latestRec?.periodLabel ?? row.latestPeriod.periodLabel);

    // Apply Balance-Sheet reserve & debt risk penalty to quality score
    if (balanceSheetRisk.flag === 'Severe Risk') adjustedQuality = Math.max(0, adjustedQuality - 20);
    else if (balanceSheetRisk.flag === 'Negative Reserve' || balanceSheetRisk.flag === 'Debt Stress') {
      adjustedQuality = Math.max(0, adjustedQuality - 14);
    } else if (balanceSheetRisk.flag === 'Watch') {
      adjustedQuality = Math.max(0, adjustedQuality - 5);
    }

    // Hard data-integrity & balance-sheet risk gate reasons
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
    const isLossMakingEps = effectiveEps !== null && effectiveEps <= 0;
    const isLossMakingProfit = km.netProfitCr !== null && km.netProfitCr <= 0;
    const isLossMaking = isLossMakingEps || isLossMakingProfit;
    if (isLossMakingEps) missingGateReasons.push(`Negative/Zero EPS (${effectiveEps!.toFixed(2)})`);
    else if (isLossMakingProfit) missingGateReasons.push(`Negative/Zero Net Profit (${km.netProfitCr!.toFixed(2)} Cr)`);
    if (balanceSheetRisk.isHardRisk) {
      missingGateReasons.push(balanceSheetRisk.flag);
    }

    const hasPositiveGrowth =
      (km.operatingProfitYoyPct !== null && km.operatingProfitYoyPct > 0) ||
      (km.netProfitYoyPct !== null && km.netProfitYoyPct > 0) ||
      (km.epsYoyPct !== null && km.epsYoyPct > 0);

    let undervaluedScore =
      valuationResult.usedWeight > 0 && qualityResult.usedWeight > 0
        ? round1(adjustedQuality * 0.55 + shrunkValuationScore * 0.45)
        : qualityResult.usedWeight > 0
          ? round1(adjustedQuality)
          : shrunkValuationScore;
    if (isLossMaking) {
      // Loss-making companies must never outrank profitable peers via P/B or reserve scores
      undervaluedScore = round1(Math.min(undervaluedScore * 0.65, 38));
    }

    const mosBlocksUndervalued = effectiveMos !== null && effectiveMos < 0;

    let verdict: QuarterlyVerdict;
    if (
      dataCoveragePct < 30 ||
      (qualityResult.usedWeight === 0 && valuationResult.usedWeight === 0) ||
      ((km.revenueCr === null || km.revenueCr <= 0) && (km.operatingProfitCr === null || !hasAnyYoy)) ||
      (requiresOpProfit && km.operatingProfitCr === null && !hasAnyYoy)
    ) {
      verdict = 'Insufficient Data';
    } else if (balanceSheetRisk.flag === 'Severe Risk') {
      verdict = 'Weak / Overvalued';
    } else if (isLossMaking) {
      verdict = 'Weak / Overvalued';
    } else if (
      missingGateReasons.length === 0 &&
      hasPositiveGrowth &&
      !mosBlocksUndervalued &&
      !balanceSheetRisk.isHardRisk &&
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
      !balanceSheetRisk.isHardRisk &&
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

    if (isLossMaking) {
      watchouts.unshift(
        `Loss-making (${isLossMakingEps ? `EPS ${effectiveEps!.toFixed(2)}` : `NP ${km.netProfitCr!.toFixed(2)} Cr`}) — excluded from Sector Top 3 & Undervalued picks.`
      );
    }
    if (balanceSheetRisk.isHardRisk) {
      watchouts.unshift(`${balanceSheetRisk.flag.toUpperCase()}: ${balanceSheetRisk.note}`);
    } else if (balanceSheetRisk.flag === 'Watch') {
      watchouts.push(`BS Watch: ${balanceSheetRisk.note}`);
    }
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
    if (dividendCapacity.estDividendPct !== null && dividendCapacity.estDividendPct >= 15) {
      strengths.push(`Strong dividend capacity ~${dividendCapacity.estDividendPct.toFixed(1)}% on Paid-Up`);
    }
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
    if (dividendCapacity.estDividendPct !== null) summaryParts.push(`Est Div ~${dividendCapacity.estDividendPct.toFixed(1)}%`);
    if (pePctile !== null && effectivePe !== null) summaryParts.push(`P/E ${effectivePe.toFixed(1)}x (${pePctile.toFixed(0)}th %ile)`);
    if (effectiveMos !== null) summaryParts.push(`MoS ${fmtSignedPct(effectiveMos)}`);
    const plainSummary =
      summaryParts.length > 0
        ? summaryParts.join(' · ')
        : 'Quarterly report data incomplete — full ratio comparison unavailable.';

    const sectorRoePctile = computePercentileRank(
      activePool.map((p) => p.roe).filter((v): v is number => v !== null),
      km.roePct,
      false
    );
    const sectorReservePctile = computePercentileRank(
      activePool.map((p) => p.reserveToCap).filter((v): v is number => v !== null),
      derivedRatios.reserveToCapitalRatio,
      false
    );
    const sectorDePctile = computePercentileRank(
      activePool.map((p) => p.debtToEquity).filter((v): v is number => v !== null),
      effectiveDe,
      true
    );
    const sectorPriceToEbitdaPctile = computePercentileRank(
      activePool.map((p) => p.priceToEbitda).filter((v): v is number => v !== null),
      derivedRatios.priceToEbitda,
      true
    );
    const sectorNplPctile = computePercentileRank(
      activePool.map((p) => p.npl).filter((v): v is number => v !== null),
      km.nplPct,
      true
    );
    const sectorCarPctile = computePercentileRank(
      activePool.map((p) => p.car).filter((v): v is number => v !== null),
      km.carPct,
      false
    );

    const earlyResult = computeEarlyArchetypeSignals({
      sectorGroup: row.sectorGroup,
      benchmarkFdRatePct,
      revenueYoyPct: km.revenueYoyPct,
      operatingProfitYoyPct: km.operatingProfitYoyPct,
      netProfitYoyPct: km.netProfitYoyPct,
      operatingMarginPct: km.operatingMarginPct,
      netProfitCr: netProfCrFinal,
      depreciationCr,
      ocfCr: ocfCrFinal,
      fcfCr,
      ownerEarningsCr,
      roePct: km.roePct,
      roaPct,
      roicPct,
      bvpsYoyPct: km.bvpsYoyPct,
      dividendYieldPct,
      payoutRatioPct,
      retainedEarningsCr,
      totalDebtCr,
      cashCr,
      currentRatio,
      debtToEquity: effectiveDe,
      nplPct: km.nplPct,
      nplQoqDeltaPct: km.nplQoqDeltaPct,
      carPct: km.carPct,
      cdRatioPct,
      claimRatioPct,
      solvencyRatio,
      earningsYieldPct: effectiveEy,
      marginOfSafetyPct: effectiveMos,
      pePctile,
      pbPctile,
      sectorRoePctile,
      sectorReservePctile,
      sectorDePctile,
      sectorPriceToEbitdaPctile,
      sectorNplPctile,
      sectorCarPctile,
      derived: derivedRatios,
      coreQuality,
      balanceSheetRisk,
      dilution,
      sectorDrivers,
      reactionBroker,
      ownValuationBand,
    });

    const buyZone = computeBuyZoneAndRiskSignal({
      ltp,
      intrinsicValue: km.intrinsicValue,
      marginOfSafetyPct: effectiveMos,
      eps: effectiveEps,
      ownValuationBand,
      reactionBroker,
      coreQuality,
      balanceSheetRisk,
      verdict,
      earlySignalCount: earlyResult.earlySignalCount,
      priceHistory,
    });

    let decision: DecisionTag = 'WAIT';
    if (
      balanceSheetRisk.isHardRisk ||
      coreQuality.flag === 'Data Anomaly' ||
      coreQuality.flag === 'One-Off Risk' ||
      coreQuality.flag === 'Cash-Flow Alert' ||
      verdict === 'Weak / Overvalued'
    ) {
      decision = 'AVOID';
    } else if (buyZone.actionTag === 'SNIPER BUY ZONE') {
      decision = 'BUY';
    } else if (
      buyZone.actionTag === 'DIP WATCH' ||
      buyZone.status === 'Near Buy Zone' ||
      verdict === 'Undervalued & Improving' ||
      verdict === 'Improving Watch'
    ) {
      decision = 'WATCH';
    }

    if (buyZone.actionTag === 'SNIPER BUY ZONE') {
      strengths.unshift(`SNIPER BUY ZONE (${buyZone.note})`);
    } else if (buyZone.trendState === 'Falling Knife') {
      watchouts.unshift(`Falling Knife risk — price below SMA20/SMA50 & down ${reactionBroker.priceRet30dPct ?? 0}% (30d); wait for base`);
    }

    if (earlyResult.earlySignalCount > 0 && earlyResult.primaryArchetype !== 'None') {
      const strongNames = earlyResult.earlySignals
        .filter((s) => s.status === 'Strong')
        .map((s) => s.shortLabel)
        .join(' + ');
      strengths.unshift(`Early undervalued archetype (${earlyResult.earlySignalScore.toFixed(0)}): ${strongNames}`);
    }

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
      peTtm,
      pb: effectivePb,
      peg: effectivePeg,
      earningsYieldPct: effectiveEy,
      intrinsicValue: km.intrinsicValue,
      marginOfSafetyPct: effectiveMos,

      sectorPeerCount: activePool.length,
      sectorPeerBasis: peerBasis,
      sectorPePercentile: pePctile,
      sectorAvgPe,
      sectorMedianPe,
      sectorPePeerCount,
      sectorPbPercentile: pbPctile,

      revenueCr: revCrFinal,
      revenueYoyPct: km.revenueYoyPct ?? periodGrowth.revenue.yoyPct,
      revenueQoqPct: periodGrowth.qoqBasis === 'standalone' ? (periodGrowth.revenue.qoqPct ?? km.revenueQoqPct) : (km.revenueQoqPct ?? periodGrowth.revenue.qoqPct),
      operatingProfitCr: opProfCrFinal,
      operatingProfitYoyPct: km.operatingProfitYoyPct ?? periodGrowth.operatingProfit.yoyPct,
      operatingProfitQoqPct: periodGrowth.qoqBasis === 'standalone' ? (periodGrowth.operatingProfit.qoqPct ?? km.operatingProfitQoqPct) : (km.operatingProfitQoqPct ?? periodGrowth.operatingProfit.qoqPct),
      netProfitCr: netProfCrFinal,
      netProfitYoyPct: km.netProfitYoyPct ?? periodGrowth.netProfit.yoyPct,
      netProfitQoqPct: periodGrowth.qoqBasis === 'standalone' ? (periodGrowth.netProfit.qoqPct ?? km.netProfitQoqPct) : (km.netProfitQoqPct ?? periodGrowth.netProfit.qoqPct),
      operatingMarginPct: km.operatingMarginPct,
      netMarginPct: km.netMarginPct,
      ebitCr,
      depreciationCr,
      interestExpenseCr,
      eps: effectiveEps,
      epsTtm: ttmSig.epsTtm,
      epsRawQuarter: ttmSig.epsRawQuarter,
      epsAnnualized: ttmSig.epsAnnualized,
      epsSource: ttmSig.epsSource,
      epsSourceLabel: ttmSig.epsSourceLabel,
      epsTtmPeriod: ttmSig.epsTtmPeriod,
      epsYoyPct: km.epsYoyPct ?? periodGrowth.eps.yoyPct,
      epsQoqPct: periodGrowth.eps.qoqPct ?? km.epsQoqPct,
      bvps: km.bvps,
      bvpsYoyPct: km.bvpsYoyPct ?? periodGrowth.bvps.yoyPct,
      roePct: km.roePct,
      roaPct,
      roicPct,
      roeQoqDeltaPct: periodGrowth.roePct.qoqDelta ?? km.roeQoqDeltaPct,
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
      debtToEquity: effectiveDe,
      depositsCr,
      loansCr,
      cdRatioPct,
      nplPct: km.nplPct,
      nplQoqDeltaPct: km.nplQoqDeltaPct,
      carPct: km.carPct,
      netPremiumCr,
      claimRatioPct,
      solvencyRatio,

      derivedRatios,
      earlySignals: earlyResult.earlySignals,
      earlySignalScore: earlyResult.earlySignalScore,
      earlySignalCount: earlyResult.earlySignalCount,
      primaryArchetype: earlyResult.primaryArchetype,
      primaryArchetypeId: earlyResult.primaryArchetypeId,
      buyZone,
      balanceSheetRisk,
      dividendCapacity,
      decision,
      periodGrowth,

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
  let earlySetupCount = 0;
  let multiArchetypeCount = 0;
  const archetypeCounts: Record<EarlyArchetypeId, number> = {
    operating_leverage: 0,
    reserve_compounder: 0,
    quality_low_band: 0,
    cash_flow_fortress: 0,
    deep_value_divergence: 0,
  };
  let sniperBuyZoneCount = 0;
  let inBuyZoneCount = 0;
  let nearBuyZoneCount = 0;
  let fallingKnifeCount = 0;
  let avoidRiskCount = 0;
  let negReserveCount = 0;
  let debtStressCount = 0;
  let highDivCapacityCount = 0;
  let epsTtmCoverageCount = 0;
  let epsRawQuarterCount = 0;
  let epsAnnualizedFallbackCount = 0;
  const estDivSamples: number[] = [];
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
    if (r.earlySignalCount >= 1) earlySetupCount += 1;
    if (r.earlySignalCount >= 2) multiArchetypeCount += 1;
    for (const sig of r.earlySignals) {
      if (sig.status === 'Strong') archetypeCounts[sig.id] += 1;
    }
    if (r.buyZone.actionTag === 'SNIPER BUY ZONE') sniperBuyZoneCount += 1;
    if (r.buyZone.status === 'In Buy Zone') inBuyZoneCount += 1;
    if (r.buyZone.status === 'Near Buy Zone') nearBuyZoneCount += 1;
    if (r.buyZone.trendState === 'Falling Knife') fallingKnifeCount += 1;
    if (r.decision === 'AVOID') avoidRiskCount += 1;
    if (r.balanceSheetRisk.hasNegativeReserve || r.balanceSheetRisk.flag === 'Negative Reserve') negReserveCount += 1;
    if (r.balanceSheetRisk.hasHighDebt || r.balanceSheetRisk.hasWeakCoverage || r.balanceSheetRisk.flag === 'Debt Stress') {
      debtStressCount += 1;
    }
    if (r.dividendCapacity.estDividendPct !== null) {
      estDivSamples.push(r.dividendCapacity.estDividendPct);
      if (r.dividendCapacity.estDividendPct >= 10) highDivCapacityCount += 1;
    }
    if (r.epsSource === 'reported_ttm' || r.epsSource === 'computed_ttm' || r.epsSource === 'annual_filing') {
      epsTtmCoverageCount += 1;
    } else if (r.epsSource === 'raw_quarter') {
      epsRawQuarterCount += 1;
    } else if (r.epsSource === 'annualized_fallback') {
      epsAnnualizedFallbackCount += 1;
    }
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
      earlySetupCount,
      multiArchetypeCount,
      archetypeCounts,
      sniperBuyZoneCount,
      inBuyZoneCount,
      nearBuyZoneCount,
      fallingKnifeCount,
      avoidRiskCount,
      negReserveCount,
      debtStressCount,
      highDivCapacityCount,
      avgEstDividendPct: estDivSamples.length > 0 ? round1(estDivSamples.reduce((a, b) => a + b, 0) / estDivSamples.length) : null,
      epsTtmCoverageCount,
      epsRawQuarterCount,
      epsAnnualizedFallbackCount,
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
      `EPS & P/E use 12-month basis (Reported TTM → Q4 12M → 4Q computed TTM → Annualized fallback): ${epsTtmCoverageCount}/${analyzedRows.length} rows have true TTM EPS; ${epsAnnualizedFallbackCount} single-quarter rows use Annualized EPS. Non-annualized Q1–Q3 EPS is kept separately as "EPS Raw" for transparency.`,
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
           smart_broker_label, own_pe_discount_pct, session_mode,
           paid_up_capital_cr, market_cap_cr, cap_category,
           primary_archetype, early_signal_score, early_signal_count,
           ebitda_cr, interest_coverage, reserve_to_capital_ratio,
           fcf_yield_pct, net_debt_cr, price_to_ebitda,
           buy_zone_status, buy_zone_low, buy_zone_high, drawdown_52w_pct,
           retained_earnings_cr, net_profit_cr, reserves_cr,
           re_to_paid_up_pct, re_plus_rem_np_pct, est_dividend_pct,
           eps_active, eps_ttm, eps_raw_quarter, eps_source, pe_ttm,
           created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
           session_mode = excluded.session_mode,
           paid_up_capital_cr = excluded.paid_up_capital_cr,
           market_cap_cr = excluded.market_cap_cr,
           cap_category = excluded.cap_category,
           primary_archetype = excluded.primary_archetype,
           early_signal_score = excluded.early_signal_score,
           early_signal_count = excluded.early_signal_count,
           ebitda_cr = excluded.ebitda_cr,
           interest_coverage = excluded.interest_coverage,
           reserve_to_capital_ratio = excluded.reserve_to_capital_ratio,
           fcf_yield_pct = excluded.fcf_yield_pct,
           net_debt_cr = excluded.net_debt_cr,
           price_to_ebitda = excluded.price_to_ebitda,
           buy_zone_status = excluded.buy_zone_status,
           buy_zone_low = excluded.buy_zone_low,
           buy_zone_high = excluded.buy_zone_high,
           drawdown_52w_pct = excluded.drawdown_52w_pct,
           retained_earnings_cr = excluded.retained_earnings_cr,
           net_profit_cr = excluded.net_profit_cr,
           reserves_cr = excluded.reserves_cr,
           re_to_paid_up_pct = excluded.re_to_paid_up_pct,
           re_plus_rem_np_pct = excluded.re_plus_rem_np_pct,
           est_dividend_pct = excluded.est_dividend_pct,
           eps_active = excluded.eps_active,
           eps_ttm = excluded.eps_ttm,
           eps_raw_quarter = excluded.eps_raw_quarter,
           eps_source = excluded.eps_source,
           pe_ttm = excluded.pe_ttm`,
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
          r.paidUpCapitalCr,
          r.marketCapCr,
          r.capCategory,
          r.primaryArchetype,
          r.earlySignalScore,
          r.earlySignalCount,
          r.derivedRatios.ebitdaCr,
          r.derivedRatios.interestCoverage,
          r.derivedRatios.reserveToCapitalRatio,
          r.derivedRatios.fcfYieldPct,
          r.derivedRatios.netDebtCr,
          r.derivedRatios.priceToEbitda,
          r.buyZone.status,
          r.buyZone.buyZoneLow,
          r.buyZone.buyZoneHigh,
          r.buyZone.drawdown52wPct,
          r.retainedEarningsCr,
          r.netProfitCr,
          r.reservesCr,
          r.dividendCapacity.retainedToCapPct,
          r.dividendCapacity.rePlusRemNpToCapPct,
          r.dividendCapacity.estDividendPct,
          r.eps,
          r.epsTtm,
          r.epsRawQuarter,
          r.epsSource,
          r.peTtm,
          nowIso,
        ]
      );
    }
  });

  return { snapshotDate, savedCount: response.rows.length };
}

/** Idempotent auto-capture for EOD sessions so snapshots accumulate automatically without duplicate churn. */
export function autoCaptureQuarterlyEodSnapshot(
  dataDir: string,
  store: MarketStore,
  vault: FundamentalVault
): { captured: boolean; snapshotDate: string | null; savedCount: number } {
  const latestDate = store.getDates().at(-1) ?? null;
  if (!latestDate) return { captured: false, snapshotDate: null, savedCount: 0 };

  const db = getAppDb(dataDir);
  const existing = db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM quarterly_report_snapshots WHERE snapshot_date = ?`,
    [latestDate]
  );
  if (Number(existing?.cnt ?? 0) > 0) {
    // Still backfill forward returns even if snapshot already exists
    backfillQuarterlyReportForwardReturns(dataDir, store);
    return { captured: false, snapshotDate: latestDate, savedCount: 0 };
  }

  const payload = buildQuarterlyReportsDigest(store, vault, {
    dataDir,
    equityOnly: true,
    sessionMode: 'EOD',
  });
  if (payload.rows.length === 0) return { captured: false, snapshotDate: latestDate, savedCount: 0 };
  const saved = saveQuarterlyReportSnapshots(dataDir, payload, latestDate);
  return { captured: true, snapshotDate: saved.snapshotDate, savedCount: saved.savedCount };
}

export function listSniperWatchlist(
  dataDir: string,
  currentRows?: QuarterlyReportRow[]
): SniperWatchItem[] {
  const db = getAppDb(dataDir);
  const rows = db.query<{
    symbol: string;
    target_buy_price: number | null;
    thesis_note: string | null;
    primary_archetype: string | null;
    early_signal_score: number | null;
    alert_enabled: number;
    added_at: string;
    updated_at: string;
  }>(
    `SELECT symbol, target_buy_price, thesis_note, primary_archetype,
            early_signal_score, alert_enabled, added_at, updated_at
     FROM undervalued_sniper_watchlist
     ORDER BY updated_at DESC`
  );

  const bySymbol = new Map<string, QuarterlyReportRow>();
  if (currentRows) {
    for (const r of currentRows) bySymbol.set(r.symbol.toUpperCase(), r);
  }

  return rows.map((r) => {
    const sym = r.symbol.toUpperCase();
    const live = bySymbol.get(sym);
    const currentLtp = live?.ltp ?? null;
    const effectiveTriggerPrice =
      r.target_buy_price !== null && r.target_buy_price > 0
        ? r.target_buy_price
        : live?.buyZone.buyZoneHigh ?? null;
    const distancePct =
      currentLtp !== null && effectiveTriggerPrice !== null && effectiveTriggerPrice > 0
        ? round1(((currentLtp - effectiveTriggerPrice) / effectiveTriggerPrice) * 100)
        : null;
    const triggered =
      Boolean(r.alert_enabled) &&
      currentLtp !== null &&
      effectiveTriggerPrice !== null &&
      currentLtp <= effectiveTriggerPrice;

    return {
      symbol: sym,
      targetBuyPrice: r.target_buy_price,
      thesisNote: r.thesis_note,
      primaryArchetype: live?.primaryArchetype ?? r.primary_archetype,
      earlySignalScore: live?.earlySignalScore ?? r.early_signal_score,
      alertEnabled: Boolean(r.alert_enabled),
      addedAt: r.added_at,
      updatedAt: r.updated_at,
      currentLtp,
      effectiveTriggerPrice,
      distancePct,
      triggered,
      buyZoneStatus: live?.buyZone.status,
      actionTag: live?.buyZone.actionTag,
      trendState: live?.buyZone.trendState,
    };
  });
}

export function upsertSniperWatchItem(
  dataDir: string,
  input: {
    symbol: string;
    targetBuyPrice?: number | null;
    thesisNote?: string | null;
    primaryArchetype?: string | null;
    earlySignalScore?: number | null;
    alertEnabled?: boolean;
  }
): SniperWatchItem {
  const sym = input.symbol.trim().toUpperCase();
  if (!sym || !/^[A-Z0-9._-]{1,20}$/.test(sym)) {
    throw new Error('Invalid symbol');
  }
  const target =
    input.targetBuyPrice !== undefined && input.targetBuyPrice !== null && Number.isFinite(Number(input.targetBuyPrice)) && Number(input.targetBuyPrice) > 0
      ? round2(Number(input.targetBuyPrice))
      : null;
  const note = typeof input.thesisNote === 'string' ? input.thesisNote.trim().slice(0, 280) || null : null;
  const archetype = typeof input.primaryArchetype === 'string' ? input.primaryArchetype.trim().slice(0, 80) || null : null;
  const score =
    input.earlySignalScore !== undefined && input.earlySignalScore !== null && Number.isFinite(Number(input.earlySignalScore))
      ? round1(Number(input.earlySignalScore))
      : null;
  const alertEnabled = input.alertEnabled === false ? 0 : 1;
  const nowIso = new Date().toISOString();

  const db = getAppDb(dataDir);
  db.run(
    `INSERT INTO undervalued_sniper_watchlist (
       symbol, target_buy_price, thesis_note, primary_archetype,
       early_signal_score, alert_enabled, added_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       target_buy_price = excluded.target_buy_price,
       thesis_note = COALESCE(excluded.thesis_note, undervalued_sniper_watchlist.thesis_note),
       primary_archetype = COALESCE(excluded.primary_archetype, undervalued_sniper_watchlist.primary_archetype),
       early_signal_score = COALESCE(excluded.early_signal_score, undervalued_sniper_watchlist.early_signal_score),
       alert_enabled = excluded.alert_enabled,
       updated_at = excluded.updated_at`,
    [sym, target, note, archetype, score, alertEnabled, nowIso, nowIso]
  );

  return {
    symbol: sym,
    targetBuyPrice: target,
    thesisNote: note,
    primaryArchetype: archetype,
    earlySignalScore: score,
    alertEnabled: Boolean(alertEnabled),
    addedAt: nowIso,
    updatedAt: nowIso,
  };
}

export function deleteSniperWatchItem(dataDir: string, symbol: string): boolean {
  const sym = symbol.trim().toUpperCase();
  const db = getAppDb(dataDir);
  const res = db.run(`DELETE FROM undervalued_sniper_watchlist WHERE symbol = ?`, [sym]);
  return (res?.changes ?? 0) > 0;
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
      const prevPeer = records
        .filter((r) => r !== preferred && r.sortKey < preferred.sortKey)
        .sort((a, b) => b.sortKey - a.sortKey)[0] ?? null;
      const pctDelta = (cur: number | null, prev: number | null): number | null => {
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
          revenueYoyPct: pctDelta(metricVal(preferred, 'revenue'), metricVal(yoyPeer, 'revenue')),
          operatingProfitYoyPct: pctDelta(metricVal(preferred, 'operatingProfit'), metricVal(yoyPeer, 'operatingProfit')),
          netProfitYoyPct: pctDelta(metricVal(preferred, 'netProfit'), metricVal(yoyPeer, 'netProfit')),
          epsYoyPct: pctDelta(metricVal(preferred, 'eps'), metricVal(yoyPeer, 'eps')),
          bvpsYoyPct: pctDelta(metricVal(preferred, 'bvps'), metricVal(yoyPeer, 'bvps')),
          revenueQoqPct: pctDelta(metricVal(preferred, 'revenue'), metricVal(prevPeer, 'revenue')),
          operatingProfitQoqPct: pctDelta(metricVal(preferred, 'operatingProfit'), metricVal(prevPeer, 'operatingProfit')),
          netProfitQoqPct: pctDelta(metricVal(preferred, 'netProfit'), metricVal(prevPeer, 'netProfit')),
          epsQoqPct: pctDelta(metricVal(preferred, 'eps'), metricVal(prevPeer, 'eps')),
          roeQoqDeltaPct:
            m.roePct?.value !== null && m.roePct?.value !== undefined && metricVal(prevPeer, 'roePct') !== null
              ? round2(m.roePct.value - metricVal(prevPeer, 'roePct')!)
              : null,
          nplQoqDeltaPct:
            m.nplPct?.value !== null && m.nplPct?.value !== undefined && metricVal(prevPeer, 'nplPct') !== null
              ? round2(m.nplPct.value - metricVal(prevPeer, 'nplPct')!)
              : null,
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

  const epsTtmBySymbol = options.dataDir
    ? loadNepseAlphaEpsTtmMap(options.dataDir)
    : new Map<string, { epsTtm: number; period: string | null }>();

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
    epsTtmBySymbol,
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
