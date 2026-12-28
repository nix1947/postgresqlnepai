import type { QuarterlyStatementRecord } from '../../src/types/fundamental.ts';

export interface NormalizedStatementCols {
  shareCapital: number | null;
  reserves: number | null;
  retainedEarnings: number | null;
  outstandingShares: number | null;
  totalLiabilities: number | null;
  totalDebt: number | null;
  cashAndEquivalents: number | null;
  operatingCashFlow: number | null;
  freeCashFlow: number | null;
  deposits: number | null;
  loans: number | null;
  cdRatioPct: number | null;
  epsRawQuarter: number | null;
  epsTtm: number | null;
  reToPaidUpPct: number | null;
  updatedAt: string;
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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function finiteVal(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function metricNum(rec: QuarterlyStatementRecord | undefined, key: keyof QuarterlyStatementRecord['metrics']): number | null {
  return finiteVal(rec?.metrics?.[key]?.value);
}

function parseBsStartYear(fy: string | null | undefined): number | null {
  if (!fy) return null;
  const m = String(fy).match(/(\d{2,4})/);
  if (!m) return null;
  const y = Number(m[1]);
  if (!Number.isFinite(y)) return null;
  return y < 100 ? 2000 + y : y;
}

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
 * Computes normalized, SQL-queryable quarterly metrics for a statement record.
 * Never fabricates missing values; uses exact 4Q rolling TTM only when prev FY Q4/Annual
 * and prev FY same-quarter records exist. `reToPaidUpPct` is strictly RE / Paid-Up * 100
 * (no double-counting of YTD Net Profit on NFRS balance sheets).
 */
export function computeNormalizedStatementCols(
  rec: QuarterlyStatementRecord,
  allSymbolRecords: QuarterlyStatementRecord[],
  nowIso = new Date().toISOString()
): NormalizedStatementCols {
  const shareCapital = metricNum(rec, 'shareCapital');
  const reserves = metricNum(rec, 'reserves');
  const retainedEarnings = metricNum(rec, 'retainedEarnings');
  const outstandingShares = metricNum(rec, 'outstandingShares');
  const totalLiabilities = metricNum(rec, 'totalLiabilities');
  const totalDebt = metricNum(rec, 'totalDebt');
  const cashAndEquivalents = metricNum(rec, 'cashAndEquivalents');
  const operatingCashFlow = metricNum(rec, 'operatingCashFlow');
  const freeCashFlow = metricNum(rec, 'freeCashFlow');
  const deposits = metricNum(rec, 'deposits');
  const loans = metricNum(rec, 'loans');
  const cdRatioPct = metricNum(rec, 'cdRatioPct');

  const effCap =
    shareCapital !== null && shareCapital > 0
      ? shareCapital
      : outstandingShares !== null && outstandingShares > 0
        ? outstandingShares * 100
        : null;

  const reToPaidUpPct =
    retainedEarnings !== null && effCap !== null && effCap > 0
      ? round1((retainedEarnings / effCap) * 100)
      : null;

  const q = rec.quarter;
  const reportedEps = metricNum(rec, 'eps');
  const np = metricNum(rec, 'netProfit');

  // Non-annualized Q1/Q2/Q3 raw EPS (avoids double-dividing already-raw filings)
  let epsRawQuarter: number | null = null;
  if (q === 'Q1' || q === 'Q2' || q === 'Q3') {
    const mult = QUARTER_ANNUALIZE_MULT[q] ?? 1;
    const rawFromPl =
      np !== null && outstandingShares !== null && outstandingShares > 0
        ? np / outstandingShares
        : np !== null && shareCapital !== null && shareCapital > 0
          ? np / (shareCapital / 100)
          : null;

    if (reportedEps !== null) {
      const labeledAnn = hasAnnualizedEpsLabel(rec);
      if (rawFromPl !== null && Number.isFinite(rawFromPl) && Math.abs(rawFromPl) >= 0.05) {
        const ratio = reportedEps / rawFromPl;
        const looksAnnualized = ratio > 0 && Math.abs(ratio - mult) < Math.abs(ratio - 1);
        const looksAlreadyRaw = ratio > 0 && Math.abs(ratio - 1) <= Math.abs(ratio - mult);
        if (looksAnnualized) {
          epsRawQuarter = round2(reportedEps / mult);
        } else if (looksAlreadyRaw) {
          epsRawQuarter = round2(reportedEps);
        } else if (labeledAnn) {
          epsRawQuarter = round2(reportedEps / mult);
        } else {
          epsRawQuarter = round2(reportedEps);
        }
      } else if (labeledAnn) {
        epsRawQuarter = round2(reportedEps / mult);
      } else {
        epsRawQuarter = round2(reportedEps);
      }
    } else if (rawFromPl !== null && Number.isFinite(rawFromPl)) {
      epsRawQuarter = round2(rawFromPl);
    }
  }

  // True 12M / 4Q rolling TTM EPS (only when backed by Q4/Annual or full 4Q history)
  let epsTtm: number | null = null;
  if ((q === 'Q4' || q === 'Annual') && reportedEps !== null) {
    epsTtm = round2(reportedEps);
  } else if (allSymbolRecords.length >= 3 && (q === 'Q1' || q === 'Q2' || q === 'Q3')) {
    const curStartYear = parseBsStartYear(rec.fiscalYear);
    const curFrac = QUARTER_YTD_FRACTION[q] ?? null;
    if (curStartYear !== null && curFrac !== null && curFrac < 1) {
      const prevYear = curStartYear - 1;
      const prevAnnual = allSymbolRecords.find(
        (r) =>
          parseBsStartYear(r.fiscalYear) === prevYear &&
          (r.quarter === 'Q4' || r.quarter === 'Annual')
      );
      const prevSameQ = allSymbolRecords.find(
        (r) => parseBsStartYear(r.fiscalYear) === prevYear && r.quarter === q
      );
      if (prevAnnual && prevSameQ) {
        const prevAnnNp = metricNum(prevAnnual, 'netProfit');
        const prevSameNp = metricNum(prevSameQ, 'netProfit');
        if (
          np !== null &&
          prevAnnNp !== null &&
          prevSameNp !== null &&
          outstandingShares !== null &&
          outstandingShares > 0
        ) {
          const val = round2((np + prevAnnNp - prevSameNp) / outstandingShares);
          if (Number.isFinite(val)) epsTtm = val;
        }
        if (epsTtm === null) {
          const prevAnnEps = metricNum(prevAnnual, 'eps');
          const prevSameEps = metricNum(prevSameQ, 'eps');
          if (reportedEps !== null && prevAnnEps !== null && prevSameEps !== null) {
            const val = round2(reportedEps * curFrac + prevAnnEps - prevSameEps * curFrac);
            if (Number.isFinite(val)) epsTtm = val;
          }
        }
      }
    }
  }

  return {
    shareCapital,
    reserves,
    retainedEarnings,
    outstandingShares,
    totalLiabilities,
    totalDebt,
    cashAndEquivalents,
    operatingCashFlow,
    freeCashFlow,
    deposits,
    loans,
    cdRatioPct,
    epsRawQuarter,
    epsTtm,
    reToPaidUpPct,
    updatedAt: nowIso,
  };
}
