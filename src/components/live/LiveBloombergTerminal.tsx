import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type BarData,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type LineData,
  type Time,
} from 'lightweight-charts';
import {
  Briefcase,
  Compass,
  ExternalLink,
  Globe,
  Maximize2,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useWatchlist } from '../../hooks/useWatchlist';
import type { AnalyzerResponse, OverlayToggleState } from '../../types/analyzer';
import type { CatalystCalendarResponse } from '../../types/fundamental';
import type {
  LiveSetupsResponse,
  LiveStockDeepDive,
  LiveStockQuantum,
  LiveTerminalSnapshot,
  OrderBookDepthSnapshot,
  PaperTradingState,
  TechnicalIndicatorToggles,
} from '../../types/liveMarket';
import type { PriceRow, SymbolInfo } from '../../types/market';
import type { StockMutualFundSignal } from '../../types/mutualFund';
import type { ProAlphaOverviewResponse } from '../../types/proAlpha';
import { formatCrore, formatNum, formatPct } from '../../utils/format';
import {
  calcNepseBuyCost,
  calcNepseSellProceeds,
  solvePriceForNetProceeds,
} from '../../utils/nepseFees';
import { computeWatchlistIndicators } from '../../utils/watchlistIndicators';
import { AnalyzerChart, type AnalyzerPriceLine } from '../analyzer/AnalyzerChart';
import { TradingViewChart, type ChartLevel } from '../TradingViewChart';
import {
  LIVE_CHART_STYLE_OPTIONS,
  LIVE_TIMEFRAME_OPTIONS,
  isCandleTimeframe,
  isIntradayTimeframe,
  resampleDailyBars,
  resampleIntradayTicks,
  toHeikinAshiCandles,
  type LiveChartStyle,
  type LiveChartTimeframe,
  type OhlcvCandle,
} from '../../utils/liveChartResample';
import type { LiveThemeTokens } from './liveTheme';

interface LiveBloombergTerminalProps {
  snapshot: LiveTerminalSnapshot;
  selectedSymbol: string;
  selectedSector: string;
  setupsData: LiveSetupsResponse | null;
  paperState: PaperTradingState | null;
  proAlpha?: ProAlphaOverviewResponse | null;
  theme: LiveThemeTokens;
  onSelectSymbol: (sym: string) => void;
  onFilterSector: (sec: string) => void;
  onRefreshPaper: () => void;
  onAcknowledgeAlerts: () => void;
  onOpenDeepDive: (sym: string) => void;
  onInspectSymbol: (sym: string) => void;
  onOpenPaperDesk: () => void;
}

type MoverTab =
  | 'alpha'
  | 'buy_ready'
  | 'rvol'
  | 'vwap'
  | 'circuit'
  | 'watchlist'
  | 'gainers'
  | 'losers'
  | 'turnover'
  | 'volume'
  | 'transactions'
  | 'trending';

type BreakoutHorizon = 'all' | '60d' | '20d' | 'coil';

interface BreakoutTrendRead {
  horizon: '60d' | '20d' | 'coil' | 'trend' | null;
  horizonDays: number | null;
  buyable: boolean;
  label: string;
  rankTier: number;
}

type DockTab = 'intel' | 'setups' | 'paper' | 'alerts' | 'tape';
type ChartMode = LiveChartTimeframe;
type OscMode = 'adx' | 'rsi' | 'off';
type FsOverlayPreset = 'clean' | 'pa' | 'smc' | 'all';

const CHART_STYLE_STORAGE_KEY = 'nepse_live_chart_style_v1';

function readStoredChartStyle(): LiveChartStyle {
  try {
    const raw = window.localStorage.getItem(CHART_STYLE_STORAGE_KEY);
    if (
      raw === 'candles' ||
      raw === 'hollow' ||
      raw === 'heikin' ||
      raw === 'bars' ||
      raw === 'area' ||
      raw === 'line'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'candles';
}

const FS_CLEAN_OVERLAYS: OverlayToggleState = {
  swings: false,
  structureBreaks: false,
  displacement: false,
  fvg: false,
  ifvgAndBpr: false,
  volumeImbalanceAndVoids: false,
  orderBlocks: false,
  advancedBlocks: false,
  liquidityLevels: false,
  sweepsAndInducement: false,
  premiumDiscountOte: false,
  candlePatterns: false,
  srZones: false,
  trendlinesAndChannels: false,
  chartPatterns: false,
  supplyDemand: false,
  wyckoff: false,
  tradeBox: false,
};

const FS_PA_OVERLAYS: OverlayToggleState = {
  ...FS_CLEAN_OVERLAYS,
  swings: true,
  structureBreaks: true,
  srZones: true,
  trendlinesAndChannels: true,
  chartPatterns: true,
  tradeBox: true,
};

const FS_SMC_OVERLAYS: OverlayToggleState = {
  ...FS_CLEAN_OVERLAYS,
  swings: true,
  structureBreaks: true,
  fvg: true,
  orderBlocks: true,
  liquidityLevels: true,
  supplyDemand: true,
  tradeBox: true,
};

const FS_ALL_OVERLAYS: OverlayToggleState = {
  swings: true,
  structureBreaks: true,
  displacement: true,
  fvg: true,
  ifvgAndBpr: true,
  volumeImbalanceAndVoids: true,
  orderBlocks: true,
  advancedBlocks: true,
  liquidityLevels: true,
  sweepsAndInducement: true,
  premiumDiscountOte: true,
  candlePatterns: true,
  srZones: true,
  trendlinesAndChannels: true,
  chartPatterns: true,
  supplyDemand: true,
  wyckoff: true,
  tradeBox: true,
};

interface RegulatoryDocLite {
  id: string;
  agency?: string;
  title?: string;
  publishedDate?: string | null;
  url?: string | null;
  symbols?: string[];
}

interface CompanyNewsLite {
  id: string;
  date?: string;
  sourcePortal?: string;
  category?: string;
  title: string;
  sentimentBias?: 'bullish' | 'bearish' | 'neutral' | 'positive' | 'negative' | string;
  importanceScore?: number;
  summary?: string | null;
  url?: string | null;
}

interface CompanyRegNoticeLite {
  id: string;
  agency?: string;
  date?: string;
  title: string;
  impact?: string | null;
  summary?: string | null;
  url?: string | null;
}

function shortSectorName(sector: string): string {
  const s = (sector || '').trim();
  const map: Record<string, string> = {
    'Commercial Banks': 'Banks',
    'Development Banks': 'DevBank',
    Hydropower: 'Hydro',
    'Life Insurance': 'LifeIns',
    'Non Life Insurance': 'NonLife',
    'Non-Life Insurance': 'NonLife',
    Microfinance: 'Micro',
    Finance: 'Finance',
    'Hotels And Tourism': 'Hotels',
    'Hotels and Tourism': 'Hotels',
    'Hotels & Tourism': 'Hotels',
    Investment: 'Invest',
    'Manufacturing And Processing': 'Mfg',
    'Manufacturing and Processing': 'Mfg',
    'Manufacturing & Processing': 'Mfg',
    Trading: 'Trading',
    Others: 'Others',
    'Mutual Fund': 'MutFund',
    'Corporate Debenture': 'Debent',
    Promotor: 'Promoter',
    'Promoter Share': 'Promoter',
  };
  if (map[s]) return map[s];
  if (/^manufactur/i.test(s)) return 'Mfg';
  if (/^hotels?/i.test(s)) return 'Hotels';
  if (/^trading/i.test(s)) return 'Trading';
  if (/^non[\s-]*life/i.test(s)) return 'NonLife';
  return s.length > 9 ? s.slice(0, 9) : s;
}

function fmtCompactQty(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString();
}

function pressureCue(stock: LiveStockQuantum): { label: string; tone: 'pos' | 'neg' | 'warn' | 'muted' } {
  if (stock.changePct >= 8.5) return { label: 'UpperBand', tone: 'pos' };
  if (stock.changePct <= -8.5) return { label: 'LowerBand', tone: 'neg' };
  if (stock.breakoutWatch.stage === 'Breaking Out') return { label: 'Breakout', tone: 'pos' };
  if (stock.directionalPressure === 'Buying Pressure') return { label: 'Accum', tone: 'pos' };
  if (stock.directionalPressure === 'Selling Pressure') return { label: 'Distrib', tone: 'neg' };
  if (stock.directionalPressure === 'Absorption / Flat Volume') return { label: 'Absorb', tone: 'warn' };
  return { label: stock.activityState, tone: 'muted' };
}

function classifyBreakoutAndTrend(
  stock: LiveStockQuantum,
  liveSetup?: { direction: string; confirmationTier: string; indicators: { ema20: number | null; ema50: number | null } } | null,
  proSetup?: { aboveSma20: boolean; aboveSma50: boolean; upDownVol20: number; volumeGatePassed: boolean } | null,
  severeWash?: boolean
): BreakoutTrendRead {
  const high60 = stock.breakoutWatch.high60d;
  const high20 = stock.breakoutWatch.high20d;
  const dist20 = stock.breakoutWatch.distTo20dHighPct;
  const volStrong = stock.rvol >= 1.35 || stock.rto >= 1.35;
  const volBuilding = stock.rvol >= 1.2 || stock.rto >= 1.2;

  const is60dBrk = high60 !== null && high60 > 0 && stock.ltp >= high60 * 0.995 && volStrong;
  const is20dBrk =
    (high20 !== null && high20 > 0 && stock.ltp >= high20 * 0.995 && volStrong) ||
    (stock.breakoutWatch.stage === 'Breaking Out' && stock.breakoutWatch.volumeConfirmed);
  const isCoil20 =
    dist20 !== null && dist20 >= -2.2 && dist20 < -0.3 && (volBuilding || stock.closePosPct >= 65);

  const aboveVwap = stock.vwap === null || stock.vwap <= 0 || stock.ltp >= stock.vwap * 0.997;
  const trendConfirmed =
    Boolean(proSetup?.aboveSma20 && proSetup?.aboveSma50) ||
    Boolean(
      liveSetup &&
        liveSetup.direction === 'Long Setup' &&
        liveSetup.confirmationTier !== 'Speculative' &&
        (liveSetup.indicators.ema20 === null || stock.ltp >= liveSetup.indicators.ema20 * 0.995)
    );

  const tradableNow =
    !severeWash &&
    stock.turnover >= 1_500_000 &&
    stock.changePct > 0.2 &&
    stock.changePct < 8.5 &&
    aboveVwap &&
    stock.closePosPct >= 55;

  if (is60dBrk && tradableNow) {
    return {
      horizon: '60d',
      horizonDays: 60,
      buyable: true,
      label: trendConfirmed ? '60D Brk · Trend Buy' : '60D Brk · Vol Buy',
      rankTier: trendConfirmed ? 5 : 4,
    };
  }
  if (is20dBrk && tradableNow) {
    return {
      horizon: '20d',
      horizonDays: 20,
      buyable: true,
      label: trendConfirmed ? '20D Brk · Trend Buy' : '20D Brk · Vol Buy',
      rankTier: trendConfirmed ? 4 : 3,
    };
  }
  if (isCoil20 && trendConfirmed && tradableNow) {
    return {
      horizon: 'coil',
      horizonDays: 20,
      buyable: true,
      label: '20D Coil · Trend',
      rankTier: 2,
    };
  }
  if (trendConfirmed && volStrong && tradableNow) {
    return {
      horizon: 'trend',
      horizonDays: 20,
      buyable: true,
      label: 'Trend · Vol Cont.',
      rankTier: 1,
    };
  }
  if (is60dBrk) {
    return { horizon: '60d', horizonDays: 60, buyable: false, label: '60D Brk (Watch)', rankTier: 0 };
  }
  if (is20dBrk) {
    return { horizon: '20d', horizonDays: 20, buyable: false, label: '20D Brk (Watch)', rankTier: 0 };
  }
  return { horizon: null, horizonDays: null, buyable: false, label: '', rankTier: 0 };
}

function parseTimeLabelToSec(label: string, fallbackIdx: number): Time {
  const parts = String(label || '').split(':').map((x) => Number(x));
  if (parts.length >= 2 && parts.every((n) => Number.isFinite(n))) {
    const [hh, mm, ss = 0] = parts;
    // Construct deterministic UTC seconds for intraday axis display
    const base = Date.UTC(2025, 0, 1, hh, mm, ss) / 1000;
    return Math.floor(base) as Time;
  }
  return Math.floor(Date.UTC(2025, 0, 1, 11, 0, fallbackIdx * 15) / 1000) as Time;
}

function computeEmaSeries(candles: CandlestickData[], period: number): LineData[] {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += candles[i].close;
  let ema = sum / period;
  const out: LineData[] = [{ time: candles[period - 1].time, value: +ema.toFixed(2) }];
  for (let i = period; i < candles.length; i += 1) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: +ema.toFixed(2) });
  }
  return out;
}

function computeBollingerBands(
  candles: CandlestickData[],
  period = 20,
  mult = 2
): { upper: LineData[]; lower: LineData[] } {
  const upper: LineData[] = [];
  const lower: LineData[] = [];
  if (candles.length < period) return { upper, lower };
  for (let i = period - 1; i < candles.length; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const d = candles[j].close - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    upper.push({ time: candles[i].time, value: +(mean + mult * sd).toFixed(2) });
    lower.push({ time: candles[i].time, value: +(mean - mult * sd).toFixed(2) });
  }
  return { upper, lower };
}

function computeWilderAdxSeries(
  candles: CandlestickData[],
  period = 14
): { adx: LineData[]; plusDi: LineData[]; minusDi: LineData[]; latestAtr: number | null } {
  const adx: LineData[] = [];
  const plusDi: LineData[] = [];
  const minusDi: LineData[] = [];
  if (candles.length < period + 2) return { adx, plusDi, minusDi, latestAtr: null };

  const trs: number[] = [];
  const pDms: number[] = [];
  const mDms: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    trs.push(tr);
    pDms.push(upMove > downMove && upMove > 0 ? upMove : 0);
    mDms.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  let sTr = 0;
  let sPdm = 0;
  let sMdm = 0;
  for (let i = 0; i < period; i += 1) {
    sTr += trs[i];
    sPdm += pDms[i];
    sMdm += mDms[i];
  }

  const dxList: Array<{ time: Time; dx: number }> = [];
  const pushDi = (idx: number, trVal: number, pVal: number, mVal: number) => {
    const time = candles[idx + 1].time;
    const pdi = trVal > 0 ? (100 * pVal) / trVal : 0;
    const mdi = trVal > 0 ? (100 * mVal) / trVal : 0;
    const sum = pdi + mdi;
    const dx = sum > 0 ? (100 * Math.abs(pdi - mdi)) / sum : 0;
    plusDi.push({ time, value: +pdi.toFixed(1) });
    minusDi.push({ time, value: +mdi.toFixed(1) });
    dxList.push({ time, dx });
  };

  pushDi(period - 1, sTr, sPdm, sMdm);
  for (let i = period; i < trs.length; i += 1) {
    sTr = sTr - sTr / period + trs[i];
    sPdm = sPdm - sPdm / period + pDms[i];
    sMdm = sMdm - sMdm / period + mDms[i];
    pushDi(i, sTr, sPdm, sMdm);
  }

  const latestAtr = +(sTr / period).toFixed(2);
  if (dxList.length >= period) {
    let dxSum = 0;
    for (let i = 0; i < period; i += 1) dxSum += dxList[i].dx;
    let adxVal = dxSum / period;
    adx.push({ time: dxList[period - 1].time, value: +adxVal.toFixed(1) });
    for (let i = period; i < dxList.length; i += 1) {
      adxVal = (adxVal * (period - 1) + dxList[i].dx) / period;
      adx.push({ time: dxList[i].time, value: +adxVal.toFixed(1) });
    }
  }
  return { adx, plusDi, minusDi, latestAtr };
}

function computeWilderRsiSeries(candles: CandlestickData[], period = 14): LineData[] {
  const out: LineData[] = [];
  if (candles.length < period + 1) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  const toRsi = (g: number, l: number) => (l === 0 ? 100 : 100 - 100 / (1 + g / l));
  out.push({ time: candles[period].time, value: +toRsi(avgGain, avgLoss).toFixed(1) });
  for (let i = period + 1; i < candles.length; i += 1) {
    const diff = candles[i].close - candles[i - 1].close;
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
    out.push({ time: candles[i].time, value: +toRsi(avgGain, avgLoss).toFixed(1) });
  }
  return out;
}

function computeMacdHist(candles: CandlestickData[]): { macd: number; signal: number; hist: number } | null {
  if (candles.length < 35) return null;
  const ema12 = computeEmaSeries(candles, 12);
  const ema26 = computeEmaSeries(candles, 26);
  const map12 = new Map(ema12.map((p) => [String(p.time), p.value]));
  const macdLine: number[] = [];
  for (const p26 of ema26) {
    const v12 = map12.get(String(p26.time));
    if (v12 !== undefined) macdLine.push(v12 - p26.value);
  }
  if (macdLine.length < 9) return null;
  const k = 2 / 10;
  let sig = macdLine.slice(0, 9).reduce((a, b) => a + b, 0) / 9;
  for (let i = 9; i < macdLine.length; i += 1) {
    sig = macdLine[i] * k + sig * (1 - k);
  }
  const macd = macdLine[macdLine.length - 1];
  return { macd: +macd.toFixed(2), signal: +sig.toFixed(2), hist: +(macd - sig).toFixed(2) };
}

export const LiveBloombergTerminal: React.FC<LiveBloombergTerminalProps> = ({
  snapshot,
  selectedSymbol,
  selectedSector,
  setupsData,
  paperState,
  proAlpha,
  theme,
  onSelectSymbol,
  onFilterSector,
  onRefreshPaper,
  onAcknowledgeAlerts,
  onOpenDeepDive,
  onInspectSymbol,
  onOpenPaperDesk,
}) => {
  const { watchlist, toggleSymbol } = useWatchlist();
  const watchlistSet = useMemo(() => new Set(watchlist), [watchlist]);

  // Left pane state (merged Classic Desk scanner + Movers)
  const [moverTab, setMoverTab] = useState<MoverTab>('alpha');
  const [sectorSort, setSectorSort] = useState<'turnover' | 'rs' | 'change'>('turnover');
  const [breakoutHorizon, setBreakoutHorizon] = useState<BreakoutHorizon>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mfSignals, setMfSignals] = useState<Record<string, StockMutualFundSignal>>({});
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Center pane state (supports LIVE, 5m, 15m, 1h, 1D, 1W, 1M, NEPSE + 6 candle/chart styles)
  const [chartMode, setChartMode] = useState<ChartMode>('1D');
  const [chartStyle, setChartStyleState] = useState<LiveChartStyle>(readStoredChartStyle);
  const setChartStyle = useCallback((next: LiveChartStyle) => {
    setChartStyleState(next);
    try {
      window.localStorage.setItem(CHART_STYLE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [showEmaOverlay, setShowEmaOverlay] = useState(true);
  const [showSetupOverlay, setShowSetupOverlay] = useState(true);
  const [showBbOverlay, setShowBbOverlay] = useState(false);
  const [showSrOverlay, setShowSrOverlay] = useState(true);
  const [oscMode, setOscMode] = useState<OscMode>('adx');
  // Inline chart symbol search state
  const [chartSymbolQuery, setChartSymbolQuery] = useState('');
  const [chartSymbolOpen, setChartSymbolOpen] = useState(false);
  const [chartSymbolHi, setChartSymbolHi] = useState(0);
  const chartSymbolWrapRef = useRef<HTMLDivElement | null>(null);
  const chartSymbolInputRef = useRef<HTMLInputElement | null>(null);
  const [dockTab, setDockTab] = useState<DockTab>('intel');
  const [stockDetail, setStockDetail] = useState<LiveStockDeepDive | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [hoverText, setHoverText] = useState<string | null>(null);
  const chartModeRef = useRef<ChartMode>(chartMode);
  chartModeRef.current = chartMode;
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null);

  // Intel feed state (catalysts + regulatory + active company news)
  const [catalysts, setCatalysts] = useState<CatalystCalendarResponse | null>(null);
  const [regDocs, setRegDocs] = useState<RegulatoryDocLite[]>([]);
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelScope, setIntelScope] = useState<'all' | 'symbol'>('all');
  const [companyNews, setCompanyNews] = useState<CompanyNewsLite[]>([]);
  const [companyRegNotices, setCompanyRegNotices] = useState<CompanyRegNoticeLite[]>([]);
  const [companyNewsLoading, setCompanyNewsLoading] = useState(false);
  const [companyNewsSyncing, setCompanyNewsSyncing] = useState(false);
  const [companyNewsMsg, setCompanyNewsMsg] = useState<string | null>(null);

  // Fullscreen TradingView + Watchlist SMC Analyzer workstation state
  const [tvFullscreenOpen, setTvFullscreenOpen] = useState(false);
  const [tvMode, setTvMode] = useState<'tv' | 'smc'>('smc');
  const [tvCustomSymbol, setTvCustomSymbol] = useState('');
  const [tvAllSymbols, setTvAllSymbols] = useState<SymbolInfo[]>([]);
  const [tvHistoryMap, setTvHistoryMap] = useState<Record<string, PriceRow[]>>({});
  const [tvLoading, setTvLoading] = useState(false);
  const [tvShowSR, setTvShowSR] = useState(true);
  const [smcInlineEnabled, setSmcInlineEnabled] = useState(true);
  const [inlineSmcHeight, setInlineSmcHeight] = useState(340);
  const inlineSmcHostRef = useRef<HTMLDivElement | null>(null);
  const [smcSearch, setSmcSearch] = useState('');
  const [smcSearchOpen, setSmcSearchOpen] = useState(false);
  const [smcAnalysis, setSmcAnalysis] = useState<AnalyzerResponse | null>(null);
  const [smcError, setSmcError] = useState<string | null>(null);
  const [smcLoading, setSmcLoading] = useState(false);
  const [smcRetryTick, setSmcRetryTick] = useState(0);
  const [smcPreset, setSmcPreset] = useState<FsOverlayPreset>('all');
  const [smcTf, setSmcTf] = useState<'1D' | '1W' | '1M'>('1D');
  const [smcInd, setSmcInd] = useState<TechnicalIndicatorToggles>({
    ema20: true,
    ema50: true,
    ema200: false,
    bollinger: false,
    rsi: true,
    macd: false,
    pivots: false,
  });

  // Right pane — L2 depth
  const [depth, setDepth] = useState<OrderBookDepthSnapshot | null>(null);
  const [depthLoading, setDepthLoading] = useState(false);

  // Right pane — quick paper order ticket
  const [orderQty, setOrderQty] = useState('100');
  const [orderEntry, setOrderEntry] = useState('');
  const [orderStop, setOrderStop] = useState('');
  const [orderTarget, setOrderTarget] = useState('');
  const [submittingBuy, setSubmittingBuy] = useState(false);
  const [closingPosId, setClosingPosId] = useState<string | null>(null);
  const [ticketMsg, setTicketMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Chart refs
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const oscContainerRef = useRef<HTMLDivElement | null>(null);
  const oscChartApiRef = useRef<IChartApi | null>(null);

  const activeStock = useMemo(
    () => snapshot.stocks.find((s) => s.symbol === selectedSymbol) || snapshot.stocks[0] || null,
    [snapshot.stocks, selectedSymbol]
  );

  const matchedSetup = useMemo(
    () => setupsData?.setups.find((s) => s.symbol === activeStock?.symbol) || null,
    [setupsData?.setups, activeStock?.symbol]
  );

  const chartSymbolMatches = useMemo(() => {
    const q = chartSymbolQuery.trim().toUpperCase();
    const list = snapshot.stocks;
    if (!q) {
      return [...list].sort((a, b) => b.turnover - a.turnover).slice(0, 10);
    }
    const scored: Array<{ stock: LiveStockQuantum; rank: number }> = [];
    for (const s of list) {
      const sym = s.symbol.toUpperCase();
      const name = (s.companyName || '').toUpperCase();
      const sec = (s.sector || '').toUpperCase();
      if (sym === q) scored.push({ stock: s, rank: 0 });
      else if (sym.startsWith(q)) scored.push({ stock: s, rank: 1 });
      else if (sym.includes(q)) scored.push({ stock: s, rank: 2 });
      else if (name.includes(q) || sec.includes(q)) scored.push({ stock: s, rank: 3 });
    }
    scored.sort((a, b) => a.rank - b.rank || b.stock.turnover - a.stock.turnover);
    return scored.slice(0, 10).map((x) => x.stock);
  }, [chartSymbolQuery, snapshot.stocks]);

  useEffect(() => {
    if (!chartSymbolOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (chartSymbolWrapRef.current && !chartSymbolWrapRef.current.contains(e.target as Node)) {
        setChartSymbolOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [chartSymbolOpen]);

  const handleSelectChartSymbol = useCallback(
    (sym: string) => {
      const clean = sym.trim().toUpperCase();
      if (!clean) return;
      onSelectSymbol(clean);
      setChartSymbolQuery('');
      setChartSymbolOpen(false);
      setChartSymbolHi(0);
      chartSymbolInputRef.current?.blur();
    },
    [onSelectSymbol]
  );

  // Sync quick ticket defaults whenever active symbol changes
  useEffect(() => {
    if (!activeStock) return;
    const entry = matchedSetup?.entryZone?.ideal ?? activeStock.ltp;
    const stop = matchedSetup?.stopLoss ?? Math.max(1, +(entry * 0.96).toFixed(1));
    const target = matchedSetup?.targets?.[0] ?? +(entry * 1.08).toFixed(1);
    setOrderEntry(entry.toFixed(1));
    setOrderStop(stop.toFixed(1));
    setOrderTarget(target.toFixed(1));
    setTicketMsg(null);
  }, [activeStock?.symbol, matchedSetup?.id]);

  // Active OHLCV candle series resampled for 5m / 15m / 1h / 1D / 1W / 1M
  const activeOhlcvBars = useMemo<OhlcvCandle[]>(() => {
    if (chartMode === '5m') return resampleIntradayTicks(stockDetail?.intradaySeries ?? [], 5);
    if (chartMode === '15m') return resampleIntradayTicks(stockDetail?.intradaySeries ?? [], 15);
    if (chartMode === '1h') return resampleIntradayTicks(stockDetail?.intradaySeries ?? [], 60);
    if (chartMode === '1W') return resampleDailyBars(stockDetail?.dailyBars ?? [], '1W');
    if (chartMode === '1M') return resampleDailyBars(stockDetail?.dailyBars ?? [], '1M');
    return resampleDailyBars(stockDetail?.dailyBars ?? [], '1D');
  }, [chartMode, stockDetail?.dailyBars, stockDetail?.intradaySeries]);

  // Memoized clean TA indicators computed directly from the active timeframe's OHLCV bars
  const taData = useMemo(() => {
    const candles: CandlestickData[] = activeOhlcvBars.map((bar) => ({
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }));
    const ema20 = computeEmaSeries(candles, 20);
    const ema50 = computeEmaSeries(candles, 50);
    const bb = computeBollingerBands(candles, 20, 2);
    const adxPack = computeWilderAdxSeries(candles, 14);
    const rsi = computeWilderRsiSeries(candles, 14);
    const macd = computeMacdHist(candles);

    const lastClose = candles.length > 0 ? candles[candles.length - 1].close : (activeStock?.ltp ?? 0);
    const lastE20 = ema20.length > 0 ? ema20[ema20.length - 1].value : null;
    const prevE20 = ema20.length > 1 ? ema20[ema20.length - 2].value : lastE20;
    const lastE50 = ema50.length > 0 ? ema50[ema50.length - 1].value : null;
    const prevE50 = ema50.length > 1 ? ema50[ema50.length - 2].value : lastE50;
    const lastAdx = adxPack.adx.length > 0 ? adxPack.adx[adxPack.adx.length - 1].value : null;
    const lastPlusDi = adxPack.plusDi.length > 0 ? adxPack.plusDi[adxPack.plusDi.length - 1].value : null;
    const lastMinusDi = adxPack.minusDi.length > 0 ? adxPack.minusDi[adxPack.minusDi.length - 1].value : null;
    const lastRsi = rsi.length > 0 ? rsi[rsi.length - 1].value : null;
    const atr = adxPack.latestAtr;
    const atrPct = atr !== null && lastClose > 0 ? (atr / lastClose) * 100 : null;

    const swingSlice = candles.slice(-20);
    const r20 =
      swingSlice.length >= 5
        ? Math.max(...swingSlice.map((c) => c.high))
        : activeStock?.high && activeStock.high > 0
          ? activeStock.high
          : null;
    const s20 =
      swingSlice.length >= 5
        ? Math.min(...swingSlice.map((c) => c.low))
        : activeStock?.low && activeStock.low > 0
          ? activeStock.low
          : null;

    const adxRegime =
      lastAdx === null
        ? '—'
        : lastAdx >= 35
          ? 'STRONG'
          : lastAdx >= 25
            ? 'TREND'
            : lastAdx >= 18
              ? 'BUILD'
              : 'CHOP';

    return {
      candles,
      ema20,
      ema50,
      bb,
      adxSeries: adxPack.adx,
      plusDiSeries: adxPack.plusDi,
      minusDiSeries: adxPack.minusDi,
      rsiSeries: rsi,
      macd,
      lastClose,
      lastE20,
      e20Up: lastE20 !== null && prevE20 !== null ? lastE20 >= prevE20 : null,
      lastE50,
      e50Up: lastE50 !== null && prevE50 !== null ? lastE50 >= prevE50 : null,
      lastAdx,
      lastPlusDi,
      lastMinusDi,
      adxRegime,
      lastRsi,
      atr,
      atrPct,
      r20,
      s20,
    };
  }, [activeOhlcvBars, activeStock?.ltp, activeStock?.high, activeStock?.low]);

  // Effective Entry / Stop Loss / T1 / T2 lines (setup levels when available, else dynamic Ticket / R-multiple levels)
  const effectiveLevels = useMemo(() => {
    const entry = Number(orderEntry) || matchedSetup?.entryZone?.ideal || activeStock?.ltp || 0;
    const sl = matchedSetup?.stopLoss && matchedSetup.stopLoss > 0
      ? matchedSetup.stopLoss
      : Number(orderStop) > 0
        ? Number(orderStop)
        : entry > 0
          ? +(entry * 0.96).toFixed(1)
          : 0;
    const risk = entry > 0 && sl > 0 && entry > sl ? entry - sl : 0;
    const t1 = matchedSetup?.targets?.[0] && matchedSetup.targets[0] > 0
      ? matchedSetup.targets[0]
      : Number(orderTarget) > 0
        ? Number(orderTarget)
        : entry > 0
          ? +(entry * 1.08).toFixed(1)
          : 0;
    const t2 = matchedSetup?.targets?.[1] && matchedSetup.targets[1] > 0
      ? matchedSetup.targets[1]
      : risk > 0
        ? Math.max(+(entry + risk * 3).toFixed(1), t1 > 0 ? +(t1 + risk).toFixed(1) : 0)
        : t1 > 0
          ? +(t1 * 1.05).toFixed(1)
          : 0;
    const reward = entry > 0 && t1 > 0 && t1 > entry ? t1 - entry : 0;
    const rr = risk > 0 && reward > 0 ? reward / risk : null;
    return { entry, sl, t1, t2, rr, isSetup: Boolean(matchedSetup) };
  }, [matchedSetup, orderEntry, orderStop, orderTarget, activeStock?.ltp]);

  // Fetch live intraday + daily stock detail (decoupled from chartMode to avoid redundant refetches)
  const loadStockDetail = useCallback(async (sym: string, allowAutoFallback = false) => {
    if (!sym) return;
    setDetailLoading(true);
    try {
      const res = await fetch(`/api/live/stock/${encodeURIComponent(sym)}`);
      if (res.ok) {
        const data = (await res.json()) as LiveStockDeepDive;
        setStockDetail(data);
        if (allowAutoFallback) {
          if (
            (chartModeRef.current === 'intraday' ||
              chartModeRef.current === '5m' ||
              chartModeRef.current === '15m' ||
              chartModeRef.current === '1h') &&
            (!data.intradaySeries || data.intradaySeries.length < 2) &&
            data.dailyBars &&
            data.dailyBars.length >= 2
          ) {
            setChartMode('1D');
          } else if (
            (chartModeRef.current === '1D' ||
              chartModeRef.current === '1W' ||
              chartModeRef.current === '1M') &&
            (!data.dailyBars || data.dailyBars.length === 0) &&
            data.intradaySeries &&
            data.intradaySeries.length >= 2
          ) {
            setChartMode('5m');
          }
        }
      }
    } catch {
      // preserve prior chart data on transient error
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStockDetail(selectedSymbol, true);
    const timer = window.setInterval(() => void loadStockDetail(selectedSymbol, false), 30_000);
    return () => window.clearInterval(timer);
  }, [selectedSymbol, loadStockDetail]);

  // Fetch live official NEPSE L2 5-level Order Book Depth
  const loadDepth = useCallback(async (sym: string) => {
    if (!sym) return;
    setDepthLoading(true);
    try {
      const res = await fetch(`/api/live/depth/${encodeURIComponent(sym)}`);
      if (res.ok) {
        setDepth((await res.json()) as OrderBookDepthSnapshot);
      }
    } catch {
      // keep prior book on hiccup
    } finally {
      setDepthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDepth(selectedSymbol);
    const timer = window.setInterval(() => void loadDepth(selectedSymbol), 15_000);
    return () => window.clearInterval(timer);
  }, [selectedSymbol, loadDepth]);

  // Fetch catalysts + regulatory news
  useEffect(() => {
    let active = true;
    const loadIntel = async () => {
      setIntelLoading(true);
      try {
        const [catRes, regRes] = await Promise.allSettled([
          fetch('/api/intelligence/catalysts'),
          fetch('/api/regulatory/documents?limit=10'),
        ]);
        if (active && catRes.status === 'fulfilled' && catRes.value.ok) {
          setCatalysts((await catRes.value.json()) as CatalystCalendarResponse);
        }
        if (active && regRes.status === 'fulfilled' && regRes.value.ok) {
          const body = (await regRes.value.json()) as { documents?: RegulatoryDocLite[] };
          setRegDocs(Array.isArray(body.documents) ? body.documents : []);
        }
      } finally {
        if (active) setIntelLoading(false);
      }
    };
    void loadIntel();
    return () => {
      active = false;
    };
  }, []);

  // Fetch company-specific news & notices for the active ticker
  const loadCompanyNews = useCallback(async (sym: string) => {
    const cleanSym = sym.trim().toUpperCase();
    if (!cleanSym) return;
    setCompanyNewsLoading(true);
    try {
      const res = await fetch(`/api/trade-desk/company-risk-news/${encodeURIComponent(cleanSym)}?windowDays=30`);
      if (res.ok) {
        const body = (await res.json()) as {
          recentNews?: CompanyNewsLite[];
          regulatoryNotices?: CompanyRegNoticeLite[];
        };
        setCompanyNews(Array.isArray(body.recentNews) ? body.recentNews : []);
        setCompanyRegNotices(Array.isArray(body.regulatoryNotices) ? body.regulatoryNotices : []);
      } else {
        setCompanyNews([]);
        setCompanyRegNotices([]);
      }
    } catch {
      setCompanyNews([]);
      setCompanyRegNotices([]);
    } finally {
      setCompanyNewsLoading(false);
    }
  }, []);

  useEffect(() => {
    setCompanyNewsMsg(null);
    if (!selectedSymbol) {
      setCompanyNews([]);
      setCompanyRegNotices([]);
      return;
    }
    void loadCompanyNews(selectedSymbol);
  }, [selectedSymbol, loadCompanyNews]);

  const handleSyncCompanyNews = useCallback(async (sym: string) => {
    const cleanSym = sym.trim().toUpperCase();
    if (!cleanSym || companyNewsSyncing) return;
    setCompanyNewsSyncing(true);
    setCompanyNewsMsg(null);
    try {
      const res = await fetch('/api/knowledge-archive/scrape-company-news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: cleanSym,
          fetchArticles: true,
          maxArticlesToFetch: 6,
          distillWithAi: false,
          includeNepseAlpha: true,
          force: true,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setCompanyNewsMsg(err?.error || `Sync failed (${res.status})`);
      } else {
        await loadCompanyNews(cleanSym);
        setCompanyNewsMsg(`Synced ${cleanSym} news`);
      }
    } catch {
      setCompanyNewsMsg('Network error syncing news');
    } finally {
      setCompanyNewsSyncing(false);
    }
  }, [companyNewsSyncing, loadCompanyNews]);

  const tvActiveSymbol = (
    tvFullscreenOpen && tvCustomSymbol
      ? tvCustomSymbol
      : (activeStock?.symbol ?? selectedSymbol ?? '')
  ).trim().toUpperCase();

  // Fetch full NEPSE symbol directory once when fullscreen opens
  useEffect(() => {
    if (!tvFullscreenOpen || tvAllSymbols.length > 0) return;
    let cancelled = false;
    fetch('/api/symbols?equityOnly=false')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { symbols?: SymbolInfo[] } | SymbolInfo[] | null) => {
        if (cancelled || !json) return;
        const list = Array.isArray(json) ? json : Array.isArray(json.symbols) ? json.symbols : [];
        if (list.length > 0) setTvAllSymbols(list);
      })
      .catch(() => {
        // Fallback to snapshot.stocks
      });
    return () => {
      cancelled = true;
    };
  }, [tvFullscreenOpen, tvAllSymbols.length]);

  // Fetch full multi-year OHLCV history when Fullscreen TradingView TA mode is opened or symbol changes
  useEffect(() => {
    if (!tvFullscreenOpen) return;
    const sym = tvActiveSymbol;
    if (!sym || Object.prototype.hasOwnProperty.call(tvHistoryMap, sym)) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    setTvLoading(true);
    fetch(`/api/symbol/${encodeURIComponent(sym)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { history?: PriceRow[] } | null) => {
        if (cancelled) return;
        const hist = json && Array.isArray(json.history) ? json.history : [];
        setTvHistoryMap((prev) => ({ ...prev, [sym]: hist }));
      })
      .catch(() => {
        if (!cancelled) setTvHistoryMap((prev) => ({ ...prev, [sym]: [] }));
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (!cancelled) setTvLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tvFullscreenOpen, tvActiveSymbol, tvHistoryMap]);

  const isAnalyzerTf = chartMode === '1D' || chartMode === '1W' || chartMode === '1M';
  const activeSmcSymbol = tvFullscreenOpen && tvMode === 'smc'
    ? tvActiveSymbol
    : (activeStock?.symbol ?? selectedSymbol ?? '').trim().toUpperCase();
  const activeSmcTf: '1D' | '1W' | '1M' =
    tvFullscreenOpen && tvMode === 'smc'
      ? smcTf
      : isAnalyzerTf
        ? chartMode
        : '1D';

  // Fetch SMC AnalyzerChart data for inline 1D/1W/1M view OR fullscreen SMC tab
  useEffect(() => {
    const shouldFetch =
      (tvFullscreenOpen && tvMode === 'smc' && Boolean(tvActiveSymbol)) ||
      (smcInlineEnabled && isAnalyzerTf && Boolean(activeSmcSymbol));
    if (!shouldFetch) {
      setSmcLoading(false);
      return;
    }
    let cancelled = false;
    let timedOut = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 8000);
    setSmcLoading(true);
    setSmcError(null);
    const params = new URLSearchParams({ tf: activeSmcTf, strategy: 'All', sessionMode: 'all' });
    fetch(`/api/analyzer/${encodeURIComponent(activeSmcSymbol)}?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          let msg = `No historical ${activeSmcTf} SMC data found for ${activeSmcSymbol} (${res.status})`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) msg = errJson.error;
          } catch {
            // ignore parse failure
          }
          throw new Error(msg);
        }
        return (await res.json()) as AnalyzerResponse;
      })
      .then((json) => {
        if (cancelled) return;
        if (json && json.bars?.length) {
          setSmcAnalysis(json);
          setSmcError(null);
        } else {
          setSmcAnalysis(null);
          setSmcError(`No historical ${activeSmcTf} bars found for ${activeSmcSymbol}.`);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSmcAnalysis(null);
        if (timedOut) {
          setSmcError(`Timed out loading ${activeSmcTf} SMC Analyzer for ${activeSmcSymbol}. Click Retry.`);
        } else {
          setSmcError(err instanceof Error ? err.message : `Failed to load SMC Analyzer for ${activeSmcSymbol}.`);
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
        if (!cancelled) setSmcLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tvFullscreenOpen, tvMode, tvActiveSymbol, smcInlineEnabled, isAnalyzerTf, activeSmcSymbol, activeSmcTf, smcRetryTick]);

  // Esc key closes SMC fullscreen mode cleanly
  useEffect(() => {
    if (!tvFullscreenOpen || tvMode !== 'smc') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (smcSearchOpen) setSmcSearchOpen(false);
        else setTvFullscreenOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tvFullscreenOpen, tvMode, smcSearchOpen]);

  const tvSymbols = useMemo<SymbolInfo[]>(() => {
    const map = new Map<string, string>();
    for (const s of tvAllSymbols) {
      if (s.symbol) map.set(s.symbol.toUpperCase(), s.name || s.symbol);
    }
    for (const s of snapshot.stocks) {
      if (s.symbol) map.set(s.symbol.toUpperCase(), s.companyName || map.get(s.symbol.toUpperCase()) || s.symbol);
    }
    return Array.from(map.entries())
      .map(([symbol, name]) => ({ symbol, name }))
      .sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [tvAllSymbols, snapshot.stocks]);

  const handleTvSelectSymbol = useCallback(
    (rawSym: string) => {
      const sym = rawSym.trim().toUpperCase();
      if (!sym) return;
      setTvCustomSymbol(sym);
      if (snapshot.stocks.some((s) => s.symbol.toUpperCase() === sym)) {
        onSelectSymbol(sym);
      }
    },
    [snapshot.stocks, onSelectSymbol]
  );

  const smcFilteredSymbols = useMemo(() => {
    const q = smcSearch.trim().toLowerCase();
    if (!q) return tvSymbols.slice(0, 20);
    const exact: SymbolInfo[] = [];
    const starts: SymbolInfo[] = [];
    const contains: SymbolInfo[] = [];
    for (const s of tvSymbols) {
      const sym = s.symbol.toLowerCase();
      const name = (s.name || '').toLowerCase();
      if (sym === q) exact.push(s);
      else if (sym.startsWith(q)) starts.push(s);
      else if (sym.includes(q) || name.includes(q)) contains.push(s);
    }
    return [...exact, ...starts, ...contains].slice(0, 20);
  }, [tvSymbols, smcSearch]);

  const smcIndicatorData = useMemo(
    () => (smcAnalysis?.bars?.length ? computeWatchlistIndicators(smcAnalysis.bars) : null),
    [smcAnalysis?.bars]
  );

  const smcOverlays = useMemo<OverlayToggleState>(() => {
    if (smcPreset === 'clean') return FS_CLEAN_OVERLAYS;
    if (smcPreset === 'pa') return FS_PA_OVERLAYS;
    if (smcPreset === 'all') return FS_ALL_OVERLAYS;
    return FS_SMC_OVERLAYS;
  }, [smcPreset]);

  const showInlineSmc = Boolean(
    smcInlineEnabled &&
      isAnalyzerTf &&
      smcAnalysis &&
      smcAnalysis.symbol.toUpperCase() === activeSmcSymbol &&
      smcAnalysis.tf === chartMode &&
      smcAnalysis.bars.length > 0
  );

  const smcExtraPriceLines = useMemo<AnalyzerPriceLine[]>(() => {
    if (!showSetupOverlay) return [];
    const lines: AnalyzerPriceLine[] = [];
    if (effectiveLevels.entry > 0) {
      lines.push({ price: effectiveLevels.entry, title: 'ENTRY', color: '#0ea5e9', style: 'solid' });
    }
    if (effectiveLevels.sl > 0) {
      lines.push({ price: effectiveLevels.sl, title: 'SL', color: '#ef4444', style: 'dashed' });
    }
    if (effectiveLevels.t1 > 0) {
      lines.push({ price: effectiveLevels.t1, title: 'T1', color: '#10b981', style: 'dashed' });
    }
    if (effectiveLevels.t2 > 0) {
      lines.push({ price: effectiveLevels.t2, title: 'T2', color: '#059669', style: 'dotted' });
    }
    return lines;
  }, [showSetupOverlay, effectiveLevels.entry, effectiveLevels.sl, effectiveLevels.t1, effectiveLevels.t2]);

  const inlineSmcInd = useMemo<TechnicalIndicatorToggles>(
    () => ({
      ema20: showEmaOverlay,
      ema50: showEmaOverlay,
      ema200: false,
      bollinger: showBbOverlay,
      rsi: oscMode === 'rsi',
      macd: false,
      pivots: false,
    }),
    [showEmaOverlay, showBbOverlay, oscMode]
  );

  useEffect(() => {
    if (!showInlineSmc) return;
    const el = inlineSmcHostRef.current;
    if (!el) return;
    const update = () => {
      const h = el.clientHeight;
      if (h > 120) {
        const headerReserve = 34;
        const rsiReserve = inlineSmcInd.rsi ? 115 : 0;
        setInlineSmcHeight(Math.max(200, h - headerReserve - rsiReserve));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showInlineSmc, inlineSmcInd.rsi]);

  const tvFallbackHistory = useMemo<PriceRow[]>(() => {
    const bars = stockDetail?.dailyBars ?? [];
    if (bars.length === 0 || !tvActiveSymbol || activeStock?.symbol.toUpperCase() !== tvActiveSymbol) return [];
    const name = activeStock?.companyName || tvActiveSymbol;
    return bars.map((b, i) => {
      const prevClose = i > 0 ? bars[i - 1].close : b.open;
      return {
        date: b.date,
        symbol: tvActiveSymbol,
        name,
        conf: null,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        ltp: b.close,
        close_ltp: b.close,
        close_ltp_pct: null,
        vwap: null,
        volume: b.volume,
        prev_close: prevClose,
        turnover: b.turnover,
        trans: 0,
        diff: +(b.close - prevClose).toFixed(2),
        price_range: +(b.high - b.low).toFixed(2),
        diff_pct: b.diff_pct,
        range_pct: b.low > 0 ? +(((b.high - b.low) / b.low) * 100).toFixed(2) : null,
        vwap_pct: null,
        d120: null,
        d180: null,
        w52_high: null,
        w52_low: null,
      };
    });
  }, [stockDetail?.dailyBars, tvActiveSymbol, activeStock?.symbol, activeStock?.companyName]);

  const tvHistory = tvHistoryMap[tvActiveSymbol]?.length ? tvHistoryMap[tvActiveSymbol] : tvFallbackHistory;

  const tvLevels = useMemo<ChartLevel[]>(() => {
    const out: ChartLevel[] = [];
    if (activeStock?.symbol.toUpperCase() !== tvActiveSymbol) return out;
    if (tvShowSR && taData.r20 !== null) {
      out.push({ label: '20D Res', value: taData.r20, color: '#d97706' });
    }
    if (tvShowSR && taData.s20 !== null) {
      out.push({ label: '20D Sup', value: taData.s20, color: '#16a34a' });
    }
    if (effectiveLevels.entry > 0) {
      out.push({ label: 'Entry', value: effectiveLevels.entry, color: '#0ea5e9' });
    }
    if (effectiveLevels.sl > 0) {
      out.push({ label: 'SL', value: effectiveLevels.sl, color: '#ef4444' });
    }
    if (effectiveLevels.t1 > 0) {
      out.push({ label: 'T1', value: effectiveLevels.t1, color: '#10b981' });
    }
    if (effectiveLevels.t2 > 0) {
      out.push({ label: 'T2', value: effectiveLevels.t2, color: '#059669' });
    }
    return out;
  }, [tvShowSR, activeStock?.symbol, tvActiveSymbol, taData.r20, taData.s20, effectiveLevels.entry, effectiveLevels.sl, effectiveLevels.t1, effectiveLevels.t2]);

  // Build sorted sectors for strip & heat matrix
  const nepseDayPct = snapshot.summary.nepseIndex?.perChange ?? 0;
  const allSectors = useMemo(() => {
    return [...snapshot.sectorRotations].sort((a, b) => b.turnover - a.turnover);
  }, [snapshot.sectorRotations]);

  const heatSectors = useMemo(() => {
    const arr = [...snapshot.sectorRotations];
    if (sectorSort === 'rs') {
      arr.sort((a, b) => {
        const rsA = (a.indexChangePct ?? a.avgChangePct) - nepseDayPct;
        const rsB = (b.indexChangePct ?? b.avgChangePct) - nepseDayPct;
        return rsB - rsA;
      });
    } else if (sectorSort === 'change') {
      arr.sort(
        (a, b) => (b.indexChangePct ?? b.avgChangePct) - (a.indexChangePct ?? a.avgChangePct)
      );
    } else {
      arr.sort((a, b) => b.turnover - a.turnover);
    }
    return arr;
  }, [snapshot.sectorRotations, sectorSort, nepseDayPct]);

  const sectorIndexMap = useMemo(() => {
    const m = new Map<string, LiveTerminalSnapshot['summary']['sectorIndices'][number]>();
    for (const si of snapshot.summary.sectorIndices ?? []) m.set(si.sector, si);
    return m;
  }, [snapshot.summary.sectorIndices]);

  // Fetch mutual fund top holding signals for inline MF badges
  useEffect(() => {
    fetch('/api/mutual-funds/signals')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (body?.signals) setMfSignals(body.signals as Record<string, StockMutualFundSignal>);
      })
      .catch(() => null);
  }, []);

  const liveSetupMap = useMemo(() => {
    const m = new Map<string, NonNullable<LiveSetupsResponse['setups']>[number]>();
    for (const s of setupsData?.setups ?? []) {
      if (!m.has(s.symbol)) m.set(s.symbol, s);
    }
    return m;
  }, [setupsData?.setups]);

  const proSetupMap = useMemo(() => {
    const m = new Map<string, NonNullable<ProAlphaOverviewResponse['setups']>[number]>();
    for (const s of proAlpha?.setups ?? []) m.set(s.symbol, s);
    return m;
  }, [proAlpha?.setups]);

  const washAlertMap = useMemo(() => {
    const m = new Map<string, NonNullable<ProAlphaOverviewResponse['washAlerts']>[number]>();
    for (const w of proAlpha?.washAlerts ?? []) m.set(w.symbol, w);
    return m;
  }, [proAlpha?.washAlerts]);

  const breakoutClassificationMap = useMemo(() => {
    const m = new Map<string, BreakoutTrendRead>();
    for (const s of snapshot.stocks) {
      const wash = washAlertMap.get(s.symbol);
      m.set(
        s.symbol,
        classifyBreakoutAndTrend(
          s,
          liveSetupMap.get(s.symbol),
          proSetupMap.get(s.symbol),
          wash?.riskVerdict === 'Severe Artificial Churn'
        )
      );
    }
    return m;
  }, [snapshot.stocks, liveSetupMap, proSetupMap, washAlertMap]);

  const buyReadyCount = useMemo(() => {
    let cnt = 0;
    for (const s of snapshot.stocks) {
      if (selectedSector !== 'ALL' && s.sector !== selectedSector) continue;
      if (breakoutClassificationMap.get(s.symbol)?.buyable) cnt += 1;
    }
    return cnt;
  }, [snapshot.stocks, selectedSector, breakoutClassificationMap]);

  // Scoped stocks for left SYMBOL · SETUP scanner & movers table
  const moverRows = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    let list = snapshot.stocks.filter((s) => s.ltp > 0);
    if (selectedSector && selectedSector !== 'ALL') {
      const filtered = list.filter((s) => s.sector === selectedSector);
      if (filtered.length > 0) list = filtered;
    }
    if (q) {
      list = list.filter(
        (s) => s.symbol.includes(q) || s.companyName.toUpperCase().includes(q)
      );
    }
    if (moverTab === 'watchlist') {
      return [...list]
        .filter((s) => watchlistSet.has(s.symbol))
        .sort((a, b) => b.turnover - a.turnover)
        .slice(0, 80);
    }

    list = list.filter((s) => s.volume > 0 && s.turnover >= 200_000);

    switch (moverTab) {
      case 'alpha':
      case 'trending':
        return [...list]
          .sort(
            (a, b) =>
              b.compositeOpportunityScore - a.compositeOpportunityScore ||
              b.turnover - a.turnover
          )
          .slice(0, 80);
      case 'buy_ready':
        return [...list]
          .filter((s) => {
            const cls = breakoutClassificationMap.get(s.symbol);
            if (!cls?.buyable) return false;
            if (breakoutHorizon === '60d') return cls.horizon === '60d';
            if (breakoutHorizon === '20d') return cls.horizon === '20d' || cls.horizon === '60d';
            if (breakoutHorizon === 'coil') return cls.horizon === 'coil';
            return true;
          })
          .sort((a, b) => {
            const ca = breakoutClassificationMap.get(a.symbol)?.rankTier ?? 0;
            const cb = breakoutClassificationMap.get(b.symbol)?.rankTier ?? 0;
            if (cb !== ca) return cb - ca;
            return b.rvol - a.rvol || b.turnover - a.turnover;
          })
          .slice(0, 80);
      case 'rvol':
        return [...list]
          .filter((s) => s.rvol >= 1.3)
          .sort((a, b) => b.rvol - a.rvol || b.turnover - a.turnover)
          .slice(0, 80);
      case 'vwap':
        return [...list]
          .filter((s) => s.vwap !== null && s.ltp >= s.vwap && s.changePct > 0)
          .sort(
            (a, b) =>
              b.directionalPressureScore - a.directionalPressureScore || b.rvol - a.rvol
          )
          .slice(0, 80);
      case 'circuit':
        return [...list]
          .filter((s) => Math.abs(s.changePct) >= 5.0)
          .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || b.turnover - a.turnover)
          .slice(0, 80);
      case 'gainers':
        return [...list].sort((a, b) => b.changePct - a.changePct).slice(0, 80);
      case 'losers':
        return [...list].sort((a, b) => a.changePct - b.changePct).slice(0, 80);
      case 'turnover':
        return [...list].sort((a, b) => b.turnover - a.turnover).slice(0, 80);
      case 'volume':
        return [...list].sort((a, b) => b.volume - a.volume).slice(0, 80);
      case 'transactions':
        return [...list].sort((a, b) => b.transactions - a.transactions).slice(0, 80);
    }
  }, [
    snapshot.stocks,
    selectedSector,
    searchQuery,
    moverTab,
    breakoutHorizon,
    watchlistSet,
    breakoutClassificationMap,
  ]);

  // Terminal keyboard navigation: '/' focuses scanner search, ArrowUp/Down steps symbols
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === '/' && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !inInput && moverRows.length > 0) {
        e.preventDefault();
        const idx = Math.max(0, moverRows.findIndex((r) => r.symbol === activeStock?.symbol));
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % moverRows.length
            : (idx - 1 + moverRows.length) % moverRows.length;
        onSelectSymbol(moverRows[nextIdx].symbol);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moverRows, activeStock?.symbol, onSelectSymbol]);

  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeStock?.symbol]);

  // Render interactive lightweight-charts inside Center Pane (skipped when inline SMC AnalyzerChart is active)
  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || showInlineSmc) {
      if (chartApiRef.current) {
        chartApiRef.current.remove();
        chartApiRef.current = null;
      }
      return;
    }

    const cleanup = () => {
      if (chartApiRef.current) {
        chartApiRef.current.remove();
        chartApiRef.current = null;
      }
    };

    cleanup();

    const width = Math.max(220, el.clientWidth);
    const height = Math.max(160, el.clientHeight);
    const chart = createChart(el, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: theme.chartBg },
        textColor: theme.chartText,
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: theme.chartGrid },
        horzLines: { color: theme.chartGrid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: theme.chartBorder,
        scaleMargins: { top: 0.08, bottom: 0.24 },
      },
      timeScale: {
        borderColor: theme.chartBorder,
        timeVisible: isIntradayTimeframe(chartMode) || chartMode === 'nepse',
        secondsVisible: false,
      },
      handleScroll: true,
      handleScale: true,
    });
    chartApiRef.current = chart;

    const upColor = theme.isDark ? '#10b981' : '#059669';
    const downColor = theme.isDark ? '#f43f5e' : '#e11d48';

    if (chartMode === 'nepse') {
      const pts = snapshot.pulses.filter((p) => p.nepseIndex !== null && p.nepseIndex > 0);
      const lineData: LineData[] = [];
      const volData: HistogramData[] = [];
      const seen = new Set<number>();
      pts.forEach((p, idx) => {
        const t = parseTimeLabelToSec(p.timeLabel, idx) as number;
        if (seen.has(t)) return;
        seen.add(t);
        lineData.push({ time: t as Time, value: p.nepseIndex as number });
        volData.push({
          time: t as Time,
          value: Math.max(0, p.turnoverDelta),
          color: theme.isDark ? 'rgba(56,189,248,0.35)' : 'rgba(2,132,199,0.3)',
        });
      });
      const isPos = (snapshot.summary.nepseIndex?.perChange ?? 0) >= 0;
      const area = chart.addSeries(AreaSeries, {
        lineColor: isPos ? upColor : downColor,
        topColor: isPos ? 'rgba(16,185,129,0.25)' : 'rgba(244,63,94,0.25)',
        bottomColor: isPos ? 'rgba(16,185,129,0.01)' : 'rgba(244,63,94,0.01)',
        lineWidth: 2,
      });
      area.setData(lineData);
      const vol = chart.addSeries(HistogramSeries, {
        priceScaleId: '',
        priceFormat: { type: 'volume' },
      });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      vol.setData(volData);

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || !param.seriesData) {
          setHoverText(null);
          return;
        }
        const point = param.seriesData.get(area) as { value?: number } | undefined;
        if (point?.value !== undefined) {
          setHoverText(`NEPSE ${formatNum(point.value, 2)}`);
        }
      });
    } else if (isCandleTimeframe(chartMode) && activeOhlcvBars.length > 0) {
      const baseCandles: CandlestickData[] = activeOhlcvBars.map((bar) => ({
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }));
      const displayCandles =
        chartStyle === 'heikin' ? toHeikinAshiCandles(baseCandles) : baseCandles;
      const volData: HistogramData[] = activeOhlcvBars.map((bar) => ({
        time: bar.time,
        value: bar.volume,
        color:
          bar.close >= bar.open
            ? theme.isDark
              ? 'rgba(16,185,129,0.35)'
              : 'rgba(5,150,105,0.3)'
            : theme.isDark
              ? 'rgba(244,63,94,0.35)'
              : 'rgba(225,29,72,0.3)',
      }));
      const candleLabelByTime = new Map<string, string>();
      for (const b of activeOhlcvBars) candleLabelByTime.set(String(b.time), b.label);

      const lastUp =
        displayCandles.length > 0 &&
        displayCandles[displayCandles.length - 1].close >=
          displayCandles[displayCandles.length - 1].open;

      let mainSeries: ReturnType<IChartApi['addSeries']>;
      if (chartStyle === 'bars') {
        const barSeries = chart.addSeries(BarSeries, {
          upColor,
          downColor,
          openVisible: true,
          thinBars: false,
        });
        barSeries.setData(baseCandles as BarData[]);
        mainSeries = barSeries;
      } else if (chartStyle === 'area') {
        const areaSeries = chart.addSeries(AreaSeries, {
          lineColor: lastUp ? upColor : downColor,
          topColor: lastUp ? 'rgba(16,185,129,0.24)' : 'rgba(244,63,94,0.24)',
          bottomColor: lastUp ? 'rgba(16,185,129,0.01)' : 'rgba(244,63,94,0.01)',
          lineWidth: 2,
        });
        areaSeries.setData(baseCandles.map((c) => ({ time: c.time, value: c.close })));
        mainSeries = areaSeries;
      } else if (chartStyle === 'line') {
        const lineSeries = chart.addSeries(LineSeries, {
          color: lastUp ? upColor : downColor,
          lineWidth: 2,
        });
        lineSeries.setData(baseCandles.map((c) => ({ time: c.time, value: c.close })));
        mainSeries = lineSeries;
      } else {
        const isHollow = chartStyle === 'hollow';
        const cSeries = chart.addSeries(CandlestickSeries, {
          upColor: isHollow ? 'rgba(0,0,0,0)' : upColor,
          downColor,
          wickUpColor: upColor,
          wickDownColor: downColor,
          borderVisible: isHollow,
          borderUpColor: upColor,
          borderDownColor: downColor,
        });
        cSeries.setData(displayCandles);
        mainSeries = cSeries;
      }

      if (isIntradayTimeframe(chartMode)) {
        if (activeStock?.prevClose && activeStock.prevClose > 0) {
          mainSeries.createPriceLine({
            price: activeStock.prevClose,
            color: theme.isDark ? '#64748b' : '#94a3b8',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'Prev',
          });
        }
        if (activeStock?.vwap && activeStock.vwap > 0) {
          mainSeries.createPriceLine({
            price: activeStock.vwap,
            color: '#f59e0b',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'VWAP',
          });
        }
      }

      if (showEmaOverlay) {
        if (taData.ema20.length > 0) {
          const s20 = chart.addSeries(LineSeries, {
            color: '#f59e0b',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: true,
            title: 'E20',
          });
          s20.setData(taData.ema20);
        }
        if (taData.ema50.length > 0) {
          const s50 = chart.addSeries(LineSeries, {
            color: '#38bdf8',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: true,
            title: 'E50',
          });
          s50.setData(taData.ema50);
        }
      }

      if (showBbOverlay && taData.bb.upper.length > 0) {
        const bbUp = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbUp.setData(taData.bb.upper);
        const bbLo = chart.addSeries(LineSeries, {
          color: 'rgba(148, 163, 184, 0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbLo.setData(taData.bb.lower);
      }

      if (showSrOverlay) {
        if (taData.r20 !== null && taData.r20 > 0) {
          mainSeries.createPriceLine({
            price: taData.r20,
            color: '#fbbf24',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'R20',
          });
        }
        if (taData.s20 !== null && taData.s20 > 0) {
          mainSeries.createPriceLine({
            price: taData.s20,
            color: '#94a3b8',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'S20',
          });
        }
      }

      if (showSetupOverlay) {
        if (effectiveLevels.entry > 0) {
          mainSeries.createPriceLine({
            price: effectiveLevels.entry,
            color: '#38bdf8',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'ENTRY',
          });
        }
        if (effectiveLevels.sl > 0) {
          mainSeries.createPriceLine({
            price: effectiveLevels.sl,
            color: '#f43f5e',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          });
        }
        if (effectiveLevels.t1 > 0) {
          mainSeries.createPriceLine({
            price: effectiveLevels.t1,
            color: '#10b981',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'T1',
          });
        }
        if (effectiveLevels.t2 > 0) {
          mainSeries.createPriceLine({
            price: effectiveLevels.t2,
            color: '#34d399',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'T2',
          });
        }
      }

      const vol = chart.addSeries(HistogramSeries, {
        priceScaleId: '',
        priceFormat: { type: 'volume' },
      });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
      vol.setData(volData);

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || !param.seriesData) {
          setHoverText(null);
          return;
        }
        const rawPt = param.seriesData.get(mainSeries) as Partial<CandlestickData & { value?: number }> | undefined;
        const lbl = candleLabelByTime.get(String(param.time)) ?? String(param.time);
        if (rawPt && typeof rawPt.open === 'number' && typeof rawPt.close === 'number') {
          setHoverText(
            `${lbl}  O ${formatNum(rawPt.open, 1)}  H ${formatNum(rawPt.high ?? rawPt.close, 1)}  L ${formatNum(rawPt.low ?? rawPt.close, 1)}  C ${formatNum(rawPt.close, 1)}`
          );
        } else if (rawPt && typeof rawPt.value === 'number') {
          setHoverText(`${lbl}  C ${formatNum(rawPt.value, 1)}`);
        }
      });
    } else if (!isCandleTimeframe(chartMode)) {
      // Live Intraday tick series
      const raw = stockDetail?.intradaySeries ?? [];
      const lineData: LineData[] = [];
      const volData: HistogramData[] = [];
      const seen = new Set<number>();
      raw.forEach((pt, idx) => {
        const t = parseTimeLabelToSec(pt.timeLabel, idx) as number;
        if (seen.has(t)) return;
        seen.add(t);
        lineData.push({ time: t as Time, value: pt.ltp });
        volData.push({
          time: t as Time,
          value: Math.max(0, pt.volumeDelta),
          color: theme.isDark ? 'rgba(56,189,248,0.35)' : 'rgba(2,132,199,0.28)',
        });
      });

      const isUp = (activeStock?.changePct ?? 0) >= 0;
      const tickSeries =
        chartStyle === 'line'
          ? chart.addSeries(LineSeries, {
              color: isUp ? upColor : downColor,
              lineWidth: 2,
            })
          : chart.addSeries(AreaSeries, {
              lineColor: isUp ? upColor : downColor,
              topColor: isUp ? 'rgba(16,185,129,0.24)' : 'rgba(244,63,94,0.24)',
              bottomColor: isUp ? 'rgba(16,185,129,0.01)' : 'rgba(244,63,94,0.01)',
              lineWidth: 2,
            });
      tickSeries.setData(lineData);

      if (activeStock?.prevClose && activeStock.prevClose > 0) {
        tickSeries.createPriceLine({
          price: activeStock.prevClose,
          color: theme.isDark ? '#64748b' : '#94a3b8',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'Prev',
        });
      }
      if (activeStock?.vwap && activeStock.vwap > 0) {
        tickSeries.createPriceLine({
          price: activeStock.vwap,
          color: '#f59e0b',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'VWAP',
        });
      }
      if (showSrOverlay) {
        if (taData.r20 !== null && taData.r20 > 0) {
          tickSeries.createPriceLine({
            price: taData.r20,
            color: '#fbbf24',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'RES',
          });
        }
        if (taData.s20 !== null && taData.s20 > 0) {
          tickSeries.createPriceLine({
            price: taData.s20,
            color: '#94a3b8',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'SUP',
          });
        }
      }
      if (showSetupOverlay) {
        if (effectiveLevels.entry > 0) {
          tickSeries.createPriceLine({
            price: effectiveLevels.entry,
            color: '#38bdf8',
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'ENTRY',
          });
        }
        if (effectiveLevels.sl > 0) {
          tickSeries.createPriceLine({
            price: effectiveLevels.sl,
            color: '#f43f5e',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          });
        }
        if (effectiveLevels.t1 > 0) {
          tickSeries.createPriceLine({
            price: effectiveLevels.t1,
            color: '#10b981',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'T1',
          });
        }
        if (effectiveLevels.t2 > 0) {
          tickSeries.createPriceLine({
            price: effectiveLevels.t2,
            color: '#34d399',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'T2',
          });
        }
      }

      const vol = chart.addSeries(HistogramSeries, {
        priceScaleId: '',
        priceFormat: { type: 'volume' },
      });
      vol.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
      vol.setData(volData);

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || !param.seriesData) {
          setHoverText(null);
          return;
        }
        const pt = param.seriesData.get(tickSeries) as { value?: number } | undefined;
        if (pt?.value !== undefined) {
          setHoverText(`${activeStock?.symbol ?? ''} LTP Rs ${formatNum(pt.value, 1)}`);
        }
      });
    }

    chart.timeScale().fitContent();

    let rafId = 0;
    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const w = Math.max(180, Math.floor(entry.contentRect.width));
      const h = Math.max(140, Math.floor(entry.contentRect.height));
      if (w === lastW && h === lastH) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        lastW = w;
        lastH = h;
        chart.applyOptions({ width: w, height: h });
      });
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      cleanup();
    };
  }, [
    chartMode,
    chartStyle,
    activeOhlcvBars,
    stockDetail,
    snapshot.pulses,
    snapshot.summary.nepseIndex?.perChange,
    activeStock?.symbol,
    activeStock?.prevClose,
    activeStock?.vwap,
    activeStock?.changePct,
    showEmaOverlay,
    showSetupOverlay,
    showBbOverlay,
    showSrOverlay,
    taData,
    effectiveLevels,
    theme,
    showInlineSmc,
  ]);

  // Synchronized Lower Oscillator Sub-Chart (ADX/+DI/-DI default ON, or RSI 14)
  useEffect(() => {
    const el = oscContainerRef.current;
    if (!el || showInlineSmc || !isCandleTimeframe(chartMode) || oscMode === 'off' || taData.candles.length < 15) {
      if (oscChartApiRef.current) {
        oscChartApiRef.current.remove();
        oscChartApiRef.current = null;
      }
      return;
    }

    const cleanup = () => {
      if (oscChartApiRef.current) {
        oscChartApiRef.current.remove();
        oscChartApiRef.current = null;
      }
    };
    cleanup();

    const width = Math.max(220, el.clientWidth);
    const height = Math.max(60, el.clientHeight);
    const oscChart = createChart(el, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: theme.chartBg },
        textColor: theme.chartText,
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 9,
      },
      grid: {
        vertLines: { color: theme.chartGrid },
        horzLines: { color: theme.chartGrid },
      },
      rightPriceScale: {
        borderColor: theme.chartBorder,
        scaleMargins: { top: 0.14, bottom: 0.12 },
      },
      timeScale: {
        borderColor: theme.chartBorder,
        visible: false,
      },
      handleScroll: false,
      handleScale: false,
    });
    oscChartApiRef.current = oscChart;

    if (oscMode === 'adx') {
      const sPlus = oscChart.addSeries(LineSeries, {
        color: '#10b981',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sPlus.setData(taData.plusDiSeries);
      const sMinus = oscChart.addSeries(LineSeries, {
        color: '#f43f5e',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      sMinus.setData(taData.minusDiSeries);
      const sAdx = oscChart.addSeries(LineSeries, {
        color: '#f59e0b',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'ADX',
      });
      sAdx.setData(taData.adxSeries);
      sAdx.createPriceLine({
        price: 25,
        color: 'rgba(245, 158, 11, 0.45)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      });
    } else if (oscMode === 'rsi') {
      const sRsi = oscChart.addSeries(LineSeries, {
        color: '#38bdf8',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        title: 'RSI',
      });
      sRsi.setData(taData.rsiSeries);
      sRsi.createPriceLine({
        price: 70,
        color: 'rgba(244, 63, 94, 0.5)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      });
      sRsi.createPriceLine({
        price: 30,
        color: 'rgba(16, 185, 129, 0.5)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: '',
      });
    }

    oscChart.timeScale().fitContent();

    let rafId = 0;
    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const w = Math.max(180, Math.floor(entry.contentRect.width));
      const h = Math.max(58, Math.floor(entry.contentRect.height));
      if (w === lastW && h === lastH) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        lastW = w;
        lastH = h;
        oscChart.applyOptions({ width: w, height: h });
      });
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      cleanup();
    };
  }, [chartMode, oscMode, taData, theme, showInlineSmc]);

  // Live L2 max depth quantity for horizontal bars
  const maxDepthQty = useMemo(() => {
    if (!depth) return 1;
    return Math.max(
      1,
      ...depth.bids.map((b) => b.quantity),
      ...depth.asks.map((a) => a.quantity)
    );
  }, [depth]);

  // Intel feed items (active company news + real DB catalysts + notices + regulatory docs + fiscal deadlines)
  const activeSymUpper = (activeStock?.symbol ?? selectedSymbol ?? '').toUpperCase();
  const intelItems = useMemo(() => {
    type IntelItem = {
      id: string;
      tag: string;
      symbol?: string;
      title: string;
      meta: string;
      url?: string | null;
      sentiment?: 'bull' | 'bear' | 'neut';
      isCompanyNews?: boolean;
    };
    const items: IntelItem[] = [];
    const seenTitle = new Set<string>();
    const pushItem = (it: IntelItem) => {
      const key = `${it.symbol ?? ''}|${it.title.trim().toLowerCase()}`;
      if (!it.title.trim() || seenTitle.has(key)) return;
      seenTitle.add(key);
      items.push(it);
    };

    const toSent = (raw?: string): 'bull' | 'bear' | 'neut' => {
      const s = (raw ?? '').toLowerCase();
      if (s === 'bullish' || s === 'positive') return 'bull';
      if (s === 'bearish' || s === 'negative') return 'bear';
      return 'neut';
    };

    // 1. Active company news first so user sees ticker news immediately
    for (const n of companyNews) {
      pushItem({
        id: `cn-${n.id}`,
        tag: (n.category && n.category.length <= 10 ? n.category : 'NEWS').toUpperCase().slice(0, 8),
        symbol: activeSymUpper || undefined,
        title: n.title,
        meta: [n.date || 'Recent', n.sourcePortal || 'ShareSansar', n.summary ? n.summary.slice(0, 90) : ''].filter(Boolean).join(' · '),
        url: n.url,
        sentiment: toSent(n.sentimentBias),
        isCompanyNews: true,
      });
    }

    // 2. Company-specific regulatory notices
    for (const rn of companyRegNotices) {
      pushItem({
        id: `crn-${rn.id}`,
        tag: (rn.agency || 'NOTICE').toUpperCase().slice(0, 8),
        symbol: activeSymUpper || undefined,
        title: rn.title,
        meta: [rn.date || 'Notice', rn.impact || ''].filter(Boolean).join(' · '),
        url: rn.url,
        isCompanyNews: true,
      });
    }

    // 3. Corporate actions (all or filtered to active ticker)
    for (const ca of catalysts?.corporateActions ?? []) {
      const caSym = (ca.symbol || '').toUpperCase();
      if (intelScope === 'symbol' && activeSymUpper && caSym !== activeSymUpper) continue;
      const bits: string[] = [];
      if (ca.bonusPct) bits.push(`${ca.bonusPct}% Bonus`);
      if (ca.cashPct) bits.push(`${ca.cashPct}% Cash`);
      if (ca.rightRatioPct) bits.push(`${ca.rightRatioPct}% Right`);
      if (ca.bookClosureDate) bits.push(`BC ${ca.bookClosureDate}`);
      pushItem({
        id: `ca-${ca.id}`,
        tag: String(ca.actionType || 'Action').toUpperCase().slice(0, 8),
        symbol: ca.symbol,
        title: ca.headline || `${ca.symbol} ${ca.actionType}`,
        meta: bits.join(' · ') || ca.status || ca.sourceLabel,
        url: ca.sourceUrl,
      });
    }

    if (intelScope === 'all') {
      for (const n of catalysts?.recentNotices ?? []) {
        pushItem({
          id: `nt-${n.id}`,
          tag: (n.agency || 'NOTICE').slice(0, 8),
          symbol: n.symbols?.[0],
          title: n.title,
          meta: n.publishedDate || n.impact,
          url: n.url,
        });
      }
      for (const doc of regDocs) {
        if (!doc.title) continue;
        pushItem({
          id: `reg-${doc.id}`,
          tag: (doc.agency || 'REG').slice(0, 8),
          symbol: doc.symbols?.[0],
          title: doc.title,
          meta: doc.publishedDate || 'Regulatory',
          url: doc.url,
        });
      }
      for (const fd of catalysts?.fiscalDeadlines ?? []) {
        pushItem({
          id: `fd-${fd.id}`,
          tag: 'FISCAL',
          title: fd.title,
          meta: fd.date ? `Due ${fd.date}` : `${fd.daysRemaining}d left`,
        });
      }
    } else {
      for (const n of catalysts?.recentNotices ?? []) {
        if (!activeSymUpper || !n.symbols?.some((s) => s.toUpperCase() === activeSymUpper)) continue;
        pushItem({
          id: `nt-${n.id}`,
          tag: (n.agency || 'NOTICE').slice(0, 8),
          symbol: n.symbols?.[0],
          title: n.title,
          meta: n.publishedDate || n.impact,
          url: n.url,
        });
      }
      for (const doc of regDocs) {
        if (!doc.title || !activeSymUpper || !doc.symbols?.some((s) => s.toUpperCase() === activeSymUpper)) continue;
        pushItem({
          id: `reg-${doc.id}`,
          tag: (doc.agency || 'REG').slice(0, 8),
          symbol: doc.symbols?.[0],
          title: doc.title,
          meta: doc.publishedDate || 'Regulatory',
          url: doc.url,
        });
      }
    }

    return items.slice(0, 40);
  }, [catalysts, regDocs, companyNews, companyRegNotices, intelScope, activeSymUpper]);

  // SEBON fee-aware quick paper ticket preview
  const ticketCalc = useMemo(() => {
    const qty = Math.max(0, Math.floor(Number(orderQty) || 0));
    const entry = Number(orderEntry) || 0;
    const stop = Number(orderStop) || 0;
    const target = Number(orderTarget) || 0;
    if (qty <= 0 || entry <= 0) {
      return null;
    }
    const buy = calcNepseBuyCost(qty, entry, 0);
    const be = solvePriceForNetProceeds(qty, buy.total, 0.075, buy.total);
    const tp = target > 0 ? calcNepseSellProceeds(qty, target, buy.total, 0, 0.075) : null;
    const sl = stop > 0 ? calcNepseSellProceeds(qty, stop, buy.total, 0, 0.075) : null;
    const risk = sl ? Math.max(0, buy.total - sl.netReceivable) : 0;
    const reward = tp ? tp.netProfit : 0;
    const netRr = risk > 0 && reward > 0 ? reward / risk : null;
    return { qty, entry, stop, target, buy, be, tp, sl, netRr };
  }, [orderQty, orderEntry, orderStop, orderTarget]);

  const handleQuickBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStock || !ticketCalc || ticketCalc.qty <= 0) return;
    setSubmittingBuy(true);
    setTicketMsg(null);
    try {
      const res = await fetch('/api/live/paper/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: activeStock.symbol,
          companyName: activeStock.companyName,
          sector: activeStock.sector,
          shares: ticketCalc.qty,
          entryPrice: ticketCalc.entry,
          stopLoss: ticketCalc.stop > 0 ? ticketCalc.stop : +(ticketCalc.entry * 0.96).toFixed(1),
          targets: ticketCalc.target > 0 ? [ticketCalc.target] : [+(ticketCalc.entry * 1.08).toFixed(1)],
          setupType: matchedSetup?.signalType ?? 'Manual',
          confirmationTier: matchedSetup?.confirmationTier ?? 'Manual',
          notes: `Bloomberg Terminal Ticket (${activeStock.symbol})`,
          tags: ['Terminal', activeStock.sector],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setTicketMsg({
        ok: true,
        text: `Bought ${ticketCalc.qty} ${activeStock.symbol} @ ${ticketCalc.entry.toFixed(1)}`,
      });
      onRefreshPaper();
      setDockTab('paper');
    } catch (err) {
      setTicketMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Order failed',
      });
    } finally {
      setSubmittingBuy(false);
    }
  };

  const handleClosePos = async (posId: string, sym: string) => {
    setClosingPosId(posId);
    try {
      const res = await fetch(`/api/live/paper/close/${encodeURIComponent(posId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exitReason: 'Manual Exit' }),
      });
      if (res.ok) {
        setTicketMsg({ ok: true, text: `Closed ${sym} at market LTP` });
        onRefreshPaper();
      }
    } finally {
      setClosingPosId(null);
    }
  };

  const triggerVerifyWeb = (sym: string) => {
    window.dispatchEvent(new CustomEvent('nepse-verify-symbol', { detail: { symbol: sym } }));
  };

  const panelBg = theme.isDark ? 'bg-[#06090f]' : 'bg-white';
  const gridLineBg = theme.isDark ? 'bg-[#1f293b]' : 'bg-slate-300/80';
  const headerStripBg = theme.isDark ? 'bg-black' : 'bg-slate-100';

  const buyPct = useMemo(() => {
    if (!depth) return 50;
    const total = depth.totalBuyQty + depth.totalSellQty;
    return total > 0 ? (depth.totalBuyQty / total) * 100 : 50;
  }, [depth]);

  const unackedAlerts = useMemo(
    () => snapshot.alerts.filter((a) => !a.acknowledged).length,
    [snapshot.alerts]
  );

  return (
    <div className={`flex-1 min-h-0 flex flex-col gap-px ${gridLineBg} border-t ${theme.border}`}>
      {/* SECTOR TICKER RIBBON — All sectors cleanly visible in 1 tight strip */}
      <div
        className={`shrink-0 flex items-center gap-1 px-2 py-1 overflow-x-auto no-scrollbar ${headerStripBg}`}
        role="toolbar"
        aria-label="NEPSE Sector Filters"
      >
        <button
          type="button"
          onClick={() => onFilterSector('ALL')}
          className={`px-1.5 py-0.5 text-[10px] font-mono font-bold whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
            selectedSector === 'ALL'
              ? theme.activeChip
              : `${theme.subSurface} ${theme.mutedText} hover:text-amber-300`
          }`}
        >
          ALL ({snapshot.stocks.filter((s) => s.volume > 0).length})
        </button>
        {allSectors.map((sec) => {
          const pct = sec.indexChangePct ?? sec.avgChangePct;
          const active = selectedSector === sec.sector;
          return (
            <button
              key={sec.sector}
              type="button"
              onClick={() => onFilterSector(active ? 'ALL' : sec.sector)}
              title={`${sec.sector}: ${formatPct(pct, true)} | Turn ${formatCrore(sec.turnover)} Cr (${sec.currentSharePct.toFixed(1)}%)`}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono tabular-nums whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                active
                  ? theme.activeChip
                  : theme.isDark
                    ? 'border-[#1f293b] bg-[#020408] hover:bg-[#0e1624] hover:border-amber-500/40'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <span className={active ? 'text-black font-bold' : theme.bodyText}>
                {shortSectorName(sec.sector)}
              </span>
              <span className={active ? 'text-black font-bold' : pct >= 0 ? theme.positiveText : theme.negativeText}>
                {formatPct(pct, true)}
              </span>
            </button>
          );
        })}
      </div>

      {/* MAIN 3-COLUMN BLOOMBERG HAIRLINE SPLIT GRID */}
      <div className={`flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 xl:grid-cols-[minmax(280px,3.2fr)_minmax(0,5.8fr)_minmax(240px,3fr)] gap-px ${gridLineBg} overflow-y-auto lg:overflow-hidden`}>
        {/* ═══════════════ LEFT PANE: MOVERS + SECTOR MATRIX ═══════════════ */}
        <section className={`min-w-0 overflow-hidden lg:col-span-4 xl:col-span-1 min-h-[520px] lg:min-h-0 flex flex-col gap-px ${gridLineBg}`}>
          {/* Top 64%: Unified Classic Desk Setup Scanner + Market Movers */}
          <div className={`flex-[64] min-h-0 flex flex-col ${panelBg}`}>
            <div className={`shrink-0 px-2 py-1 border-b ${theme.border} ${headerStripBg} flex items-center justify-between gap-1.5`}>
              <div className="relative flex-1 flex items-center min-w-0">
                <Search className={`w-3 h-3 absolute left-1.5 pointer-events-none ${theme.subtleText}`} />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value.toUpperCase())}
                  placeholder="Ticker or company (/)..."
                  aria-label="Filter terminal scanner symbols"
                  className={`w-full pl-5 pr-1.5 py-0.5 text-[10px] font-mono border focus:outline-none focus:border-amber-500 ${theme.inputBg}`}
                />
              </div>
              {selectedSector !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => onFilterSector('ALL')}
                  className={`inline-flex items-center gap-0.5 px-1 py-0.5 text-[9px] font-mono border cursor-pointer shrink-0 ${theme.activeChip}`}
                  title="Clear sector filter"
                >
                  <span>{shortSectorName(selectedSector)}</span>
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
              <span className={`hidden xl:inline text-[9px] font-mono shrink-0 ${theme.subtleText}`} title="Keyboard shortcuts">
                [↑/↓]
              </span>
            </div>

            {/* Row 1: Setup Presets (from Classic Desk) */}
            <div className={`shrink-0 flex items-center border-b ${theme.border} ${headerStripBg} overflow-x-auto no-scrollbar`}>
              {(
                [
                  ['alpha', 'Alpha'],
                  ['buy_ready', `Buy Ready (${buyReadyCount})`],
                  ['rvol', 'RVOL'],
                  ['vwap', 'VWAP+'],
                  ['circuit', '±5%'],
                  ['watchlist', `Watch (${watchlist.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMoverTab(id)}
                  className={`flex-1 py-1 px-1.5 text-[9px] font-mono font-bold tracking-tight whitespace-nowrap cursor-pointer transition-colors border-r last:border-r-0 ${theme.border} ${
                    moverTab === id
                      ? theme.isDark
                        ? 'bg-amber-500 text-black'
                        : 'bg-blue-600 text-white'
                      : `${theme.mutedText} hover:text-amber-300`
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Row 2: Rank Movers */}
            <div className={`shrink-0 grid grid-cols-5 border-b ${theme.border} ${headerStripBg}`}>
              {(
                [
                  ['gainers', 'GAINERS'],
                  ['losers', 'LOSERS'],
                  ['turnover', 'TURN'],
                  ['volume', 'VOL'],
                  ['transactions', 'TXN'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMoverTab(id)}
                  className={`py-0.5 text-[8.5px] font-mono font-bold tracking-wider cursor-pointer transition-colors border-r last:border-r-0 ${theme.border} ${
                    moverTab === id
                      ? theme.isDark
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-blue-100 text-blue-700'
                      : `${theme.subtleText} hover:text-amber-300`
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Buy Ready Sub-Filters (20D/60D Breakout & Coil) */}
            {moverTab === 'buy_ready' && (
              <div className={`shrink-0 px-1.5 py-1 border-b ${theme.border} ${theme.isDark ? 'bg-[#020408]' : 'bg-slate-50'} flex items-center gap-1 overflow-x-auto no-scrollbar`}>
                {(
                  [
                    ['all', 'All (20D/60D)'],
                    ['60d', '60D Brk'],
                    ['20d', '20D Brk'],
                    ['coil', '20D Coil'],
                  ] as const
                ).map(([h, label]) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setBreakoutHorizon(h)}
                    className={`px-1.5 py-0.5 text-[9px] font-mono whitespace-nowrap shrink-0 border cursor-pointer ${
                      breakoutHorizon === h ? theme.activeChip : theme.inactiveChip
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Scrollable Dense SYMBOL · SETUP Data Grid */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                <thead className={`sticky top-0 z-10 text-[9px] uppercase border-b ${theme.tableHeader}`}>
                  <tr>
                    <th className="py-1 px-1.5 text-left font-semibold">
                      SYMBOL · <span className={theme.isDark ? 'text-emerald-400' : 'text-emerald-700'}>SETUP</span>
                    </th>
                    <th className="py-1 px-1 text-right font-semibold">LTP</th>
                    <th className="py-1 px-1 text-right font-semibold">%CHG</th>
                    <th className="py-1 px-1.5 text-right font-semibold">
                      RVOL · {moverTab === 'volume' ? 'VOL' : moverTab === 'transactions' ? 'TXN' : 'TO'}
                    </th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divider}`}>
                  {moverRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className={`py-6 px-3 text-center text-[10px] ${theme.mutedText}`}>
                        {moverTab === 'buy_ready'
                          ? 'No stocks pass all 20D/60D breakout + trend + non-circuit gates right now.'
                          : 'No tickers match this filter.'}
                      </td>
                    </tr>
                  ) : (
                    moverRows.map((row) => {
                      const isSel = row.symbol === activeStock?.symbol;
                      const brk = breakoutClassificationMap.get(row.symbol);
                      const cue = pressureCue(row);
                      const cueText = brk?.label
                        ? brk.label
                        : `${cue.label} · ${shortSectorName(row.sector)}`;
                      const cueClass = brk?.buyable
                        ? theme.positiveText
                        : cue.tone === 'pos'
                          ? theme.positiveText
                          : cue.tone === 'neg'
                            ? theme.negativeText
                            : cue.tone === 'warn'
                              ? theme.warningText
                              : theme.subtleText;
                      const isStar = watchlistSet.has(row.symbol);
                      const isMfTop = Boolean(mfSignals[row.symbol]?.isTopHolding);
                      return (
                        <tr
                          key={row.symbol}
                          ref={isSel ? selectedRowRef : undefined}
                          onClick={() => onSelectSymbol(row.symbol)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? theme.isDark
                                ? 'bg-amber-500/15 text-white border-l-2 border-l-amber-500'
                                : 'bg-blue-50 text-slate-900 border-l-2 border-l-blue-600'
                              : theme.tableRowHover
                          }`}
                        >
                          <td className="px-1.5 py-1 max-w-[145px]">
                            <div className="flex items-center gap-1 leading-tight">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSymbol(row.symbol);
                                }}
                                aria-label={`Star ${row.symbol}`}
                                className="cursor-pointer opacity-70 hover:opacity-100 shrink-0"
                              >
                                <Star
                                  className={`w-2.5 h-2.5 ${
                                    isStar ? 'fill-amber-400 text-amber-400' : theme.subtleText
                                  }`}
                                />
                              </button>
                              <span className={`font-bold ${isSel ? theme.accentText : theme.headingText}`}>
                                {row.symbol}
                              </span>
                              {isMfTop && (
                                <span className={`text-[8px] font-bold px-0.5 border ${theme.isDark ? 'border-amber-500/40 text-amber-400' : 'border-blue-300 text-blue-700'}`}>
                                  MF
                                </span>
                              )}
                            </div>
                            <div className={`text-[9px] leading-tight truncate pl-3.5 ${cueClass}`}>
                              {cueText}
                            </div>
                          </td>
                          <td className="px-1 py-1 text-right font-semibold whitespace-nowrap align-middle">
                            {formatNum(row.ltp, 1)}
                          </td>
                          <td
                            className={`px-1 py-1 text-right font-semibold whitespace-nowrap align-middle ${
                              row.changePct >= 0 ? theme.positiveText : theme.negativeText
                            }`}
                          >
                            {formatPct(row.changePct, true)}
                          </td>
                          <td className="px-1.5 py-1 text-right whitespace-nowrap align-middle leading-tight text-[9.5px]">
                            <div className={row.rvol >= 1.5 ? theme.warningText : theme.mutedText}>
                              {row.rvol.toFixed(1)}x
                            </div>
                            <div className={theme.subtleText}>
                              {moverTab === 'volume'
                                ? fmtCompactQty(row.volume)
                                : moverTab === 'transactions'
                                  ? row.transactions.toLocaleString()
                                  : `${formatCrore(row.turnover)}Cr`}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom 36%: All Sectors Heat & Rotation Matrix */}
          <div className={`flex-[36] min-h-0 flex flex-col min-w-0 overflow-hidden ${panelBg}`}>
            <div className={`shrink-0 px-1.5 py-1 border-b ${theme.border} ${headerStripBg} flex items-center justify-between gap-1`}>
              <span className={`text-[9.5px] font-mono font-bold tracking-wider uppercase truncate ${theme.warningText}`}>
                SECTORS HEAT ({heatSectors.length})
              </span>
              <div className="flex items-center gap-0.5 shrink-0 font-mono">
                {(
                  [
                    { id: 'turnover', label: 'TURN' },
                    { id: 'rs', label: 'RS' },
                    { id: 'change', label: '%CHG' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSectorSort(opt.id)}
                    className={`px-1 py-0.5 text-[8.5px] font-bold rounded-sm cursor-pointer transition-colors ${
                      sectorSort === opt.id
                        ? 'bg-amber-500 text-black'
                        : theme.isDark
                          ? 'text-slate-400 hover:text-amber-300 bg-black/40 border border-[#1f293b]'
                          : 'text-slate-600 hover:text-slate-900 bg-white border border-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {selectedSector !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onFilterSector('ALL')}
                    className={`ml-1 text-[8.5px] font-bold hover:underline cursor-pointer ${theme.accentText}`}
                  >
                    ALL
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-1">
              <div className="grid grid-cols-2 gap-1 min-w-0">
                {heatSectors.map((sec) => {
                  const pct = sec.indexChangePct ?? sec.avgChangePct;
                  const rs = pct - nepseDayPct;
                  const si = sectorIndexMap.get(sec.sector);
                  const active = selectedSector === sec.sector;
                  const leader = sec.topLeaders?.[0];
                  const rotTag =
                    sec.rotationPhase === 'Rotating In (Leading)'
                      ? { label: 'LEAD', cls: theme.isDark ? 'text-emerald-300 bg-emerald-950/80 border-emerald-700/60' : 'text-emerald-800 bg-emerald-100 border-emerald-300' }
                      : sec.rotationPhase === 'Emerging Accumulation'
                        ? { label: 'ACC', cls: theme.isDark ? 'text-sky-300 bg-sky-950/80 border-sky-700/60' : 'text-sky-800 bg-sky-100 border-sky-300' }
                        : sec.rotationPhase === 'Rotating Out (Weakening)'
                          ? { label: 'OUT', cls: theme.isDark ? 'text-amber-300 bg-amber-950/70 border-amber-700/60' : 'text-amber-800 bg-amber-100 border-amber-300' }
                          : { label: 'LAG', cls: theme.isDark ? 'text-rose-300 bg-rose-950/70 border-rose-700/60' : 'text-rose-800 bg-rose-100 border-rose-300' };
                  const tileTone =
                    pct >= 1.0
                      ? theme.isDark
                        ? 'bg-emerald-950/65 border-emerald-700/65'
                        : 'bg-emerald-100 border-emerald-300'
                      : pct >= 0
                        ? theme.isDark
                          ? 'bg-emerald-950/25 border-emerald-900/55'
                          : 'bg-emerald-50 border-emerald-200'
                        : pct <= -1.0
                          ? theme.isDark
                            ? 'bg-rose-950/65 border-rose-700/65'
                            : 'bg-rose-100 border-rose-300'
                          : theme.isDark
                            ? 'bg-rose-950/25 border-rose-900/55'
                            : 'bg-rose-50 border-rose-200';
                  return (
                    <div
                      key={sec.sector}
                      onClick={() => onFilterSector(active ? 'ALL' : sec.sector)}
                      title={`${sec.sector} · ${sec.rotationPhase} · RS vs NEPSE: ${rs >= 0 ? '+' : ''}${rs.toFixed(2)}% · Share: ${sec.currentSharePct.toFixed(1)}% · Turnover: ${formatCrore(sec.turnover)}Cr`}
                      className={`min-w-0 overflow-hidden px-1.5 py-1 border rounded-sm cursor-pointer font-mono tabular-nums transition-all ${tileTone} ${
                        active ? 'ring-1 ring-amber-400' : ''
                      }`}
                    >
                      {/* Row 1: Sector · Rotation Tag · Index %Chg */}
                      <div className="flex items-center justify-between gap-1 text-[9.5px] leading-tight min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className={`font-bold truncate ${theme.headingText}`}>
                            {shortSectorName(sec.sector)}
                          </span>
                          <span className={`shrink-0 px-0.5 text-[7.5px] font-bold border rounded-sm leading-tight ${rotTag.cls}`}>
                            {rotTag.label}
                          </span>
                        </div>
                        <span className={`font-bold shrink-0 ${pct >= 0 ? theme.positiveText : theme.negativeText}`}>
                          {formatPct(pct, true)}
                        </span>
                      </div>

                      {/* Row 2: RS · Share% · A/D · Turnover */}
                      <div className={`flex items-center justify-between gap-1 text-[8.5px] leading-tight mt-0.5 min-w-0 ${theme.mutedText}`}>
                        <span className={`shrink-0 font-semibold ${rs >= 0 ? theme.positiveText : theme.negativeText}`}>
                          RS{rs >= 0 ? '+' : ''}{rs.toFixed(1)}
                        </span>
                        <span className="truncate">
                          {sec.currentSharePct.toFixed(0)}%·{formatCrore(sec.turnover)}C
                        </span>
                        {si ? (
                          <span className="shrink-0">
                            <span className={theme.positiveText}>{si.advancers}</span>
                            <span className="opacity-50">/</span>
                            <span className={theme.negativeText}>{si.decliners}</span>
                          </span>
                        ) : (
                          <span className="shrink-0">{Math.round(sec.breadthRatio * 100)}%A</span>
                        )}
                      </div>

                      {/* Row 3: Clickable Leader + %chg + RVOL */}
                      <div className="flex items-center justify-between gap-1 text-[8.5px] leading-tight mt-0.5 min-w-0 border-t border-slate-500/20 pt-0.5">
                        {leader ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectSymbol(leader.symbol);
                              }}
                              className={`font-bold hover:underline cursor-pointer truncate ${theme.accentText}`}
                              title={`Inspect ${leader.symbol} (${sec.sector} turnover leader)`}
                            >
                              {leader.symbol}
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className={leader.changePct >= 0 ? theme.positiveText : theme.negativeText}>
                                {leader.changePct >= 0 ? '+' : ''}{leader.changePct.toFixed(1)}%
                              </span>
                              {leader.rvol !== undefined && leader.rvol !== null && leader.rvol > 0 && (
                                <span className={leader.rvol >= 1.5 ? 'text-amber-400 font-semibold' : theme.mutedText}>
                                  {leader.rvol.toFixed(1)}x
                                </span>
                              )}
                            </div>
                          </>
                        ) : (
                          <span className={theme.mutedText}>—</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ═══════════════ CENTER PANE: QUOTE + CHART + DOCK ═══════════════ */}
        <section className={`min-w-0 overflow-hidden lg:col-span-5 xl:col-span-1 min-h-[540px] lg:min-h-0 flex flex-col gap-px ${gridLineBg}`}>
          {/* Top Quote Strip */}
          {activeStock && (
            <div className={`shrink-0 px-2.5 py-1.5 ${panelBg} flex flex-wrap items-center justify-between gap-x-2 gap-y-1`}>
              <div className="flex items-baseline gap-2 min-w-0 font-mono tabular-nums">
                <span className={`text-sm font-bold tracking-tight ${theme.headingText}`}>
                  {activeStock.symbol}
                </span>
                <span className={`text-[10px] truncate max-w-[110px] ${theme.mutedText}`}>
                  {shortSectorName(activeStock.sector)}
                </span>
                <span className={`text-sm font-bold ${theme.headingText}`}>
                  {formatNum(activeStock.ltp, 1)}
                </span>
                <span
                  className={`text-[11px] font-bold ${
                    activeStock.changePct >= 0 ? theme.positiveText : theme.negativeText
                  }`}
                >
                  {activeStock.absChange >= 0 ? '+' : ''}
                  {formatNum(activeStock.absChange, 1)} ({formatPct(activeStock.changePct, true)})
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div ref={chartSymbolWrapRef} className="relative">
                  <div
                    className={`flex items-center gap-1 px-1.5 py-0.5 border ${theme.subSurface} ${
                      chartSymbolOpen
                        ? theme.isDark
                          ? 'border-amber-500/80'
                          : 'border-blue-600'
                        : theme.border
                    }`}
                  >
                    <Search className={`w-2.5 h-2.5 shrink-0 ${theme.mutedText}`} />
                    <input
                      ref={chartSymbolInputRef}
                      type="text"
                      value={chartSymbolQuery}
                      onFocus={() => {
                        setChartSymbolOpen(true);
                        setChartSymbolHi(0);
                      }}
                      onChange={(e) => {
                        setChartSymbolQuery(e.target.value);
                        setChartSymbolOpen(true);
                        setChartSymbolHi(0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setChartSymbolOpen(true);
                          setChartSymbolHi((i) => Math.min(Math.max(0, chartSymbolMatches.length - 1), i + 1));
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setChartSymbolHi((i) => Math.max(0, i - 1));
                        } else if (e.key === 'Enter') {
                          e.preventDefault();
                          const pick = chartSymbolMatches[chartSymbolHi] ?? chartSymbolMatches[0];
                          if (pick) handleSelectChartSymbol(pick.symbol);
                          else if (chartSymbolQuery.trim()) handleSelectChartSymbol(chartSymbolQuery);
                        } else if (e.key === 'Escape') {
                          setChartSymbolOpen(false);
                          chartSymbolInputRef.current?.blur();
                        }
                      }}
                      placeholder="Search symbol..."
                      aria-label="Search chart symbol"
                      className={`w-[104px] sm:w-[126px] bg-transparent outline-none text-[10px] font-mono uppercase placeholder:normal-case ${theme.headingText}`}
                    />
                    {chartSymbolQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setChartSymbolQuery('');
                          setChartSymbolHi(0);
                          chartSymbolInputRef.current?.focus();
                        }}
                        className={`cursor-pointer ${theme.mutedText} hover:text-amber-400`}
                        aria-label="Clear symbol search"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                  {chartSymbolOpen && (
                    <div
                      className={`absolute right-0 top-full mt-1 z-50 w-[230px] max-h-[260px] overflow-y-auto border shadow-xl ${
                        theme.isDark
                          ? 'bg-[#070b12] border-slate-700'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {chartSymbolMatches.length === 0 ? (
                        <div className={`px-2 py-2 text-[10px] font-mono ${theme.mutedText}`}>
                          No matching symbol
                        </div>
                      ) : (
                        chartSymbolMatches.map((item, idx) => (
                          <button
                            key={item.symbol}
                            type="button"
                            onMouseEnter={() => setChartSymbolHi(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectChartSymbol(item.symbol);
                            }}
                            className={`w-full px-2 py-1 flex items-center justify-between gap-2 text-left text-[10px] font-mono tabular-nums cursor-pointer border-b last:border-b-0 ${theme.border} ${
                              idx === chartSymbolHi
                                ? theme.isDark
                                  ? 'bg-amber-500/20'
                                  : 'bg-blue-50'
                                : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className={`font-bold ${theme.headingText}`}>{item.symbol}</span>
                                <span className={`text-[9px] truncate ${theme.subtleText}`}>
                                  {shortSectorName(item.sector)}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={theme.bodyText}>{formatNum(item.ltp, 1)}</div>
                              <div
                                className={`text-[9px] ${
                                  item.changePct >= 0 ? theme.positiveText : theme.negativeText
                                }`}
                              >
                                {formatPct(item.changePct, true)}
                              </div>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onInspectSymbol(activeStock.symbol)}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono border cursor-pointer ${theme.subSurface} ${theme.accentText} ${theme.subSurfaceHover}`}
                  title={`Open ${activeStock.symbol} in Stock 360`}
                >
                  <Compass className="w-2.5 h-2.5" />
                  <span>360</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerVerifyWeb(activeStock.symbol)}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono border cursor-pointer ${theme.subSurface} ${theme.warningText} ${theme.subSurfaceHover}`}
                  title={`Verify ${activeStock.symbol} latest info vs web`}
                >
                  <Globe className="w-2.5 h-2.5" />
                  <span>Verify</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDeepDive(activeStock.symbol)}
                  className={`inline-flex items-center px-1 py-0.5 text-[10px] font-mono border cursor-pointer ${theme.subSurface} ${theme.mutedText} ${theme.subSurfaceHover}`}
                  title="Open full stock deep-dive modal"
                >
                  <Maximize2 className="w-2.5 h-2.5" />
                </button>
              </div>

              {/* Compact OHLC / VWAP / RVOL + Day Range Bar */}
              <div className={`w-full flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono tabular-nums ${theme.mutedText}`}>
                <span>O <b className={theme.bodyText}>{formatNum(activeStock.open, 1)}</b></span>
                <span>H <b className={theme.positiveText}>{formatNum(activeStock.high, 1)}</b></span>
                <span>L <b className={theme.negativeText}>{formatNum(activeStock.low, 1)}</b></span>
                <span>
                  VWAP{' '}
                  <b className={theme.warningText}>{activeStock.vwap ? formatNum(activeStock.vwap, 1) : '—'}</b>
                  {activeStock.vwap && activeStock.vwap > 0 && (() => {
                    const diffPct = ((activeStock.ltp - activeStock.vwap) / activeStock.vwap) * 100;
                    return (
                      <span className={`ml-0.5 text-[9px] ${diffPct >= 0 ? theme.positiveText : theme.negativeText}`}>
                        ({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(1)}%)
                      </span>
                    );
                  })()}
                </span>
                <span>RVOL <b className={activeStock.rvol >= 1.5 ? theme.warningText : theme.bodyText}>{activeStock.rvol.toFixed(1)}x</b></span>
                <span>Turn <b className={theme.bodyText}>{formatCrore(activeStock.turnover)}Cr</b></span>
                {activeStock.breakoutWatch.distTo20dHighPct !== null && (
                  <span>
                    20D{' '}
                    <b className={activeStock.breakoutWatch.distTo20dHighPct >= -0.5 ? theme.positiveText : theme.bodyText}>
                      {activeStock.breakoutWatch.distTo20dHighPct >= 0 ? '+' : ''}
                      {activeStock.breakoutWatch.distTo20dHighPct.toFixed(1)}%
                    </b>
                  </span>
                )}
              </div>
              {activeStock.high > activeStock.low && (() => {
                const posPct = Math.max(
                  0,
                  Math.min(100, ((activeStock.ltp - activeStock.low) / (activeStock.high - activeStock.low)) * 100)
                );
                return (
                  <div className="w-full flex items-center gap-1.5 text-[8.5px] font-mono tabular-nums">
                    <span className={theme.negativeText}>{formatNum(activeStock.low, 1)}</span>
                    <div className={`relative flex-1 h-1 ${theme.barTrack}`}>
                      <div
                        className="absolute inset-y-0 left-0 bg-gradient-to-r from-rose-500/70 via-amber-400/70 to-emerald-500/80"
                        style={{ width: `${posPct}%` }}
                      />
                      <div
                        className="absolute top-1/2 -translate-y-1/2 w-1.5 h-2.5 bg-amber-400 border border-black"
                        style={{ left: `calc(${posPct}% - 3px)` }}
                      />
                    </div>
                    <span className={theme.positiveText}>{formatNum(activeStock.high, 1)}</span>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Middle 66%: Live TA Chart Canvas + Synchronized ADX/RSI Oscillator */}
          <div className={`flex-[66] min-h-[260px] lg:min-h-0 flex flex-col ${panelBg}`}>
            <div className={`shrink-0 px-2 py-1 border-b ${theme.border} ${headerStripBg} flex items-center justify-between gap-2 overflow-x-auto no-scrollbar`}>
              <div className="flex items-center gap-1 shrink-0">
                {LIVE_TIMEFRAME_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setChartMode(opt.id)}
                    title={opt.hint}
                    className={`px-1.5 py-0.5 text-[9px] font-mono font-bold border cursor-pointer whitespace-nowrap ${
                      chartMode === opt.id
                        ? theme.activeChip
                        : `${theme.subSurface} ${theme.mutedText} hover:text-amber-300`
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {chartMode !== 'nepse' && (
                  <>
                    <span className={`mx-0.5 text-[9px] ${theme.subtleText}`}>|</span>
                    <select
                      aria-label="Chart candle style"
                      value={chartStyle}
                      onChange={(e) => setChartStyle(e.target.value as LiveChartStyle)}
                      title="Choose candle / chart style (Candles, Hollow, Heikin-Ashi, Bars, Area, Line)"
                      className={`px-1.5 py-0.5 text-[9px] font-mono font-semibold border cursor-pointer outline-none ${theme.subSurface} ${theme.isDark ? 'text-slate-100 border-slate-700' : 'text-slate-900 border-slate-300'}`}
                    >
                      {LIVE_CHART_STYLE_OPTIONS.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {chartMode !== 'nepse' && (
                  <>
                    <span className={`mx-0.5 text-[9px] ${theme.subtleText}`}>|</span>
                    {isCandleTimeframe(chartMode) && (
                      <button
                        type="button"
                        onClick={() => setShowEmaOverlay((v) => !v)}
                        title="Toggle EMA 20 (amber) & EMA 50 (cyan)"
                        className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer ${
                          showEmaOverlay
                            ? theme.isDark
                              ? 'border-amber-500/70 bg-amber-500/15 text-amber-300 font-bold'
                              : 'border-amber-500 bg-amber-50 text-amber-800 font-bold'
                            : `${theme.subSurface} ${theme.subtleText}`
                        }`}
                      >
                        EMA
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowSetupOverlay((v) => !v)}
                      title="Toggle Entry, Stop Loss, T1 & T2 target lines (from Setup or Paper Ticket)"
                      className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer whitespace-nowrap ${
                        showSetupOverlay
                          ? theme.isDark
                            ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300 font-bold'
                            : 'border-emerald-500 bg-emerald-50 text-emerald-800 font-bold'
                          : `${theme.subSurface} ${theme.subtleText}`
                      }`}
                    >
                      E/SL/T1/T2
                    </button>
                    {isCandleTimeframe(chartMode) && (
                      <button
                        type="button"
                        onClick={() => setShowBbOverlay((v) => !v)}
                        title="Toggle Bollinger Bands (20,2)"
                        className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer ${
                          showBbOverlay
                            ? theme.isDark
                              ? 'border-slate-400/70 bg-slate-500/20 text-slate-200 font-bold'
                              : 'border-slate-500 bg-slate-200 text-slate-900 font-bold'
                            : `${theme.subSurface} ${theme.subtleText}`
                        }`}
                      >
                        BB
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowSrOverlay((v) => !v)}
                      title="Toggle Support & Resistance levels (R20/S20 or session H/L)"
                      className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer ${
                        showSrOverlay
                          ? theme.isDark
                            ? 'border-amber-400/70 bg-amber-500/15 text-amber-200 font-bold'
                            : 'border-amber-500 bg-amber-50 text-amber-800 font-bold'
                          : `${theme.subSurface} ${theme.subtleText}`
                      }`}
                    >
                      S/R
                    </button>
                  </>
                )}
                {isCandleTimeframe(chartMode) && (
                  <>
                    <span className={`mx-0.5 text-[9px] ${theme.subtleText}`}>|</span>
                    <button
                      type="button"
                      onClick={() => setOscMode((m) => (m === 'adx' ? 'off' : 'adx'))}
                      title="Toggle ADX(14) +DI/-DI trend-strength pane"
                      className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer ${
                        oscMode === 'adx'
                          ? theme.isDark
                            ? 'border-amber-500 bg-amber-500 text-black font-bold'
                            : 'border-amber-600 bg-amber-500 text-black font-bold'
                          : `${theme.subSurface} ${theme.subtleText}`
                      }`}
                    >
                      ADX
                    </button>
                    <button
                      type="button"
                      onClick={() => setOscMode((m) => (m === 'rsi' ? 'off' : 'rsi'))}
                      title="Toggle RSI(14) momentum pane"
                      className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer ${
                        oscMode === 'rsi'
                          ? theme.isDark
                            ? 'border-sky-400 bg-sky-500/25 text-sky-200 font-bold'
                            : 'border-sky-600 bg-sky-100 text-sky-800 font-bold'
                          : `${theme.subSurface} ${theme.subtleText}`
                      }`}
                    >
                      RSI
                    </button>
                  </>
                )}
                {isAnalyzerTf && (
                  <>
                    <span className={`mx-0.5 text-[9px] ${theme.subtleText}`}>|</span>
                    <button
                      type="button"
                      onClick={() => setSmcInlineEnabled((v) => !v)}
                      title="Toggle full SMC AnalyzerChart (Resistance/Flip zones, FVG, BPR, IFVG, Liquidity Void, BSL/SSL, BOS/CHoCH/MSS, DISP, OTE)"
                      className={`px-1.5 py-0.5 text-[9px] font-mono border cursor-pointer font-bold whitespace-nowrap ${
                        smcInlineEnabled
                          ? 'border-amber-500 bg-amber-500 text-black'
                          : `${theme.subSurface} ${theme.mutedText}`
                      }`}
                    >
                      SMC
                    </button>
                    {smcInlineEnabled && (
                      <div className="inline-flex items-center border border-slate-700/60 overflow-hidden">
                        {(['clean', 'pa', 'smc', 'all'] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setSmcPreset(p)}
                            title={`SMC overlay preset: ${p.toUpperCase()}`}
                            className={`px-1 py-0.5 text-[8.5px] font-mono uppercase cursor-pointer ${
                              smcPreset === p
                                ? 'bg-amber-500/25 text-amber-300 font-bold'
                                : `${theme.subSurface} ${theme.subtleText}`
                            }`}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {(detailLoading || (smcInlineEnabled && isAnalyzerTf && smcLoading)) && (
                  <RefreshCw className={`w-2.5 h-2.5 animate-spin ml-1 ${theme.subtleText}`} />
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className={`text-[9.5px] font-mono tabular-nums truncate ${theme.mutedText}`}>
                  {hoverText ||
                    (chartMode === 'nepse'
                      ? `${snapshot.pulses.length} pulses`
                      : isCandleTimeframe(chartMode)
                        ? `${taData.candles.length} ${chartMode} bars`
                        : `${stockDetail?.intradaySeries?.length ?? 0} ticks`)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const sym = (activeStock?.symbol ?? selectedSymbol ?? '').trim().toUpperCase();
                    if (sym) setTvCustomSymbol(sym);
                    setTvFullscreenOpen(true);
                  }}
                  disabled={!activeStock}
                  title="Open Full-Screen TradingView & Watchlist SMC Chart Terminal"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-mono font-bold border rounded-sm cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors ${
                    theme.isDark
                      ? 'border-amber-500/70 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-black'
                      : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <Maximize2 className="w-2.5 h-2.5" />
                  <span>FULL</span>
                </button>
              </div>
            </div>

            {/* Clean Bloomberg TA Telemetry Strip (shows exact live EMA, ADX, RSI, ATR, MACD, SL/T1/RR) */}
            {isCandleTimeframe(chartMode) && taData.candles.length > 0 && (
              <div
                className={`shrink-0 px-2 py-0.5 border-b ${theme.border} ${
                  theme.isDark ? 'bg-[#020408]' : 'bg-slate-50'
                } flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9px] font-mono tabular-nums`}
              >
                {taData.lastE20 !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>E20 </span>
                    <b className="text-amber-400">
                      {formatNum(taData.lastE20, 1)}{taData.e20Up ? '↑' : '↓'}
                    </b>
                  </span>
                )}
                {taData.lastE50 !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>E50 </span>
                    <b className="text-sky-400">
                      {formatNum(taData.lastE50, 1)}{taData.e50Up ? '↑' : '↓'}
                    </b>
                  </span>
                )}
                {taData.lastAdx !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>ADX </span>
                    <b
                      className={
                        taData.lastAdx >= 25
                          ? 'text-amber-400'
                          : theme.bodyText
                      }
                    >
                      {taData.lastAdx.toFixed(1)} {taData.adxRegime}
                    </b>
                    {taData.lastPlusDi !== null && taData.lastMinusDi !== null && (
                      <span className="ml-1">
                        <span className={theme.positiveText}>+{taData.lastPlusDi.toFixed(0)}</span>/
                        <span className={theme.negativeText}>-{taData.lastMinusDi.toFixed(0)}</span>
                      </span>
                    )}
                  </span>
                )}
                {taData.lastRsi !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>RSI </span>
                    <b
                      className={
                        taData.lastRsi >= 70
                          ? theme.negativeText
                          : taData.lastRsi <= 30
                            ? theme.positiveText
                            : 'text-sky-300'
                      }
                    >
                      {taData.lastRsi.toFixed(1)}
                    </b>
                  </span>
                )}
                {taData.atr !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>ATR </span>
                    <b className={theme.bodyText}>
                      {taData.atr.toFixed(1)}
                      {taData.atrPct !== null ? ` (${taData.atrPct.toFixed(1)}%)` : ''}
                    </b>
                  </span>
                )}
                {taData.macd && (
                  <span className="whitespace-nowrap hidden xl:inline">
                    <span className={theme.subtleText}>MACD </span>
                    <b className={taData.macd.hist >= 0 ? theme.positiveText : theme.negativeText}>
                      {taData.macd.hist >= 0 ? '+' : ''}{taData.macd.hist.toFixed(2)}
                    </b>
                  </span>
                )}
                {effectiveLevels.entry > 0 && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>E </span>
                    <b className="text-sky-400">{formatNum(effectiveLevels.entry, 1)}</b>
                  </span>
                )}
                {effectiveLevels.sl > 0 && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>SL </span>
                    <b className={theme.negativeText}>{formatNum(effectiveLevels.sl, 1)}</b>
                  </span>
                )}
                {effectiveLevels.t1 > 0 && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>T1 </span>
                    <b className={theme.positiveText}>{formatNum(effectiveLevels.t1, 1)}</b>
                  </span>
                )}
                {effectiveLevels.t2 > 0 && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>T2 </span>
                    <b className="text-emerald-300">{formatNum(effectiveLevels.t2, 1)}</b>
                  </span>
                )}
                {effectiveLevels.rr !== null && (
                  <span className="whitespace-nowrap">
                    <span className={theme.subtleText}>RR </span>
                    <b className={effectiveLevels.rr >= 1.5 ? theme.positiveText : theme.warningText}>
                      1:{effectiveLevels.rr.toFixed(1)}
                    </b>
                  </span>
                )}
              </div>
            )}

            {showInlineSmc && smcAnalysis ? (
              <div ref={inlineSmcHostRef} className="flex-1 min-h-0 w-full overflow-hidden">
                <AnalyzerChart
                  data={smcAnalysis}
                  overlays={smcOverlays}
                  selectedSetup={smcAnalysis.setups?.[0] ?? null}
                  themeMode={theme.isDark ? 'dark' : 'light'}
                  indicatorToggles={inlineSmcInd}
                  indicatorData={smcIndicatorData}
                  extraPriceLines={smcExtraPriceLines}
                  height={inlineSmcHeight}
                />
              </div>
            ) : (
              <div ref={chartContainerRef} className="flex-1 min-h-0 w-full relative">
                {(chartMode === '1D' || chartMode === '1W' || chartMode === '1M') &&
                  taData.candles.length === 0 && (
                    <div className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[11px] font-mono pointer-events-none ${theme.mutedText}`}>
                      <span>No archived {chartMode} bars yet for {selectedSymbol}.</span>
                      <span className="text-[10px] opacity-80">Switch to 5m / 15m / 1h / LIVE for real-time session candles, or sync EOD history.</span>
                    </div>
                  )}
                {(chartMode === '5m' || chartMode === '15m' || chartMode === '1h') &&
                  taData.candles.length === 0 && (
                    <div className={`absolute inset-0 flex items-center justify-center text-[11px] font-mono pointer-events-none ${theme.mutedText}`}>
                      Collecting {chartMode} candles from live ticks for {selectedSymbol}…
                    </div>
                  )}
                {chartMode === 'intraday' && (!stockDetail?.intradaySeries || stockDetail.intradaySeries.length < 2) && (
                  <div className={`absolute inset-0 flex items-center justify-center text-[11px] font-mono pointer-events-none ${theme.mutedText}`}>
                    Collecting intraday ticks for {selectedSymbol}…
                  </div>
                )}
              </div>
            )}

            {/* Compact Synchronized Oscillator Sub-Pane (ADX/+DI/-DI default ON or RSI 14) */}
            {!showInlineSmc && isCandleTimeframe(chartMode) && oscMode !== 'off' && taData.candles.length >= 15 && (
              <div className={`shrink-0 h-[76px] border-t ${theme.border} relative`}>
                <div className="absolute top-0.5 left-1.5 z-10 pointer-events-none flex items-center gap-2 text-[8.5px] font-mono tabular-nums">
                  {oscMode === 'adx' ? (
                    <>
                      <span className="text-amber-400 font-bold">
                        ADX(14) {taData.lastAdx !== null ? taData.lastAdx.toFixed(1) : '—'}
                      </span>
                      <span className="text-emerald-400">
                        +DI {taData.lastPlusDi !== null ? taData.lastPlusDi.toFixed(1) : '—'}
                      </span>
                      <span className="text-rose-400">
                        -DI {taData.lastMinusDi !== null ? taData.lastMinusDi.toFixed(1) : '—'}
                      </span>
                      <span className={theme.subtleText}>(≥25 Trend)</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sky-300 font-bold">
                        RSI(14) {taData.lastRsi !== null ? taData.lastRsi.toFixed(1) : '—'}
                      </span>
                      <span className={theme.subtleText}>(70 OB / 30 OS)</span>
                    </>
                  )}
                </div>
                <div ref={oscContainerRef} className="w-full h-full" />
                {oscMode === 'adx' && taData.adxSeries.length === 0 && (
                  <div className={`absolute inset-0 flex items-center justify-center text-[9px] font-mono pointer-events-none ${theme.subtleText}`}>
                    Need 28+ {chartMode} bars for ADX(14) — click RSI or toggle off.
                  </div>
                )}
                {oscMode === 'rsi' && taData.rsiSeries.length === 0 && (
                  <div className={`absolute inset-0 flex items-center justify-center text-[9px] font-mono pointer-events-none ${theme.subtleText}`}>
                    Need 15+ {chartMode} bars for RSI(14).
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom 34%: Switchable Dock (News/Bonus/Right, Setups, Paper, Alerts, Tape) */}
          <div className={`flex-[34] min-h-[140px] lg:min-h-0 flex flex-col ${panelBg}`}>
            <div className={`shrink-0 flex items-center justify-between border-b ${theme.border} ${headerStripBg}`}>
              <div className="flex items-center overflow-x-auto no-scrollbar">
                {(
                  [
                    ['intel', `NEWS/DIV (${intelItems.length})`],
                    ['setups', `SETUPS (${setupsData?.setups.length ?? 0})`],
                    ['paper', `PAPER (${paperState?.openPositions.length ?? 0})`],
                    ['alerts', `ALERTS (${unackedAlerts || snapshot.alerts.length})`],
                    ['tape', `TAPE (${snapshot.pulses.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDockTab(id)}
                    className={`px-2 py-1 text-[9px] font-mono font-bold whitespace-nowrap cursor-pointer border-r ${theme.border} ${
                      dockTab === id
                        ? theme.isDark
                          ? 'bg-amber-500 text-black'
                          : 'bg-blue-600 text-white'
                        : `${theme.mutedText} ${theme.isDark ? 'hover:text-amber-300' : 'hover:text-slate-900'}`
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {dockTab === 'alerts' && unackedAlerts > 0 && (
                <button
                  type="button"
                  onClick={onAcknowledgeAlerts}
                  className={`px-2 py-1 text-[9px] font-mono hover:underline cursor-pointer shrink-0 ${theme.accentText}`}
                >
                  Ack All
                </button>
              )}
              {dockTab === 'intel' && activeStock && (
                <div className="flex items-center gap-1 pr-1.5 shrink-0">
                  <div className={`flex items-center rounded-sm border ${theme.border} overflow-hidden`}>
                    <button
                      type="button"
                      onClick={() => setIntelScope('all')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold cursor-pointer ${
                        intelScope === 'all'
                          ? theme.isDark
                            ? 'bg-amber-500/25 text-amber-300'
                            : 'bg-blue-100 text-blue-800'
                          : theme.mutedText
                      }`}
                    >
                      ALL
                    </button>
                    <button
                      type="button"
                      onClick={() => setIntelScope('symbol')}
                      className={`px-1.5 py-0.5 text-[8.5px] font-mono font-bold cursor-pointer border-l ${theme.border} ${
                        intelScope === 'symbol'
                          ? theme.isDark
                            ? 'bg-amber-500/25 text-amber-300'
                            : 'bg-blue-100 text-blue-800'
                          : theme.mutedText
                      }`}
                    >
                      {activeStock.symbol} ({companyNews.length + companyRegNotices.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={companyNewsSyncing}
                    onClick={() => void handleSyncCompanyNews(activeStock.symbol)}
                    className={`px-1.5 py-0.5 text-[8.5px] font-mono border rounded-sm cursor-pointer disabled:opacity-50 ${theme.border} ${theme.accentText}`}
                    title={`Pull latest ShareSansar & NepseAlpha news for ${activeStock.symbol}`}
                  >
                    {companyNewsSyncing ? 'Sync…' : 'Sync News'}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerVerifyWeb(activeStock.symbol)}
                    className={`px-1 py-0.5 text-[8.5px] font-mono hover:underline cursor-pointer shrink-0 ${theme.warningText}`}
                  >
                    Check {activeStock.symbol}
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y text-[11px] font-mono tabular-nums leading-snug">
              {dockTab === 'intel' && (
                <>
                  {companyNewsMsg && (
                    <div className={`px-2 py-1 text-[9.5px] ${theme.accentText} ${theme.subSurface}`}>
                      {companyNewsMsg}
                    </div>
                  )}
                  {(intelLoading || companyNewsLoading) && intelItems.length === 0 && (
                    <div className={`p-3 text-[10px] ${theme.mutedText}`}>Loading company news, filings &amp; catalysts…</div>
                  )}
                  {intelItems.map((it) => {
                    const sentCls =
                      it.sentiment === 'bull'
                        ? theme.isDark
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : it.sentiment === 'bear'
                          ? theme.isDark
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-rose-50 text-rose-700 border-rose-300'
                          : '';
                    return (
                      <div
                        key={it.id}
                        className={`px-2 py-1.5 flex items-start justify-between gap-2 ${theme.border} ${theme.tableRowHover}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[8.5px] px-1 border shrink-0 font-bold ${
                                it.isCompanyNews
                                  ? theme.isDark
                                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                                    : 'bg-sky-50 text-sky-700 border-sky-300'
                                  : `${theme.subSurface} ${theme.warningText}`
                              }`}
                            >
                              {it.tag}
                            </span>
                            {it.sentiment && it.sentiment !== 'neut' && (
                              <span className={`text-[8px] px-1 border shrink-0 font-bold ${sentCls}`}>
                                {it.sentiment === 'bull' ? 'BULL' : 'BEAR'}
                              </span>
                            )}
                            {it.symbol && (
                              <button
                                type="button"
                                onClick={() => onSelectSymbol(it.symbol!)}
                                className={`text-[10px] font-bold hover:underline cursor-pointer shrink-0 ${theme.accentText}`}
                              >
                                {it.symbol}
                              </button>
                            )}
                            <span className={`truncate ${theme.bodyText}`}>{it.title}</span>
                          </div>
                          <div className={`text-[9px] mt-0.5 truncate ${theme.mutedText}`}>{it.meta}</div>
                        </div>
                        {it.url && (
                          <a
                            href={it.url}
                            target="_blank"
                            rel="noreferrer"
                            className={`shrink-0 mt-0.5 ${theme.accentText}`}
                            title="Open source article/notice"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                  {!intelLoading && !companyNewsLoading && intelItems.length === 0 && (
                    <div className={`px-2 py-2.5 text-[10px] ${theme.mutedText}`}>
                      {intelScope === 'symbol' && activeStock ? (
                        <>
                          No cached news or notices for <span className="font-bold">{activeStock.symbol}</span> yet. Click{' '}
                          <button
                            type="button"
                            disabled={companyNewsSyncing}
                            onClick={() => void handleSyncCompanyNews(activeStock.symbol)}
                            className={`underline cursor-pointer ${theme.accentText}`}
                          >
                            Sync News
                          </button>{' '}
                          to pull live ShareSansar headlines.
                        </>
                      ) : (
                        <>
                          Local corporate-action/news DB has 0 notices yet. Click{' '}
                          <button
                            type="button"
                            onClick={() => activeStock && triggerVerifyWeb(activeStock.symbol)}
                            className={`underline cursor-pointer ${theme.warningText}`}
                          >
                            Check {activeStock?.symbol ?? 'ticker'}
                          </button>{' '}
                          to pull live web filings.
                        </>
                      )}
                    </div>
                  )}
                </>
              )}

              {dockTab === 'setups' && (
                <>
                  {(!setupsData || setupsData.setups.length === 0) ? (
                    <div className={`p-3 text-[10px] ${theme.mutedText}`}>
                      No active intraday trade setups right now.
                    </div>
                  ) : (
                    setupsData.setups.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => onSelectSymbol(s.symbol)}
                        className={`px-2 py-1.5 flex items-center justify-between gap-2 cursor-pointer ${theme.border} ${theme.tableRowHover}`}
                      >
                        <div className="min-w-0">
                          <span className={`font-bold ${theme.accentText}`}>{s.symbol}</span>{' '}
                          <span className={`text-[10px] ${theme.bodyText}`}>{s.signalType}</span>{' '}
                          <span className={`text-[9px] ${theme.mutedText}`}>({s.confirmationTier})</span>
                          <div className={`text-[9px] ${theme.mutedText}`}>
                            E {formatNum(s.ltp, 1)} · SL {formatNum(s.stopLoss, 1)} · T1{' '}
                            {formatNum(s.targets[0] ?? s.ltp, 1)}
                          </div>
                        </div>
                        <span className={`text-[10px] font-bold shrink-0 ${theme.positiveText}`}>
                          {s.confidenceScore}/100
                        </span>
                      </div>
                    ))
                  )}
                </>
              )}

              {dockTab === 'paper' && (
                <>
                  {(!paperState || paperState.openPositions.length === 0) ? (
                    <div className={`p-3 text-[10px] ${theme.mutedText}`}>
                      No open paper positions. Use the right-side ticket to place a trade.
                    </div>
                  ) : (
                    paperState.openPositions.map((p) => {
                      const pnl = p.unrealizedNetPnlNpr ?? 0;
                      const pnlPct = p.unrealizedNetPnlPct ?? 0;
                      const isPos = pnl >= 0;
                      return (
                        <div
                          key={p.id}
                          className={`px-2 py-1.5 flex items-center justify-between gap-2 ${theme.border} ${theme.tableRowHover}`}
                        >
                          <div
                            className="min-w-0 cursor-pointer"
                            onClick={() => onSelectSymbol(p.symbol)}
                          >
                            <span className={`font-bold ${theme.accentText}`}>{p.symbol}</span>{' '}
                            <span className={`text-[10px] ${theme.mutedText}`}>
                              {p.shares}sh @ {formatNum(p.entryPrice, 1)} → {formatNum(p.liveLtp ?? p.entryPrice, 1)}
                            </span>
                            <div className={`text-[9px] ${theme.mutedText}`}>
                              SL {formatNum(p.stopLoss, 1)} · T1 {formatNum(p.targets?.[0] ?? p.entryPrice, 1)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`text-[10px] font-bold ${isPos ? theme.positiveText : theme.negativeText}`}>
                              {isPos ? '+' : ''}{formatNum(pnl, 0)} ({formatPct(pnlPct, true)})
                            </span>
                            <button
                              type="button"
                              disabled={closingPosId === p.id}
                              onClick={() => void handleClosePos(p.id, p.symbol)}
                              className={`px-1.5 py-0.5 text-[9px] border cursor-pointer disabled:opacity-50 ${theme.subSurface} ${theme.negativeText}`}
                            >
                              {closingPosId === p.id ? '…' : 'CLOSE'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {dockTab === 'alerts' && (
                <>
                  {snapshot.alerts.length === 0 ? (
                    <div className={`p-3 text-[10px] ${theme.mutedText}`}>No live alerts yet.</div>
                  ) : (
                    snapshot.alerts.slice(0, 30).map((a) => (
                      <div
                        key={a.id}
                        onClick={() => onSelectSymbol(a.symbol)}
                        className={`px-2 py-1.5 cursor-pointer ${theme.border} ${theme.tableRowHover}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`font-bold text-[10px] ${theme.warningText}`}>{a.title}</span>
                          <span className={`text-[9px] shrink-0 ${theme.mutedText}`}>{a.severity}</span>
                        </div>
                        <div className={`text-[9px] truncate ${theme.mutedText}`}>{a.message}</div>
                      </div>
                    ))
                  )}
                </>
              )}

              {dockTab === 'tape' && (
                <>
                  {[...snapshot.pulses].reverse().slice(0, 30).map((p) => (
                    <div
                      key={p.timestamp}
                      className={`px-2 py-1 flex items-center justify-between gap-2 text-[10px] ${theme.border}`}
                    >
                      <span className={theme.mutedText}>{p.timeLabel}</span>
                      <span className={`font-bold ${theme.headingText}`}>
                        {p.nepseIndex ? formatNum(p.nepseIndex, 2) : '—'}
                      </span>
                      <span className={theme.bodyText}>{formatCrore(p.totalTurnover)} Cr</span>
                      <span>
                        <span className={theme.positiveText}>▲{p.advancers}</span>{' '}
                        <span className={theme.negativeText}>▼{p.decliners}</span>
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </section>

        {/* ═══════════════ RIGHT PANE: L2 ORDER BOOK + QUICK TICKET ═══════════════ */}
        <section className={`min-w-0 overflow-hidden lg:col-span-3 xl:col-span-1 min-h-[480px] lg:min-h-0 flex flex-col gap-px ${gridLineBg}`}>
          {/* Top 56%: Official NEPSE L2 5-Level Order Book Depth */}
          <div className={`flex-[56] min-h-0 flex flex-col ${panelBg}`}>
            <div className={`shrink-0 px-2 py-1 border-b ${theme.border} ${headerStripBg} flex items-center justify-between`}>
              <span className={`text-[10px] font-mono font-bold tracking-wider uppercase ${theme.warningText}`}>
                L2 DEPTH · {selectedSymbol}
              </span>
              <button
                type="button"
                onClick={() => void loadDepth(selectedSymbol)}
                className={`inline-flex items-center gap-1 text-[9px] font-mono cursor-pointer ${theme.mutedText} hover:${theme.headingText}`}
                title="Refresh official NEPSE depth"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${depthLoading ? 'animate-spin' : ''}`} />
                <span>15s</span>
              </button>
            </div>

            {!depth || !depth.available ? (
              <div className={`flex-1 flex items-center justify-center p-3 text-center text-[10px] font-mono ${theme.mutedText}`}>
                {depthLoading ? 'Loading official NEPSE depth…' : (depth?.reason || 'Order book unavailable for this ticker.')}
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5 space-y-1.5 font-mono tabular-nums">
                {/* Summary stats */}
                <div className="grid grid-cols-3 gap-1 text-[9px]">
                  <div className={`px-1.5 py-1 border ${theme.subSurface}`}>
                    <div className={theme.mutedText}>BID/ASK</div>
                    <div
                      className={`font-bold ${
                        depth.bidAskRatio === null
                          ? theme.mutedText
                          : depth.bidAskRatio >= 1
                            ? theme.positiveText
                            : theme.negativeText
                      }`}
                    >
                      {depth.bidAskRatio !== null ? `${depth.bidAskRatio.toFixed(2)}x` : '—'}
                    </div>
                  </div>
                  <div className={`px-1.5 py-1 border ${theme.subSurface}`}>
                    <div className={theme.mutedText}>SPREAD</div>
                    <div className={`font-bold ${theme.headingText}`}>
                      {depth.spreadPct !== null ? `${depth.spreadPct.toFixed(2)}%` : '—'}
                    </div>
                  </div>
                  <div className={`px-1.5 py-1 border ${theme.subSurface}`}>
                    <div className={theme.mutedText}>BIAS</div>
                    <div
                      className={`font-bold truncate ${
                        depth.imbalancePct !== null && depth.imbalancePct >= 10
                          ? theme.positiveText
                          : depth.imbalancePct !== null && depth.imbalancePct <= -10
                            ? theme.negativeText
                            : theme.warningText
                      }`}
                    >
                      {depth.pressureLabel}
                    </div>
                  </div>
                </div>

                {/* Pressure Bar */}
                <div>
                  <div className="flex justify-between text-[9px] mb-0.5">
                    <span className={theme.positiveText}>Buy {fmtCompactQty(depth.totalBuyQty)} ({buyPct.toFixed(0)}%)</span>
                    <span className={theme.negativeText}>Sell {fmtCompactQty(depth.totalSellQty)} ({(100 - buyPct).toFixed(0)}%)</span>
                  </div>
                  <div className={`w-full h-1.5 flex overflow-hidden ${theme.barTrack}`}>
                    <div className="h-full bg-emerald-500 transition-all" style={{ width: `${buyPct}%` }} />
                    <div className="h-full bg-rose-500 transition-all" style={{ width: `${100 - buyPct}%` }} />
                  </div>
                </div>

                {/* Dual-column 5-level Bids & Asks */}
                <div className="grid grid-cols-2 gap-1 text-[10px]">
                  {/* Bids */}
                  <div className="space-y-0.5">
                    <div className={`flex justify-between text-[9px] pb-0.5 border-b ${theme.border} ${theme.mutedText}`}>
                      <span>QTY</span>
                      <span>BID</span>
                    </div>
                    {depth.bids.slice(0, 5).map((b, i) => (
                      <button
                        key={`b-${i}`}
                        type="button"
                        onClick={() => {
                          setOrderEntry(b.price.toFixed(1));
                          setTicketMsg({ ok: true, text: `Entry set from Bid: Rs ${b.price.toFixed(1)}` });
                        }}
                        title={`Click to set Entry price to Bid Rs ${b.price.toFixed(1)}`}
                        className="w-full relative h-[20px] flex items-center justify-between px-1 overflow-hidden cursor-pointer hover:ring-1 hover:ring-emerald-500/60"
                      >
                        <div
                          className={`absolute inset-y-0 right-0 ${theme.isDark ? 'bg-emerald-500/20' : 'bg-emerald-200/70'}`}
                          style={{ width: `${Math.max(4, (b.quantity / maxDepthQty) * 100)}%` }}
                        />
                        <span className={`relative z-10 text-[9px] ${theme.bodyText}`}>
                          {fmtCompactQty(b.quantity)} <span className={theme.subtleText}>({b.orders})</span>
                        </span>
                        <span className={`relative z-10 font-bold ${theme.positiveText}`}>
                          {formatNum(b.price, 1)}
                        </span>
                      </button>
                    ))}
                  </div>
                  {/* Asks */}
                  <div className="space-y-0.5">
                    <div className={`flex justify-between text-[9px] pb-0.5 border-b ${theme.border} ${theme.mutedText}`}>
                      <span>ASK</span>
                      <span>QTY</span>
                    </div>
                    {depth.asks.slice(0, 5).map((a, i) => (
                      <button
                        key={`a-${i}`}
                        type="button"
                        onClick={() => {
                          setOrderEntry(a.price.toFixed(1));
                          setTicketMsg({ ok: true, text: `Entry set from Ask: Rs ${a.price.toFixed(1)}` });
                        }}
                        title={`Click to set Entry price to Ask Rs ${a.price.toFixed(1)}`}
                        className="w-full relative h-[20px] flex items-center justify-between px-1 overflow-hidden cursor-pointer hover:ring-1 hover:ring-rose-500/60"
                      >
                        <div
                          className={`absolute inset-y-0 left-0 ${theme.isDark ? 'bg-rose-500/20' : 'bg-rose-200/70'}`}
                          style={{ width: `${Math.max(4, (a.quantity / maxDepthQty) * 100)}%` }}
                        />
                        <span className={`relative z-10 font-bold ${theme.negativeText}`}>
                          {formatNum(a.price, 1)}
                        </span>
                        <span className={`relative z-10 text-[9px] ${theme.bodyText}`}>
                          {fmtCompactQty(a.quantity)} <span className={theme.subtleText}>({a.orders})</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className={`text-[8.5px] text-center ${theme.subtleText}`}>
                  Click any bid/ask row to fill ticket Entry
                </div>
              </div>
            )}
          </div>

          {/* Bottom 44%: Quick Paper Order Ticket */}
          <div className={`flex-[44] min-h-0 flex flex-col ${panelBg}`}>
            <div className={`shrink-0 px-2 py-1 border-b ${theme.border} ${headerStripBg} flex items-center justify-between`}>
              <span className={`text-[10px] font-mono font-bold tracking-wider uppercase ${theme.warningText}`}>
                PAPER TICKET
              </span>
              <button
                type="button"
                onClick={onOpenPaperDesk}
                className={`inline-flex items-center gap-0.5 text-[9px] font-mono hover:underline cursor-pointer ${theme.accentText}`}
              >
                <Briefcase className="w-2.5 h-2.5" />
                <span>Full Desk</span>
              </button>
            </div>

            <form onSubmit={(e) => void handleQuickBuy(e)} className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col justify-between gap-1.5 font-mono tabular-nums text-[10px]">
              <div className="space-y-1.5">
                {paperState && (
                  <div className="space-y-1">
                    <div className={`flex justify-between text-[9px] ${theme.mutedText}`}>
                      <span>Cash: <b className={theme.headingText}>Rs {formatNum(paperState.cashBalanceNpr, 0)}</b></span>
                      <span>Open: <b className={theme.headingText}>{paperState.openPositions.length}</b></span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {([0.1, 0.25, 0.5] as const).map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            const entry = Number(orderEntry) || activeStock?.ltp || 0;
                            if (entry <= 0) return;
                            const qty = Math.max(10, Math.floor((paperState.cashBalanceNpr * pct) / (entry * 1.005)));
                            setOrderQty(String(qty));
                          }}
                          className={`py-0.5 text-[8.5px] font-bold border cursor-pointer ${theme.subSurface} ${theme.mutedText} hover:text-amber-300 hover:border-amber-500/60`}
                        >
                          {Math.round(pct * 100)}%
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const entry = Number(orderEntry) || activeStock?.ltp || 0;
                          const stop = Number(orderStop) || 0;
                          if (entry <= 0 || stop <= 0 || entry <= stop) {
                            setTicketMsg({ ok: false, text: 'Set Stop below Entry for 2% Risk sizing.' });
                            return;
                          }
                          const riskBudget = paperState.cashBalanceNpr * 0.02;
                          const riskPerShare = entry - stop;
                          const qtyByRisk = Math.floor(riskBudget / riskPerShare);
                          const maxByCash = Math.floor(paperState.cashBalanceNpr / (entry * 1.005));
                          setOrderQty(String(Math.max(1, Math.min(qtyByRisk, maxByCash))));
                          setTicketMsg({ ok: true, text: `2% Risk sized (max loss ~Rs ${formatNum(riskBudget, 0)})` });
                        }}
                        title="Size shares so Stop Loss = 2% of available cash"
                        className={`py-0.5 text-[8.5px] font-bold border cursor-pointer ${theme.isDark ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-black' : 'border-amber-400 bg-amber-50 text-amber-800'}`}
                      >
                        2% R
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1">
                  <label className="block">
                    <span className={`text-[9px] ${theme.mutedText}`}>QTY</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={orderQty}
                      onChange={(e) => setOrderQty(e.target.value)}
                      className={`w-full px-1.5 py-0.5 text-[11px] border focus:outline-none focus:border-amber-500 ${theme.inputBg}`}
                    />
                  </label>
                  <label className="block">
                    <span className={`text-[9px] ${theme.mutedText}`}>ENTRY (Rs)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={orderEntry}
                      onChange={(e) => setOrderEntry(e.target.value)}
                      className={`w-full px-1.5 py-0.5 text-[11px] border focus:outline-none focus:border-amber-500 ${theme.inputBg}`}
                    />
                  </label>
                  <label className="block">
                    <span className={`text-[9px] ${theme.mutedText}`}>STOP (Rs)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={orderStop}
                      onChange={(e) => setOrderStop(e.target.value)}
                      className={`w-full px-1.5 py-0.5 text-[11px] border focus:outline-none focus:border-amber-500 ${theme.inputBg}`}
                    />
                  </label>
                  <label className="block">
                    <span className={`text-[9px] ${theme.mutedText}`}>TARGET (Rs)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={orderTarget}
                      onChange={(e) => setOrderTarget(e.target.value)}
                      className={`w-full px-1.5 py-0.5 text-[11px] border focus:outline-none focus:border-amber-500 ${theme.inputBg}`}
                    />
                  </label>
                </div>

                {ticketCalc && (
                  <div className={`grid grid-cols-2 gap-x-2 gap-y-0.5 px-1.5 py-1 border text-[9px] ${theme.subSurface}`}>
                    <span className={theme.mutedText}>Cost: <b className={theme.headingText}>Rs {formatNum(ticketCalc.buy.total, 0)}</b></span>
                    <span className={theme.mutedText}>Fee: <b className={theme.bodyText}>Rs {formatNum(ticketCalc.buy.fee, 0)}</b></span>
                    <span className={theme.mutedText}>BE: <b className={theme.warningText}>{formatNum(ticketCalc.be, 2)}</b></span>
                    <span className={theme.mutedText}>
                      R:R:{' '}
                      <b className={ticketCalc.netRr && ticketCalc.netRr >= 1.5 ? theme.positiveText : theme.bodyText}>
                        {ticketCalc.netRr ? `1:${ticketCalc.netRr.toFixed(2)}` : '—'}
                      </b>
                    </span>
                  </div>
                )}

                {ticketMsg && (
                  <div className={`text-[9px] px-1.5 py-0.5 border ${ticketMsg.ok ? theme.badgeLive : theme.isDark ? 'border-rose-800 bg-rose-950/60 text-rose-300' : 'border-rose-300 bg-rose-50 text-rose-700'}`}>
                    {ticketMsg.text}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submittingBuy || !activeStock || !ticketCalc}
                className="w-full py-1.5 text-[10px] font-bold tracking-wide bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer transition-colors"
              >
                {submittingBuy
                  ? 'SUBMITTING…'
                  : `BUY ${ticketCalc?.qty ?? 0} ${activeStock?.symbol ?? ''} (PAPER)`}
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Full-Screen TradingView & Watchlist SMC Technical Analysis Workstation */}
      {tvFullscreenOpen && tvActiveSymbol && (() => {
        const modeSwitch = (
          <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[10px] font-mono font-bold shrink-0 mr-1">
            <button
              type="button"
              onClick={() => setTvMode('tv')}
              className={`px-2 py-1 cursor-pointer transition-colors ${
                tvMode === 'tv'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="TradingView Pro Chart with drawing tools, 6 candle types, indicators & bar replay"
            >
              TV PRO
            </button>
            <button
              type="button"
              onClick={() => setTvMode('smc')}
              className={`px-2 py-1 cursor-pointer border-l border-slate-300 dark:border-slate-700 transition-colors ${
                tvMode === 'smc'
                  ? 'bg-amber-500 text-black'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Watchlist SMC AnalyzerChart (Order Blocks, FVGs, BOS/CHoCH, Supply/Demand, Liquidity)"
            >
              SMC
            </button>
          </div>
        );

        if (tvMode === 'smc') {
          return (
            <div className="fixed inset-0 z-50 bg-white dark:bg-slate-950 flex flex-col overflow-hidden">
              <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {modeSwitch}
                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={smcSearch}
                      onFocus={() => setSmcSearchOpen(true)}
                      onBlur={() => window.setTimeout(() => setSmcSearchOpen(false), 140)}
                      onChange={(e) => {
                        setSmcSearch(e.target.value);
                        setSmcSearchOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const pick =
                            smcFilteredSymbols[0]?.symbol || smcSearch.trim().toUpperCase();
                          if (pick && /^[A-Z0-9._-]{1,20}$/.test(pick)) {
                            handleTvSelectSymbol(pick);
                            setSmcSearch('');
                            setSmcSearchOpen(false);
                          }
                        } else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setSmcSearchOpen(false);
                        }
                      }}
                      placeholder={`Search (${tvActiveSymbol})…`}
                      className="w-36 pl-6 pr-2 py-1 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    {smcSearchOpen && (
                      <div className="absolute left-0 top-full mt-1 z-[70] w-64 max-h-64 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg">
                        {smcFilteredSymbols.map((s) => (
                          <button
                            key={s.symbol}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleTvSelectSymbol(s.symbol);
                              setSmcSearch('');
                              setSmcSearchOpen(false);
                            }}
                            className="w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                          >
                            <span className="font-mono font-bold shrink-0">{s.symbol}</span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{s.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="px-2 py-1 text-xs font-mono font-bold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-amber-600 dark:text-amber-400">
                    {tvActiveSymbol}
                  </span>
                  <div className="inline-flex items-center rounded bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[10px] font-mono">
                    {(['1D', '1W', '1M'] as const).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setSmcTf(tf)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          smcTf === tf ? 'bg-white dark:bg-slate-950 text-blue-600 dark:text-blue-400 font-bold' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex items-center rounded bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[10px] font-mono uppercase">
                    {(['clean', 'pa', 'smc', 'all'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSmcPreset(p)}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          smcPreset === p ? 'bg-amber-500 text-black font-bold' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex items-center gap-1 text-[10px] font-mono">
                    {(
                      [
                        ['ema20', 'E20'],
                        ['ema50', 'E50'],
                        ['ema200', 'E200'],
                        ['bollinger', 'BB'],
                        ['rsi', 'RSI'],
                        ['macd', 'MACD'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSmcInd((prev) => ({ ...prev, [k]: !prev[k] }))}
                        className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                          smcInd[k]
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTvFullscreenOpen(false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium cursor-pointer hover:opacity-90"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Exit (Esc)</span>
                </button>
              </div>
              <div className="flex-1 min-h-0 p-2 overflow-y-auto">
                {smcLoading ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 font-mono text-xs text-slate-500">
                    <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
                    <span>Loading SMC Analyzer for {tvActiveSymbol} ({smcTf})…</span>
                  </div>
                ) : !smcAnalysis || smcAnalysis.symbol.toUpperCase() !== tvActiveSymbol ? (
                  <div className="h-full flex flex-col items-center justify-center gap-3 font-mono text-xs text-slate-500 px-4 text-center">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold">
                      {smcError || `No historical ${smcTf} SMC data found for ${tvActiveSymbol}.`}
                    </span>
                    <span className="text-[11px] max-w-md text-slate-500 dark:text-slate-400">
                      SMC Analyzer needs archived daily OHLCV sessions. Switch to TV PRO chart (for live/session view) or retry after syncing EOD history.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSmcRetryTick((n) => n + 1)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-sans font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => setTvMode('tv')}
                        className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-sans font-semibold cursor-pointer hover:bg-blue-700"
                      >
                        Open TV PRO Chart
                      </button>
                    </div>
                  </div>
                ) : (
                  <AnalyzerChart
                    data={smcAnalysis}
                    overlays={smcOverlays}
                    selectedSetup={smcAnalysis.setups?.[0] ?? null}
                    themeMode={theme.isDark ? 'dark' : 'light'}
                    indicatorToggles={smcInd}
                    indicatorData={smcIndicatorData}
                    extraPriceLines={smcExtraPriceLines}
                    height={Math.max(460, (typeof window !== 'undefined' ? window.innerHeight : 800) - (smcInd.rsi ? 200 : 120) - (smcInd.macd ? 130 : 0))}
                  />
                )}
              </div>
            </div>
          );
        }

        return (
          <div className="fixed inset-0 z-50">
            {tvLoading && tvHistory.length === 0 ? (
              <div className="fixed inset-0 z-50 bg-white dark:bg-slate-950 flex flex-col items-center justify-center gap-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
                <span>Loading full OHLCV history for {tvActiveSymbol}…</span>
                <button
                  type="button"
                  onClick={() => setTvFullscreenOpen(false)}
                  className="px-3 py-1 border border-slate-300 dark:border-slate-700 rounded cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-900"
                >
                  Close (Esc)
                </button>
              </div>
            ) : (
              <TradingViewChart
                symbol={tvActiveSymbol}
                history={tvHistory}
                lookbackDays={120}
                levels={tvLevels}
                showSR={tvShowSR}
                onToggleSR={setTvShowSR}
                symbols={tvSymbols}
                onSelectSymbol={handleTvSelectSymbol}
                watchlist={watchlist}
                isStarred={watchlist.includes(tvActiveSymbol)}
                onToggleStar={() => toggleSymbol(tvActiveSymbol)}
                defaultFullscreen
                onExitFullscreen={() => setTvFullscreenOpen(false)}
                extraHeaderControl={modeSwitch}
              />
            )}
          </div>
        );
      })()}
    </div>
  );
};
