import { getAppDb } from '../db/bootstrap.ts';
import type { LiveTerminalSnapshot } from '../../src/types/liveMarket.ts';
import type {
  MacroLiquidityRead,
  MarketPulseResponse,
  MarketTrafficLight,
  MarketTurnSignals,
  SectorQuadrant,
  SectorRotationRow,
} from '../../src/types/marketPulse.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function calcEma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

export interface DailyStockRow {
  tradingDate: string;
  symbol: string;
  sector: string;
  close: number;
  prevClose: number;
  changePct: number;
  turnoverRs: number;
}

export interface ComputeMarketPulseInput {
  tradingDate: string | null;
  activeSessionMode: 'LIVE' | 'EOD';
  requestedSessionMode: 'AUTO' | 'LIVE' | 'EOD';
  isMarketOpenNow: boolean;
  sessionElapsedPct: number | null;
  volumeProjectionFactor: number | null;
  nepseIndexValue?: number | null;
  nepseIndexChangePct?: number | null;
  /** Daily rows sorted ascending by tradingDate (latest date last). */
  dailyHistoryByDate: Array<{ date: string; rows: DailyStockRow[] }>;
  macro: MacroLiquidityRead;
}

export function evaluateMacroLiquidity(
  cdRatioPct: number | null,
  interbankRatePct: number | null,
  asOfDate: string | null,
  source: string | null
): MacroLiquidityRead {
  if (cdRatioPct === null && interbankRatePct === null) {
    return {
      status: 'NO_DATA',
      cdRatioPct: null,
      interbankRatePct: null,
      asOfDate: null,
      source: null,
      summary: 'No NRB CD ratio / interbank rate loaded',
    };
  }

  let pts = 0;
  let signals = 0;
  const parts: string[] = [];

  if (cdRatioPct !== null) {
    signals += 1;
    parts.push(`CD ${cdRatioPct.toFixed(1)}%`);
    if (cdRatioPct <= 80) pts += 1;
    else if (cdRatioPct >= 86) pts -= 1;
  }
  if (interbankRatePct !== null) {
    signals += 1;
    parts.push(`Interbank ${interbankRatePct.toFixed(2)}%`);
    if (interbankRatePct <= 4.0) pts += 1;
    else if (interbankRatePct >= 6.5) pts -= 1;
  }

  const status =
    signals > 0 && pts >= 1 ? 'SUPPORTIVE' : pts <= -1 ? 'TIGHT' : 'NEUTRAL';
  const desc =
    status === 'SUPPORTIVE'
      ? 'Flush banking liquidity'
      : status === 'TIGHT'
        ? 'Tight liquidity headwind'
        : 'Balanced liquidity';

  return {
    status,
    cdRatioPct: cdRatioPct !== null ? round2(cdRatioPct) : null,
    interbankRatePct: interbankRatePct !== null ? round2(interbankRatePct) : null,
    asOfDate,
    source,
    summary: `${parts.join(' · ')} (${desc})`,
  };
}

export function computeMarketPulse(input: ComputeMarketPulseInput): MarketPulseResponse {
  const history = input.dailyHistoryByDate.filter((d) => d.rows.length > 0);
  const historySessions = history.length;

  if (historySessions === 0) {
    return {
      generatedAt: new Date().toISOString(),
      tradingDate: input.tradingDate,
      activeSessionMode: input.activeSessionMode,
      requestedSessionMode: input.requestedSessionMode,
      isMarketOpenNow: input.isMarketOpenNow,
      sessionElapsedPct: input.sessionElapsedPct,
      volumeProjectionFactor: input.volumeProjectionFactor,
      historySessions: 0,
      trafficLight: 'CHOP',
      trafficLightLabel: 'NO DATA',
      recommendedDeployPctRange: '0–10%',
      recommendedCashPctRange: '90–100%',
      actionHeadline: 'No price session loaded for the selected mode — sync EOD or switch to Live.',
      score: 50,
      index: {
        value: input.nepseIndexValue ?? null,
        changePct: input.nepseIndexChangePct ?? null,
        marketAvgChangePct: null,
        return5dPct: null,
        return20dPct: null,
        aboveEma20Pct: null,
        aboveEma50Pct: null,
      },
      breadth: {
        totalStocks: 0,
        advancers: 0,
        decliners: 0,
        unchanged: 0,
        breadthPct: 0,
        adRatio: null,
        new20dHighs: null,
        new20dLows: null,
      },
      liquidity: {
        turnoverCr: 0,
        projectedTurnoverCr: 0,
        avg20dTurnoverCr: null,
        turnoverRatioVs20d: null,
        label: 'No Data',
      },
      macro: input.macro,
      turnSignals: {
        distributionDays25d: null,
        distributionAlertLevel: 'NO_DATA',
        ftdDetected: false,
        ftdDate: null,
        ftdNote: null,
        topWarning: null,
      },
      hotSectors: [],
      sectors: [],
      caveat: 'No market session available for the selected date/mode.',
    };
  }

  const latestDay = history[history.length - 1];
  const latestRows = latestDay.rows;
  const effectiveDate = input.tradingDate ?? latestDay.date;
  const projFactor =
    input.activeSessionMode === 'LIVE' &&
    input.isMarketOpenNow &&
    input.volumeProjectionFactor &&
    input.volumeProjectionFactor > 1
      ? input.volumeProjectionFactor
      : 1;

  // 1) Daily equal-weight market curve & turnover series
  const dailyStats = history.map((day) => {
    const turnCr = day.rows.reduce((sum, r) => sum + Math.max(0, r.turnoverRs), 0) / 1e7;
    let adv = 0;
    let dec = 0;
    let chgSum = 0;
    let chgCount = 0;
    for (const r of day.rows) {
      if (r.changePct > 0.01) adv += 1;
      else if (r.changePct < -0.01) dec += 1;
      if (Number.isFinite(r.changePct)) {
        chgSum += r.changePct;
        chgCount += 1;
      }
    }
    const avgChg = chgCount > 0 ? chgSum / chgCount : 0;
    return {
      date: day.date,
      turnoverCr: turnCr,
      adv,
      dec,
      total: day.rows.length,
      avgChg,
      breadthPct: day.rows.length > 0 ? (adv / day.rows.length) * 100 : 0,
    };
  });

  // Synthetic equal-weight cumulative index starting at 1000
  const eqIndex: number[] = [1000];
  for (let i = 1; i < dailyStats.length; i++) {
    eqIndex.push(eqIndex[i - 1] * (1 + dailyStats[i].avgChg / 100));
  }

  const latestStat = dailyStats[dailyStats.length - 1];
  const latestTurnCr = latestStat.turnoverCr;
  const projectedTurnCr = latestTurnCr * projFactor;

  const prior20Turns = dailyStats.slice(Math.max(0, dailyStats.length - 21), dailyStats.length - 1);
  const avg20dTurnoverCr =
    prior20Turns.length >= 3
      ? round2(prior20Turns.reduce((s, d) => s + d.turnoverCr, 0) / prior20Turns.length)
      : null;
  const turnoverRatioVs20d =
    avg20dTurnoverCr && avg20dTurnoverCr > 0
      ? round2(projectedTurnCr / avg20dTurnoverCr)
      : null;

  const return5dPct =
    eqIndex.length >= 6
      ? round2(((eqIndex[eqIndex.length - 1] - eqIndex[eqIndex.length - 6]) / eqIndex[eqIndex.length - 6]) * 100)
      : null;
  const return20dPct =
    eqIndex.length >= 21
      ? round2(((eqIndex[eqIndex.length - 1] - eqIndex[eqIndex.length - 21]) / eqIndex[eqIndex.length - 21]) * 100)
      : null;

  // 2) Latest Breadth + % above EMA20/EMA50 + 20D Highs/Lows
  const advancers = latestStat.adv;
  const decliners = latestStat.dec;
  const unchanged = Math.max(0, latestRows.length - advancers - decliners);
  const breadthPct = round2(latestStat.breadthPct);
  const adRatio = decliners > 0 ? round2(advancers / decliners) : advancers > 0 ? 9.9 : null;

  const closesBySymbol = new Map<string, number[]>();
  for (const day of history) {
    for (const r of day.rows) {
      if (r.close > 0) {
        const arr = closesBySymbol.get(r.symbol) ?? [];
        arr.push(r.close);
        closesBySymbol.set(r.symbol, arr);
      }
    }
  }

  let ema20Eligible = 0;
  let ema20Above = 0;
  let ema50Eligible = 0;
  let ema50Above = 0;
  let hiLoEligible = 0;
  let new20dHighs = 0;
  let new20dLows = 0;

  for (const r of latestRows) {
    const closes = closesBySymbol.get(r.symbol);
    if (!closes || closes.length === 0) continue;
    const latestClose = closes[closes.length - 1];
    if (closes.length >= 20) {
      const e20 = calcEma(closes, 20);
      if (e20 !== null) {
        ema20Eligible += 1;
        if (latestClose >= e20) ema20Above += 1;
      }
      const win = closes.slice(-20);
      const max20 = Math.max(...win);
      const min20 = Math.min(...win);
      hiLoEligible += 1;
      if (latestClose >= max20 * 0.999) new20dHighs += 1;
      if (latestClose <= min20 * 1.001) new20dLows += 1;
    }
    if (closes.length >= 50) {
      const e50 = calcEma(closes, 50);
      if (e50 !== null) {
        ema50Eligible += 1;
        if (latestClose >= e50) ema50Above += 1;
      }
    }
  }

  const aboveEma20Pct = ema20Eligible >= 10 ? round2((ema20Above / ema20Eligible) * 100) : null;
  const aboveEma50Pct = ema50Eligible >= 10 ? round2((ema50Above / ema50Eligible) * 100) : null;

  // 3) Distribution Days (last 25 sessions) & Follow-Through Day (FTD)
  let distributionDays25d: number | null = null;
  let distributionAlertLevel: MarketTurnSignals['distributionAlertLevel'] = 'NO_DATA';
  let ftdDetected = false;
  let ftdDate: string | null = null;
  let ftdNote: string | null = null;
  let topWarning: string | null = null;

  if (dailyStats.length >= 6) {
    const winStart = Math.max(1, dailyStats.length - 25);
    let distCount = 0;
    for (let i = winStart; i < dailyStats.length; i++) {
      const curTurn = i === dailyStats.length - 1 ? projectedTurnCr : dailyStats[i].turnoverCr;
      const prevTurn = dailyStats[i - 1].turnoverCr;
      if (dailyStats[i].avgChg <= -0.4 && curTurn > prevTurn * 1.0) {
        distCount += 1;
      }
    }
    distributionDays25d = distCount;
    distributionAlertLevel = distCount >= 5 ? 'HIGH' : distCount >= 3 ? 'WATCH' : 'NONE';
    if (distCount >= 5) {
      topWarning = `${distCount} distribution days in ${dailyStats.length - winStart} sessions — heavy institutional selling; protect profits.`;
    } else if (distCount >= 4) {
      topWarning = `${distCount} distribution days — rising supply pressure; tighten stops & avoid chasing.`;
    }

    // Check latest 3 sessions for Follow-Through Day (FTD) after pullback
    const checkFrom = Math.max(4, dailyStats.length - 3);
    for (let i = checkFrom; i < dailyStats.length; i++) {
      const d = dailyStats[i];
      const prev = dailyStats[i - 1];
      const curTurn = i === dailyStats.length - 1 ? projectedTurnCr : d.turnoverCr;
      const priorWindow = dailyStats.slice(Math.max(0, i - 10), i);
      const downDaysInPrior = priorWindow.filter((p) => p.avgChg < 0).length;
      const recentPeakIdx = Math.max(0, i - 20);
      const peakVal = Math.max(...eqIndex.slice(recentPeakIdx, i + 1));
      const drawdownPct = peakVal > 0 ? ((eqIndex[i - 1] - peakVal) / peakVal) * 100 : 0;

      if (
        (downDaysInPrior >= 4 || drawdownPct <= -2.5) &&
        d.avgChg >= 1.5 &&
        curTurn > prev.turnoverCr &&
        d.breadthPct >= 65
      ) {
        ftdDetected = true;
        ftdDate = d.date;
        ftdNote = `Follow-Through Day on ${d.date}: +${d.avgChg.toFixed(1)}% avg move, ${d.breadthPct.toFixed(0)}% advancers on rising turnover.`;
      }
    }
  }

  // 4) Sector Rotation Matrix
  const sectorLatest = new Map<string, DailyStockRow[]>();
  for (const r of latestRows) {
    const sec = (r.sector || 'Other').trim();
    if (!sec || sec === 'Other' || sec === 'Mutual Fund' || sec === 'Corporate Debenture' || sec === 'Promoter Share') {
      continue;
    }
    const arr = sectorLatest.get(sec) ?? [];
    arr.push(r);
    sectorLatest.set(sec, arr);
  }

  // Build per-sector daily avg return & turnover share for historical RS & surge
  const secDailyReturns = new Map<string, number[]>();
  const secTurnShares = new Map<string, number[]>();
  for (let i = 0; i < history.length; i++) {
    const dayTotalTurn = Math.max(1, history[i].rows.reduce((s, r) => s + Math.max(0, r.turnoverRs), 0));
    const bySec = new Map<string, { chgSum: number; cnt: number; turn: number }>();
    for (const r of history[i].rows) {
      const sec = (r.sector || 'Other').trim();
      if (!sectorLatest.has(sec)) continue;
      const cur = bySec.get(sec) ?? { chgSum: 0, cnt: 0, turn: 0 };
      if (Number.isFinite(r.changePct)) {
        cur.chgSum += r.changePct;
        cur.cnt += 1;
      }
      cur.turn += Math.max(0, r.turnoverRs);
      bySec.set(sec, cur);
    }
    for (const sec of sectorLatest.keys()) {
      const stat = bySec.get(sec);
      const retArr = secDailyReturns.get(sec) ?? [];
      retArr.push(stat && stat.cnt > 0 ? stat.chgSum / stat.cnt : 0);
      secDailyReturns.set(sec, retArr);

      const shareArr = secTurnShares.get(sec) ?? [];
      shareArr.push(stat ? (stat.turn / dayTotalTurn) * 100 : 0);
      secTurnShares.set(sec, shareArr);
    }
  }

  const totalLatestTurnRs = Math.max(1, latestRows.reduce((s, r) => s + Math.max(0, r.turnoverRs), 0));
  const marketAvgToday = latestStat.avgChg;

  const sectorRows: SectorRotationRow[] = [];
  for (const [sector, rows] of sectorLatest.entries()) {
    if (rows.length < 2) continue;
    let adv = 0;
    let dec = 0;
    let chgSum = 0;
    let turnRs = 0;
    for (const r of rows) {
      if (r.changePct > 0.01) adv += 1;
      else if (r.changePct < -0.01) dec += 1;
      chgSum += Number.isFinite(r.changePct) ? r.changePct : 0;
      turnRs += Math.max(0, r.turnoverRs);
    }
    const avgChangePct = round2(chgSum / rows.length);
    const secBreadth = round2((adv / rows.length) * 100);
    const turnoverSharePct = round2((turnRs / totalLatestTurnRs) * 100);

    const shareArr = secTurnShares.get(sector) ?? [];
    const priorShares = shareArr.slice(Math.max(0, shareArr.length - 21), shareArr.length - 1);
    const avg20dTurnoverSharePct =
      priorShares.length >= 3
        ? round2(priorShares.reduce((a, b) => a + b, 0) / priorShares.length)
        : null;
    const turnoverSurgeRatio =
      avg20dTurnoverSharePct && avg20dTurnoverSharePct > 0.1
        ? round2(turnoverSharePct / avg20dTurnoverSharePct)
        : null;

    const retArr = secDailyReturns.get(sector) ?? [];
    const compound = (slice: number[]) =>
      slice.reduce((prod, pct) => prod * (1 + pct / 100), 1) * 100 - 100;

    const rs5dPct =
      retArr.length >= 5 && return5dPct !== null
        ? round2(compound(retArr.slice(-5)) - return5dPct)
        : null;
    const rs20dPct =
      retArr.length >= 20 && return20dPct !== null
        ? round2(compound(retArr.slice(-20)) - return20dPct)
        : null;

    let quadrant: SectorQuadrant;
    if (rs20dPct !== null && rs5dPct !== null) {
      if (rs20dPct >= 0 && rs5dPct >= 0) quadrant = 'Leading';
      else if (rs20dPct < 0 && rs5dPct >= 0) quadrant = 'Improving';
      else if (rs20dPct >= 0 && rs5dPct < 0) quadrant = 'Weakening';
      else quadrant = 'Lagging';
    } else {
      const relToday = avgChangePct - marketAvgToday;
      if (relToday >= 0.4 && secBreadth >= 50) quadrant = 'Leading';
      else if (relToday >= 0 && secBreadth >= 40) quadrant = 'Improving';
      else if (relToday >= -0.4) quadrant = 'Weakening';
      else quadrant = 'Lagging';
    }

    sectorRows.push({
      sector,
      stockCount: rows.length,
      advancers: adv,
      decliners: dec,
      unchanged: Math.max(0, rows.length - adv - dec),
      breadthPct: secBreadth,
      avgChangePct,
      turnoverCr: round2((turnRs / 1e7) * projFactor),
      turnoverSharePct,
      avg20dTurnoverSharePct,
      turnoverSurgeRatio,
      rs5dPct,
      rs20dPct,
      quadrant,
      isHotSector: false,
    });
  }

  const quadrantRank: Record<SectorQuadrant, number> = {
    Leading: 3,
    Improving: 2,
    Weakening: 1,
    Lagging: 0,
  };
  sectorRows.sort((a, b) => {
    const qDiff = quadrantRank[b.quadrant] - quadrantRank[a.quadrant];
    if (qDiff !== 0) return qDiff;
    const surgeA = a.turnoverSurgeRatio ?? 1;
    const surgeB = b.turnoverSurgeRatio ?? 1;
    return b.avgChangePct + (surgeB - 1) * 1.5 - (a.avgChangePct + (surgeA - 1) * 1.5);
  });

  const hotSectors = sectorRows
    .filter((s) => s.quadrant === 'Leading' || s.quadrant === 'Improving')
    .slice(0, 2);
  const hotNames = new Set(hotSectors.map((s) => s.sector));
  for (const s of sectorRows) {
    if (hotNames.has(s.sector)) s.isHotSector = true;
  }

  // 5) Composite Traffic Light Score (0..100)
  let score = 50;
  // Breadth impact (-20..+20)
  score += Math.max(-20, Math.min(20, (breadthPct - 50) * 0.65));
  // Trend impact (-15..+15)
  if (aboveEma20Pct !== null) score += Math.max(-12, Math.min(12, (aboveEma20Pct - 50) * 0.4));
  else score += Math.max(-8, Math.min(8, marketAvgToday * 4));
  if (return20dPct !== null) score += Math.max(-10, Math.min(10, return20dPct * 1.2));
  // Turnover pulse impact (-8..+10)
  if (turnoverRatioVs20d !== null) {
    if (turnoverRatioVs20d >= 1.2 && marketAvgToday > 0) score += 10;
    else if (turnoverRatioVs20d >= 1.2 && marketAvgToday < -0.5) score -= 8;
    else if (turnoverRatioVs20d < 0.75) score -= 5;
  }
  // Distribution / FTD adjustment
  if (distributionDays25d !== null) {
    if (distributionDays25d >= 5) score -= 18;
    else if (distributionDays25d >= 4) score -= 10;
    else if (distributionDays25d >= 3) score -= 4;
  }
  if (ftdDetected) score += 12;
  // Macro NRB liquidity tailwind
  if (input.macro.status === 'SUPPORTIVE') score += 8;
  else if (input.macro.status === 'TIGHT') score -= 10;

  score = Math.max(0, Math.min(100, Math.round(score)));

  let trafficLight: MarketTrafficLight;
  let trafficLightLabel: string;
  let recommendedDeployPctRange: string;
  let recommendedCashPctRange: string;
  let actionHeadline: string;

  if (score >= 68 && (distributionDays25d === null || distributionDays25d < 5)) {
    trafficLight = 'RISK_ON';
    trafficLightLabel = 'RISK-ON';
    recommendedDeployPctRange = '75–100%';
    recommendedCashPctRange = '0–25%';
    actionHeadline = hotSectors.length > 0
      ? `Uptrend supportive — focus breakout/swing entries in ${hotSectors.map((s) => s.sector).join(' & ')}.`
      : 'Broad market supportive — execute high-conviction breakout & pullback setups.';
  } else if (score >= 52) {
    trafficLight = 'SELECTIVE';
    trafficLightLabel = 'SELECTIVE';
    recommendedDeployPctRange = '40–60%';
    recommendedCashPctRange = '40–60%';
    actionHeadline = hotSectors.length > 0
      ? `Selective rotation — stay picky and favor ${hotSectors.map((s) => s.sector).join(' & ')}.`
      : 'Selective market — take only A-grade setups with tight stops.';
  } else if (score >= 36) {
    trafficLight = 'CHOP';
    trafficLightLabel = 'CHOP / WAIT';
    recommendedDeployPctRange = '15–30%';
    recommendedCashPctRange = '70–85%';
    actionHeadline = 'Weak breadth / chop — protect capital, skip chasing breakouts, wait for FTD.';
  } else {
    trafficLight = 'DEFENSIVE';
    trafficLightLabel = 'DEFENSIVE';
    recommendedDeployPctRange = '0–15%';
    recommendedCashPctRange = '85–100%';
    actionHeadline = 'Distribution / risk-off — hold cash, trim weak laggards, wait for trend reclaim.';
  }

  const liquidityLabel =
    turnoverRatioVs20d === null
      ? `Rs ${projectedTurnCr.toFixed(0)} Cr (${projFactor > 1 ? 'proj' : 'actual'})`
      : turnoverRatioVs20d >= 1.25
        ? `Expanding (${turnoverRatioVs20d.toFixed(2)}× 20D avg)`
        : turnoverRatioVs20d <= 0.75
          ? `Dry / Low (${turnoverRatioVs20d.toFixed(2)}× 20D avg)`
          : `Normal (${turnoverRatioVs20d.toFixed(2)}× 20D avg)`;

  const caveat =
    historySessions < 20
      ? `Local DB has ${historySessions} session(s) — EMA20, 20D RS, FTD & Distribution Day metrics activate fully with 20+ archived days.`
      : null;

  return {
    generatedAt: new Date().toISOString(),
    tradingDate: effectiveDate,
    activeSessionMode: input.activeSessionMode,
    requestedSessionMode: input.requestedSessionMode,
    isMarketOpenNow: input.isMarketOpenNow,
    sessionElapsedPct: input.sessionElapsedPct,
    volumeProjectionFactor: projFactor > 1 ? round2(projFactor) : null,
    historySessions,
    trafficLight,
    trafficLightLabel,
    recommendedDeployPctRange,
    recommendedCashPctRange,
    actionHeadline,
    score,
    index: {
      value: input.nepseIndexValue ?? null,
      changePct: input.nepseIndexChangePct ?? null,
      marketAvgChangePct: round2(marketAvgToday),
      return5dPct,
      return20dPct,
      aboveEma20Pct,
      aboveEma50Pct,
    },
    breadth: {
      totalStocks: latestRows.length,
      advancers,
      decliners,
      unchanged,
      breadthPct,
      adRatio,
      new20dHighs: hiLoEligible >= 10 ? new20dHighs : null,
      new20dLows: hiLoEligible >= 10 ? new20dLows : null,
    },
    liquidity: {
      turnoverCr: round2(latestTurnCr),
      projectedTurnoverCr: round2(projectedTurnCr),
      avg20dTurnoverCr,
      turnoverRatioVs20d,
      label: liquidityLabel,
    },
    macro: input.macro,
    turnSignals: {
      distributionDays25d,
      distributionAlertLevel,
      ftdDetected,
      ftdDate,
      ftdNote,
      topWarning,
    },
    hotSectors,
    sectors: sectorRows,
    caveat,
  };
}

export function buildMarketPulseResponse(params: {
  dataDir: string;
  activeSessionMode: 'LIVE' | 'EOD';
  requestedSessionMode: 'AUTO' | 'LIVE' | 'EOD';
  isMarketOpenNow: boolean;
  sessionElapsedPct: number | null;
  volumeProjectionFactor: number | null;
  tradingDate: string | null;
  eodDateOverride?: string | null;
  liveSnapshot?: LiveTerminalSnapshot | null;
}): MarketPulseResponse {
  const db = getAppDb(params.dataDir);

  // Load NRB macro liquidity rates
  let cdRatioPct: number | null = null;
  let interbankRatePct: number | null = null;
  let macroDate: string | null = null;
  let macroSource: string | null = null;
  try {
    const mRows = db
      .prepare(
        `SELECT indicator_key, label, value_numeric, published_date, source_agency
         FROM macro_indicators
         WHERE value_numeric IS NOT NULL
         ORDER BY published_date DESC`
      )
      .all<{
        indicator_key: string;
        label: string;
        value_numeric: number;
        published_date: string | null;
        source_agency: string | null;
      }>();
    for (const r of mRows) {
      const k = `${r.indicator_key} ${r.label}`.toLowerCase();
      if (cdRatioPct === null && k.includes('cd ratio')) {
        cdRatioPct = Number(r.value_numeric);
        macroDate = macroDate ?? r.published_date;
        macroSource = macroSource ?? r.source_agency;
      } else if (interbankRatePct === null && k.includes('interbank')) {
        interbankRatePct = Number(r.value_numeric);
        macroDate = macroDate ?? r.published_date;
        macroSource = macroSource ?? r.source_agency;
      }
    }
  } catch {
    // Table absent
  }
  const macro = evaluateMacroLiquidity(cdRatioPct, interbankRatePct, macroDate, macroSource);

  // Sector lookup from symbols table
  const sectorMap = new Map<string, string>();
  try {
    const sRows = db
      .prepare(`SELECT UPPER(symbol) AS symbol, sector FROM symbols WHERE sector IS NOT NULL`)
      .all<{ symbol: string; sector: string }>();
    for (const s of sRows) sectorMap.set(s.symbol.trim(), s.sector.trim());
  } catch {
    // Fallback below
  }

  // Pull last ~60 trading dates up to cutoff
  const cutoffDate =
    params.activeSessionMode === 'EOD' ? params.eodDateOverride : params.tradingDate;
  const dailyHistoryByDate: Array<{ date: string; rows: DailyStockRow[] }> = [];

  if (cutoffDate) {
    try {
      const dateRows = db
        .prepare(
          `SELECT DISTINCT trading_date FROM daily_prices
           WHERE trading_date <= ?
           ORDER BY trading_date DESC
           LIMIT 60`
        )
        .all<{ trading_date: string }>(cutoffDate)
        .map((r) => r.trading_date)
        .reverse();

      if (dateRows.length > 0) {
        const minDate = dateRows[0];
        const priceRows = db
          .prepare(
            `SELECT trading_date, UPPER(symbol) AS symbol, close, prev_close, diff_pct, turnover
             FROM daily_prices
             WHERE trading_date >= ? AND trading_date <= ?
             ORDER BY trading_date ASC`
          )
          .all<{
            trading_date: string;
            symbol: string;
            close: number | null;
            prev_close: number | null;
            diff_pct: number | null;
            turnover: number | null;
          }>(minDate, cutoffDate);

        const byDate = new Map<string, DailyStockRow[]>();
        for (const r of priceRows) {
          const sym = r.symbol.trim();
          const close = Number(r.close ?? 0);
          const prevClose = Number(r.prev_close ?? close);
          const changePct =
            r.diff_pct !== null && r.diff_pct !== undefined && Number.isFinite(Number(r.diff_pct))
              ? Number(r.diff_pct)
              : prevClose > 0
                ? ((close - prevClose) / prevClose) * 100
                : 0;
          const arr = byDate.get(r.trading_date) ?? [];
          arr.push({
            tradingDate: r.trading_date,
            symbol: sym,
            sector: sectorMap.get(sym) ?? 'Other',
            close,
            prevClose,
            changePct,
            turnoverRs: Number(r.turnover ?? 0),
          });
          byDate.set(r.trading_date, arr);
        }
        for (const d of dateRows) {
          const rows = byDate.get(d);
          if (rows && rows.length > 0) dailyHistoryByDate.push({ date: d, rows });
        }
      }
    } catch {
      // No daily_prices yet
    }
  }

  // Overlay Live snapshot rows if LIVE mode is active and snapshot has stocks
  if (
    params.activeSessionMode === 'LIVE' &&
    params.liveSnapshot &&
    params.liveSnapshot.stocks.length > 0
  ) {
    const snapDate = params.liveSnapshot.summary.tradingDate || params.tradingDate || new Date().toISOString().slice(0, 10);
    const liveRows: DailyStockRow[] = params.liveSnapshot.stocks
      .filter((s) => Number(s.ltp ?? 0) > 0)
      .map((s) => ({
        tradingDate: snapDate,
        symbol: s.symbol.toUpperCase().trim(),
        sector: s.sector || sectorMap.get(s.symbol.toUpperCase().trim()) || 'Other',
        close: Number(s.ltp),
        prevClose: Number(s.prevClose ?? s.ltp),
        changePct: Number(s.changePct ?? 0),
        turnoverRs: Number(s.turnover ?? 0),
      }));

    const existingIdx = dailyHistoryByDate.findIndex((d) => d.date === snapDate);
    if (existingIdx >= 0) dailyHistoryByDate[existingIdx] = { date: snapDate, rows: liveRows };
    else dailyHistoryByDate.push({ date: snapDate, rows: liveRows });
  }

  return computeMarketPulse({
    tradingDate: params.tradingDate,
    activeSessionMode: params.activeSessionMode,
    requestedSessionMode: params.requestedSessionMode,
    isMarketOpenNow: params.isMarketOpenNow,
    sessionElapsedPct: params.sessionElapsedPct,
    volumeProjectionFactor: params.volumeProjectionFactor,
    nepseIndexValue:
      params.activeSessionMode === 'LIVE'
        ? params.liveSnapshot?.summary.nepseIndex?.currentValue ?? null
        : null,
    nepseIndexChangePct:
      params.activeSessionMode === 'LIVE'
        ? params.liveSnapshot?.summary.nepseIndex?.perChange ?? null
        : null,
    dailyHistoryByDate,
    macro,
  });
}
