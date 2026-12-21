import type { MasterScreenerRow } from '../types/fundamental';

export type InstitutionalFundamentalLens =
  | 'magic_formula'
  | 'justified_book'
  | 'fd_spread_quality'
  | 'fortress_balance'
  | 'garp_inflection'
  | 'fundamental_traps';

export interface InstitutionalLensDefinition {
  id: InstitutionalFundamentalLens;
  label: string;
  shortLabel: string;
  authorTag: string;
  formulaSummary: string;
  subtitle: string;
  inverseWarning?: boolean;
}

export const INSTITUTIONAL_FUNDAMENTAL_LENSES: InstitutionalLensDefinition[] = [
  {
    id: 'magic_formula',
    label: 'Greenblatt Magic Formula',
    shortLabel: 'Magic Formula',
    authorTag: 'EY Rank + ROE Rank',
    formulaSummary: 'Rank(Earnings Yield) + Rank(ROE) · excludes EPS ≤ 0 traps',
    subtitle:
      'Ranks profitable stocks by combined Earnings Yield (1/PE) and Return on Equity, disqualifying P/E=0 loss-makers.',
  },
  {
    id: 'justified_book',
    label: 'Justified P/B Arbitrage',
    shortLabel: 'ROE ÷ P/B Edge',
    authorTag: 'Gordon Book Efficiency',
    formulaSummary: 'ROE ÷ P/B yield on book + Fair P/B (ROE/10%) vs Market P/B',
    subtitle:
      'Separates true capital compounders from cheap-book traps by measuring ROE earned per rupee of P/B multiple paid.',
  },
  {
    id: 'fd_spread_quality',
    label: 'FD Spread × Quality',
    shortLabel: 'FD Spread × Qual',
    authorTag: 'Howard Marks Hurdle',
    formulaSummary: '(Earnings Yield − Nepal FD%) weighted by Quality & NPL cushion',
    subtitle:
      'Prioritizes equities beating risk-free bank FD returns while penalizing elevated NPLs, lock-ins, and fragile margins.',
  },
  {
    id: 'fortress_balance',
    label: 'Balance Sheet Fortress',
    shortLabel: 'Fortress Sheet',
    authorTag: 'Reserve · CAR · Solvency',
    formulaSummary: 'Reserve/Cap + Safety + CAR headroom − Leverage & NPL stress',
    subtitle:
      'Surfaces cash-rich, low-leverage balance sheets built to weather NRB provisioning or seasonal hydrology slowdowns.',
  },
  {
    id: 'garp_inflection',
    label: 'GARP & Qtr Inflection',
    shortLabel: 'GARP Inflection',
    authorTag: 'Lynch Growth @ Price',
    formulaSummary: 'Earnings Momentum + EPS Growth + Next Qtr − Multiple Overpay',
    subtitle:
      'Targets accelerating earnings power without paying 50x+ P/E hype multiples.',
  },
  {
    id: 'fundamental_traps',
    label: 'Trap & Hype Inverse Radar',
    shortLabel: 'Trap Radar',
    authorTag: 'Capital Preservation',
    formulaSummary: 'Flags EPS ≤ 0, P/E > 60x, FD Spread < -3pp, Neg Reserves & High NPL',
    subtitle:
      'Ranks highest fundamental danger first so momentum/low-price lures never get mistaken for fundamental value.',
    inverseWarning: true,
  },
];

export interface FundamentalDiagnosticResult {
  lens: InstitutionalFundamentalLens;
  eligible: boolean;
  rank: number | null;
  lensScore: number;
  earningsYieldPct: number | null;
  fdSpreadPct: number | null;
  roePerPb: number | null;
  justifiedPb: number | null;
  pbDiscountPct: number | null;
  trapSeverity: 'Clean' | 'Caution' | 'Severe Trap';
  trapFlags: string[];
  rationale: string;
  compactMetricLine: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function deriveEarningsYieldPct(row: MasterScreenerRow): number | null {
  if (
    row.valuation.earningsYieldPct !== null &&
    Number.isFinite(row.valuation.earningsYieldPct) &&
    (row.earnings.eps ?? 1) > 0
  ) {
    return row.valuation.earningsYieldPct;
  }
  if (
    row.valuation.pe !== null &&
    Number.isFinite(row.valuation.pe) &&
    row.valuation.pe > 0 &&
    (row.earnings.eps ?? 1) > 0
  ) {
    return round2(100 / row.valuation.pe);
  }
  if (
    row.earnings.eps !== null &&
    row.ltp !== null &&
    row.ltp > 0
  ) {
    return round2((row.earnings.eps / row.ltp) * 100);
  }
  return null;
}

export function evaluateTrapFlags(
  row: MasterScreenerRow,
  fdRatePct: number
): {
  trapFlags: string[];
  trapScore: number;
  trapSeverity: 'Clean' | 'Caution' | 'Severe Trap';
} {
  const flags: string[] = [];
  let score = 0;

  const eps = row.earnings.eps;
  const pe = row.valuation.pe;
  const pb = row.valuation.pb;
  const roe = row.fundamentals.roePct;
  const npl = row.fundamentals.nplPct;
  const resCap = row.fundamentals.reserveToCapitalRatio;
  const mos = row.valuation.marginOfSafetyPct;
  const ey = deriveEarningsYieldPct(row);
  const spread = row.valuation.fdSpreadPct ?? (ey !== null ? ey - fdRatePct : null);

  if (!row.hasFundamentalData) {
    return {
      trapFlags: ['Pending fundamental report sync'],
      trapScore: 0,
      trapSeverity: 'Clean',
    };
  }

  if (eps !== null && eps <= 0) {
    flags.push(`Loss-making EPS (Rs ${eps.toFixed(2)})`);
    score += 42;
  } else if (pe !== null && pe > 100) {
    flags.push(`Extreme P/E (${pe.toFixed(0)}x)`);
    score += 34;
  } else if (pe !== null && pe > 50) {
    flags.push(`Rich P/E (${pe.toFixed(1)}x)`);
    score += 20;
  }

  if (spread !== null && spread <= -4.0) {
    flags.push(`FD Spread ${spread.toFixed(2)}pp`);
    score += 24;
  } else if (spread !== null && spread <= -2.0) {
    flags.push(`Negative FD Spread (${spread.toFixed(2)}pp)`);
    score += 12;
  }

  if (roe !== null && roe <= 3.0) {
    flags.push(`Sub-3% ROE (${roe.toFixed(2)}%)`);
    score += 18;
  } else if (roe !== null && roe < 7.0) {
    flags.push(`Sub-hurdle ROE (${roe.toFixed(2)}%)`);
    score += 10;
  }

  if (npl !== null && npl >= 7.0) {
    flags.push(`Elevated NPL (${npl.toFixed(2)}%)`);
    score += 18;
  } else if (npl !== null && npl >= 5.0) {
    flags.push(`Watch NPL (${npl.toFixed(2)}%)`);
    score += 9;
  }

  if (resCap !== null && resCap < 0) {
    flags.push(`Negative Reserves (${resCap.toFixed(2)}x)`);
    score += 20;
  }

  if (mos !== null && mos < -200) {
    flags.push(`MoS ${mos.toFixed(0)}%`);
    score += 14;
  }

  if (pb !== null && pb > 4.0 && (roe ?? 0) < 10) {
    flags.push(`High P/B ${pb.toFixed(1)}x on low ROE`);
    score += 12;
  }

  if (row.fundamentals.lockInOverhangFlag) {
    flags.push('Lock-in supply overhang');
    score += 10;
  }

  if ((row.regulatoryProfile?.regulatoryFundamentalRiskScore ?? 0) >= 60) {
    flags.push(`Reg Risk ${row.regulatoryProfile?.regulatoryFundamentalRiskScore.toFixed(0)}`);
    score += 12;
  }

  const finalScore = clamp(round1(score), 0, 100);
  const trapSeverity: 'Clean' | 'Caution' | 'Severe Trap' =
    finalScore >= 45 ? 'Severe Trap' : finalScore >= 18 ? 'Caution' : 'Clean';

  return { trapFlags: flags, trapScore: finalScore, trapSeverity };
}

export function rankByInstitutionalLens(
  rows: MasterScreenerRow[],
  lens: InstitutionalFundamentalLens,
  benchmarkFdRatePct = 5.5
): {
  sortedRows: MasterScreenerRow[];
  diagnosticsBySymbol: Record<string, FundamentalDiagnosticResult>;
} {
  const diagnosticsBySymbol: Record<string, FundamentalDiagnosticResult> = {};

  // Pre-compute Magic Formula cross-sectional ordinal ranks across positive-EY, positive-ROE fundamental stocks
  const magicEligible = rows.filter(
    (r) =>
      r.hasFundamentalData &&
      (r.earnings.eps ?? 0) > 0 &&
      (r.valuation.pe ?? 0) > 0 &&
      (r.fundamentals.roePct ?? 0) > 0
  );

  const byEyDesc = [...magicEligible].sort(
    (a, b) => (deriveEarningsYieldPct(b) ?? -999) - (deriveEarningsYieldPct(a) ?? -999)
  );
  const byRoeDesc = [...magicEligible].sort(
    (a, b) => (b.fundamentals.roePct ?? -999) - (a.fundamentals.roePct ?? -999)
  );

  const eyRankMap = new Map<string, number>();
  const roeRankMap = new Map<string, number>();
  byEyDesc.forEach((r, idx) => eyRankMap.set(r.symbol, idx + 1));
  byRoeDesc.forEach((r, idx) => roeRankMap.set(r.symbol, idx + 1));

  for (const row of rows) {
    const ey = deriveEarningsYieldPct(row);
    const fdSpread =
      row.valuation.fdSpreadPct ?? (ey !== null ? round2(ey - benchmarkFdRatePct) : null);
    const pb = row.valuation.pb;
    const roe = row.fundamentals.roePct;
    const roePerPb =
      pb !== null && pb > 0 && roe !== null && Number.isFinite(roe)
        ? round2(roe / pb)
        : null;
    // Assume 10% NEPSE cost of equity benchmark for Justified P/B = ROE / Ke
    const justifiedPb =
      roe !== null && Number.isFinite(roe)
        ? round2(Math.max(0.2, roe / 10))
        : null;
    const pbDiscountPct =
      justifiedPb !== null && pb !== null && pb > 0
        ? round1(((justifiedPb - pb) / pb) * 100)
        : null;

    const { trapFlags, trapScore, trapSeverity } = evaluateTrapFlags(
      row,
      benchmarkFdRatePct
    );

    if (!row.hasFundamentalData) {
      diagnosticsBySymbol[row.symbol] = {
        lens,
        eligible: false,
        rank: null,
        lensScore: -1,
        earningsYieldPct: null,
        fdSpreadPct: null,
        roePerPb: null,
        justifiedPb: null,
        pbDiscountPct: null,
        trapSeverity: 'Clean',
        trapFlags: ['Fundamental report not synced yet'],
        rationale: 'Awaiting fundamental quarterly/annual statement sync.',
        compactMetricLine: 'Sync fundamentals to rank',
      };
      continue;
    }

    let eligible = true;
    let lensScore = 0;
    let rationale = '';
    let compactMetricLine = '';

    if (lens === 'magic_formula') {
      const eyR = eyRankMap.get(row.symbol);
      const roeR = roeRankMap.get(row.symbol);
      if (eyR === undefined || roeR === undefined || (row.earnings.eps ?? 0) <= 0) {
        eligible = false;
        lensScore = 0;
        rationale =
          (row.earnings.eps ?? 0) <= 0
            ? `Disqualified: negative/zero EPS (Rs ${(row.earnings.eps ?? 0).toFixed(2)}) creates fake P/E=0.`
            : 'Insufficient positive ROE/EY data for Magic Formula rank.';
        compactMetricLine = `Disqualified · EPS ${row.earnings.eps?.toFixed(2) ?? '—'}`;
      } else {
        const n = Math.max(1, magicEligible.length);
        const combinedRank = eyR + roeR;
        const maxCombined = 2 * n;
        const baseRankPct =
          n === 1 ? 85 : 91 - ((combinedRank - 2) / Math.max(1, maxCombined - 2)) * 68;
        const nplPenalty =
          row.fundamentals.nplPct !== null && row.fundamentals.nplPct > 6
            ? (row.fundamentals.nplPct - 6) * 2.5
            : 0;
        const qualityAdj = (row.fundamentals.qualityScore - 50) * 0.14;
        lensScore = clamp(round1(baseRankPct + qualityAdj - nplPenalty), 1, 99.9);
        rationale = `Magic Rank EY #${eyR} (${ey?.toFixed(2) ?? '—'}%) + ROE #${roeR} (${roe?.toFixed(2) ?? '—'}%); Quality ${row.fundamentals.qualityScore.toFixed(0)}/100.`;
        compactMetricLine = `EY #${eyR} (${ey?.toFixed(1) ?? '—'}%) · ROE #${roeR} (${roe?.toFixed(1) ?? '—'}%)`;
      }
    } else if (lens === 'justified_book') {
      if (roePerPb === null || pb === null || pb <= 0 || (roe ?? 0) <= 0) {
        eligible = false;
        lensScore = 0;
        rationale = 'Disqualified from book arbitrage: non-positive ROE or missing P/B.';
        compactMetricLine = `P/B ${pb?.toFixed(2) ?? '—'}x · ROE ${roe?.toFixed(1) ?? '—'}%`;
      } else {
        const nplPenalty =
          row.fundamentals.nplPct !== null && row.fundamentals.nplPct > 6
            ? (row.fundamentals.nplPct - 6) * 3.0
            : 0;
        const arbRatio = justifiedPb !== null && pb > 0 ? Math.min(3.5, justifiedPb / pb) : 0;
        // Smooth log-compressed ROE/PB curve + capped valuation arbitrage so high capital efficiency separates cleanly without ceiling ties
        lensScore = clamp(
          round1(18 + Math.log1p(roePerPb) * 11.5 + arbRatio * 8.0 - nplPenalty),
          1,
          99.9
        );
        const gapNote =
          justifiedPb !== null
            ? pb <= justifiedPb
              ? `trades at discount to ${justifiedPb.toFixed(2)}x Justified P/B`
              : `Justified P/B ${justifiedPb.toFixed(2)}x vs Market ${pb.toFixed(2)}x`
            : '';
        rationale = `Earns ${roePerPb.toFixed(2)}% ROE per 1x P/B (${roe?.toFixed(2)}% ROE / ${pb.toFixed(2)}x P/B); ${gapNote}.`;
        compactMetricLine = `ROE/PB ${roePerPb.toFixed(2)}% · Fair P/B ${justifiedPb?.toFixed(2) ?? '—'}x`;
      }
    } else if (lens === 'fd_spread_quality') {
      if (fdSpread === null || (row.earnings.eps ?? 0) <= 0) {
        eligible = false;
        lensScore = 0;
        rationale =
          (row.earnings.eps ?? 0) <= 0
            ? `Fails hurdle: negative EPS (${row.earnings.eps?.toFixed(2) ?? '0'}) cannot beat ${benchmarkFdRatePct}% Nepal FD.`
            : 'Insufficient yield spread data.';
        compactMetricLine = `Spread N/A · EPS ${row.earnings.eps?.toFixed(2) ?? '—'}`;
      } else {
        const qualityMult = clamp(row.fundamentals.qualityScore / 70, 0.5, 1.12);
        const rawSpreadPts = 44 + clamp(fdSpread, -6, 12) * 3.6;
        const mosAdj = clamp((row.valuation.marginOfSafetyPct ?? 0) * 0.03, -12, 10);
        const riskPenalty =
          (row.fundamentals.nplPct !== null && row.fundamentals.nplPct > 6
            ? (row.fundamentals.nplPct - 6) * 2.5
            : 0) + (row.fundamentals.lockInOverhangFlag ? 8 : 0);
        lensScore = clamp(
          round1(rawSpreadPts * qualityMult + mosAdj - riskPenalty),
          1,
          99.9
        );
        rationale =
          fdSpread >= 0
            ? `Beats ${benchmarkFdRatePct.toFixed(1)}% Nepal FD by +${fdSpread.toFixed(2)}pp (EY ${ey?.toFixed(2)}%) with ${row.fundamentals.qualityScore.toFixed(0)}/100 Quality.`
            : `Trails ${benchmarkFdRatePct.toFixed(1)}% Nepal FD by ${fdSpread.toFixed(2)}pp (EY ${ey?.toFixed(2)}%) — paying up for growth/liquidity.`;
        compactMetricLine = `FD ${fdSpread >= 0 ? '+' : ''}${fdSpread.toFixed(2)}pp · Qual ${row.fundamentals.qualityScore.toFixed(0)}`;
      }
    } else if (lens === 'fortress_balance') {
      const resCap = row.fundamentals.reserveToCapitalRatio;
      const safety = row.valuation.safetyScore ?? 45;
      const car = row.fundamentals.carPct;
      const de = row.fundamentals.debtToEquity;
      const npl = row.fundamentals.nplPct;
      const roeVal = row.fundamentals.roePct;

      const resPts =
        resCap !== null ? clamp((resCap + 0.1) * 24, 0, 34) : 5;
      const safetyPts = clamp(safety * 0.42, 0, 38);
      const carPts = car !== null ? clamp((car - 10.5) * 2.0, 0, 11) : 5;
      const deAdj =
        de === null
          ? 4
          : de <= 0.5
            ? 14
            : de <= 1.0
              ? 9
              : de <= 1.5
                ? 4
                : -clamp((de - 1.5) * 7, 0, 18);
      const roeAdj =
        roeVal === null ? 0 : roeVal >= 12 ? 8 : roeVal >= 8 ? 4 : roeVal < 5 ? -7 : 0;
      const nplPenalty = npl !== null && npl > 5 ? clamp((npl - 5) * 2.6, 0, 16) : 0;
      const regPenalty =
        (row.regulatoryProfile?.regulatoryFundamentalRiskScore ?? 0) >= 60 ? 12 : 0;

      lensScore = clamp(
        round1(resPts + safetyPts + carPts + deAdj + roeAdj - nplPenalty - regPenalty),
        1,
        99.9
      );
      const parts = [
        resCap !== null ? `Res/Cap ${resCap.toFixed(2)}x` : null,
        car !== null ? `CAR ${car.toFixed(1)}%` : null,
        npl !== null ? `NPL ${npl.toFixed(2)}%` : null,
        de !== null ? `D/E ${de.toFixed(2)}x` : null,
      ].filter(Boolean);
      rationale = `${parts.join(' · ')} · Safety ${safety.toFixed(0)}/100.`;
      compactMetricLine = `Res ${resCap?.toFixed(2) ?? '—'}x · Safety ${safety.toFixed(0)}`;
    } else if (lens === 'garp_inflection') {
      const eps = row.earnings.eps ?? 0;
      const pe = row.valuation.pe;
      const epsG = row.earnings.epsCagr3yPct ?? row.earnings.epsYoyPct;
      if (eps <= 0) {
        eligible = false;
        lensScore = 0;
        rationale = `Disqualified: EPS Rs ${eps.toFixed(2)} lacks profitable base for GARP.`;
        compactMetricLine = `EPS ${eps.toFixed(2)} (Loss)`;
      } else {
        const mom = row.earnings.earningsMomentumScore;
        const growthSc = row.valuation.growthScore ?? 30;
        const qtrBoost =
          row.comingQuarterOutlook.direction !== 'Insufficient Data'
            ? clamp(row.comingQuarterOutlook.score * 0.25, -12, 15)
            : 0;
        const growthBonus =
          epsG !== null ? clamp(epsG * 0.65, -15, 22) : 0;
        const pePenalty =
          pe !== null && pe > 40 ? clamp((pe - 40) * 0.55, 0, 42) : 0;
        const pegBonus =
          row.valuation.peg !== null && row.valuation.peg > 0 && row.valuation.peg <= 1.2
            ? 12
            : 0;
        lensScore = clamp(
          round1(mom * 0.5 + growthSc * 0.35 + growthBonus + qtrBoost + pegBonus - pePenalty),
          1,
          99.9
        );
        rationale = `EarnMom ${mom.toFixed(0)}/100 · P/E ${pe?.toFixed(1) ?? '—'}x · Next Qtr ${row.comingQuarterOutlook.direction}${pe !== null && pe > 50 ? ' (multiple cap applied)' : ''}.`;
        compactMetricLine = `Earn ${mom.toFixed(0)} · P/E ${pe?.toFixed(1) ?? '—'}x`;
      }
    } else if (lens === 'fundamental_traps') {
      lensScore = trapScore;
      eligible = true;
      rationale =
        trapFlags.length > 0
          ? trapFlags.join(' · ')
          : 'No severe fundamental trap flags detected.';
      compactMetricLine =
        trapFlags.length > 0
          ? `${trapSeverity} · ${trapFlags.slice(0, 2).join(' · ')}`
          : 'Clean Fundamentals';
    }

    diagnosticsBySymbol[row.symbol] = {
      lens,
      eligible,
      rank: null,
      lensScore,
      earningsYieldPct: ey,
      fdSpreadPct: fdSpread,
      roePerPb,
      justifiedPb,
      pbDiscountPct,
      trapSeverity,
      trapFlags,
      rationale,
      compactMetricLine,
    };
  }

  const sortedRows = [...rows].sort((a, b) => {
    const da = diagnosticsBySymbol[a.symbol];
    const db = diagnosticsBySymbol[b.symbol];

    // Rows with fundamentals always come above unsynced rows
    if (a.hasFundamentalData !== b.hasFundamentalData) {
      return a.hasFundamentalData ? -1 : 1;
    }

    // Within fundamental rows, eligible rows come above disqualified rows (except Trap Radar where all fundamental rows sort by trapScore)
    if (lens !== 'fundamental_traps' && da.eligible !== db.eligible) {
      return da.eligible ? -1 : 1;
    }

    if (da.lensScore !== db.lensScore) {
      return db.lensScore - da.lensScore;
    }

    return b.masterScore - a.masterScore;
  });

  let rankCursor = 1;
  for (const row of sortedRows) {
    const d = diagnosticsBySymbol[row.symbol];
    if (row.hasFundamentalData && (lens === 'fundamental_traps' || d.eligible)) {
      d.rank = rankCursor++;
    }
  }

  return { sortedRows, diagnosticsBySymbol };
}
