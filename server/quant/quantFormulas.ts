/**
 * Pure TypeScript port of DipperPol/quant-formulas-trading (quantdesk)
 * covering all 8 institutional desks, computed on real local NEPSE SQLite OHLCV data.
 *
 * Desks:
 *  01 Sizing         — Kelly (binary/continuous/growth curve), Vol Targeting
 *  02 Options        — Black-Scholes-Merton, Greeks, IV solver, CRR Binomial (EU/US), Put-Call Parity
 *  03 Risk           — Sharpe, Sortino, MDD, Calmar, Hist/Param VaR, CVaR, EWMA, PSR, E[max SR], DSR
 *  04 Volatility     — Close-to-Close, Parkinson, Garman-Klass, GARCH(1,1) filter & forecast, VRP
 *  05 Market Making  — Avellaneda-Stoikov, Roll Spread, Kyle's Lambda, Microprice, OBI
 *  06 Execution      — Almgren-Chriss trajectory, Square-Root Impact, VWAP, Implementation Shortfall
 *  07 Stat Arb       — OLS Hedge, Kalman Filter Hedge, Rolling Z-score, OU Half-Life, Hurst, TSMOM
 *  08 Portfolio      — Min Variance, Max Sharpe, Risk Contributions, Risk Parity (ERC), Black-Litterman
 */

import type { MarketStore } from '../marketStore.ts';
import { getNepseSector } from '../sectors.ts';
import type { PriceRow } from '../../src/types/market.ts';
import type {
  QuantExecutionResult,
  QuantFormulaReportResponse,
  QuantGreeks,
  QuantMarketMakingResult,
  QuantOptionsResult,
  QuantPortfolioResult,
  QuantPortfolioWeightRow,
  QuantRiskResult,
  QuantScreenerResponse,
  QuantScreenerRow,
  QuantSizingResult,
  QuantStatArbResult,
  QuantVolatilityResult,
} from '../../src/types/quantFormulas.ts';

const TRADING_DAYS = 252;
const EULER_GAMMA = 0.5772156649015329;
const LN2 = Math.LN2;
const SQRT2 = Math.SQRT2;
const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

// ─────────────────────────────────────────────────────────────────────────────
// Math & Linear Algebra Primitives (zero external dependencies)
// ─────────────────────────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function safeNum(v: number, fallback = 0): number {
  return Number.isFinite(v) ? v : fallback;
}

function round(v: number, d = 4): number {
  if (!Number.isFinite(v)) return 0;
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s / arr.length;
}

function variance(arr: number[], ddof = 1): number {
  if (arr.length <= ddof) return 0;
  const m = mean(arr);
  let s = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - m;
    s += d * d;
  }
  return s / (arr.length - ddof);
}

function stdDev(arr: number[], ddof = 1): number {
  return Math.sqrt(Math.max(0, variance(arr, ddof)));
}

function covar(a: number[], b: number[], ddof = 1): number {
  const n = Math.min(a.length, b.length);
  if (n <= ddof) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (n - ddof);
}

function corr(a: number[], b: number[]): number {
  const sa = stdDev(a);
  const sb = stdDev(b);
  if (sa <= 1e-12 || sb <= 1e-12) return 0;
  return clamp(covar(a, b) / (sa * sb), -1, 1);
}

function quantile(arr: number[], q: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((x, y) => x - y);
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function skewness(arr: number[]): number {
  if (arr.length < 3) return 0;
  const m = mean(arr);
  const s = stdDev(arr, 0);
  if (s <= 1e-12) return 0;
  let sum3 = 0;
  for (const x of arr) sum3 += ((x - m) / s) ** 3;
  return sum3 / arr.length;
}

/** Non-excess kurtosis (normal = 3.0), matching Bailey & López de Prado (2012) */
function kurtosisNonExcess(arr: number[]): number {
  if (arr.length < 4) return 3;
  const m = mean(arr);
  const s = stdDev(arr, 0);
  if (s <= 1e-12) return 3;
  let sum4 = 0;
  for (const x of arr) sum4 += ((x - m) / s) ** 4;
  return sum4 / arr.length;
}

function normPdf(x: number): number {
  return INV_SQRT_2PI * Math.exp(-0.5 * x * x);
}

/** Error function approximation (Abramowitz & Stegun 7.1.26) */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / SQRT2));
}

/** Acklam rational approximation for standard normal inverse CDF */
function normInv(p: number): number {
  const pp = clamp(p, 1e-12, 1 - 1e-12);
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (pp < pLow) {
    const q = Math.sqrt(-2 * Math.log(pp));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (pp <= pHigh) {
    const q = pp - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - pp));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/** Matrix solve A x = b using Gaussian elimination with partial pivoting */
function matrixSolve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const av = Math.abs(M[r][col]);
      if (av > maxAbs) {
        maxAbs = av;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const piv = M[col][col];
    if (Math.abs(piv) < 1e-12) {
      M[col][col] = 1e-9;
    }
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
    x[r] = s / (Math.abs(M[r][r]) < 1e-12 ? 1e-9 : M[r][r]);
  }
  return x;
}

function matrixInv(A: number[][]): number[][] {
  const n = A.length;
  const cols: number[][] = [];
  for (let j = 0; j < n; j++) {
    const e = new Array<number>(n).fill(0);
    e[j] = 1;
    cols.push(matrixSolve(A, e));
  }
  const inv: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) inv[i][j] = cols[j][i];
  }
  return inv;
}

function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const k = A[0].length;
  const n = B[0].length;
  const out: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const a = A[i][p];
      for (let j = 0; j < n; j++) out[i][j] += a * B[p][j];
    }
  }
  return out;
}

function matVec(A: number[][], v: number[]): number[] {
  return A.map((row) => row.reduce((acc, a, j) => acc + a * v[j], 0));
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function transpose(A: number[][]): number[][] {
  const m = A.length;
  const n = A[0].length;
  const out: number[][] = Array.from({ length: n }, () => new Array<number>(m).fill(0));
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) out[j][i] = A[i][j];
  return out;
}

function ridgeCov(cov: number[][], eps = 1e-6): number[][] {
  const n = cov.length;
  return cov.map((row, i) => row.map((v, j) => (i === j ? v + eps : v)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Clean Daily Bar Helpers
// ─────────────────────────────────────────────────────────────────────────────

interface CleanBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  vwap: number;
}

function cleanBars(raw: PriceRow[]): CleanBar[] {
  const out: CleanBar[] = [];
  for (const r of raw) {
    const close = r.close > 0 ? r.close : r.ltp > 0 ? r.ltp : 0;
    if (close <= 0) continue;
    const open = r.open > 0 ? r.open : close;
    const high = Math.max(r.high > 0 ? r.high : close, open, close);
    const low = Math.min(r.low > 0 ? r.low : close, open, close);
    if (low <= 0) continue;
    const volume = Math.max(0, r.volume || 0);
    const turnover = Math.max(0, r.turnover || close * volume);
    const vwap = r.vwap && r.vwap > 0 ? r.vwap : volume > 0 ? turnover / volume : close;
    out.push({ date: r.date, open, high, low, close, volume, turnover, vwap });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

function simpleReturns(bars: CleanBar[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].close;
    if (prev > 0) r.push(bars[i].close / prev - 1);
  }
  return r;
}

function logReturns(bars: CleanBar[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].close;
    if (prev > 0 && bars[i].close > 0) r.push(Math.log(bars[i].close / prev));
  }
  return r;
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 01 · Sizing (kelly_binary, kelly_continuous, kelly_growth, vol_target)
// ─────────────────────────────────────────────────────────────────────────────

export function kellyBinary(p: number, b: number): number {
  if (b <= 0) return 0;
  return p - (1 - p) / b;
}

export function kellyContinuous(mu: number, r: number, sigma: number): number {
  if (sigma <= 1e-10) return 0;
  return (mu - r) / (sigma * sigma);
}

export function kellyGrowth(f: number, mu: number, r: number, sigma: number): number {
  return r + f * (mu - r) - 0.5 * f * f * sigma * sigma;
}

export function volTarget(targetVol: number, realizedVol: number): number {
  if (realizedVol <= 1e-10) return 0;
  return targetVol / realizedVol;
}

function computeSizingDesk(
  bars: CleanBar[],
  returns: number[],
  rf: number,
  targetVol: number,
  capitalNpr: number
): QuantSizingResult {
  const wins = returns.filter((x) => x > 0);
  const losses = returns.filter((x) => x < 0).map((x) => Math.abs(x));
  const winRate = returns.length > 0 ? wins.length / returns.length : 0.5;
  const avgWin = wins.length > 0 ? mean(wins) : 0.01;
  const avgLoss = losses.length > 0 ? mean(losses) : 0.01;
  const payoffRatio = avgLoss > 1e-8 ? avgWin / avgLoss : 1;
  const annMu = mean(returns) * TRADING_DAYS;
  const annSigma = Math.max(0.01, stdDev(returns) * Math.sqrt(TRADING_DAYS));
  const kBin = kellyBinary(winRate, payoffRatio);
  const kCont = kellyContinuous(annMu, rf, annSigma);
  const vtScalar = clamp(volTarget(targetVol, annSigma), 0, 3);
  const clampedHalfK = clamp(0.5 * Math.max(0, kBin), 0, 1);
  const effectiveAlloc = Math.min(clampedHalfK > 0 ? clampedHalfK : vtScalar * 0.25, 1);
  const suggestedCapitalNpr = capitalNpr * effectiveAlloc;
  const spot = bars.at(-1)?.close ?? 1;
  const suggestedShares = Math.max(0, Math.floor(suggestedCapitalNpr / spot));

  const growthCurve: Array<{ f: number; excessGrowthPct: number }> = [];
  const fBase = Math.max(0.25, Math.min(Math.abs(kCont) || 0.5, 4));
  for (let i = 0; i <= 20; i++) {
    const mult = (i / 20) * 2.5;
    const f = kCont > 0 ? mult * Math.min(kCont, 3) : mult * fBase;
    const exG = kellyGrowth(f, annMu, rf, annSigma) - rf;
    growthCurve.push({ f: round(f, 3), excessGrowthPct: round(exG * 100, 3) });
  }

  return {
    winRate: round(winRate * 100, 2),
    avgWinPct: round(avgWin * 100, 3),
    avgLossPct: round(avgLoss * 100, 3),
    payoffRatio: round(payoffRatio, 3),
    annMuPct: round(annMu * 100, 2),
    annSigmaPct: round(annSigma * 100, 2),
    rfPct: round(rf * 100, 2),
    targetVolPct: round(targetVol * 100, 2),
    kellyBinaryFull: round(kBin, 4),
    kellyBinaryHalf: round(0.5 * kBin, 4),
    kellyContinuousFull: round(kCont, 4),
    kellyContinuousHalf: round(0.5 * kCont, 4),
    volTargetScalar: round(vtScalar, 3),
    suggestedCapitalNpr: round(suggestedCapitalNpr, 0),
    suggestedShares,
    growthCurve,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 02 · Options (Black-Scholes-Merton, Greeks, IV, CRR Binomial, Parity)
// ─────────────────────────────────────────────────────────────────────────────

function bsD1D2(S: number, K: number, T: number, r: number, sigma: number, q = 0): [number, number] {
  const sigSqrtT = Math.max(1e-10, sigma * Math.sqrt(Math.max(1e-10, T)));
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / sigSqrtT;
  const d2 = d1 - sigSqrtT;
  return [d1, d2];
}

export function bsPrice(
  S: number,
  K: number,
  T: number,
  r: number,
  sigma: number,
  kind: 'call' | 'put' = 'call',
  q = 0
): number {
  if (T <= 0) return kind === 'call' ? Math.max(0, S - K) : Math.max(0, K - S);
  if (sigma <= 1e-8) {
    const fwd = S * Math.exp(-q * T) - K * Math.exp(-r * T);
    return kind === 'call' ? Math.max(0, fwd) : Math.max(0, -fwd);
  }
  const [d1, d2] = bsD1D2(S, K, T, r, sigma, q);
  if (kind === 'call') {
    return S * Math.exp(-q * T) * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2);
  }
  return K * Math.exp(-r * T) * normCdf(-d2) - S * Math.exp(-q * T) * normCdf(-d1);
}

export function bsGreeks(
  S: number,
  K: number,
  T: number,
  r: number,
  sigma: number,
  kind: 'call' | 'put' = 'call',
  q = 0
): QuantGreeks {
  const safeT = Math.max(1e-6, T);
  const safeSig = Math.max(1e-6, sigma);
  const [d1, d2] = bsD1D2(S, K, safeT, r, safeSig, q);
  const sqrtT = Math.sqrt(safeT);
  const discQ = Math.exp(-q * safeT);
  const discR = Math.exp(-r * safeT);
  const pdf = normPdf(d1);
  const delta = kind === 'call' ? discQ * normCdf(d1) : discQ * (normCdf(d1) - 1);
  const gamma = (discQ * pdf) / (S * safeSig * sqrtT);
  const vegaPer1Pct = (S * discQ * pdf * sqrtT) / 100;
  const term1 = -(S * discQ * pdf * safeSig) / (2 * sqrtT);
  const thetaAnn =
    kind === 'call'
      ? term1 + q * S * discQ * normCdf(d1) - r * K * discR * normCdf(d2)
      : term1 - q * S * discQ * normCdf(-d1) + r * K * discR * normCdf(-d2);
  const rhoPer1Pct =
    kind === 'call'
      ? (K * safeT * discR * normCdf(d2)) / 100
      : (-K * safeT * discR * normCdf(-d2)) / 100;
  return {
    delta: round(delta, 4),
    gamma: round(gamma, 5),
    vegaPer1Pct: round(vegaPer1Pct, 4),
    thetaPerDay: round(thetaAnn / 365, 4),
    rhoPer1Pct: round(rhoPer1Pct, 4),
  };
}

export function impliedVol(
  price: number,
  S: number,
  K: number,
  T: number,
  r: number,
  kind: 'call' | 'put' = 'call',
  q = 0
): number | null {
  if (price <= 0 || S <= 0 || K <= 0 || T <= 0) return null;
  let lo = 0.005;
  let hi = 5.0;
  const pLo = bsPrice(S, K, T, r, lo, kind, q);
  const pHi = bsPrice(S, K, T, r, hi, kind, q);
  if (price < pLo || price > pHi) return null;
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    const pMid = bsPrice(S, K, T, r, mid, kind, q);
    if (Math.abs(pMid - price) < 1e-6) return mid;
    if (pMid > price) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

export function binomialCrr(
  S: number,
  K: number,
  T: number,
  r: number,
  sigma: number,
  steps = 80,
  kind: 'call' | 'put' = 'call',
  american = false
): number {
  const n = Math.max(10, Math.min(200, Math.round(steps)));
  const dt = T / n;
  const u = Math.exp(sigma * Math.sqrt(dt));
  const d = 1 / u;
  const disc = Math.exp(-r * dt);
  const p = clamp((Math.exp(r * dt) - d) / (u - d), 0, 1);

  const vals = new Array<number>(n + 1);
  for (let i = 0; i <= n; i++) {
    const st = S * u ** (n - i) * d ** i;
    vals[i] = kind === 'call' ? Math.max(0, st - K) : Math.max(0, K - st);
  }
  for (let step = n - 1; step >= 0; step--) {
    for (let i = 0; i <= step; i++) {
      const hold = disc * (p * vals[i] + (1 - p) * vals[i + 1]);
      if (american) {
        const st = S * u ** (step - i) * d ** i;
        const intrinsic = kind === 'call' ? Math.max(0, st - K) : Math.max(0, K - st);
        vals[i] = Math.max(hold, intrinsic);
      } else {
        vals[i] = hold;
      }
    }
  }
  return vals[0];
}

function computeOptionsDesk(
  spot: number,
  sigma: number,
  rf: number,
  expiryDays = 30,
  divYield = 0
): QuantOptionsResult {
  const S = Math.max(1, spot);
  const K = S; // ATM by default, user can override in UI
  const T = Math.max(1, expiryDays) / 365;
  const sig = clamp(sigma, 0.05, 3.0);

  const bsCall = bsPrice(S, K, T, rf, sig, 'call', divYield);
  const bsPut = bsPrice(S, K, T, rf, sig, 'put', divYield);
  const crrEuroCall = binomialCrr(S, K, T, rf, sig, 80, 'call', false);
  const crrAmerCall = binomialCrr(S, K, T, rf, sig, 80, 'call', true);
  const crrEuroPut = binomialCrr(S, K, T, rf, sig, 80, 'put', false);
  const crrAmerPut = binomialCrr(S, K, T, rf, sig, 80, 'put', true);
  const parityGap = bsCall - bsPut - (S * Math.exp(-divYield * T) - K * Math.exp(-rf * T));
  const iv = impliedVol(bsCall, S, K, T, rf, 'call', divYield);

  const mults = [0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.2];
  const strikeGrid = mults.map((m) => {
    const sk = round(S * m, 2);
    return {
      strike: sk,
      call: round(bsPrice(S, sk, T, rf, sig, 'call', divYield), 2),
      put: round(bsPrice(S, sk, T, rf, sig, 'put', divYield), 2),
      callDelta: bsGreeks(S, sk, T, rf, sig, 'call', divYield).delta,
      putDelta: bsGreeks(S, sk, T, rf, sig, 'put', divYield).delta,
    };
  });

  return {
    spot: round(S, 2),
    strike: round(K, 2),
    expiryDays,
    timeYears: round(T, 4),
    rfPct: round(rf * 100, 2),
    divYieldPct: round(divYield * 100, 2),
    sigmaPct: round(sig * 100, 2),
    bsCall: round(bsCall, 2),
    bsPut: round(bsPut, 2),
    crrEuroCall: round(crrEuroCall, 2),
    crrAmerCall: round(crrAmerCall, 2),
    crrEuroPut: round(crrEuroPut, 2),
    crrAmerPut: round(crrAmerPut, 2),
    earlyExercisePutPremium: round(crrAmerPut - crrEuroPut, 2),
    callGreeks: bsGreeks(S, K, T, rf, sig, 'call', divYield),
    putGreeks: bsGreeks(S, K, T, rf, sig, 'put', divYield),
    putCallParityGap: round(parityGap, 6),
    impliedVolFromMarketPct: iv !== null ? round(iv * 100, 2) : null,
    strikeGrid,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 03 · Risk (Sharpe, Sortino, MDD, Calmar, VaR/CVaR, EWMA, PSR, DSR)
// ─────────────────────────────────────────────────────────────────────────────

function ewmaVolSeries(returns: number[], lam = 0.94): number[] {
  if (returns.length === 0) return [];
  const initVar = Math.max(1e-8, variance(returns.slice(0, Math.min(20, returns.length))));
  let v = initVar;
  const out: number[] = [];
  for (let i = 0; i < returns.length; i++) {
    v = lam * v + (1 - lam) * returns[i] * returns[i];
    out.push(Math.sqrt(Math.max(0, v) * TRADING_DAYS));
  }
  return out;
}

function probabilisticSharpe(returns: number[], srBenchmarkDaily = 0): {
  psr: number;
  skew: number;
  kurt: number;
  srDaily: number;
} {
  const n = returns.length;
  if (n < 5) return { psr: 0.5, skew: 0, kurt: 3, srDaily: 0 };
  const mu = mean(returns);
  const sig = stdDev(returns);
  if (sig <= 1e-12) return { psr: 0.5, skew: 0, kurt: 3, srDaily: 0 };
  const sr = mu / sig;
  const g3 = skewness(returns);
  const g4 = kurtosisNonExcess(returns);
  const denomSq = 1 - g3 * sr + ((g4 - 1) / 4) * sr * sr;
  const denom = Math.sqrt(Math.max(1e-8, denomSq));
  const z = ((sr - srBenchmarkDaily) * Math.sqrt(n - 1)) / denom;
  return { psr: normCdf(z), skew: g3, kurt: g4, srDaily: sr };
}

function expectedMaxSharpe(nTrials: number, srVariance: number): number {
  if (nTrials <= 1 || srVariance <= 0) return 0;
  const stdSr = Math.sqrt(srVariance);
  return (
    stdSr *
    ((1 - EULER_GAMMA) * normInv(1 - 1 / nTrials) +
      EULER_GAMMA * normInv(1 - 1 / (nTrials * Math.E)))
  );
}

function computeRiskDesk(
  bars: CleanBar[],
  returns: number[],
  rf: number,
  nTrials = 10,
  srVariance = 0.0025
): QuantRiskResult {
  const rfDaily = rf / TRADING_DAYS;
  const excess = returns.map((r) => r - rfDaily);
  const mu = mean(returns);
  const sig = Math.max(1e-8, stdDev(returns));
  const sharpe = (mean(excess) / sig) * Math.sqrt(TRADING_DAYS);
  const downside = returns.filter((r) => r < 0);
  const downDev = Math.sqrt(
    downside.length > 0 ? downside.reduce((s, r) => s + r * r, 0) / returns.length : 1e-8
  );
  const sortino = ((mu - rfDaily) / Math.max(1e-8, downDev)) * Math.sqrt(TRADING_DAYS);

  let equity = 1;
  let peak = 1;
  let maxDd = 0;
  const ddSeries: Array<{ date: string; value: number }> = [];
  for (let i = 0; i < returns.length; i++) {
    equity *= 1 + returns[i];
    if (equity > peak) peak = equity;
    const dd = equity / peak - 1;
    if (dd < maxDd) maxDd = dd;
    ddSeries.push({ date: bars[i + 1]?.date ?? '', value: round(dd * 100, 2) });
  }
  const annRet = mu * TRADING_DAYS;
  const calmar = Math.abs(maxDd) > 1e-6 ? annRet / Math.abs(maxDd) : 0;

  const var95Hist = Math.max(0, -quantile(returns, 0.05));
  const var99Hist = Math.max(0, -quantile(returns, 0.01));
  const var95Param = Math.max(0, -(mu + normInv(0.05) * sig));
  const q05 = quantile(returns, 0.05);
  const tail95 = returns.filter((r) => r <= q05);
  const cvar95 = tail95.length > 0 ? Math.max(0, -mean(tail95)) : var95Hist;
  const q01 = quantile(returns, 0.01);
  const tail99 = returns.filter((r) => r <= q01);
  const cvar99 = tail99.length > 0 ? Math.max(0, -mean(tail99)) : var99Hist;

  const ewma = ewmaVolSeries(returns, 0.94);
  const ewmaSeries = ewma.map((v, i) => ({ date: bars[i + 1]?.date ?? '', value: round(v * 100, 2) }));

  const { psr, skew, kurt } = probabilisticSharpe(returns, rfDaily);
  const expMaxSr = expectedMaxSharpe(nTrials, srVariance);
  const dsr = probabilisticSharpe(returns, expMaxSr).psr;

  // Build 12-bin return histogram
  const lo = quantile(returns, 0.01) * 100;
  const hi = quantile(returns, 0.99) * 100;
  const span = Math.max(2, hi - lo);
  const bins = 12;
  const step = span / bins;
  const counts = new Array<number>(bins).fill(0);
  for (const r of returns) {
    const pct = r * 100;
    const idx = clamp(Math.floor((pct - lo) / step), 0, bins - 1);
    counts[idx]++;
  }
  const returnHistogram = counts.map((count, i) => {
    const center = lo + (i + 0.5) * step;
    return {
      binLabel: `${center >= 0 ? '+' : ''}${center.toFixed(1)}%`,
      count,
      isTail: center <= -var95Hist * 100,
    };
  });

  return {
    bars: returns.length,
    annReturnPct: round(annRet * 100, 2),
    annVolPct: round(sig * Math.sqrt(TRADING_DAYS) * 100, 2),
    sharpe: round(sharpe, 3),
    sortino: round(sortino, 3),
    calmar: round(calmar, 3),
    maxDrawdownPct: round(maxDd * 100, 2),
    var95HistPct: round(var95Hist * 100, 2),
    var95ParamPct: round(var95Param * 100, 2),
    cvar95Pct: round(cvar95 * 100, 2),
    var99HistPct: round(var99Hist * 100, 2),
    cvar99Pct: round(cvar99 * 100, 2),
    skewness: round(skew, 3),
    kurtosisNonExcess: round(kurt, 3),
    ewmaVolPct: round((ewma.at(-1) ?? sig * Math.sqrt(TRADING_DAYS)) * 100, 2),
    psrPct: round(psr * 100, 1),
    nTrials,
    srVariance,
    expectedMaxSharpe: round(expMaxSr * Math.sqrt(TRADING_DAYS), 3),
    dsrPct: round(dsr * 100, 1),
    drawdownSeries: ddSeries.slice(-120),
    ewmaSeries: ewmaSeries.slice(-120),
    returnHistogram,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 04 · Volatility (Parkinson, Garman-Klass, GARCH(1,1), Forecast, VRP)
// ─────────────────────────────────────────────────────────────────────────────

function parkinsonVol(bars: CleanBar[]): number {
  const valid = bars.filter((b) => b.high > 0 && b.low > 0 && b.high >= b.low);
  if (valid.length < 2) return 0;
  let s = 0;
  for (const b of valid) {
    const hl = Math.log(b.high / b.low);
    s += hl * hl;
  }
  return Math.sqrt((TRADING_DAYS * s) / (valid.length * 4 * LN2));
}

function garmanKlassVol(bars: CleanBar[]): number {
  const valid = bars.filter((b) => b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0 && b.high >= b.low);
  if (valid.length < 2) return 0;
  const c2 = 2 * LN2 - 1;
  let s = 0;
  for (const b of valid) {
    const hl = Math.log(b.high / b.low);
    const co = Math.log(b.close / b.open);
    s += Math.max(0, 0.5 * hl * hl - c2 * co * co);
  }
  return Math.sqrt((TRADING_DAYS * s) / valid.length);
}

function fitGarch11(returns: number[]): { omega: number; alpha: number; beta: number; path: number[]; nextVar: number } {
  const vSample = Math.max(1e-7, variance(returns));
  if (returns.length < 15) {
    const alpha = 0.08;
    const beta = 0.88;
    const omega = (1 - alpha - beta) * vSample;
    return { omega, alpha, beta, path: returns.map(() => vSample), nextVar: vSample };
  }

  let bestLl = -Infinity;
  let bestAlpha = 0.08;
  let bestBeta = 0.86;
  const alphas = [0.04, 0.07, 0.1, 0.14, 0.18];
  const betas = [0.72, 0.8, 0.85, 0.89, 0.92];

  for (const a of alphas) {
    for (const b of betas) {
      if (a + b >= 0.995) continue;
      const w = (1 - a - b) * vSample;
      let h = vSample;
      let ll = 0;
      for (let i = 0; i < returns.length; i++) {
        h = Math.max(1e-9, w + a * returns[i] * returns[i] + b * h);
        ll += -0.5 * (Math.log(h) + (returns[i] * returns[i]) / h);
      }
      if (ll > bestLl) {
        bestLl = ll;
        bestAlpha = a;
        bestBeta = b;
      }
    }
  }

  const omega = (1 - bestAlpha - bestBeta) * vSample;
  let h = vSample;
  const path: number[] = [];
  for (let i = 0; i < returns.length; i++) {
    path.push(h);
    h = Math.max(1e-9, omega + bestAlpha * returns[i] * returns[i] + bestBeta * h);
  }
  return { omega, alpha: bestAlpha, beta: bestBeta, path, nextVar: h };
}

function computeVolatilityDesk(bars: CleanBar[], returns: number[]): QuantVolatilityResult {
  const ccVol = stdDev(returns) * Math.sqrt(TRADING_DAYS);
  const pkVol = parkinsonVol(bars);
  const gkVol = garmanKlassVol(bars);
  const g = fitGarch11(returns);
  const pers = g.alpha + g.beta;
  const longRunVar = g.omega / Math.max(1e-6, 1 - pers);
  const longRunVol = Math.sqrt(longRunVar * TRADING_DAYS);
  const nextDayVol = Math.sqrt(g.nextVar);
  const nextAnnVol = nextDayVol * Math.sqrt(TRADING_DAYS);

  // Use NEPSE short-term realized vol proxy (20d) as IV benchmark placeholder when options don't trade
  const ivProxy = stdDev(returns.slice(-20)) * Math.sqrt(TRADING_DAYS);
  const vrp = ivProxy * ivProxy - ccVol * ccVol;

  const garchHistory = g.path.slice(-100).map((v, idx) => {
    const srcIdx = g.path.length - Math.min(100, g.path.length) + idx;
    return {
      date: bars[srcIdx + 1]?.date ?? '',
      condVolPct: round(Math.sqrt(v * TRADING_DAYS) * 100, 2),
      absReturnPct: round(Math.abs(returns[srcIdx] ?? 0) * 100, 2),
    };
  });

  const garchForecast: Array<{ horizon: number; volPct: number; longRunPct: number }> = [];
  for (let h = 1; h <= 20; h++) {
    const fVar = longRunVar + pers ** (h - 1) * (g.nextVar - longRunVar);
    garchForecast.push({
      horizon: h,
      volPct: round(Math.sqrt(Math.max(0, fVar) * TRADING_DAYS) * 100, 2),
      longRunPct: round(longRunVol * 100, 2),
    });
  }

  return {
    closeToCloseVolPct: round(ccVol * 100, 2),
    parkinsonVolPct: round(pkVol * 100, 2),
    garmanKlassVolPct: round(gkVol * 100, 2),
    parkinsonToCcRatio: round(ccVol > 1e-6 ? pkVol / ccVol : 1, 3),
    garchOmega: Number(g.omega.toExponential(3)),
    garchAlpha: g.alpha,
    garchBeta: g.beta,
    garchPersistence: round(pers, 3),
    longRunVolPct: round(longRunVol * 100, 2),
    nextDayVolPct: round(nextDayVol * 100, 3),
    nextAnnVolPct: round(nextAnnVol * 100, 2),
    impliedVolProxyPct: round(ivProxy * 100, 2),
    vrpPct2: round(vrp * 10000, 2),
    garchHistory,
    garchForecast,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 05 · Market Making (Avellaneda-Stoikov, Roll Spread, Kyle's λ, Microprice)
// ─────────────────────────────────────────────────────────────────────────────

function computeRollSpread(prices: number[]): { spread: number | null; cov: number } {
  if (prices.length < 4) return { spread: null, cov: 0 };
  const dp: number[] = [];
  for (let i = 1; i < prices.length; i++) dp.push(prices[i] - prices[i - 1]);
  const c = covar(dp.slice(0, -1), dp.slice(1));
  if (c >= 0) return { spread: null, cov: c };
  return { spread: 2 * Math.sqrt(-c), cov: c };
}

function computeKyleLambda(bars: CleanBar[]): number | null {
  if (bars.length < 6) return null;
  const dP: number[] = [];
  const signedVol: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const dp = bars[i].close - bars[i - 1].close;
    const sign = dp > 0 ? 1 : dp < 0 ? -1 : bars[i].close >= bars[i].open ? 1 : -1;
    dP.push(dp);
    signedVol.push(sign * bars[i].volume);
  }
  const v = variance(signedVol);
  if (v <= 1e-12) return null;
  return covar(dP, signedVol) / v;
}

function computeMarketMakingDesk(
  bars: CleanBar[],
  returns: number[],
  gamma = 0.1,
  inventoryQ = 0,
  intensityK = 1.5,
  horizonHours = 4
): QuantMarketMakingResult {
  const last = bars.at(-1);
  const mid = last?.close ?? 100;
  const dailySigPct = stdDev(returns);
  const dailySigNpr = mid * Math.max(0.002, dailySigPct);
  const T = clamp(horizonHours / 4, 0.1, 10); // NEPSE session = 4 trading hours (11am-3pm)

  // Avellaneda-Stoikov (2008)
  const reservationPrice = mid - inventoryQ * gamma * dailySigNpr * dailySigNpr * T;
  const optimalSpread =
    gamma * dailySigNpr * dailySigNpr * T + (2 / Math.max(0.05, gamma)) * Math.log(1 + gamma / Math.max(0.05, intensityK));
  const bidQuote = reservationPrice - optimalSpread / 2;
  const askQuote = reservationPrice + optimalSpread / 2;

  const prices = bars.map((b) => b.close);
  const roll = computeRollSpread(prices);
  const lambda = computeKyleLambda(bars.slice(-60));

  // Estimate buy/sell pressure imbalance from last 20 candles (close position inside high-low range)
  const recent = bars.slice(-20);
  let buyVol = 0;
  let sellVol = 0;
  for (const b of recent) {
    const rng = b.high - b.low;
    const buyFrac = rng > 1e-6 ? clamp((b.close - b.low) / rng, 0.1, 0.9) : 0.5;
    buyVol += b.volume * buyFrac;
    sellVol += b.volume * (1 - buyFrac);
  }
  const avgBuy = Math.max(1, buyVol / Math.max(1, recent.length));
  const avgSell = Math.max(1, sellVol / Math.max(1, recent.length));
  const microprice = (bidQuote * avgSell + askQuote * avgBuy) / (avgBuy + avgSell);
  const obi = (avgBuy - avgSell) / (avgBuy + avgSell);

  return {
    midPrice: round(mid, 2),
    dailySigmaNpr: round(dailySigNpr, 2),
    inventoryQ,
    gamma,
    intensityK,
    horizonHours,
    reservationPrice: round(reservationPrice, 2),
    optimalSpread: round(optimalSpread, 2),
    bidQuote: round(Math.max(0.05, bidQuote), 2),
    askQuote: round(askQuote, 2),
    spreadBps: round((optimalSpread / Math.max(1, mid)) * 10000, 1),
    rollSpreadNpr: roll.spread !== null ? round(roll.spread, 2) : null,
    rollSpreadBps: roll.spread !== null ? round((roll.spread / Math.max(1, mid)) * 10000, 1) : null,
    rollCov: round(roll.cov, 4),
    kyleLambda: lambda !== null ? Number(lambda.toExponential(3)) : null,
    kyleLambdaPer10k: lambda !== null ? round(lambda * 10000, 3) : null,
    estimatedBidSize: Math.round(avgBuy),
    estimatedAskSize: Math.round(avgSell),
    microprice: round(microprice, 2),
    orderBookImbalance: round(obi, 3),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 06 · Execution (Almgren-Chriss, Sqrt Impact, VWAP, Impl. Shortfall)
// ─────────────────────────────────────────────────────────────────────────────

function computeExecutionDesk(
  bars: CleanBar[],
  returns: number[],
  orderShares = 5000,
  horizonDays = 1,
  nSlices = 10,
  riskAversion = 1e-5
): QuantExecutionResult {
  const last = bars.at(-1);
  const price = last?.close ?? 100;
  const recent20 = bars.slice(-20);
  const advShares = Math.max(1, mean(recent20.map((b) => b.volume)));
  const advTurnoverNpr = mean(recent20.map((b) => b.turnover));
  const dailyVol = Math.max(0.005, stdDev(returns));
  const volNpr = price * dailyVol;
  const partRate = orderShares / advShares;
  const sqrtImpactBps = dailyVol * Math.sqrt(Math.max(0, partRate)) * 10000;
  const sqrtImpactNpr = (sqrtImpactBps / 10000) * orderShares * price;

  const vwapCalc = (slice: CleanBar[]) => {
    let pv = 0;
    let v = 0;
    for (const b of slice) {
      pv += b.vwap * b.volume;
      v += b.volume;
    }
    return v > 0 ? pv / v : price;
  };
  const vwap20 = vwapCalc(recent20);
  const vwapFull = vwapCalc(bars);

  // Almgren-Chriss (2001) optimal trajectory
  const eta = Math.max(1e-6, (price * 0.002) / advShares);
  const kappa = Math.sqrt((Math.max(0, riskAversion) * volNpr * volNpr) / eta);
  const T = Math.max(0.25, horizonDays);
  const slices = clamp(Math.round(nSlices), 4, 24);
  const dt = T / slices;
  const sinhKT = Math.sinh(Math.min(20, kappa * T));
  const acSchedule: Array<{ slice: number; remainingShares: number; acTradeShares: number; twapTradeShares: number }> = [];
  let prevRem = orderShares;
  for (let i = 1; i <= slices; i++) {
    const t = i * dt;
    const rem =
      kappa * T < 1e-4
        ? orderShares * (1 - t / T)
        : (orderShares * Math.sinh(Math.min(20, kappa * (T - t)))) / Math.max(1e-9, sinhKT);
    const trade = Math.max(0, prevRem - rem);
    prevRem = rem;
    acSchedule.push({
      slice: i,
      remainingShares: Math.round(Math.max(0, rem)),
      acTradeShares: Math.round(trade),
      twapTradeShares: Math.round(orderShares / slices),
    });
  }

  // Perold (1988) Implementation Shortfall estimate across AC fills assuming linear impact
  let weightedFillCost = 0;
  for (const s of acSchedule) {
    const fillPx = price * (1 + (sqrtImpactBps / 10000) * (s.slice / slices));
    weightedFillCost += s.acTradeShares * fillPx;
  }
  const avgFill = orderShares > 0 ? weightedFillCost / orderShares : price;
  const sampleIsBps = ((avgFill - price) / price) * 10000;

  return {
    orderShares,
    orderValueNpr: round(orderShares * price, 0),
    advShares: Math.round(advShares),
    advTurnoverNpr: round(advTurnoverNpr, 0),
    participationPct: round(partRate * 100, 2),
    dailyVolPct: round(dailyVol * 100, 2),
    horizonDays,
    nSlices: slices,
    riskAversion,
    sqrtImpactBps: round(sqrtImpactBps, 1),
    sqrtImpactNpr: round(sqrtImpactNpr, 0),
    vwap20: round(vwap20, 2),
    vwapFull: round(vwapFull, 2),
    lastCloseVsVwapBps: round(((price - vwap20) / Math.max(1, vwap20)) * 10000, 1),
    kappa: round(kappa, 4),
    acSchedule,
    sampleIsBps: round(sampleIsBps, 1),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 07 · Stat Arb (OLS Hedge, Kalman Filter, Z-Score, OU Half-Life, Hurst, TSMOM)
// ─────────────────────────────────────────────────────────────────────────────

function olsRegress(y: number[], x: number[]): { alpha: number; beta: number; r2: number } {
  const n = Math.min(y.length, x.length);
  if (n < 3) return { alpha: 0, beta: 1, r2: 0 };
  const my = mean(y.slice(0, n));
  const mx = mean(x.slice(0, n));
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  const beta = sxx > 1e-12 ? sxy / sxx : 0;
  const alpha = my - beta * mx;
  const r2 = syy > 1e-12 ? clamp((sxy * sxy) / (sxx * syy), 0, 1) : 0;
  return { alpha, beta, r2 };
}

function kalmanHedge(y: number[], x: number[], delta = 1e-4, obsVar = 1e-3): { alpha: number; beta: number; path: number[] } {
  const n = Math.min(y.length, x.length);
  if (n < 5) return { alpha: 0, beta: 1, path: [] };
  const q = delta / (1 - delta);
  let t0 = 0; // beta
  let t1 = 0; // alpha
  let p00 = 1;
  let p01 = 0;
  let p10 = 0;
  let p11 = 1;
  const path: number[] = [];

  for (let i = 0; i < n; i++) {
    // State prediction: P = P + Q*I
    p00 += q;
    p11 += q;
    // Observation prediction: yHat = x_i * t0 + 1 * t1
    const xi = x[i];
    const err = y[i] - (xi * t0 + t1);
    const s = xi * (p00 * xi + p01) + (p10 * xi + p11) + obsVar;
    const k0 = (p00 * xi + p01) / s;
    const k1 = (p10 * xi + p11) / s;
    t0 += k0 * err;
    t1 += k1 * err;
    const np00 = (1 - k0 * xi) * p00 - k0 * p10;
    const np01 = (1 - k0 * xi) * p01 - k0 * p11;
    const np10 = -k1 * xi * p00 + (1 - k1) * p10;
    const np11 = -k1 * xi * p01 + (1 - k1) * p11;
    p00 = np00;
    p01 = np01;
    p10 = np10;
    p11 = np11;
    path.push(t0);
  }
  return { alpha: t1, beta: t0, path };
}

function ouHalfLife(spread: number[]): number | null {
  if (spread.length < 15) return null;
  const lagged = spread.slice(0, -1);
  const diff = spread.slice(1).map((v, i) => v - lagged[i]);
  const { beta } = olsRegress(diff, lagged);
  if (beta >= -1e-6 || 1 + beta <= 0) return null;
  const hl = -LN2 / Math.log(1 + beta);
  return Number.isFinite(hl) && hl > 0 && hl < 500 ? hl : null;
}

function hurstExponent(series: number[], maxLag = 20): number {
  const n = series.length;
  if (n < 30) return 0.5;
  const limit = Math.min(maxLag, Math.floor(n / 3));
  if (limit < 6) return 0.5;
  const logK: number[] = [];
  const logTau: number[] = [];
  for (let lag = 2; lag <= limit; lag++) {
    const diffs: number[] = [];
    for (let i = lag; i < n; i++) diffs.push(series[i] - series[i - lag]);
    const sd = stdDev(diffs);
    if (sd > 1e-12) {
      logK.push(Math.log(lag));
      logTau.push(Math.log(sd));
    }
  }
  if (logK.length < 4) return 0.5;
  const { beta } = olsRegress(logTau, logK);
  return clamp(beta, 0.05, 0.99);
}

function regimeFromHurst(h: number): 'MEAN-REV' | 'RANDOM' | 'TRENDING' {
  if (h < 0.45) return 'MEAN-REV';
  if (h > 0.55) return 'TRENDING';
  return 'RANDOM';
}

function tsmomSignal(prices: number[], lookback = 60, volWindow = 20, targetVol = 0.25): number {
  if (prices.length < lookback + 2) return 0;
  const past = prices[prices.length - 1 - lookback];
  const curr = prices[prices.length - 1];
  if (past <= 0) return 0;
  const ret = curr / past - 1;
  const sign = ret > 0 ? 1 : ret < 0 ? -1 : 0;
  const recentRet: number[] = [];
  for (let i = Math.max(1, prices.length - volWindow); i < prices.length; i++) {
    if (prices[i - 1] > 0) recentRet.push(prices[i] / prices[i - 1] - 1);
  }
  const vol = Math.max(0.05, stdDev(recentRet) * Math.sqrt(TRADING_DAYS));
  return clamp(sign * (targetVol / vol), -2, 2);
}

function alignBarsByDate(a: CleanBar[], b: CleanBar[]): { dates: string[]; y: number[]; x: number[] } {
  const mapB = new Map(b.map((r) => [r.date, r.close]));
  const dates: string[] = [];
  const y: number[] = [];
  const x: number[] = [];
  for (const r of a) {
    const xb = mapB.get(r.date);
    if (xb !== undefined && xb > 0 && r.close > 0) {
      dates.push(r.date);
      y.push(r.close);
      x.push(xb);
    }
  }
  return { dates, y, x };
}

export function computePairStatArb(
  symbolY: string,
  barsY: CleanBar[],
  symbolX: string,
  barsX: CleanBar[],
  peerCandidates: Array<{ symbol: string; sector: string; correlation: number }> = [],
  zWindow = 30
): QuantStatArbResult {
  const aligned = alignBarsByDate(barsY, barsX);
  const { dates, y, x } = aligned;
  const logY = y.map((v) => Math.log(v));
  const logX = x.map((v) => Math.log(v));
  const retY = logY.slice(1).map((v, i) => v - logY[i]);
  const retX = logX.slice(1).map((v, i) => v - logX[i]);
  const correlation = corr(retY, retX);

  const ols = olsRegress(y, x);
  const kf = kalmanHedge(y, x, 1e-4, Math.max(1e-3, variance(y) * 0.01));
  const spread = y.map((yv, i) => yv - (ols.alpha + ols.beta * x[i]));
  const hl = ouHalfLife(spread);
  const hurstY = hurstExponent(barsY.map((b) => Math.log(b.close)));
  const hurstX = hurstExponent(barsX.map((b) => Math.log(b.close)));
  const hurstSpread = hurstExponent(spread);

  const win = Math.min(zWindow, Math.max(10, Math.floor(spread.length / 3)));
  const spreadSeries: Array<{ date: string; spread: number; zscore: number; kalmanBeta: number }> = [];
  for (let i = 0; i < spread.length; i++) {
    const slice = spread.slice(Math.max(0, i - win + 1), i + 1);
    const m = mean(slice);
    const s = Math.max(1e-6, stdDev(slice));
    const z = slice.length >= 5 ? (spread[i] - m) / s : 0;
    spreadSeries.push({
      date: dates[i],
      spread: round(spread[i], 2),
      zscore: round(z, 3),
      kalmanBeta: round(kf.path[i] ?? ols.beta, 4),
    });
  }

  const latestZ = spreadSeries.at(-1)?.zscore ?? 0;
  const latestSpread = spreadSeries.at(-1)?.spread ?? 0;
  const sig = tsmomSignal(barsY.map((b) => b.close));
  const signalAction =
    latestZ >= 2
      ? `SHORT ${symbolY} / LONG ${symbolX} (Z=${latestZ.toFixed(2)} ≥ +2σ)`
      : latestZ <= -2
        ? `LONG ${symbolY} / SHORT ${symbolX} (Z=${latestZ.toFixed(2)} ≤ -2σ)`
        : Math.abs(latestZ) <= 0.5
          ? 'NEUTRAL / MEAN EXIT ZONE'
          : 'WATCH SPREAD (±2σ TRIGGER)';

  return {
    symbolY,
    symbolX,
    sectorX: getNepseSector(symbolX),
    alignedBars: dates.length,
    correlation: round(correlation, 3),
    olsAlpha: round(ols.alpha, 3),
    olsBeta: round(ols.beta, 4),
    olsR2: round(ols.r2, 3),
    kalmanAlpha: round(kf.alpha, 3),
    kalmanBeta: round(kf.beta, 4),
    latestSpread: round(latestSpread, 2),
    latestZScore: round(latestZ, 3),
    ouHalfLifeDays: hl !== null ? round(hl, 1) : null,
    hurstY: round(hurstY, 3),
    hurstX: round(hurstX, 3),
    hurstSpread: round(hurstSpread, 3),
    regimeY: regimeFromHurst(hurstY),
    regimeSpread: regimeFromHurst(hurstSpread),
    tsmomSignal: round(sig, 3),
    tsmomLabel: sig > 0.15 ? 'LONG' : sig < -0.15 ? 'SHORT' : 'FLAT',
    signalAction,
    spreadSeries: spreadSeries.slice(-120),
    peerCandidates,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DESK 08 · Portfolio (Min-Var, Max-Sharpe, Risk Parity, Black-Litterman)
// ─────────────────────────────────────────────────────────────────────────────

function normalizeLongOnly(w: number[]): number[] {
  const pos = w.map((v) => Math.max(0, Number.isFinite(v) ? v : 0));
  const s = pos.reduce((a, b) => a + b, 0);
  if (s <= 1e-12) return w.map(() => 1 / Math.max(1, w.length));
  return pos.map((v) => v / s);
}

function portfolioStats(w: number[], mu: number[], cov: number[][], rf: number) {
  const ret = dot(w, mu);
  const sw = matVec(cov, w);
  const vol = Math.sqrt(Math.max(1e-10, dot(w, sw)));
  return { retPct: round(ret * 100, 2), volPct: round(vol * 100, 2), sharpe: round((ret - rf) / vol, 3) };
}

function riskContributions(w: number[], cov: number[][]): number[] {
  const sw = matVec(cov, w);
  const portVar = Math.max(1e-12, dot(w, sw));
  return w.map((wi, i) => (wi * sw[i]) / portVar);
}

/** Long-only Equal Risk Contribution via cyclic coordinate descent */
function riskParityWeights(cov: number[][]): number[] {
  const n = cov.length;
  if (n <= 1) return [1];
  const b = 1 / n;
  const x = new Array<number>(n).fill(1 / Math.sqrt(Math.max(1e-8, mean(cov.map((r, i) => r[i])))));
  for (let iter = 0; iter < 80; iter++) {
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let j = 0; j < n; j++) if (j !== i) c += cov[i][j] * x[j];
      const a = Math.max(1e-10, cov[i][i]);
      const disc = c * c + 4 * a * b;
      x[i] = Math.max(1e-8, (-c + Math.sqrt(Math.max(0, disc))) / (2 * a));
    }
  }
  return normalizeLongOnly(x);
}

export function computePortfolioDesk(
  store: MarketStore,
  requestedSymbols: string[],
  rf = 0.065,
  delta = 2.5,
  tau = 0.05,
  viewSymbol?: string | null,
  viewReturnPct = 18
): QuantPortfolioResult {
  const symbols = [...new Set(requestedSymbols.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, 8);
  const seriesMap = new Map<string, Map<string, number>>();
  for (const sym of symbols) {
    const bars = cleanBars(store.getSymbolHistory(sym, undefined, 260));
    if (bars.length >= 25) {
      seriesMap.set(sym, new Map(bars.map((b) => [b.date, b.close])));
    }
  }
  const validSyms = [...seriesMap.keys()];
  if (validSyms.length < 2) {
    return {
      symbols: validSyms,
      alignedBars: 0,
      rfPct: round(rf * 100, 2),
      delta,
      tau,
      viewSymbol: viewSymbol ?? null,
      viewReturnPct,
      rows: [],
      metrics: {
        equal: { retPct: 0, volPct: 0, sharpe: 0 },
        minVar: { retPct: 0, volPct: 0, sharpe: 0 },
        maxSharpe: { retPct: 0, volPct: 0, sharpe: 0 },
        riskParity: { retPct: 0, volPct: 0, sharpe: 0 },
        blackLitterman: { retPct: 0, volPct: 0, sharpe: 0 },
      },
      correlationMatrix: [],
    };
  }

  // Intersect dates
  const firstMap = seriesMap.get(validSyms[0])!;
  const commonDates = [...firstMap.keys()]
    .filter((d) => validSyms.every((sym) => seriesMap.get(sym)?.has(d)))
    .sort();
  const n = validSyms.length;
  const rets: number[][] = Array.from({ length: n }, () => []);
  for (let t = 1; t < commonDates.length; t++) {
    for (let i = 0; i < n; i++) {
      const m = seriesMap.get(validSyms[i])!;
      const p0 = m.get(commonDates[t - 1])!;
      const p1 = m.get(commonDates[t])!;
      rets[i].push(p0 > 0 ? p1 / p0 - 1 : 0);
    }
  }

  const mu = rets.map((r) => mean(r) * TRADING_DAYS);
  const rawCov: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => covar(rets[i], rets[j]) * TRADING_DAYS)
  );
  const cov = ridgeCov(rawCov, 1e-4);
  const corrMat: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => round(corr(rets[i], rets[j]), 3))
  );

  const wEqual = new Array<number>(n).fill(1 / n);
  const ones = new Array<number>(n).fill(1);
  const wMinVarRaw = matrixSolve(cov, ones);
  const wMinVar = normalizeLongOnly(wMinVarRaw);
  const excessMu = mu.map((m) => m - rf);
  const wMaxSharpeRaw = matrixSolve(cov, excessMu);
  const wMaxSharpe = normalizeLongOnly(wMaxSharpeRaw);
  const wRp = riskParityWeights(cov);

  // Black-Litterman with single absolute view on viewSymbol (defaults to first symbol)
  const pi = matVec(cov, wEqual).map((v) => delta * v);
  const vIdx = viewSymbol ? Math.max(0, validSyms.indexOf(viewSymbol.toUpperCase())) : 0;
  const P = [validSyms.map((_, i) => (i === vIdx ? 1 : 0))];
  const Q = [viewReturnPct / 100];
  const tauCov = cov.map((row) => row.map((val) => tau * val));
  const tauCovInv = matrixInv(tauCov);
  const Pt = transpose(P);
  const pTauCovPt = matMul(matMul(P, tauCov), Pt);
  const omegaVal = Math.max(1e-5, pTauCovPt[0][0]);
  const omegaInv = [[1 / omegaVal]];
  const left = matMul(matMul(Pt, omegaInv), P).map((row, i) =>
    row.map((val, j) => tauCovInv[i][j] + val)
  );
  const rhs = matVec(tauCovInv, pi).map((val, i) => val + matVec(matMul(Pt, omegaInv), Q)[i]);
  const blMu = matrixSolve(left, rhs);
  const wBlRaw = matrixSolve(
    cov.map((row) => row.map((v) => delta * v)),
    blMu
  );
  const wBl = normalizeLongOnly(wBlRaw);

  const rcEq = riskContributions(wEqual, cov);
  const rcRp = riskContributions(wRp, cov);

  const rows: QuantPortfolioWeightRow[] = validSyms.map((sym, i) => ({
    symbol: sym,
    sector: getNepseSector(sym),
    annReturnPct: round(mu[i] * 100, 2),
    annVolPct: round(Math.sqrt(Math.max(0, rawCov[i][i])) * 100, 2),
    equalPct: round(wEqual[i] * 100, 1),
    minVarPct: round(wMinVar[i] * 100, 1),
    maxSharpePct: round(wMaxSharpe[i] * 100, 1),
    riskParityPct: round(wRp[i] * 100, 1),
    blPct: round(wBl[i] * 100, 1),
    rcEqualPct: round(rcEq[i] * 100, 1),
    rcRiskParityPct: round(rcRp[i] * 100, 1),
    impliedEqReturnPct: round(pi[i] * 100, 2),
    blPosteriorReturnPct: round(blMu[i] * 100, 2),
  }));

  return {
    symbols: validSyms,
    alignedBars: Math.max(0, commonDates.length - 1),
    rfPct: round(rf * 100, 2),
    delta,
    tau,
    viewSymbol: validSyms[vIdx] ?? null,
    viewReturnPct,
    rows,
    metrics: {
      equal: portfolioStats(wEqual, mu, cov, rf),
      minVar: portfolioStats(wMinVar, mu, cov, rf),
      maxSharpe: portfolioStats(wMaxSharpe, mu, cov, rf),
      riskParity: portfolioStats(wRp, mu, cov, rf),
      blackLitterman: portfolioStats(wBl, blMu, cov, rf),
    },
    correlationMatrix: corrMat,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Screener & Full Report Runners (real SQLite MarketStore)
// ─────────────────────────────────────────────────────────────────────────────

export function runQuantFormulaScreener(
  store: MarketStore,
  opts: { limit?: number; sector?: string; rfPct?: number; targetVolPct?: number; equityOnly?: boolean } = {}
): QuantScreenerResponse {
  const dates = store.getDates();
  const latestDate = dates.at(-1) ?? null;
  if (!latestDate) {
    return { asOfDate: null, universeCount: 0, rfPct: opts.rfPct ?? 6.5, targetVolPct: opts.targetVolPct ?? 20, rows: [] };
  }
  const rf = (opts.rfPct ?? 6.5) / 100;
  const targetVol = (opts.targetVolPct ?? 20) / 100;
  const limit = Math.max(10, Math.min(200, opts.limit ?? 80));
  const sectorFilter = opts.sector && opts.sector !== 'ALL' ? opts.sector : null;

  const latestRows = store
    .getDayPrices(latestDate, opts.equityOnly !== false)
    .filter((r) => (r.close || r.ltp) > 0 && r.turnover > 0)
    .sort((a, b) => b.turnover - a.turnover)
    .slice(0, limit * 2);

  const out: QuantScreenerRow[] = [];
  for (const r of latestRows) {
    const sector = getNepseSector(r.symbol);
    if (sectorFilter && sector !== sectorFilter) continue;
    const bars = cleanBars(store.getSymbolHistory(r.symbol, latestDate, 260));
    if (bars.length < 1) continue;
    const rets = simpleReturns(bars);

    const sizing = computeSizingDesk(bars, rets, rf, targetVol, 1_000_000);
    const risk = computeRiskDesk(bars, rets, rf, 10, 0.0025);
    const pkVol = parkinsonVol(bars.length >= 2 ? bars : [...bars, ...bars]);
    const gkVol = garmanKlassVol(bars.length >= 2 ? bars : [...bars, ...bars]);
    const h = rets.length >= 25 ? hurstExponent(bars.map((b) => Math.log(b.close))) : 0.5;
    const tsm = rets.length >= 60 ? tsmomSignal(bars.map((b) => b.close)) : 0;
    const roll = computeRollSpread(bars.map((b) => b.close));
    const advShares = Math.max(1, mean(bars.slice(-20).map((b) => b.volume)));
    const advTurnover = mean(bars.slice(-20).map((b) => b.turnover));
    const ltp = bars.at(-1)!.close;
    const sharesFor100k = 100_000 / Math.max(1, ltp);
    const dailyVol = rets.length >= 2 ? stdDev(rets) : Math.max(0.005, pkVol / Math.sqrt(TRADING_DAYS));
    const sqrtImpact100k = dailyVol * Math.sqrt(sharesFor100k / advShares) * 10000;

    out.push({
      symbol: r.symbol,
      name: r.name,
      sector,
      ltp: round(ltp, 2),
      bars: bars.length,
      advShares: Math.round(advShares),
      advTurnover: round(advTurnover, 0),
      annReturnPct: risk.annReturnPct,
      ccVolPct: risk.annVolPct,
      parkinsonVolPct: round(pkVol * 100, 2),
      garmanKlassVolPct: round(gkVol * 100, 2),
      sharpe: risk.sharpe,
      sortino: risk.sortino,
      maxDrawdownPct: risk.maxDrawdownPct,
      calmar: risk.calmar,
      var95Pct: risk.var95HistPct,
      cvar95Pct: risk.cvar95Pct,
      psrPct: risk.psrPct,
      winRatePct: sizing.winRate,
      payoffRatio: sizing.payoffRatio,
      kellyFullPct: round(sizing.kellyBinaryFull * 100, 1),
      kellyHalfPct: round(sizing.kellyBinaryHalf * 100, 1),
      volTargetScalar: sizing.volTargetScalar,
      hurst: round(h, 3),
      regime: regimeFromHurst(h),
      tsmomSignal: round(tsm, 2),
      rollSpreadBps: roll.spread !== null ? round((roll.spread / ltp) * 10000, 1) : null,
      sqrtImpactBps100k: round(sqrtImpact100k, 1),
      ewmaVolPct: risk.ewmaVolPct,
    });
    if (out.length >= limit) break;
  }

  out.sort((a, b) => b.sharpe - a.sharpe);

  return {
    asOfDate: latestDate,
    universeCount: out.length,
    rfPct: opts.rfPct ?? 6.5,
    targetVolPct: opts.targetVolPct ?? 20,
    rows: out,
  };
}

export function runQuantFormulaReport(
  store: MarketStore,
  params: {
    symbol: string;
    pairSymbol?: string;
    portfolioSymbols?: string[];
    rfPct?: number;
    targetVolPct?: number;
    capitalNpr?: number;
    orderShares?: number;
    expiryDays?: number;
    gamma?: number;
    inventoryQ?: number;
    nTrials?: number;
    srVariance?: number;
    days?: number;
  }
): QuantFormulaReportResponse {
  const dates = store.getDates();
  const latestDate = dates.at(-1) ?? null;
  const symbol = params.symbol.trim().toUpperCase();
  const days = Math.max(60, Math.min(800, params.days ?? 260));
  const rf = clamp((params.rfPct ?? 6.5) / 100, 0, 0.35);
  const targetVol = clamp((params.targetVolPct ?? 20) / 100, 0.02, 1.5);
  const capitalNpr = Math.max(10_000, params.capitalNpr ?? 1_000_000);
  const orderShares = Math.max(10, params.orderShares ?? 2500);
  const nTrials = Math.max(1, Math.min(500, params.nTrials ?? 10));
  const srVar = Math.max(1e-5, params.srVariance ?? 0.0025);

  const rawBars = store.getSymbolHistory(symbol, latestDate ?? undefined, days);
  const bars = cleanBars(rawBars);
  const name = rawBars.at(-1)?.name ?? symbol;
  const sector = getNepseSector(symbol);
  const ltp = bars.at(-1)?.close ?? 0;
  const rets = simpleReturns(bars);
  const logRets = logReturns(bars);
  const advShares = Math.round(mean(bars.slice(-20).map((b) => b.volume)));
  const advTurnover = round(mean(bars.slice(-20).map((b) => b.turnover)), 0);

  const availableRows = latestDate
    ? store
        .getDayPrices(latestDate, true)
        .filter((r) => r.turnover > 0)
        .sort((a, b) => b.turnover - a.turnover)
    : [];
  const availableSymbols = availableRows.slice(0, 120).map((r) => r.symbol);

  // Pick peer candidates from same sector (fallback to most liquid)
  const sameSectorPeers = availableRows
    .filter((r) => r.symbol !== symbol && getNepseSector(r.symbol) === sector)
    .slice(0, 10);
  const peerPool = (sameSectorPeers.length >= 2 ? sameSectorPeers : availableRows.filter((r) => r.symbol !== symbol).slice(0, 10));

  const peerCandidates: Array<{ symbol: string; sector: string; correlation: number }> = [];
  for (const p of peerPool.slice(0, 8)) {
    const pBars = cleanBars(store.getSymbolHistory(p.symbol, latestDate ?? undefined, days));
    if (pBars.length < 30) continue;
    const al = alignBarsByDate(bars, pBars);
    if (al.y.length < 25) continue;
    const ry = al.y.slice(1).map((v, i) => Math.log(v / al.y[i]));
    const rx = al.x.slice(1).map((v, i) => Math.log(v / al.x[i]));
    peerCandidates.push({
      symbol: p.symbol,
      sector: getNepseSector(p.symbol),
      correlation: round(corr(ry, rx), 3),
    });
  }
  peerCandidates.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  const chosenPairSym =
    params.pairSymbol && params.pairSymbol.trim().toUpperCase() !== symbol
      ? params.pairSymbol.trim().toUpperCase()
      : peerCandidates[0]?.symbol ?? availableSymbols.find((s) => s !== symbol) ?? symbol;
  const pairBars = cleanBars(store.getSymbolHistory(chosenPairSym, latestDate ?? undefined, days));

  const defaultBasket = [
    symbol,
    ...peerCandidates.slice(0, 3).map((p) => p.symbol),
    ...availableSymbols.filter((s) => s !== symbol && getNepseSector(s) !== sector).slice(0, 2),
  ];
  const basket =
    params.portfolioSymbols && params.portfolioSymbols.length >= 2
      ? params.portfolioSymbols
      : [...new Set(defaultBasket)].slice(0, 5);

  const sizing = computeSizingDesk(bars, rets, rf, targetVol, capitalNpr);
  const risk = computeRiskDesk(bars, rets, rf, nTrials, srVar);
  const volatility = computeVolatilityDesk(bars, logRets.length >= 10 ? logRets : rets);
  const options = computeOptionsDesk(
    ltp || 100,
    Math.max(0.08, (risk.annVolPct || 25) / 100),
    rf,
    params.expiryDays ?? 30,
    0
  );
  const marketMaking = computeMarketMakingDesk(
    bars,
    rets,
    params.gamma ?? 0.1,
    params.inventoryQ ?? 0,
    1.5,
    4
  );
  const execution = computeExecutionDesk(bars, rets, orderShares, 1, 10, 1e-5);
  const statArb = computePairStatArb(symbol, bars, chosenPairSym, pairBars, peerCandidates, 30);
  const portfolio = computePortfolioDesk(store, basket, rf, 2.5, 0.05, symbol, 18);

  return {
    symbol,
    name,
    sector,
    asOfDate: latestDate,
    ltp: round(ltp, 2),
    bars: bars.length,
    advShares,
    advTurnover,
    availableSymbols,
    sizing,
    options,
    risk,
    volatility,
    marketMaking,
    execution,
    statArb,
    portfolio,
  };
}

export function runQuantPairFromStore(
  store: MarketStore,
  params: { symbolY: string; symbolX: string; days?: number; zWindow?: number }
): QuantStatArbResult {
  const dates = store.getDates();
  const latestDate = dates.at(-1) ?? undefined;
  const days = Math.max(60, Math.min(800, params.days ?? 260));
  const y = params.symbolY.trim().toUpperCase();
  const x = params.symbolX.trim().toUpperCase();
  const barsY = cleanBars(store.getSymbolHistory(y, latestDate, days));
  const barsX = cleanBars(store.getSymbolHistory(x, latestDate, days));
  return computePairStatArb(y, barsY, x, barsX, [], params.zWindow ?? 30);
}
