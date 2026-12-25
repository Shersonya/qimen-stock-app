/**
 * Strictly Causal A-Share Chanlun Real-Constraint Backtest Engine.
 *
 * Pure TypeScript, zero external dependencies.
 * Enforces real A-share trading microstructure:
 * - T+1 open execution for all signals confirmed at T close (zero same-bar lookahead)
 * - Strict T+1 holding rule (cannot exit on entry day)
 * - Board-exact ±10% / ±20% / ±30% limit-up entry block (一字涨停无法买入)
 * - Board-exact limit-down exit deferral (一字跌停卖不出顺延)
 * - Limit-up lock holding rule (涨停锁仓不因趋势/卖点提前下车)
 * - Bilateral commission + 0.05% A-share sell stamp duty + slippage
 * - Optional causal G3 market-breadth regime throttle (RISK_ON 100% / CAUTION 50% / RISK_OFF 30%)
 */

import {
  analyzeAShareChanlunSeries,
  getAShareLimitPct,
  isAShareLimitDownClose,
  isAShareLimitUpClose,
  type AShareChanlunSeriesAnalysis,
  type AShareChanlunSignal,
  type AShareChanlunSignalKind,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';
import type { MarketBreadthRegime } from '@/lib/contracts/dragon-head-v2';

export type AShareChanlunPresetId = 'b0_legacy' | 'g1_graft' | 'g3_breadth' | 'custom';

export type AShareChanlunBuyTypeFlags = {
  b1: boolean;
  b2: boolean;
  b2s: boolean;
  b3: boolean;
  firstYin: boolean;
  breakout: boolean;
};

export type AShareChanlunStopLossMode = 'pivot_bottom' | 'structural';
export type AShareChanlunExitMode = 'trend_defense' | 'chanlun_sell';
export type AShareChanlunMaxStopLossPct = 15 | 20 | null;
export type AShareChanlunLookbackYears = 1 | 2 | 3;

export type AShareChanlunBacktestConfig = {
  preset: AShareChanlunPresetId;
  buyTypes: AShareChanlunBuyTypeFlags;
  stopLossMode: AShareChanlunStopLossMode;
  maxStopLossPct: AShareChanlunMaxStopLossPct;
  limitUpLock: boolean;
  exitMode: AShareChanlunExitMode;
  enableBreadthGate: boolean;
  lookbackYears: AShareChanlunLookbackYears;
  initialCapital: number;
  commissionRate: number;
  stampDutyRate: number;
  slippageRate: number;
};

export type AShareChanlunPresetMeta = {
  id: Exclude<AShareChanlunPresetId, 'custom'>;
  name: string;
  shortName: string;
  description: string;
  config: AShareChanlunBacktestConfig;
};

const BASE_FRICTION = {
  initialCapital: 100_000,
  commissionRate: 0.0003,
  stampDutyRate: 0.0005,
  slippageRate: 0.0005,
} as const;

export const CHANLUN_BACKTEST_PRESETS: Record<
  Exclude<AShareChanlunPresetId, 'custom'>,
  AShareChanlunPresetMeta
> = {
  b0_legacy: {
    id: 'b0_legacy',
    name: 'B0 原版美港缠论',
    shortName: 'B0 原版',
    description: '仅 2/2s/3a/3b 结构买点，结构止损 ≤15%，无涨停锁仓，缠论卖点离场。',
    config: {
      preset: 'b0_legacy',
      buyTypes: {
        b1: false,
        b2: true,
        b2s: true,
        b3: true,
        firstYin: false,
        breakout: false,
      },
      stopLossMode: 'structural',
      maxStopLossPct: 15,
      limitUpLock: false,
      exitMode: 'chanlun_sell',
      enableBreadthGate: false,
      lookbackYears: 2,
      ...BASE_FRICTION,
    },
  },
  g1_graft: {
    id: 'g1_graft',
    name: 'G1 A股核心嫁接',
    shortName: 'G1 核心嫁接',
    description: '全买点 + 缩量首阴 + ZG/20D 突破，笔底实损，涨停锁仓，趋势防守离场。',
    config: {
      preset: 'g1_graft',
      buyTypes: {
        b1: true,
        b2: true,
        b2s: true,
        b3: true,
        firstYin: true,
        breakout: true,
      },
      stopLossMode: 'pivot_bottom',
      maxStopLossPct: 20,
      limitUpLock: true,
      exitMode: 'trend_defense',
      enableBreadthGate: false,
      lookbackYears: 2,
      ...BASE_FRICTION,
    },
  },
  g3_breadth: {
    id: 'g3_breadth',
    name: 'G3 嫁接+宽度总闸',
    shortName: 'G3 宽度总闸',
    description: 'G1 核心嫁接叠加因果市场宽度总闸（进攻 100% / 半仓 50% / 防守 30% 禁追突破）。',
    config: {
      preset: 'g3_breadth',
      buyTypes: {
        b1: true,
        b2: true,
        b2s: true,
        b3: true,
        firstYin: true,
        breakout: true,
      },
      stopLossMode: 'pivot_bottom',
      maxStopLossPct: 20,
      limitUpLock: true,
      exitMode: 'trend_defense',
      enableBreadthGate: true,
      lookbackYears: 2,
      ...BASE_FRICTION,
    },
  },
};

export const DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG: AShareChanlunBacktestConfig =
  CHANLUN_BACKTEST_PRESETS.g3_breadth.config;

export function createChanlunBacktestConfigFromPreset(
  presetId: Exclude<AShareChanlunPresetId, 'custom'>,
  overrides: Partial<AShareChanlunBacktestConfig> = {},
): AShareChanlunBacktestConfig {
  const base = CHANLUN_BACKTEST_PRESETS[presetId].config;
  return {
    ...base,
    ...overrides,
    buyTypes: {
      ...base.buyTypes,
      ...(overrides.buyTypes ?? {}),
    },
    preset: overrides.preset ?? presetId,
  };
}

export type AShareBreadthPoint = {
  date: string;
  regime: MarketBreadthRegime;
  budgetMultiplier: 1 | 0.5 | 0.3;
  pillarsPassed: number;
  pillarsEvaluated: number;
};

export type AShareChanlunBacktestTrade = {
  id: number;
  entryIdx: number;
  entryDate: string;
  entryPx: number;
  entryReason: string;
  entryKind: AShareChanlunSignalKind;
  exitIdx: number;
  exitDate: string;
  exitPx: number;
  exitReason: string;
  holdDays: number;
  weight: number;
  returnPct: number;
  netPnlPct: number;
  stopPx: number;
  defensePx: number | null;
  maxFavorablePct: number;
  maxAdversePct: number;
  isOpen: boolean;
};

export type AShareChanlunBlockedEvent = {
  idx: number;
  date: string;
  kind: 'limit_up_block' | 'limit_down_defer' | 'stop_too_wide' | 'breadth_throttle';
  detail: string;
};

export type AShareChanlunEquityPoint = {
  idx: number;
  date: string;
  nav: number;
  buyHoldNav: number;
  inPosition: boolean;
  positionWeight: number;
  regime: MarketBreadthRegime;
};

export type AShareChanlunBacktestKpis = {
  totalReturnPct: number;
  buyHoldReturnPct: number;
  excessReturnPct: number;
  annualizedReturnPct: number;
  maxDrawdownPct: number;
  buyHoldMaxDrawdownPct: number;
  profitFactor: number | null;
  winRatePct: number;
  tradeCount: number;
  closedTradeCount: number;
  avgTradeReturnPct: number;
  avgHoldDays: number;
  limitUpBlockedCount: number;
  limitDownDeferredCount: number;
  limitUpLockHoldDays: number;
  breadthThrottledCount: number;
  stopTooWideCount: number;
  currentPosition: {
    entryDate: string;
    entryPx: number;
    stopPx: number;
    defensePx: number | null;
    weight: number;
    unrealizedPct: number;
    entryReason: string;
  } | null;
};

export type AShareChanlunBacktestResult = {
  code: string;
  limitPct: number;
  config: AShareChanlunBacktestConfig;
  evalStartIdx: number;
  evalStartDate: string | null;
  evalEndDate: string | null;
  tradingDays: number;
  kpis: AShareChanlunBacktestKpis;
  equityCurve: AShareChanlunEquityPoint[];
  trades: AShareChanlunBacktestTrade[];
  blockedEvents: AShareChanlunBlockedEvent[];
};

export type AShareChanlunBacktestOptions = {
  breadthSeries?: readonly AShareBreadthPoint[];
  precomputedSeries?: AShareChanlunSeriesAnalysis;
  evalStartDate?: string;
  evalStartIdx?: number;
};

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

type IndexTrendSample = {
  date: string;
  above20: boolean;
  above50: boolean;
  ma20Rising: boolean;
};

function extractIndexTrendByDate(
  rawBars?: readonly ChanlunBarInput[],
): Map<string, IndexTrendSample> {
  const map = new Map<string, IndexTrendSample>();
  if (!Array.isArray(rawBars) || rawBars.length < 20) return map;

  const parsed = rawBars
    .map((b) => ({
      date: String(b.tradeDate ?? b.d ?? b.date ?? '').trim(),
      close: Number(b.close ?? b.c ?? 0),
    }))
    .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const n = parsed.length;
  const ma20: Array<number | null> = new Array(n).fill(null);
  const ma50: Array<number | null> = new Array(n).fill(null);

  let s20 = 0;
  let s50 = 0;
  for (let i = 0; i < n; i += 1) {
    const c = parsed[i]!.close;
    s20 += c;
    s50 += c;
    if (i >= 20) s20 -= parsed[i - 20]!.close;
    if (i >= 50) s50 -= parsed[i - 50]!.close;
    if (i >= 19) ma20[i] = s20 / 20;
    if (i >= 49) ma50[i] = s50 / 50;

    if (ma20[i] !== null) {
      const m20 = ma20[i]!;
      const m50 = ma50[i];
      const m20Prev5 = i >= 24 ? ma20[i - 5] : null;
      map.set(parsed[i]!.date, {
        date: parsed[i]!.date,
        above20: c >= m20,
        above50: m50 !== null ? c >= m50 : c >= m20,
        ma20Rising: m20Prev5 !== null ? m20 >= m20Prev5 : c >= m20,
      });
    }
  }

  return map;
}

/**
 * Compute strictly causal historical G3 market-breadth series from benchmark indices.
 * At each trading date `d`, only index closes <= `d` are used.
 */
export function computeCausalBreadthSeries(input: {
  csi300Bars?: readonly ChanlunBarInput[];
  chinextBars?: readonly ChanlunBarInput[];
  csi1000Bars?: readonly ChanlunBarInput[];
}): AShareBreadthPoint[] {
  const m300 = extractIndexTrendByDate(input.csi300Bars);
  const mCy = extractIndexTrendByDate(input.chinextBars);
  const m1000 = extractIndexTrendByDate(input.csi1000Bars);

  const dateSet = new Set<string>([...m300.keys(), ...mCy.keys(), ...m1000.keys()]);
  const dates = Array.from(dateSet).sort();

  const out: AShareBreadthPoint[] = [];
  let last300: IndexTrendSample | null = null;
  let lastCy: IndexTrendSample | null = null;
  let last1000: IndexTrendSample | null = null;

  for (const date of dates) {
    if (m300.has(date)) last300 = m300.get(date)!;
    if (mCy.has(date)) lastCy = mCy.get(date)!;
    if (m1000.has(date)) last1000 = m1000.get(date)!;

    const csi300Ok = last300
      ? last300.above20 || (last300.above50 && last300.ma20Rising)
      : null;
    const smallGrowthOk =
      lastCy || last1000
        ? Boolean(lastCy?.above20 || last1000?.above20)
        : null;
    const momentumOk = last300
      ? last300.ma20Rising || Boolean(last300.above50 && (lastCy?.above50 ?? true))
      : null;

    const flags = [csi300Ok, smallGrowthOk, momentumOk];
    const pillarsEvaluated = flags.filter((v) => v !== null).length;
    const pillarsPassed = flags.filter((v) => v === true).length;

    let regime: MarketBreadthRegime = 'CAUTION';
    if (pillarsEvaluated > 0) {
      const normalized =
        pillarsEvaluated === 3
          ? pillarsPassed
          : Math.round((pillarsPassed / pillarsEvaluated) * 3);
      if (normalized >= 3) regime = 'RISK_ON';
      else if (normalized >= 1) regime = 'CAUTION';
      else regime = 'RISK_OFF';
    }

    const budgetMultiplier: 1 | 0.5 | 0.3 =
      regime === 'RISK_ON' ? 1 : regime === 'CAUTION' ? 0.5 : 0.3;

    out.push({
      date,
      regime,
      budgetMultiplier,
      pillarsPassed,
      pillarsEvaluated,
    });
  }

  return out;
}

function lookupCausalBreadth(
  sortedBreadth: readonly AShareBreadthPoint[],
  date: string,
): AShareBreadthPoint | null {
  if (sortedBreadth.length === 0) return null;
  let lo = 0;
  let hi = sortedBreadth.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedBreadth[mid]!.date <= date) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? sortedBreadth[ans]! : null;
}

function isSignalEnabled(
  kind: AShareChanlunSignalKind,
  buyTypes: AShareChanlunBuyTypeFlags,
): boolean {
  switch (kind) {
    case '1':
    case '1p':
      return buyTypes.b1;
    case '2':
      return buyTypes.b2;
    case '2s':
      return buyTypes.b2s;
    case '3a':
    case '3b':
      return buyTypes.b3;
    case 'first_yin_pullback':
      return buyTypes.firstYin;
    case 'zg_breakout':
    case 'donchian_20d':
      return buyTypes.breakout;
    default:
      return false;
  }
}

function buySignalPriority(kind: AShareChanlunSignalKind): number {
  switch (kind) {
    case '3b':
      return 9;
    case '3a':
      return 8;
    case '2s':
      return 7;
    case '2':
      return 6;
    case 'first_yin_pullback':
      return 5;
    case 'zg_breakout':
      return 4;
    case 'donchian_20d':
      return 3;
    case '1':
      return 2;
    case '1p':
      return 1;
    default:
      return 0;
  }
}

function computeMaxDrawdownPct(navs: number[]): number {
  let peak = 0;
  let maxDd = 0;
  for (const v of navs) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = ((peak - v) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
  }
  return round2(maxDd);
}

function shiftDateYears(isoDate: string, years: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const y = Number(m[1]) - years;
  return `${String(y).padStart(4, '0')}-${m[2]}-${m[3]}`;
}

export function runAShareChanlunBacktest(
  rawBars: readonly ChanlunBarInput[],
  code: string,
  configInput: Partial<AShareChanlunBacktestConfig> = {},
  options: AShareChanlunBacktestOptions = {},
): AShareChanlunBacktestResult {
  const baseCfg =
    configInput.preset && configInput.preset !== 'custom'
      ? CHANLUN_BACKTEST_PRESETS[configInput.preset].config
      : DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG;

  const config: AShareChanlunBacktestConfig = {
    ...baseCfg,
    ...configInput,
    buyTypes: {
      ...baseCfg.buyTypes,
      ...(configInput.buyTypes ?? {}),
    },
  };

  const series =
    options.precomputedSeries ?? analyzeAShareChanlunSeries(rawBars, code);
  const { bars, dailyStates } = series;
  const n = bars.length;
  const limitPct = getAShareLimitPct(code);

  if (n < 25) {
    return {
      code,
      limitPct,
      config,
      evalStartIdx: 0,
      evalStartDate: bars[0]?.tradeDate ?? null,
      evalEndDate: bars[n - 1]?.tradeDate ?? null,
      tradingDays: 0,
      kpis: {
        totalReturnPct: 0,
        buyHoldReturnPct: 0,
        excessReturnPct: 0,
        annualizedReturnPct: 0,
        maxDrawdownPct: 0,
        buyHoldMaxDrawdownPct: 0,
        profitFactor: null,
        winRatePct: 0,
        tradeCount: 0,
        closedTradeCount: 0,
        avgTradeReturnPct: 0,
        avgHoldDays: 0,
        limitUpBlockedCount: 0,
        limitDownDeferredCount: 0,
        limitUpLockHoldDays: 0,
        breadthThrottledCount: 0,
        stopTooWideCount: 0,
        currentPosition: null,
      },
      equityCurve: [],
      trades: [],
      blockedEvents: [],
    };
  }

  let evalStartIdx = 20;
  if (typeof options.evalStartIdx === 'number' && Number.isFinite(options.evalStartIdx)) {
    evalStartIdx = Math.max(20, Math.min(n - 1, Math.floor(options.evalStartIdx)));
  } else if (options.evalStartDate) {
    const found = bars.findIndex((b) => b.tradeDate >= options.evalStartDate!);
    evalStartIdx = found >= 0 ? Math.max(20, found) : Math.max(20, n - 1);
  } else {
    const lastDate = bars[n - 1]!.tradeDate;
    const cutoffDate = shiftDateYears(lastDate, config.lookbackYears);
    const found = bars.findIndex((b) => b.tradeDate >= cutoffDate);
    evalStartIdx = found >= 0 ? Math.max(20, found) : 20;
  }

  const sortedBreadth =
    options.breadthSeries && options.breadthSeries.length > 0
      ? [...options.breadthSeries].sort((a, b) => a.date.localeCompare(b.date))
      : [];

  const buyFriction = 1 + config.commissionRate + config.slippageRate;
  const sellFriction = 1 - config.commissionRate - config.stampDutyRate - config.slippageRate;

  let cash = config.initialCapital;
  const baseBuyHoldClose = bars[evalStartIdx]!.close;

  type ActivePosition = {
    entryIdx: number;
    entryDate: string;
    entryPx: number;
    effectiveBuyPx: number;
    shares: number;
    weight: number;
    entryReason: string;
    entryKind: AShareChanlunSignalKind;
    stopPx: number;
    defensePx: number | null;
    maxPrice: number;
    minPrice: number;
  };

  type PendingEntry = {
    signalIdx: number;
    reason: string;
    kind: AShareChanlunSignalKind;
    stopPx: number;
    defensePx: number | null;
    weight: number;
  };

  type PendingExit = {
    reason: string;
    queuedIdx: number;
  };

  let position: ActivePosition | null = null;
  let pendingEntry: PendingEntry | null = null;
  let pendingExit: PendingExit | null = null;

  const equityCurve: AShareChanlunEquityPoint[] = [];
  const trades: AShareChanlunBacktestTrade[] = [];
  const blockedEvents: AShareChanlunBlockedEvent[] = [];

  let tradeIdSeq = 1;
  let limitUpBlockedCount = 0;
  let limitDownDeferredCount = 0;
  let limitUpLockHoldDays = 0;
  let breadthThrottledCount = 0;
  let stopTooWideCount = 0;

  for (let t = evalStartIdx; t < n; t += 1) {
    const bar = bars[t]!;
    const prevBar = bars[t - 1]!;
    const state = dailyStates[t]!;
    const prevState = dailyStates[t - 1]!;

    const breadthPt = config.enableBreadthGate
      ? lookupCausalBreadth(sortedBreadth, bar.tradeDate)
      : null;
    const regime: MarketBreadthRegime = breadthPt?.regime ?? 'RISK_ON';
    const regimeMult: 1 | 0.5 | 0.3 = breadthPt?.budgetMultiplier ?? 1;

    // ===== 1. Execute T+1 Open Orders =====
    if (pendingExit && position && t > position.entryIdx) {
      const openLimitDown = isAShareLimitDownClose(bar.open, prevBar.close, limitPct);
      const lockedLimitDown = isAShareLimitDownClose(bar.high, prevBar.close, limitPct);

      if (openLimitDown && lockedLimitDown) {
        limitDownDeferredCount += 1;
        blockedEvents.push({
          idx: t,
          date: bar.tradeDate,
          kind: 'limit_down_defer',
          detail: `${bar.tradeDate} 一字跌停封死（开 ${bar.open.toFixed(2)}），卖出顺延至次日`,
        });
      } else {
        const effectiveSellPx = bar.open * sellFriction;
        const proceeds = position.shares * effectiveSellPx;
        cash += proceeds;

        const returnPct = round2(
          ((effectiveSellPx / position.effectiveBuyPx) - 1) * 100,
        );
        const netPnlPct = round2(returnPct * position.weight);
        const maxFav = round2(((Math.max(position.maxPrice, bar.open) / position.entryPx) - 1) * 100);
        const maxAdv = round2(((Math.min(position.minPrice, bar.open) / position.entryPx) - 1) * 100);

        trades.push({
          id: tradeIdSeq++,
          entryIdx: position.entryIdx,
          entryDate: position.entryDate,
          entryPx: position.entryPx,
          entryReason: position.entryReason,
          entryKind: position.entryKind,
          exitIdx: t,
          exitDate: bar.tradeDate,
          exitPx: round2(bar.open),
          exitReason: pendingExit.reason,
          holdDays: t - position.entryIdx,
          weight: position.weight,
          returnPct,
          netPnlPct,
          stopPx: position.stopPx,
          defensePx: position.defensePx,
          maxFavorablePct: maxFav,
          maxAdversePct: maxAdv,
          isOpen: false,
        });

        position = null;
        pendingExit = null;
      }
    }

    if (pendingEntry && !position) {
      const openLimitUp = isAShareLimitUpClose(bar.open, prevBar.close, limitPct);
      const lockedLimitUp = isAShareLimitUpClose(bar.low, prevBar.close, limitPct);

      if (openLimitUp && (lockedLimitUp || prevBar.isLimitUp)) {
        limitUpBlockedCount += 1;
        blockedEvents.push({
          idx: t,
          date: bar.tradeDate,
          kind: 'limit_up_block',
          detail: `${bar.tradeDate} 开盘涨停封板阻断买入（信号 ${pendingEntry.reason}，±${limitPct}%）`,
        });
        pendingEntry = null;
      } else {
        const effectiveBuyPx = bar.open * buyFriction;
        const allocCash = cash * pendingEntry.weight;
        const shares = allocCash / effectiveBuyPx;
        cash -= allocCash;

        const adjustedStop =
          pendingEntry.stopPx < bar.open
            ? pendingEntry.stopPx
            : round2(bar.open * 0.92);

        position = {
          entryIdx: t,
          entryDate: bar.tradeDate,
          entryPx: round2(bar.open),
          effectiveBuyPx,
          shares,
          weight: pendingEntry.weight,
          entryReason: pendingEntry.reason,
          entryKind: pendingEntry.kind,
          stopPx: adjustedStop,
          defensePx: pendingEntry.defensePx,
          maxPrice: bar.high,
          minPrice: bar.low,
        };
        pendingEntry = null;
      }
    }

    // ===== 2. Mark-to-Market at Close =====
    const equity = cash + (position ? position.shares * bar.close : 0);
    const nav = round4(equity / config.initialCapital);
    const buyHoldNav = round4(bar.close / baseBuyHoldClose);

    equityCurve.push({
      idx: t,
      date: bar.tradeDate,
      nav,
      buyHoldNav,
      inPosition: Boolean(position),
      positionWeight: position ? position.weight : 0,
      regime,
    });

    // ===== 3. Causal Close Decisions (Queue for T+1 Open) =====
    if (position) {
      position.maxPrice = Math.max(position.maxPrice, bar.high);
      position.minPrice = Math.min(position.minPrice, bar.low);

      if (
        state.trendDefensePx !== null &&
        state.trendDefensePx < bar.close &&
        (position.defensePx === null || state.trendDefensePx > position.defensePx)
      ) {
        position.defensePx = state.trendDefensePx;
      }

      if (!pendingExit) {
        const hardStopHit = position.stopPx > 0 && bar.close < position.stopPx;
        const lockedLimitUpHold = config.limitUpLock && state.isLimitUp;

        if (hardStopHit) {
          pendingExit = {
            reason:
              config.stopLossMode === 'pivot_bottom'
                ? '笔底实损止损'
                : '结构止损离场',
            queuedIdx: t,
          };
        } else if (lockedLimitUpHold) {
          limitUpLockHoldDays += 1;
        } else if (config.exitMode === 'trend_defense') {
          const twoBelowMa20 =
            state.ma20 !== null &&
            prevState.ma20 !== null &&
            bar.close < state.ma20 &&
            prevBar.close < prevState.ma20;
          const brokeDefense =
            position.defensePx !== null &&
            bar.close < position.defensePx &&
            (state.ma20 === null || bar.close < state.ma20);
          const sellBelowMa20 =
            state.sellSignals.length > 0 &&
            state.ma20 !== null &&
            bar.close < state.ma20;

          if (sellBelowMa20) {
            pendingExit = {
              reason: `顶背离破MA20(${state.sellSignals[0]!.label})`,
              queuedIdx: t,
            };
          } else if (twoBelowMa20) {
            pendingExit = {
              reason: '连破MA20趋势防守',
              queuedIdx: t,
            };
          } else if (brokeDefense && t > position.entryIdx) {
            pendingExit = {
              reason: '跌破趋势防守位',
              queuedIdx: t,
            };
          }
        } else if (state.sellSignals.length > 0) {
          pendingExit = {
            reason: `缠论卖点(${state.sellSignals[0]!.label})`,
            queuedIdx: t,
          };
        }
      }
    } else if (!pendingEntry) {
      const enabledBuys = state.buySignals.filter((sig) =>
        isSignalEnabled(sig.kind, config.buyTypes),
      );
      if (enabledBuys.length > 0) {
        const chosen: AShareChanlunSignal = [...enabledBuys].sort(
          (a, b) => buySignalPriority(b.kind) - buySignalPriority(a.kind),
        )[0]!;

        const rawStopPx =
          config.stopLossMode === 'pivot_bottom'
            ? (chosen.pivotStopPx ?? chosen.structuralStopPx)
            : (chosen.structuralStopPx ?? chosen.pivotStopPx);
        const stopPx =
          rawStopPx !== null && rawStopPx > 0 && rawStopPx < bar.close
            ? rawStopPx
            : round2(bar.close * 0.92);
        const stopWidthPct = ((bar.close - stopPx) / bar.close) * 100;

        if (config.maxStopLossPct !== null && stopWidthPct > config.maxStopLossPct) {
          stopTooWideCount += 1;
          blockedEvents.push({
            idx: t,
            date: bar.tradeDate,
            kind: 'stop_too_wide',
            detail: `${bar.tradeDate} ${chosen.label} 止损宽度 ${stopWidthPct.toFixed(1)}% > ${config.maxStopLossPct}% 放弃`,
          });
        } else {
          const isBreakoutChase =
            chosen.kind === 'zg_breakout' || chosen.kind === 'donchian_20d';

          if (config.enableBreadthGate && regime === 'RISK_OFF' && isBreakoutChase) {
            breadthThrottledCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'breadth_throttle',
              detail: `${bar.tradeDate} G3 防守期(RISK_OFF)拦截追高突破(${chosen.label})`,
            });
          } else {
            const weight = config.enableBreadthGate ? regimeMult : 1;
            if (config.enableBreadthGate && weight < 1) {
              breadthThrottledCount += 1;
              blockedEvents.push({
                idx: t,
                date: bar.tradeDate,
                kind: 'breadth_throttle',
                detail: `${bar.tradeDate} G3 ${regime} 仓位降档至 ${Math.round(weight * 100)}%`,
              });
            }

            pendingEntry = {
              signalIdx: t,
              reason: chosen.label,
              kind: chosen.kind,
              stopPx,
              defensePx: chosen.trendDefensePx ?? state.trendDefensePx,
              weight,
            };
          }
        }
      }
    }
  }

  // Record open position if still held on final bar
  let currentPosition: AShareChanlunBacktestKpis['currentPosition'] = null;
  if (position) {
    const lastBar = bars[n - 1]!;
    const effectiveNowPx = lastBar.close * sellFriction;
    const unrealizedPct = round2(
      ((effectiveNowPx / position.effectiveBuyPx) - 1) * 100,
    );
    const maxFav = round2(((position.maxPrice / position.entryPx) - 1) * 100);
    const maxAdv = round2(((position.minPrice / position.entryPx) - 1) * 100);

    currentPosition = {
      entryDate: position.entryDate,
      entryPx: position.entryPx,
      stopPx: position.stopPx,
      defensePx: position.defensePx,
      weight: position.weight,
      unrealizedPct,
      entryReason: position.entryReason,
    };

    trades.push({
      id: tradeIdSeq++,
      entryIdx: position.entryIdx,
      entryDate: position.entryDate,
      entryPx: position.entryPx,
      entryReason: position.entryReason,
      entryKind: position.entryKind,
      exitIdx: n - 1,
      exitDate: lastBar.tradeDate,
      exitPx: round2(lastBar.close),
      exitReason: '持仓中（期末市值）',
      holdDays: n - 1 - position.entryIdx,
      weight: position.weight,
      returnPct: unrealizedPct,
      netPnlPct: round2(unrealizedPct * position.weight),
      stopPx: position.stopPx,
      defensePx: position.defensePx,
      maxFavorablePct: maxFav,
      maxAdversePct: maxAdv,
      isOpen: true,
    });
  }

  const finalNav = equityCurve.at(-1)?.nav ?? 1;
  const finalBhNav = equityCurve.at(-1)?.buyHoldNav ?? 1;
  const tradingDays = equityCurve.length;
  const totalReturnPct = round2((finalNav - 1) * 100);
  const buyHoldReturnPct = round2((finalBhNav - 1) * 100);
  const excessReturnPct = round2(totalReturnPct - buyHoldReturnPct);
  const years = Math.max(1 / 244, tradingDays / 244);
  const annualizedReturnPct =
    finalNav > 0 ? round2((Math.pow(finalNav, 1 / years) - 1) * 100) : -100;

  const maxDrawdownPct = computeMaxDrawdownPct(equityCurve.map((e) => e.nav));
  const buyHoldMaxDrawdownPct = computeMaxDrawdownPct(
    equityCurve.map((e) => e.buyHoldNav),
  );

  const closedTrades = trades.filter((tr) => !tr.isOpen);
  const winningTrades = trades.filter((tr) => tr.returnPct > 0);
  const grossWin = trades
    .filter((tr) => tr.netPnlPct > 0)
    .reduce((sum, tr) => sum + tr.netPnlPct, 0);
  const grossLoss = Math.abs(
    trades
      .filter((tr) => tr.netPnlPct < 0)
      .reduce((sum, tr) => sum + tr.netPnlPct, 0),
  );
  const profitFactor =
    grossLoss > 0
      ? round2(grossWin / grossLoss)
      : grossWin > 0
        ? 99.99
        : null;
  const winRatePct =
    trades.length > 0 ? round2((winningTrades.length / trades.length) * 100) : 0;
  const avgTradeReturnPct =
    trades.length > 0
      ? round2(trades.reduce((s, tr) => s + tr.returnPct, 0) / trades.length)
      : 0;
  const avgHoldDays =
    trades.length > 0
      ? round2(trades.reduce((s, tr) => s + tr.holdDays, 0) / trades.length)
      : 0;

  return {
    code,
    limitPct,
    config,
    evalStartIdx,
    evalStartDate: bars[evalStartIdx]?.tradeDate ?? null,
    evalEndDate: bars[n - 1]?.tradeDate ?? null,
    tradingDays,
    kpis: {
      totalReturnPct,
      buyHoldReturnPct,
      excessReturnPct,
      annualizedReturnPct,
      maxDrawdownPct,
      buyHoldMaxDrawdownPct,
      profitFactor,
      winRatePct,
      tradeCount: trades.length,
      closedTradeCount: closedTrades.length,
      avgTradeReturnPct,
      avgHoldDays,
      limitUpBlockedCount,
      limitDownDeferredCount,
      limitUpLockHoldDays,
      breadthThrottledCount,
      stopTooWideCount,
      currentPosition,
    },
    equityCurve,
    trades,
    blockedEvents,
  };
}
