import { extractStartBsYear } from '../fundamental/nepalCalendar.ts';
import { computeAnnualRatiosSeries, computeAnnualValuation } from './analysisEngine.ts';
import type {
  AnnualBalanceSheetRecord,
  AnnualCashFlowRecord,
  AnnualFinancialNotesRecord,
  AnnualIncomeStatementRecord,
  AnnualReportDocumentRecord,
  AnnualScreenerCheck,
  AnnualScreenerPillarScores,
  AnnualScreenerPresetId,
  AnnualScreenerQuery,
  AnnualScreenerResponse,
  AnnualScreenerRow,
  AnnualScreenerSummary,
  AnnualScreenerVerdict,
  AnnualScreenerYearPoint,
  AnnualValuationAssumptions,
} from '../../src/types/annualReportSuite.ts';

export interface AnnualScreenerCompanyBundle {
  symbol: string;
  companyName: string;
  sector: string;
  sectorGroup: string;
  balanceSheets: Partial<AnnualBalanceSheetRecord>[];
  incomeStatements: Partial<AnnualIncomeStatementRecord>[];
  cashFlows: Partial<AnnualCashFlowRecord>[];
  notes: Partial<AnnualFinancialNotesRecord>[];
  documents: Partial<AnnualReportDocumentRecord>[];
  dividends: Array<{
    fiscalYear: string;
    bonusPct: number | null;
    cashPct: number | null;
    totalPct: number | null;
  }>;
  marketPrice: number | null;
  marketPriceDate: string | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number | null): number | null {
  return v !== null && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function round2(v: number | null): number | null {
  return v !== null && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function pickRevenue(isRow: Partial<AnnualIncomeStatementRecord> | null | undefined): number | null {
  if (!isRow) return null;
  return isRow.revenue ?? isRow.operatingRevenue ?? isRow.interestIncome ?? isRow.premiumIncome ?? null;
}

/**
 * Computes annualized CAGR from oldest valid positive point to latest valid positive point.
 * Requires exact BS fiscal-year span >= 1.
 */
function computeSpanCagr(
  points: Array<{ bsYear: number; value: number | null }>,
  preferredMinYears?: number
): { cagrPct: number | null; spanYears: number } {
  const valid = points.filter((p) => p.value !== null && Number.isFinite(p.value) && p.value > 0);
  if (valid.length < 2) return { cagrPct: null, spanYears: 0 };
  const last = valid[valid.length - 1];
  let first = valid[0];
  if (preferredMinYears) {
    const exact = valid.find((p) => last.bsYear - p.bsYear === preferredMinYears);
    if (exact) first = exact;
    else {
      // Pick closest point with at least preferredMinYears - 1
      const close = valid.find((p) => last.bsYear - p.bsYear >= preferredMinYears - 1);
      if (!close) return { cagrPct: null, spanYears: 0 };
      first = close;
    }
  }
  const span = last.bsYear - first.bsYear;
  if (span < 1 || !first.value || !last.value || first.value <= 0 || last.value <= 0) {
    return { cagrPct: null, spanYears: 0 };
  }
  const cagr = (Math.pow(last.value / first.value, 1 / span) - 1) * 100;
  if (!Number.isFinite(cagr) || Math.abs(cagr) > 500) return { cagrPct: null, spanYears: span };
  return { cagrPct: round2(cagr), spanYears: span };
}

/**
 * Guard against PDF note-reference/outlier values polluting screener rankings.
 * E.g. if revenue = 25 (note #25) while PAT = 450,112,739 NPR, net margin becomes 1.8 billion %.
 */
function isSanePct(v: number | null | undefined, min = -300, max = 300): v is number {
  return v !== null && v !== undefined && Number.isFinite(v) && v >= min && v <= max;
}

function isSaneRatio(v: number | null | undefined, min = -100, max = 500): v is number {
  return v !== null && v !== undefined && Number.isFinite(v) && v >= min && v <= max;
}

function isSanePerShare(v: number | null | undefined, max = 50_000): v is number {
  return v !== null && v !== undefined && Number.isFinite(v) && v > -max && v < max;
}

/**
 * Scores a metric linearly between lo (0 pts) and hi (maxPts), supporting inverse metrics (lower is better).
 */
function scoreRange(
  val: number | null | undefined,
  lo: number,
  hi: number,
  maxPts: number,
  inverse = false
): number | null {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  if (Math.abs(hi - lo) < 1e-9) return null;
  const raw = inverse ? (hi - val) / (hi - lo) : (val - lo) / (hi - lo);
  return clamp(raw, 0, 1) * maxPts;
}

function aggregatePillar(
  items: Array<{ score: number | null; weight: number }>
): { score: number | null; availableWeight: number; totalWeight: number } {
  let num = 0;
  let avail = 0;
  let total = 0;
  for (const item of items) {
    total += item.weight;
    if (item.score !== null && Number.isFinite(item.score)) {
      num += item.score;
      avail += item.weight;
    }
  }
  if (avail <= 0) return { score: null, availableWeight: 0, totalWeight: total };
  return {
    score: round1((num / avail) * 25),
    availableWeight: avail,
    totalWeight: total,
  };
}

export function evaluateCompanyForScreener(
  bundle: AnnualScreenerCompanyBundle,
  valuationOverrides: Partial<AnnualValuationAssumptions> = {}
): AnnualScreenerRow | null {
  const fies = Array.from(
    new Set([
      ...bundle.balanceSheets.map((r) => String(r.fiscalYear || '')).filter(Boolean),
      ...bundle.incomeStatements.map((r) => String(r.fiscalYear || '')).filter(Boolean),
      ...bundle.cashFlows.map((r) => String(r.fiscalYear || '')).filter(Boolean),
    ])
  ).sort((a, b) => (extractStartBsYear(a) ?? 0) - (extractStartBsYear(b) ?? 0));

  if (fies.length === 0) return null;

  const isBfi = bundle.sectorGroup === 'Banking' || bundle.sectorGroup === 'Microfinance';
  const isIns = bundle.sectorGroup === 'Insurance';
  const isBfiOrIns = isBfi || isIns;

  const seriesInputs = fies.map((fy) => {
    const bs = bundle.balanceSheets.find((r) => r.fiscalYear === fy) ?? null;
    const isRow = bundle.incomeStatements.find((r) => r.fiscalYear === fy) ?? null;
    const cf = bundle.cashFlows.find((r) => r.fiscalYear === fy) ?? null;
    const div = bundle.dividends.find((r) => r.fiscalYear === fy) ?? null;
    return {
      symbol: bundle.symbol,
      sectorGroup: bundle.sectorGroup,
      fiscalYear: fy,
      bs,
      is: isRow,
      cf,
      dividendTotalPct: div?.totalPct ?? null,
      cashDividendPct: div?.cashPct ?? null,
      marketPrice: bundle.marketPrice,
      marketPriceDate: bundle.marketPriceDate,
    };
  });

  const ratiosSeries = computeAnnualRatiosSeries(seriesInputs);
  const valuationsSeries = seriesInputs.map((inp) => computeAnnualValuation(inp, valuationOverrides));

  // Build clean multi-year timeline + anomaly detection
  const dataQualityFlags: string[] = [];
  const history: AnnualScreenerYearPoint[] = fies.map((fy, idx) => {
    const inp = seriesInputs[idx];
    const r = ratiosSeries[idx];
    const v = valuationsSeries[idx];
    const rawRev = pickRevenue(inp.is);
    const pat = inp.is?.profitAfterTax ?? null;
    const ocf = inp.cf?.operatingCashFlow ?? null;
    const equity = inp.bs?.totalEquity ?? null;
    const shareCap = inp.bs?.shareCapital ?? null;
    const shares =
      shareCap && shareCap >= 100_000
        ? shareCap / 100
        : v.outstandingShares && v.outstandingShares >= 1000
          ? v.outstandingShares
          : null;

    // Flag tiny note-reference numbers extracted in place of rupee figures
    const revenueSuspicious =
      rawRev !== null &&
      rawRev > 0 &&
      ((pat !== null && Math.abs(pat) > 100_000 && rawRev < 10_000) ||
        (rawRev < 1000 && (equity ?? 0) > 1_000_000));
    const ocfSuspicious =
      ocf !== null &&
      Math.abs(ocf) > 0 &&
      Math.abs(ocf) < 1000 &&
      ((pat !== null && Math.abs(pat) > 100_000) || (equity ?? 0) > 1_000_000);
    const bvpsSuspicious = v.bvps !== null && !isSanePerShare(v.bvps, 50_000);
    const shareCapSuspicious = shareCap !== null && shareCap > 0 && shareCap < 100_000 && (equity ?? 0) > 1_000_000;

    if (revenueSuspicious) {
      dataQualityFlags.push(`${fy}: Revenue (${rawRev}) looks like a PDF note ref, excluded from margins/growth.`);
    }
    if (ocfSuspicious) {
      dataQualityFlags.push(`${fy}: Operating cash flow (${ocf}) looks like a PDF note ref, excluded from OCF/PAT.`);
    }
    if (shareCapSuspicious || bvpsSuspicious) {
      dataQualityFlags.push(`${fy}: Share capital/BVPS outlier detected (likely unit/column mismatch in PDF extraction).`);
    }

    const cleanRev = revenueSuspicious ? null : rawRev;
    const cleanOcf = ocfSuspicious ? null : ocf;
    const cleanBvps = bvpsSuspicious || !shares ? null : round2(v.bvps);
    const cleanEps =
      inp.is?.eps !== null && inp.is?.eps !== undefined && isSanePerShare(inp.is.eps, 5000)
        ? round2(inp.is.eps)
        : shares && pat !== null && isSanePerShare(pat / shares, 5000)
          ? round2(pat / shares)
          : null;
    const cleanNetMargin =
      cleanRev && cleanRev > 0 && pat !== null && isSanePct((pat / cleanRev) * 100, -300, 200)
        ? round2((pat / cleanRev) * 100)
        : null;
    const cleanOpMargin =
      cleanRev && cleanRev > 0 && inp.is?.profitBeforeTax != null && isSanePct((inp.is.profitBeforeTax / cleanRev) * 100, -300, 200)
        ? round2((inp.is.profitBeforeTax / cleanRev) * 100)
        : null;
    const cleanRoe = isSanePct(r.roePct, -200, 150) ? r.roePct : null;
    const cleanRoa = isSanePct(r.roaPct, -100, 80) ? r.roaPct : null;
    const cleanDe = !isBfiOrIns && isSaneRatio(r.debtToEquity, 0, 50) ? r.debtToEquity : null;
    const cleanCr = !isBfiOrIns && isSaneRatio(r.currentRatio, 0, 50) ? r.currentRatio : null;

    return {
      fiscalYear: fy,
      bsYear: extractStartBsYear(fy) ?? idx,
      revenue: cleanRev,
      profitAfterTax: pat,
      operatingCashFlow: cleanOcf,
      totalAssets: inp.bs?.totalAssets ?? null,
      totalEquity: equity,
      eps: cleanEps,
      bvps: cleanBvps,
      roePct: cleanRoe,
      roaPct: cleanRoa,
      netMarginPct: cleanNetMargin,
      operatingMarginPct: cleanOpMargin,
      debtToEquity: cleanDe,
      currentRatio: cleanCr,
      dividendTotalPct: inp.dividendTotalPct ?? null,
      cashDividendPct: inp.cashDividendPct ?? null,
    };
  });

  const latestIdx = history.length - 1;
  const latestPt = history[latestIdx];
  const prevPt = latestIdx > 0 ? history[latestIdx - 1] : null;
  const latestRatio = ratiosSeries[latestIdx];
  const latestVal = valuationsSeries[latestIdx];
  const latestNote =
    [...bundle.notes].sort((a, b) => (extractStartBsYear(b.fiscalYear ?? '') ?? 0) - (extractStartBsYear(a.fiscalYear ?? '') ?? 0))[0] ??
    null;
  const latestDoc =
    [...bundle.documents]
      .filter((d) => d.downloadStatus === 'downloaded')
      .sort((a, b) => (extractStartBsYear(b.fiscalYear ?? '') ?? 0) - (extractStartBsYear(a.fiscalYear ?? '') ?? 0))[0] ??
    null;

  // Clean valuation metrics (suppress poisoned intrinsic values when BVPS/share count is corrupt)
  const shareMismatch = dataQualityFlags.some((f) => f.includes('BVPS outlier') || f.includes('Share capital'));
  const ocfMismatch = dataQualityFlags.some((f) => f.includes('Operating cash flow'));
  const price = bundle.marketPrice && bundle.marketPrice > 0 ? bundle.marketPrice : null;
  if (!price) {
    dataQualityFlags.push('Missing market price in daily_prices — P/E, P/B, Dividend Yield & Margin of Safety unavailable.');
  }

  const eps = latestPt.eps;
  const bvps = shareMismatch ? null : latestPt.bvps;
  const peRatio = price && eps && eps > 0 && isSaneRatio(price / eps, 0.5, 500) ? round2(price / eps) : null;
  const pbRatio = price && bvps && bvps > 0 && isSaneRatio(price / bvps, 0.05, 100) ? round2(price / bvps) : null;
  const evToEbitda =
    !isBfiOrIns && !shareMismatch && isSaneRatio(latestVal.evToEbitda, 0.5, 200) ? latestVal.evToEbitda : null;
  const dcfValue =
    !isBfiOrIns && !shareMismatch && !ocfMismatch && latestVal.dcfValue !== null && latestVal.dcfValue < 50_000
      ? latestVal.dcfValue
      : null;
  const ddmValue =
    !shareMismatch && latestVal.ddmValue !== null && latestVal.ddmValue > 0 && latestVal.ddmValue < 50_000
      ? latestVal.ddmValue
      : null;
  const residualIncomeValue =
    !shareMismatch &&
    latestVal.residualIncomeValue !== null &&
    latestVal.residualIncomeValue > 0 &&
    latestVal.residualIncomeValue < 50_000
      ? latestVal.residualIncomeValue
      : null;

  const validModels = (isBfiOrIns ? [residualIncomeValue, ddmValue] : [dcfValue, residualIncomeValue, ddmValue]).filter(
    (v): v is number => v !== null && v > 0
  );
  const intrinsicValue =
    validModels.length > 0 ? round2(validModels.reduce((a, b) => a + b, 0) / validModels.length) : null;
  const marginOfSafetyPct =
    intrinsicValue && price && intrinsicValue > 0
      ? round2(clamp(((intrinsicValue - price) / intrinsicValue) * 100, -300, 99))
      : null;
  const buyZoneHigh = intrinsicValue ? round2(intrinsicValue * 0.85) : null;
  const buyZoneLow = intrinsicValue ? round2(intrinsicValue * 0.65) : null;
  const inBuyZone = Boolean(price && buyZoneHigh && price <= buyZoneHigh);

  // Dividend metrics across all available years
  const divYears = history.filter((h) => (h.dividendTotalPct ?? 0) > 0).length;
  const latestCashDiv = latestPt.cashDividendPct;
  const latestTotalDiv = latestPt.dividendTotalPct;
  const dividendYieldPct =
    price && latestCashDiv && latestCashDiv > 0
      ? round2((latestCashDiv / price) * 100)
      : price && latestVal.dividendYieldPct !== null && !shareMismatch && latestVal.dividendYieldPct <= 40
        ? latestVal.dividendYieldPct
        : null;

  // Multi-year growth & CAGR from CLEAN series
  const revCagr = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.revenue })));
  const patCagr = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.profitAfterTax })));
  const patCagr3y = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.profitAfterTax })), 3).cagrPct;
  const patCagr5y = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.profitAfterTax })), 5).cagrPct;
  const epsCagr = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.eps })));
  const bvpsCagr = computeSpanCagr(history.map((h) => ({ bsYear: h.bsYear, value: h.bvps })));

  const yoy = (a: number | null, b: number | null): number | null => {
    if (a == null || b == null || Math.abs(b) < 1e-6) return null;
    const g = ((a - b) / Math.abs(b)) * 100;
    return isSanePct(g, -300, 500) ? round2(g) : null;
  };
  const revGrowthYoyPct = prevPt ? yoy(latestPt.revenue, prevPt.revenue) : null;
  const patGrowthYoyPct = prevPt ? yoy(latestPt.profitAfterTax, prevPt.profitAfterTax) : null;
  const epsGrowthYoyPct = prevPt ? yoy(latestPt.eps, prevPt.eps) : null;

  // Quality & multi-year consistency
  const roeVals = history.map((h) => h.roePct).filter((v): v is number => v !== null);
  const avgRoePct = roeVals.length > 0 ? round2(roeVals.reduce((a, b) => a + b, 0) / roeVals.length) : null;
  const profitableYears = history.filter((h) => h.profitAfterTax !== null && h.profitAfterTax > 0).length;
  const patReportedYears = history.filter((h) => h.profitAfterTax !== null).length;
  const ocfToPat =
    !ocfMismatch &&
    latestPt.operatingCashFlow !== null &&
    latestPt.profitAfterTax !== null &&
    latestPt.profitAfterTax > 0
      ? round2(clamp(latestPt.operatingCashFlow / latestPt.profitAfterTax, -5, 10))
      : null;
  const roicPct = !isBfiOrIns && isSanePct(latestRatio.roicPct, -100, 150) ? latestRatio.roicPct : null;
  const interestCoverage =
    !isBfiOrIns && isSaneRatio(latestRatio.interestCoverage, -50, 100) ? latestRatio.interestCoverage : null;

  // Justified P/B (Gordon style proxy using avg or latest ROE vs cost of equity)
  const roeForPb = avgRoePct ?? latestPt.roePct;
  const ke = Math.max(8, latestVal.assumptions.costOfEquityPct || 12);
  const gTerm = Math.min(ke - 2, latestVal.assumptions.terminalGrowthPct || 5);
  const justifiedPb =
    roeForPb !== null && roeForPb > gTerm && ke > gTerm
      ? round2(clamp((roeForPb - gTerm) / (ke - gTerm), 0.3, 12))
      : null;
  const pbVsJustifiedRatio = pbRatio !== null && justifiedPb !== null && justifiedPb > 0 ? round2(pbRatio / justifiedPb) : null;

  // Audit & Red flags
  const auditFlags: string[] = [];
  const auditText = `${latestNote?.auditOpinion ?? ''} ${latestNote?.emphasisOfMatter ?? ''}`.toLowerCase();
  const hasGoingConcern = Boolean(latestNote?.goingConcernObs && /material uncertainty|doubt about.*going concern|unable to continue/i.test(latestNote.goingConcernObs));
  const hasQualifiedOpinion = /qualified opinion|adverse opinion|disclaimer of opinion/i.test(auditText);
  if (hasQualifiedOpinion) auditFlags.push('Qualified/adverse audit opinion flagged');
  if (hasGoingConcern) auditFlags.push('Going-concern uncertainty mentioned in notes');
  if (latestPt.debtToEquity !== null && latestPt.debtToEquity > 3) auditFlags.push(`Elevated leverage (D/E ${latestPt.debtToEquity}x)`);
  if (latestNote?.nplPct !== null && latestNote?.nplPct !== undefined && latestNote.nplPct > 5) {
    auditFlags.push(`High NPL (${latestNote.nplPct}%)`);
  }
  if (ocfToPat !== null && ocfToPat < 0.5 && (latestPt.profitAfterTax ?? 0) > 0) {
    auditFlags.push(`Low cash conversion (OCF/PAT ${ocfToPat}x)`);
  }
  if (patGrowthYoyPct !== null && patGrowthYoyPct < -25) {
    auditFlags.push(`Sharp profit contraction (${patGrowthYoyPct}% YoY)`);
  }

  // Turnaround detection (YoY inflection)
  const isTurnaround = Boolean(
    prevPt &&
      ((prevPt.profitAfterTax !== null && prevPt.profitAfterTax <= 0 && (latestPt.profitAfterTax ?? 0) > 0) ||
        (patGrowthYoyPct !== null && patGrowthYoyPct >= 25) ||
        (prevPt.roePct !== null && latestPt.roePct !== null && latestPt.roePct - prevPt.roePct >= 4))
  );

  // Piotroski-inspired Annual Health Checklist (strictly verifiable checks only!)
  const checks: AnnualScreenerCheck[] = [
    {
      key: 'profitable',
      label: 'Positive Net Profit',
      passed: latestPt.profitAfterTax !== null ? latestPt.profitAfterTax > 0 : null,
      detail: latestPt.profitAfterTax !== null ? `PAT ${(latestPt.profitAfterTax / 1e7).toFixed(2)} Cr` : 'N/A',
    },
    {
      key: 'ocf_positive',
      label: 'Positive Operating Cash Flow',
      passed: latestPt.operatingCashFlow !== null ? latestPt.operatingCashFlow > 0 : null,
      detail: latestPt.operatingCashFlow !== null ? `OCF ${(latestPt.operatingCashFlow / 1e7).toFixed(2)} Cr` : 'N/A (missing or unverified)',
    },
    {
      key: 'cash_quality',
      label: 'Cash-Backed Earnings (OCF ≥ 0.8× PAT)',
      passed: ocfToPat !== null ? ocfToPat >= 0.8 : null,
      detail: ocfToPat !== null ? `OCF/PAT ${ocfToPat.toFixed(2)}x` : 'N/A',
    },
    {
      key: 'roe_improving',
      label: 'Improving ROE (YoY)',
      passed:
        prevPt && latestPt.roePct !== null && prevPt.roePct !== null ? latestPt.roePct > prevPt.roePct : null,
      detail:
        prevPt && latestPt.roePct !== null && prevPt.roePct !== null
          ? `${prevPt.roePct.toFixed(1)}% → ${latestPt.roePct.toFixed(1)}%`
          : 'Needs ≥ 2 FYs',
    },
    {
      key: 'margin_improving',
      label: 'Expanding Net Margin (YoY)',
      passed:
        prevPt && latestPt.netMarginPct !== null && prevPt.netMarginPct !== null
          ? latestPt.netMarginPct > prevPt.netMarginPct
          : null,
      detail:
        prevPt && latestPt.netMarginPct !== null && prevPt.netMarginPct !== null
          ? `${prevPt.netMarginPct.toFixed(1)}% → ${latestPt.netMarginPct.toFixed(1)}%`
          : 'Needs ≥ 2 FYs',
    },
    {
      key: 'leverage_safe',
      label: isBfiOrIns ? 'Strong CAR / Solvency' : 'Manageable Leverage (D/E ≤ 1.5x)',
      passed: isBfi
        ? latestNote?.carPct !== null && latestNote?.carPct !== undefined
          ? latestNote.carPct >= 11
          : null
        : isIns
          ? latestNote?.solvencyRatio !== null && latestNote?.solvencyRatio !== undefined
            ? latestNote.solvencyRatio >= 1.5
            : null
          : latestPt.debtToEquity !== null
            ? latestPt.debtToEquity <= 1.5
            : null,
      detail: isBfi
        ? latestNote?.carPct != null
          ? `CAR ${latestNote.carPct}%`
          : 'CAR N/A'
        : isIns
          ? latestNote?.solvencyRatio != null
            ? `Solvency ${latestNote.solvencyRatio}x`
            : 'Solvency N/A'
          : latestPt.debtToEquity !== null
            ? `D/E ${latestPt.debtToEquity.toFixed(2)}x`
            : 'N/A',
    },
    {
      key: 'equity_growth',
      label: 'Growing Total Equity (YoY)',
      passed:
        prevPt && latestPt.totalEquity !== null && prevPt.totalEquity !== null
          ? latestPt.totalEquity > prevPt.totalEquity
          : null,
      detail:
        prevPt && latestPt.totalEquity !== null && prevPt.totalEquity !== null
          ? `${(prevPt.totalEquity / 1e7).toFixed(1)} → ${(latestPt.totalEquity / 1e7).toFixed(1)} Cr`
          : 'Needs ≥ 2 FYs',
    },
    {
      key: 'clean_audit',
      label: 'No Qualified Audit / Going-Concern Flag',
      passed: latestNote ? !hasQualifiedOpinion && !hasGoingConcern : null,
      detail: latestNote
        ? hasQualifiedOpinion
          ? 'Qualified opinion'
          : hasGoingConcern
            ? 'Going-concern flag'
            : latestNote.auditOpinion || 'No adverse flag'
        : 'Notes N/A',
    },
  ];
  const fScoreMax = checks.filter((c) => c.passed !== null).length;
  const fScore = checks.filter((c) => c.passed === true).length;

  // 4-Pillar Institutional Scoring (each 0–25, re-weighted ONLY over available factors)
  const valPillar = aggregatePillar([
    { weight: 35, score: scoreRange(marginOfSafetyPct, -25, 40, 35) },
    { weight: 20, score: scoreRange(peRatio, 6, 35, 20, true) },
    { weight: 20, score: scoreRange(pbVsJustifiedRatio, 0.5, 2.0, 20, true) },
    { weight: 15, score: scoreRange(dividendYieldPct, 0.5, 7, 15) },
    { weight: 10, score: !isBfiOrIns ? scoreRange(evToEbitda, 4, 20, 10, true) : null },
  ]);

  const growthPillar = aggregatePillar([
    { weight: 30, score: scoreRange(patCagr.cagrPct ?? patGrowthYoyPct, -10, 30, 30) },
    { weight: 25, score: scoreRange(revCagr.cagrPct ?? revGrowthYoyPct, -5, 25, 25) },
    { weight: 25, score: scoreRange(epsCagr.cagrPct ?? epsGrowthYoyPct, -10, 25, 25) },
    { weight: 20, score: scoreRange(bvpsCagr.cagrPct, 0, 20, 20) },
  ]);

  const qualityPillar = aggregatePillar([
    { weight: 35, score: scoreRange(avgRoePct ?? latestPt.roePct, 2, 22, 35) },
    { weight: 20, score: scoreRange(latestPt.roaPct, 0.3, 10, 20) },
    { weight: 20, score: scoreRange(ocfToPat, 0, 1.3, 20) },
    { weight: 15, score: patReportedYears > 0 ? (profitableYears / patReportedYears) * 15 : null },
    { weight: 10, score: scoreRange(latestPt.netMarginPct, 2, 30, 10) },
  ]);

  const safetyPillar = aggregatePillar([
    {
      weight: 35,
      score: isBfi
        ? scoreRange(latestNote?.nplPct, 0.5, 6, 35, true)
        : !isBfiOrIns
          ? scoreRange(latestPt.debtToEquity, 0, 3, 35, true)
          : scoreRange(latestNote?.solvencyRatio, 1, 3, 35),
    },
    {
      weight: 25,
      score: isBfi
        ? scoreRange(latestNote?.carPct, 8, 16, 25)
        : !isBfiOrIns
          ? scoreRange(latestPt.currentRatio, 0.5, 2.5, 25)
          : scoreRange(latestNote?.claimsRatioPct, 40, 100, 25, true),
    },
    { weight: 15, score: !isBfiOrIns ? scoreRange(interestCoverage, 1, 8, 15) : null },
    {
      weight: 25,
      score: latestNote ? (!hasQualifiedOpinion && !hasGoingConcern ? 25 : 5) : null,
    },
  ]);

  const pillars: AnnualScreenerPillarScores = {
    valuation: valPillar.score,
    growth: growthPillar.score,
    quality: qualityPillar.score,
    safety: safetyPillar.score,
  };

  // Weighted composite over available pillars
  const pillarEntries = [
    { val: valPillar.score, w: 30 },
    { val: growthPillar.score, w: 25 },
    { val: qualityPillar.score, w: 25 },
    { val: safetyPillar.score, w: 20 },
  ].filter((p): p is { val: number; w: number } => p.val !== null);
  const weightSum = pillarEntries.reduce((a, b) => a + b.w, 0);
  const totalScore =
    weightSum > 0
      ? Math.round(pillarEntries.reduce((a, b) => a + (b.val / 25) * b.w, 0) * (100 / weightSum))
      : null;

  const availFactorWeight =
    valPillar.availableWeight + growthPillar.availableWeight + qualityPillar.availableWeight + safetyPillar.availableWeight;
  const totalFactorWeight =
    valPillar.totalWeight + growthPillar.totalWeight + qualityPillar.totalWeight + safetyPillar.totalWeight;
  const dataConfidencePct = totalFactorWeight > 0 ? Math.round((availFactorWeight / totalFactorWeight) * 100) : 0;

  // Explainable Verdict
  const hasExtractionIssue = dataQualityFlags.some((f) => !f.startsWith('Missing market price'));
  let verdict: AnnualScreenerVerdict = 'Watch / Fair';
  if (hasExtractionIssue || (history.length < 2 && price === null)) {
    verdict = 'Data Review';
  } else if (
    (marginOfSafetyPct !== null && marginOfSafetyPct >= 20) &&
    ((patCagr.cagrPct ?? patGrowthYoyPct ?? 0) < -15 || auditFlags.length >= 2)
  ) {
    verdict = 'Value Trap Risk';
  } else if (
    marginOfSafetyPct !== null &&
    marginOfSafetyPct >= 15 &&
    (qualityPillar.score ?? 0) >= 14 &&
    (safetyPillar.score ?? 0) >= 13
  ) {
    verdict = 'Deep Value';
  } else if (
    (growthPillar.score ?? 0) >= 16 &&
    (qualityPillar.score ?? 0) >= 16 &&
    (valPillar.score ?? 0) >= 14
  ) {
    verdict = 'GARP';
  } else if (
    (qualityPillar.score ?? 0) >= 17 &&
    ((patCagr.cagrPct ?? patGrowthYoyPct ?? 0) >= 8) &&
    profitableYears === patReportedYears &&
    patReportedYears >= 2
  ) {
    verdict = 'Quality Compounder';
  } else if (dividendYieldPct !== null && dividendYieldPct >= 3.5 && divYears >= 2) {
    verdict = 'Dividend Value';
  } else if (isTurnaround && !hasQualifiedOpinion) {
    verdict = 'Turnaround';
  }

  // Concise explainable highlights
  const highlights: string[] = [];
  if (marginOfSafetyPct !== null && marginOfSafetyPct >= 15) {
    highlights.push(`Trades ${marginOfSafetyPct.toFixed(1)}% below intrinsic value`);
  }
  if (patCagr.cagrPct !== null && patCagr.spanYears >= 2 && patCagr.cagrPct >= 12) {
    highlights.push(`${patCagr.spanYears}Y profit CAGR ${patCagr.cagrPct.toFixed(1)}%`);
  }
  if (avgRoePct !== null && avgRoePct >= 14) {
    highlights.push(`Avg ROE ${avgRoePct.toFixed(1)}% across ${history.length} FY${history.length > 1 ? 's' : ''}`);
  }
  if (ocfToPat !== null && ocfToPat >= 0.9) {
    highlights.push(`Strong cash-backed earnings (OCF/PAT ${ocfToPat.toFixed(2)}x)`);
  }
  if (dividendYieldPct !== null && dividendYieldPct >= 3) {
    highlights.push(`Cash dividend yield ${dividendYieldPct.toFixed(2)}%`);
  }
  if (peRatio !== null && peRatio <= 18) {
    highlights.push(`Reasonable P/E ${peRatio.toFixed(1)}x`);
  }
  if (pbVsJustifiedRatio !== null && pbVsJustifiedRatio <= 1.0) {
    highlights.push(`P/B below ROE-justified fair multiple`);
  }
  if (highlights.length === 0 && latestPt.profitAfterTax && latestPt.profitAfterTax > 0) {
    highlights.push(`Profitable in ${latestPt.fiscalYear} (PAT ${(latestPt.profitAfterTax / 1e7).toFixed(2)} Cr)`);
  }

  // Preset matching tags
  const matchedPresets: AnnualScreenerPresetId[] = ['all'];
  if (
    !hasExtractionIssue &&
    ((marginOfSafetyPct !== null && marginOfSafetyPct >= 15) ||
      (peRatio !== null && peRatio <= 18) ||
      (pbVsJustifiedRatio !== null && pbVsJustifiedRatio <= 0.95))
  ) {
    matchedPresets.push('undervalued');
  }
  if (
    (patCagr.cagrPct !== null && patCagr.cagrPct >= 12) ||
    (revCagr.cagrPct !== null && revCagr.cagrPct >= 12) ||
    (patGrowthYoyPct !== null && patGrowthYoyPct >= 15)
  ) {
    matchedPresets.push('growth');
  }
  if (
    (avgRoePct !== null && avgRoePct >= 12) &&
    profitableYears >= Math.max(1, patReportedYears) &&
    (ocfToPat === null || ocfToPat >= 0.8) &&
    (history.length >= 2 || !hasExtractionIssue)
  ) {
    matchedPresets.push('compounders');
  }
  if (
    ((patCagr.cagrPct ?? patGrowthYoyPct ?? 0) >= 10) &&
    ((peRatio !== null && peRatio <= 25) || (marginOfSafetyPct !== null && marginOfSafetyPct >= 5))
  ) {
    matchedPresets.push('garp');
  }
  if (
    (dividendYieldPct !== null && dividendYieldPct >= 2.5) ||
    (divYears >= 2 && (latestTotalDiv ?? 0) >= 10)
  ) {
    matchedPresets.push('dividend');
  }
  if (isTurnaround && !hasQualifiedOpinion) {
    matchedPresets.push('turnaround');
  }
  if (
    !hasQualifiedOpinion &&
    !hasGoingConcern &&
    (isBfi
      ? (latestNote?.nplPct ?? 99) <= 3.5 && (latestNote?.carPct ?? 0) >= 11
      : isIns
        ? (latestNote?.solvencyRatio ?? 0) >= 1.5
        : (latestPt.debtToEquity === null || latestPt.debtToEquity <= 1.2) &&
          (latestPt.currentRatio === null || latestPt.currentRatio >= 1.1))
  ) {
    matchedPresets.push('safe_bs');
  }

  return {
    symbol: bundle.symbol,
    companyName: bundle.companyName,
    sector: bundle.sector,
    sectorGroup: bundle.sectorGroup,
    latestFiscalYear: latestPt.fiscalYear,
    yearsAvailable: history.length,
    fiscalYears: fies,
    marketPrice: price,
    marketPriceDate: bundle.marketPriceDate,
    eps,
    bvps,
    peRatio,
    pbRatio,
    justifiedPb,
    pbVsJustifiedRatio,
    evToEbitda,
    dividendYieldPct,
    latestTotalDividendPct: latestTotalDiv,
    dividendYearsCount: divYears,
    intrinsicValue,
    dcfValue,
    ddmValue,
    residualIncomeValue,
    marginOfSafetyPct,
    buyZoneLow,
    buyZoneHigh,
    inBuyZone,
    revenueLatest: latestPt.revenue,
    patLatest: latestPt.profitAfterTax,
    ocfLatest: latestPt.operatingCashFlow,
    roePct: latestPt.roePct,
    avgRoePct,
    roaPct: latestPt.roaPct,
    roicPct,
    netMarginPct: latestPt.netMarginPct,
    operatingMarginPct: latestPt.operatingMarginPct,
    ocfToPat,
    debtToEquity: latestPt.debtToEquity,
    currentRatio: latestPt.currentRatio,
    interestCoverage,
    nplPct: latestNote?.nplPct ?? null,
    carPct: latestNote?.carPct ?? null,
    revGrowthYoyPct,
    patGrowthYoyPct,
    epsGrowthYoyPct,
    revCagrPct: revCagr.cagrPct,
    revCagrYears: revCagr.spanYears,
    patCagrPct: patCagr.cagrPct,
    patCagrYears: patCagr.spanYears,
    patCagr3yPct: patCagr3y,
    patCagr5yPct: patCagr5y,
    epsCagrPct: epsCagr.cagrPct,
    bvpsCagrPct: bvpsCagr.cagrPct,
    profitableYears,
    patReportedYears,
    fScore,
    fScoreMax,
    checks,
    totalScore,
    pillars,
    dataConfidencePct,
    verdict,
    highlights,
    auditOpinion: latestNote?.auditOpinion ?? null,
    auditFlags,
    dataQualityFlags,
    matchedPresets,
    latestDocumentId: latestDoc?.id ?? null,
    history,
  };
}

export function filterAndSortScreenerRows(
  allRows: AnnualScreenerRow[],
  query: AnnualScreenerQuery
): AnnualScreenerResponse {
  const preset: AnnualScreenerPresetId = query.preset || 'all';
  const search = (query.search || '').trim().toUpperCase();
  const sector = (query.sector || 'ALL').trim();

  const summary: AnnualScreenerSummary = {
    totalCompaniesScreened: allRows.length,
    multiYearCompanies: allRows.filter((r) => r.yearsAvailable >= 2).length,
    undervaluedCount: allRows.filter((r) => r.matchedPresets.includes('undervalued')).length,
    growthCount: allRows.filter((r) => r.matchedPresets.includes('growth')).length,
    compounderCount: allRows.filter((r) => r.matchedPresets.includes('compounders')).length,
    garpCount: allRows.filter((r) => r.matchedPresets.includes('garp')).length,
    dividendCount: allRows.filter((r) => r.matchedPresets.includes('dividend')).length,
    turnaroundCount: allRows.filter((r) => r.matchedPresets.includes('turnaround')).length,
    safeBsCount: allRows.filter((r) => r.matchedPresets.includes('safe_bs')).length,
    inBuyZoneCount: allRows.filter((r) => r.inBuyZone).length,
    dataReviewCount: allRows.filter((r) => r.verdict === 'Data Review').length,
  };

  let filtered = allRows.filter((row) => {
    if (preset !== 'all' && !row.matchedPresets.includes(preset)) return false;
    if (sector !== 'ALL' && row.sector !== sector) return false;
    if (search && !row.symbol.includes(search) && !row.companyName.toUpperCase().includes(search)) return false;
    if (query.minYears !== undefined && row.yearsAvailable < query.minYears) return false;
    if (query.minScore !== undefined && (row.totalScore === null || row.totalScore < query.minScore)) return false;
    if (query.maxPe !== undefined && (row.peRatio === null || row.peRatio > query.maxPe)) return false;
    if (query.maxPb !== undefined && (row.pbRatio === null || row.pbRatio > query.maxPb)) return false;
    if (query.minRoe !== undefined && ((row.avgRoePct ?? row.roePct) === null || (row.avgRoePct ?? row.roePct)! < query.minRoe)) return false;
    if (query.minMos !== undefined && (row.marginOfSafetyPct === null || row.marginOfSafetyPct < query.minMos)) return false;
    if (query.minPatCagr !== undefined && ((row.patCagrPct ?? row.patGrowthYoyPct) === null || (row.patCagrPct ?? row.patGrowthYoyPct)! < query.minPatCagr)) return false;
    if (query.minRevCagr !== undefined && ((row.revCagrPct ?? row.revGrowthYoyPct) === null || (row.revCagrPct ?? row.revGrowthYoyPct)! < query.minRevCagr)) return false;
    if (query.maxDebtToEquity !== undefined && row.debtToEquity !== null && row.debtToEquity > query.maxDebtToEquity) return false;
    if (query.minDivYield !== undefined && (row.dividendYieldPct === null || row.dividendYieldPct < query.minDivYield)) return false;
    if (query.minConfidence !== undefined && row.dataConfidencePct < query.minConfidence) return false;
    if (query.hideDataReview && row.verdict === 'Data Review') return false;
    return true;
  });

  const sortBy = query.sortBy || 'totalScore';
  const dir = query.sortDir === 'asc' ? 1 : -1;

  const getSortVal = (r: AnnualScreenerRow): number | string | null => {
    switch (sortBy) {
      case 'symbol':
        return r.symbol;
      case 'yearsAvailable':
        return r.yearsAvailable;
      case 'marketPrice':
        return r.marketPrice;
      case 'marginOfSafetyPct':
        return r.marginOfSafetyPct;
      case 'peRatio':
        return r.peRatio;
      case 'pbRatio':
        return r.pbRatio;
      case 'roePct':
        return r.avgRoePct ?? r.roePct;
      case 'patCagrPct':
        return r.patCagrPct ?? r.patGrowthYoyPct;
      case 'revCagrPct':
        return r.revCagrPct ?? r.revGrowthYoyPct;
      case 'dividendYieldPct':
        return r.dividendYieldPct;
      case 'fScore':
        return r.fScoreMax > 0 ? r.fScore / r.fScoreMax : null;
      case 'dataConfidencePct':
        return r.dataConfidencePct;
      case 'totalScore':
      default:
        return r.totalScore;
    }
  };

  filtered = [...filtered].sort((a, b) => {
    const va = getSortVal(a);
    const vb = getSortVal(b);
    if (va === null && vb === null) return a.symbol.localeCompare(b.symbol);
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
    return ((va as number) - (vb as number)) * dir || a.symbol.localeCompare(b.symbol);
  });

  const sectors = [...new Set(allRows.map((r) => r.sector))].sort();
  return {
    rows: filtered,
    summary,
    sectors,
    generatedAt: new Date().toISOString(),
  };
}
