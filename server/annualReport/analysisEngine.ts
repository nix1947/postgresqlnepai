import { extractStartBsYear } from '../fundamental/nepalCalendar.ts';
import { getSectorThresholds } from '../fundamental/sectorMethodology.ts';
import type {
  AnnualBalanceSheetRecord,
  AnnualCashFlowRecord,
  AnnualCompanyValuationRecord,
  AnnualFinancialRatiosRecord,
  AnnualIncomeStatementRecord,
  AnnualValuationAssumptions,
} from '../../src/types/annualReportSuite.ts';

function safeDiv(num: number | null | undefined, den: number | null | undefined): number | null {
  if (num == null || den == null || !Number.isFinite(num) || !Number.isFinite(den) || Math.abs(den) < 1e-9) {
    return null;
  }
  return num / den;
}

function round2(n: number | null): number | null {
  return n !== null && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function computeCagrPct(
  startVal: number | null | undefined,
  endVal: number | null | undefined,
  years: number
): number | null {
  if (startVal == null || endVal == null || years <= 0 || startVal <= 0 || endVal <= 0) return null;
  const cagr = (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
  return Number.isFinite(cagr) ? round2(cagr) : null;
}

export function resolveSectorMethodLabel(sectorGroup: string): string {
  switch (sectorGroup) {
    case 'Banking':
      return 'BFI Framework (NPL, CAR, CoF, NIM, ROE, Justified P/B)';
    case 'Microfinance':
      return 'Microfinance Framework (NPL, CAR, ROE, CoF, P/B)';
    case 'Insurance':
      return 'Insurance Framework (Premium Growth, Claims Ratio, Solvency, Investment Income, P/B)';
    case 'Hydropower':
      return 'Hydropower Framework (MW Capacity, Debt Service, EBITDA, P/E, DCF)';
    case 'Investment':
      return 'Investment Framework (NAV, Portfolio Composition, Investment Income, NAV Discount/Premium)';
    default:
      return 'Industrial / Trading Framework (Gross Margin, Inventory Turnover, OCF, EV/EBITDA, DCF)';
  }
}

export interface AnnualAnalysisSeriesInput {
  symbol: string;
  sectorGroup: string;
  fiscalYear: string;
  bs: Partial<AnnualBalanceSheetRecord> | null;
  is: Partial<AnnualIncomeStatementRecord> | null;
  cf: Partial<AnnualCashFlowRecord> | null;
  dividendTotalPct?: number | null;
  cashDividendPct?: number | null;
  outstandingShares?: number | null;
  marketPrice?: number | null;
  marketPriceDate?: string | null;
}

/**
 * Computes annual ratios for all FYs of a company, respecting sector-specific N/A metrics.
 */
export function computeAnnualRatiosSeries(
  inputs: AnnualAnalysisSeriesInput[]
): AnnualFinancialRatiosRecord[] {
  const sorted = [...inputs].sort(
    (a, b) => (extractStartBsYear(a.fiscalYear) ?? 0) - (extractStartBsYear(b.fiscalYear) ?? 0)
  );

  return sorted.map((cur, idx) => {
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const isBfi = cur.sectorGroup === 'Banking' || cur.sectorGroup === 'Microfinance';
    const isIns = cur.sectorGroup === 'Insurance';
    const notApplicableFields: string[] = [];

    if (isBfi || isIns) {
      notApplicableFields.push('debtToEquity', 'currentRatio', 'quickRatio', 'inventoryTurnover');
    }

    const th = getSectorThresholds(
      (cur.sectorGroup as Parameters<typeof getSectorThresholds>[0]) || 'Others'
    );
    void th;

    const rev = cur.is?.revenue ?? cur.is?.operatingRevenue ?? cur.is?.interestIncome ?? cur.is?.premiumIncome ?? null;
    const prevRev = prev
      ? (prev.is?.revenue ?? prev.is?.operatingRevenue ?? prev.is?.interestIncome ?? prev.is?.premiumIncome ?? null)
      : null;
    const pat = cur.is?.profitAfterTax ?? null;
    const prevPat = prev?.is?.profitAfterTax ?? null;
    const eq = cur.bs?.totalEquity ?? null;
    const prevEq = prev?.bs?.totalEquity ?? null;
    const assets = cur.bs?.totalAssets ?? null;
    const ocf = cur.cf?.operatingCashFlow ?? null;
    const prevOcf = prev?.cf?.operatingCashFlow ?? null;

    const avgEq = eq != null && prevEq != null ? (eq + prevEq) / 2 : eq;
    const avgAssets = assets != null && prev?.bs?.totalAssets != null ? (assets + prev.bs.totalAssets) / 2 : assets;

    const investedCapital =
      cur.bs?.totalEquity != null && cur.bs?.borrowings != null && !isBfi && !isIns
        ? cur.bs.totalEquity + cur.bs.borrowings - (cur.bs.cashAndEquivalents ?? 0)
        : null;
    const nopat =
      cur.is?.profitBeforeTax != null && cur.is?.financeCosts != null
        ? (cur.is.profitBeforeTax + cur.is.financeCosts) * 0.75
        : null;

    const growth = (now: number | null | undefined, before: number | null | undefined): number | null => {
      if (now == null || before == null || Math.abs(before) < 1e-6) return null;
      return round2(((now - before) / Math.abs(before)) * 100);
    };

    const pickByGap = (years: number): number | null => {
      const targetStart = (extractStartBsYear(cur.fiscalYear) ?? 0) - years;
      const base = sorted.find((r) => (extractStartBsYear(r.fiscalYear) ?? -999) === targetStart);
      if (!base) return null;
      return computeCagrPct(base.is?.profitAfterTax ?? null, pat, years);
    };

    const bvpsNow = safeDiv(eq, cur.outstandingShares);
    const bvpsPrev = prev ? safeDiv(prevEq, prev.outstandingShares ?? cur.outstandingShares) : null;

    return {
      symbol: cur.symbol,
      fiscalYear: cur.fiscalYear,
      sectorGroup: cur.sectorGroup,
      roePct: round2(safeDiv(pat, avgEq) !== null ? safeDiv(pat, avgEq)! * 100 : null),
      roaPct: round2(safeDiv(pat, avgAssets) !== null ? safeDiv(pat, avgAssets)! * 100 : null),
      roicPct: !isBfi && !isIns && investedCapital && investedCapital > 0
        ? round2(safeDiv(nopat, investedCapital) !== null ? safeDiv(nopat, investedCapital)! * 100 : null)
        : null,
      grossMarginPct: !isBfi && cur.is?.revenue != null && cur.is?.operatingExpenses != null
        ? round2(((cur.is.revenue - cur.is.operatingExpenses) / Math.max(1, cur.is.revenue)) * 100)
        : null,
      operatingMarginPct: cur.is?.profitBeforeTax != null && rev != null && rev > 0
        ? round2((cur.is.profitBeforeTax / rev) * 100)
        : null,
      netMarginPct: pat != null && rev != null && rev > 0 ? round2((pat / rev) * 100) : null,
      roiPct: cur.is?.investmentIncome != null && cur.bs?.investments != null && cur.bs.investments > 0
        ? round2((cur.is.investmentIncome / cur.bs.investments) * 100)
        : null,
      revenueGrowthPct: growth(rev, prevRev),
      epsGrowthPct: growth(cur.is?.eps ?? null, prev?.is?.eps ?? null),
      netProfitGrowthPct: growth(pat, prevPat),
      bookValueGrowthPct: growth(bvpsNow ?? eq, bvpsPrev ?? prevEq),
      dividendGrowthPct: growth(cur.dividendTotalPct ?? null, prev?.dividendTotalPct ?? null),
      cagr3yProfitPct: pickByGap(3),
      cagr5yProfitPct: pickByGap(5),
      cagr10yProfitPct: pickByGap(10),
      debtToEquity: isBfi || isIns ? null : round2(safeDiv(cur.bs?.borrowings ?? cur.bs?.totalLiabilities, eq)),
      currentRatio: isBfi || isIns ? null : round2(safeDiv(cur.bs?.currentAssets, cur.bs?.currentLiabilities)),
      quickRatio: isBfi || isIns
        ? null
        : round2(safeDiv((cur.bs?.cashAndEquivalents ?? 0) + (cur.bs?.loansAndReceivables ?? 0), cur.bs?.currentLiabilities)),
      interestCoverage: cur.is?.profitBeforeTax != null && cur.is?.financeCosts != null && cur.is.financeCosts > 0
        ? round2((cur.is.profitBeforeTax + cur.is.financeCosts) / cur.is.financeCosts)
        : null,
      ocfToNetProfit: ocf != null && pat != null && pat !== 0 ? round2(ocf / pat) : null,
      cashFlowGrowthPct: growth(ocf, prevOcf),
      assetTurnover: round2(safeDiv(rev, avgAssets)),
      inventoryTurnover: isBfi || isIns ? null : null,
      receivablesTurnover: round2(safeDiv(rev, cur.bs?.loansAndReceivables)),
      workingCapitalEfficiency: !isBfi && !isIns && cur.bs?.currentAssets != null && cur.bs?.currentLiabilities != null
        ? round2(safeDiv(rev, cur.bs.currentAssets - cur.bs.currentLiabilities))
        : null,
      notApplicableFields,
    };
  });
}

/**
 * Dedicated Annual Company Valuation Engine (P/E, P/B, EV/EBITDA, Div Yield, DCF, DDM, Residual Income).
 * Always tags marketPriceDate explicitly so historical valuations are never confused with current prices.
 */
export function computeAnnualValuation(
  input: AnnualAnalysisSeriesInput,
  overrides: Partial<AnnualValuationAssumptions> = {}
): AnnualCompanyValuationRecord {
  const th = getSectorThresholds(
    (input.sectorGroup as Parameters<typeof getSectorThresholds>[0]) || 'Others'
  );
  const assumptions: AnnualValuationAssumptions = {
    discountRatePct: overrides.discountRatePct ?? th.defaultCostOfEquityPct,
    terminalGrowthPct: overrides.terminalGrowthPct ?? Math.min(6, th.sustainableGrowthCapPct * 0.65),
    projectionYears: overrides.projectionYears ?? 5,
    costOfEquityPct: overrides.costOfEquityPct ?? th.defaultCostOfEquityPct,
    payoutRatioPct: overrides.payoutRatioPct ?? 40,
  };

  const r = Math.max(0.05, assumptions.discountRatePct / 100);
  const ke = Math.max(0.05, assumptions.costOfEquityPct / 100);
  const gTerm = Math.max(0.01, Math.min(r - 0.015, assumptions.terminalGrowthPct / 100));

  const shares =
    input.outstandingShares && input.outstandingShares >= 1000
      ? input.outstandingShares
      : input.bs?.shareCapital && input.bs.shareCapital >= 100_000
        ? input.bs.shareCapital / 100 // standard NEPSE NPR 100 par value fallback
        : null;

  const eps =
    input.is?.eps != null && Math.abs(input.is.eps) < 10_000
      ? input.is.eps
      : shares && input.is?.profitAfterTax != null
        ? input.is.profitAfterTax / shares
        : null;

  const rawBvps = shares && input.bs?.totalEquity != null ? input.bs.totalEquity / shares : null;
  const bvps = rawBvps !== null && Number.isFinite(rawBvps) && Math.abs(rawBvps) < 100_000 ? rawBvps : null;
  const price = input.marketPrice && input.marketPrice > 0 ? input.marketPrice : null;
  const marketCap = price && shares ? price * shares : null;
  const ev =
    marketCap != null
      ? marketCap + (input.bs?.borrowings ?? 0) - (input.bs?.cashAndEquivalents ?? 0)
      : null;

  const pe = price && eps && eps > 0 ? round2(price / eps) : null;
  const pb = price && bvps && bvps > 0 ? round2(price / bvps) : null;
  const isBfiOrIns =
    input.sectorGroup === 'Banking' ||
    input.sectorGroup === 'Microfinance' ||
    input.sectorGroup === 'Insurance';
  const evToEbitda =
    !isBfiOrIns && ev && input.is?.ebitda && input.is.ebitda > 0 ? round2(ev / input.is.ebitda) : null;

  // Cash dividend per share (NPR 100 par)
  const dps =
    input.cashDividendPct != null && input.cashDividendPct > 0
      ? input.cashDividendPct // % of Rs 100 par = Rs per share
      : eps && eps > 0
        ? eps * (assumptions.payoutRatioPct / 100)
        : null;

  const divYieldPct = price && dps ? round2((dps / price) * 100) : null;

  // DCF (per share from OCF proxy if positive and non-BFI)
  let dcfValue: number | null = null;
  if (!isBfiOrIns && shares && input.cf?.operatingCashFlow && input.cf.operatingCashFlow > 1000) {
    const fcfPerShare = (input.cf.operatingCashFlow * 0.75) / shares;
    const gHigh = Math.min(0.12, gTerm + 0.04);
    let pv = 0;
    let cf = fcfPerShare;
    for (let yr = 1; yr <= assumptions.projectionYears; yr++) {
      cf *= 1 + gHigh;
      pv += cf / Math.pow(1 + r, yr);
    }
    const tv = (cf * (1 + gTerm)) / (r - gTerm);
    const pvTv = tv / Math.pow(1 + r, assumptions.projectionYears);
    const netDebtPerShare = ((input.bs?.borrowings ?? 0) - (input.bs?.cashAndEquivalents ?? 0)) / shares;
    const rawDcf = pv + pvTv - netDebtPerShare;
    dcfValue = Number.isFinite(rawDcf) && rawDcf < 100_000 ? round2(Math.max(0, rawDcf)) : null;
  }

  // Gordon Growth DDM
  let ddmValue: number | null = null;
  if (dps && dps > 0 && ke > gTerm) {
    const rawDdm = (dps * (1 + gTerm)) / (ke - gTerm);
    ddmValue = Number.isFinite(rawDdm) && rawDdm < 100_000 ? round2(rawDdm) : null;
  }

  // Residual Income Model (ideal for BFIs & Insurance)
  let residualIncomeValue: number | null = null;
  if (bvps && bvps > 0 && eps != null) {
    const roe = eps / bvps;
    const ri1 = bvps * (roe - ke);
    let riPv = 0;
    for (let yr = 1; yr <= assumptions.projectionYears; yr++) {
      // Fade excess ROE smoothly over projection horizon
      const fade = 1 - (yr - 1) / (assumptions.projectionYears + 2);
      riPv += (ri1 * fade) / Math.pow(1 + ke, yr);
    }
    const rawRi = bvps + riPv;
    residualIncomeValue = Number.isFinite(rawRi) && rawRi < 100_000 ? round2(Math.max(0, rawRi)) : null;
  }

  const models = isBfiOrIns
    ? [residualIncomeValue, ddmValue].filter((v): v is number => v != null && v > 0)
    : [dcfValue, residualIncomeValue, ddmValue].filter((v): v is number => v != null && v > 0);
  const intrinsicValue = models.length > 0 ? round2(models.reduce((a, b) => a + b, 0) / models.length) : null;
  const marginOfSafetyPct =
    intrinsicValue && price && intrinsicValue > 0
      ? round2(((intrinsicValue - price) / intrinsicValue) * 100)
      : null;

  return {
    symbol: input.symbol,
    fiscalYear: input.fiscalYear,
    sectorGroup: input.sectorGroup,
    sectorMethod: resolveSectorMethodLabel(input.sectorGroup),
    marketPrice: price,
    marketPriceDate: input.marketPriceDate ?? null,
    outstandingShares: shares ? Math.round(shares) : null,
    eps: round2(eps),
    bvps: round2(bvps),
    peRatio: pe,
    pbRatio: pb,
    evToEbitda,
    dividendYieldPct: divYieldPct,
    marketCapNpr: marketCap ? Math.round(marketCap) : null,
    enterpriseValueNpr: ev ? Math.round(ev) : null,
    dcfValue,
    ddmValue,
    residualIncomeValue,
    intrinsicValue,
    marginOfSafetyPct,
    assumptions,
  };
}
