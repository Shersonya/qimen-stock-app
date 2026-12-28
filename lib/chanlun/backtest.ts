/**
 * Strictly Causal A-Share Chanlun Real-Constraint Backtest Engine (V3 Sentiment+Util + V2 + Legacy Presets).
 *
 * Pure TypeScript, zero external dependencies.
 * Enforces real A-share trading microstructure:
 * - T+1 open execution for all signals confirmed at T close (zero same-bar lookahead)
 * - Strict T+1 holding rule (cannot exit on entry day)
 * - Board-exact ±10% / ±20% / ±30% limit-up entry block (开盘涨停/一字涨停无法买入)
 * - Board-exact locked limit-down exit deferral (一字跌停卖不出顺延 + 额外跳空损失追踪)
 * - Limit-up lock holding rule (涨停锁仓不因趋势/卖点提前下车)
 * - Bilateral commission + historical A-share sell stamp duty (0.10% pre-2023-08-28 / 0.05% from 2023-08-28) + slippage
 * - V3 5-State A-Share Sentiment Cycle gate (MAIN_UP 100% / LAUNCH 90% / ICE_REBOUND 80% / HIGH_DIVERGENCE 50% / FREEZE_EBB 0%)
 * - V3 Volume-Dry Zombie Time-Stop (hold >= 7d, ret < +2%, close < MA10, volR < 0.85, strictly T+1 & limit-down deferred)
 * - V2 Dual-Index board routing (10cm -> CSI300, 20cm -> ChiNext/CSI1000) & 4-tier market breadth gate
 * - High-zone climax / exploded-board trap guard (entry-only, exempting 1/1p)
 * - 20-day limit-up / strong-surge gene + midpoint support filter
 * - Board-adaptive stops (10cm max 14% / 2.3x ATR, 20cm max 20% / 2.8x ATR) & A-share swing-cycle + fixed 1/1p exit
 * - Legacy V2 / G3 / G1 / B0 presets preserved verbatim for side-by-side comparison.
 */

import {
  analyzeAShareChanlunSeries,
  computeBoardAdaptiveStopPx,
  getAShareBoardTag,
  getAShareLimitPct,
  isAShareStName,
  type AShareBoardTag,
  type AShareChanlunSeriesAnalysis,
  type AShareChanlunSignal,
  type AShareChanlunSignalKind,
  type ChanlunBarInput,
} from '@/lib/chanlun/engine';
import type {
  DragonHeadV2Snapshot,
  MarketBreadthRegime,
} from '@/lib/contracts/dragon-head-v2';

export const STAMP_DUTY_CUTOVER_DATE = '2023-08-28';
export const STAMP_DUTY_PRE_CUTOVER_RATE = 0.001;
export const STAMP_DUTY_POST_CUTOVER_RATE = 0.0005;

export const V2_ASHARE_SIGNAL_KINDS: readonly AShareChanlunSignalKind[] = Object.freeze([
  '1',
  '1p',
  '2',
  '3b',
  'first_yin_pullback',
  'donchian_20d',
]);

export type AShareChanlunPresetId =
  | 'v3_ashare'
  | 'v2_ashare'
  | 'b0_legacy'
  | 'g1_graft'
  | 'g3_breadth'
  | 'custom';

export type AShareChanlunBuyTypeFlags = {
  b1: boolean;
  b2: boolean;
  b2s: boolean;
  b3: boolean;
  b3a?: boolean;
  b3b?: boolean;
  firstYin: boolean;
  breakout: boolean;
  zgBreakout?: boolean;
  donchian20d?: boolean;
};

export type AShareChanlunStopLossMode = 'board_adaptive' | 'pivot_bottom' | 'structural';
export type AShareChanlunExitMode = 'ashare_swing_v2' | 'trend_defense' | 'chanlun_sell';
export type AShareChanlunMaxStopLossPct = 'board_adaptive' | 14 | 15 | 20 | null;
export type AShareChanlunLookbackYears = 1 | 2 | 3;
export type AShareChanlunRegimeGateMode =
  | 'none'
  | 'g3_legacy'
  | 'v2_dual_breadth'
  | 'v3_5state';
export type AShareV2RegimeTier = 'ATTACK' | 'SELECTIVE' | 'ICE_RECOVERY' | 'FREEZE';
export type AShareV3SentimentState =
  | 'MAIN_UP'
  | 'LAUNCH'
  | 'ICE_REBOUND'
  | 'HIGH_DIVERGENCE'
  | 'FREEZE_EBB';
export type AShareV3SentimentStateCn =
  | '主升'
  | '启动'
  | '冰点修复'
  | '高位分歧'
  | '退潮冰封';
export type AShareChanlunExitTag = 'ZOMBIE_DRY';

export type AShareChanlunBacktestConfig = {
  preset: AShareChanlunPresetId;
  buyTypes: AShareChanlunBuyTypeFlags;
  stopLossMode: AShareChanlunStopLossMode;
  maxStopLossPct: AShareChanlunMaxStopLossPct;
  limitUpLock: boolean;
  exitMode: AShareChanlunExitMode;
  enableBreadthGate: boolean;
  regimeGateMode?: AShareChanlunRegimeGateMode;
  sentimentGateMode?: AShareChanlunRegimeGateMode;
  enableHygieneFilter?: boolean;
  enableClimaxGuard?: boolean;
  enableGeneFilter?: boolean;
  useHistoricalStampDuty?: boolean;
  swingWindowDays?: number;
  swingMaxDays?: number;
  b1MaxDays?: number;
  zombieExitEnabled?: boolean;
  zombieMinHoldDays?: number;
  zombieMaxRetPct?: number;
  zombieMaxVolRatio?: number;
  recommendedMaxSlots?: number;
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
  stampDutyRate: STAMP_DUTY_POST_CUTOVER_RATE,
  slippageRate: 0.0005,
} as const;

const V2_FRICTION = {
  initialCapital: 100_000,
  commissionRate: 0.00026,
  stampDutyRate: STAMP_DUTY_POST_CUTOVER_RATE,
  slippageRate: 0.0005,
} as const;

export const CHANLUN_BACKTEST_PRESETS: Record<
  Exclude<AShareChanlunPresetId, 'custom'>,
  AShareChanlunPresetMeta
> = {
  v3_ashare: {
    id: 'v3_ashare',
    name: 'V3 A股情绪+利用',
    shortName: 'V3 情绪利用',
    description:
      '5态A股情绪周期门控（主升100%/启动90%/冰点修复80%/高位分歧50%/退潮冰封0%）+ 缩量僵尸仓位时间止损（≥7日/收益<2%/破MA10/量比<0.85），完整保留V2分板双核与零前视约束。',
    config: {
      preset: 'v3_ashare',
      buyTypes: {
        b1: true,
        b2: true,
        b2s: false,
        b3: true,
        b3a: false,
        b3b: true,
        firstYin: true,
        breakout: true,
        zgBreakout: false,
        donchian20d: true,
      },
      stopLossMode: 'board_adaptive',
      maxStopLossPct: 'board_adaptive',
      limitUpLock: true,
      exitMode: 'ashare_swing_v2',
      enableBreadthGate: true,
      regimeGateMode: 'v3_5state',
      sentimentGateMode: 'v3_5state',
      enableHygieneFilter: true,
      enableClimaxGuard: true,
      enableGeneFilter: true,
      useHistoricalStampDuty: true,
      swingWindowDays: 10,
      swingMaxDays: 25,
      b1MaxDays: 15,
      zombieExitEnabled: true,
      zombieMinHoldDays: 7,
      zombieMaxRetPct: 2.0,
      zombieMaxVolRatio: 0.85,
      recommendedMaxSlots: 8,
      lookbackYears: 2,
      ...V2_FRICTION,
    },
  },
  v2_ashare: {
    id: 'v2_ashare',
    name: 'V2 A股原生双核',
    shortName: 'V2 A股原生',
    description:
      '分板双指数+宽度四档门控（进攻/精选/冰点1买/冻结空仓），涨停基因+半位支撑+高位排雷，分板止损与10日MA5波段止盈。',
    config: {
      preset: 'v2_ashare',
      buyTypes: {
        b1: true,
        b2: true,
        b2s: false,
        b3: true,
        b3a: false,
        b3b: true,
        firstYin: true,
        breakout: true,
        zgBreakout: false,
        donchian20d: true,
      },
      stopLossMode: 'board_adaptive',
      maxStopLossPct: 'board_adaptive',
      limitUpLock: true,
      exitMode: 'ashare_swing_v2',
      enableBreadthGate: true,
      regimeGateMode: 'v2_dual_breadth',
      sentimentGateMode: 'v2_dual_breadth',
      enableHygieneFilter: true,
      enableClimaxGuard: true,
      enableGeneFilter: true,
      useHistoricalStampDuty: true,
      swingWindowDays: 10,
      swingMaxDays: 25,
      b1MaxDays: 15,
      zombieExitEnabled: false,
      zombieMinHoldDays: 7,
      zombieMaxRetPct: 2.0,
      zombieMaxVolRatio: 0.85,
      recommendedMaxSlots: 6,
      lookbackYears: 2,
      ...V2_FRICTION,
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
        b3a: true,
        b3b: true,
        firstYin: true,
        breakout: true,
        zgBreakout: true,
        donchian20d: true,
      },
      stopLossMode: 'pivot_bottom',
      maxStopLossPct: 20,
      limitUpLock: true,
      exitMode: 'trend_defense',
      enableBreadthGate: true,
      regimeGateMode: 'g3_legacy',
      sentimentGateMode: 'g3_legacy',
      enableHygieneFilter: false,
      enableClimaxGuard: false,
      enableGeneFilter: false,
      useHistoricalStampDuty: true,
      zombieExitEnabled: false,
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
        b3a: true,
        b3b: true,
        firstYin: true,
        breakout: true,
        zgBreakout: true,
        donchian20d: true,
      },
      stopLossMode: 'pivot_bottom',
      maxStopLossPct: 20,
      limitUpLock: true,
      exitMode: 'trend_defense',
      enableBreadthGate: false,
      regimeGateMode: 'none',
      sentimentGateMode: 'none',
      enableHygieneFilter: false,
      enableClimaxGuard: false,
      enableGeneFilter: false,
      useHistoricalStampDuty: true,
      zombieExitEnabled: false,
      lookbackYears: 2,
      ...BASE_FRICTION,
    },
  },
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
        b3a: true,
        b3b: true,
        firstYin: false,
        breakout: false,
        zgBreakout: false,
        donchian20d: false,
      },
      stopLossMode: 'structural',
      maxStopLossPct: 15,
      limitUpLock: false,
      exitMode: 'chanlun_sell',
      enableBreadthGate: false,
      regimeGateMode: 'none',
      sentimentGateMode: 'none',
      enableHygieneFilter: false,
      enableClimaxGuard: false,
      enableGeneFilter: false,
      useHistoricalStampDuty: true,
      zombieExitEnabled: false,
      lookbackYears: 2,
      ...BASE_FRICTION,
    },
  },
};

export const DEFAULT_ASHARE_CHANLUN_BACKTEST_CONFIG: AShareChanlunBacktestConfig =
  CHANLUN_BACKTEST_PRESETS.v3_ashare.config;

export function getAShareStampDutyRate(
  tradeDate: string,
  postCutoverRate = STAMP_DUTY_POST_CUTOVER_RATE,
  useHistoricalCutover = true,
): number {
  if (useHistoricalCutover && tradeDate && tradeDate < STAMP_DUTY_CUTOVER_DATE) {
    return STAMP_DUTY_PRE_CUTOVER_RATE;
  }
  return postCutoverRate;
}

export function createChanlunBacktestConfigFromPreset(
  presetId: Exclude<AShareChanlunPresetId, 'custom'>,
  overrides: Partial<AShareChanlunBacktestConfig> = {},
): AShareChanlunBacktestConfig {
  const base = CHANLUN_BACKTEST_PRESETS[presetId].config;
  const resolvedGateMode =
    overrides.sentimentGateMode ??
    overrides.regimeGateMode ??
    base.sentimentGateMode ??
    base.regimeGateMode ??
    'none';
  return {
    ...base,
    ...overrides,
    regimeGateMode: resolvedGateMode,
    sentimentGateMode: resolvedGateMode,
    buyTypes: {
      ...base.buyTypes,
      ...(overrides.buyTypes ?? {}),
    },
    preset: overrides.preset ?? presetId,
  };
}

export type AShareCrossSectionalBreadthInput = {
  date: string;
  pctAboveMa20: number;
  limitUpCount: number;
  limitDownCount: number;
  explodedCount?: number;
  explodedRate: number;
  yestLuN?: number;
  yestLuPrem1d?: number | null;
  yestLuPrem3d?: number | null;
  blastRate1d?: number | null;
  blastRate3d?: number | null;
  maxHeight?: number | null;
};

export type AShareLiveBreadthSnapshot = {
  asOf: string;
  pctAboveMa20: number | null;
  limitUpCount: number;
  limitDownCount: number;
  explodedCount?: number;
  explodedRate: number;
  blastRate1d?: number | null;
  blastRate3d?: number | null;
  yestLuPrem1d?: number | null;
  yestLuPrem3d?: number | null;
  maxHeight?: number | null;
  promoRate?: number | null;
  source?: string;
};

export type AShareBreadthPoint = {
  date: string;
  regime: MarketBreadthRegime;
  budgetMultiplier: 1 | 0.5 | 0.3;
  pillarsPassed: number;
  pillarsEvaluated: number;
  csi300Above20?: boolean | null;
  csi300Above50?: boolean | null;
  chinextAbove20?: boolean | null;
  chinextAbove50?: boolean | null;
  csi1000Above20?: boolean | null;
  csi1000Above50?: boolean | null;
  pctAboveMa20?: number | null;
  minPrev5PctAboveMa20?: number | null;
  prevPctAboveMa20?: number | null;
  dBreadth3?: number | null;
  dBreadth5?: number | null;
  limitUpCount?: number | null;
  limitDownCount?: number | null;
  explodedCount?: number | null;
  explodedRate?: number | null;
  blastRate1d?: number | null;
  blastRate3d?: number | null;
  yestLuPrem1d?: number | null;
  yestLuPrem3d?: number | null;
  maxHeight?: number | null;
  isIceRecovery?: boolean;
  isProxyBreadth?: boolean;
  isProxySentiment?: boolean;
};

export type AShareV3SentimentEvaluation = {
  date: string | null;
  state: AShareV3SentimentState;
  stateCn: AShareV3SentimentStateCn;
  mainBull: boolean;
  smallBull: boolean;
  ownBoardBull: boolean;
  allow10: boolean;
  allow20: boolean;
  allowOwnTrend: boolean;
  allowIceB1: boolean;
  bearFreeze: boolean;
  highDiv: boolean;
  slotMult: number;
  budget: number;
  regimeBudgetPct: number;
  recommendedMaxSlots: number;
  recommendedSlots: number;
  pctAboveMa20: number | null;
  dBreadth5: number;
  limitUpCount: number;
  limitDownCount: number;
  explodedCount: number;
  blastRate1d: number;
  blastRate3d: number;
  yestLuPrem1d: number;
  yestLuPrem3d: number;
  maxHeight: number;
  isProxyTelemetry: boolean;
};

export type AShareV3RegimeThresholds = {
  iceSlots?: number;
  iceBudget?: number;
  ebbPrem?: number;
  divBlast?: number;
  divPrem?: number;
  mainRelayPrem?: number;
  recommendedMaxSlots?: number;
};

export type AShareV2RegimeEvaluation = {
  tier: AShareV2RegimeTier;
  tierCn: '进攻' | '精选' | '冰点修复' | '冻结空仓';
  mainBull: boolean;
  smallBull: boolean;
  ownBoardBull: boolean;
  expPanic: boolean;
  isIce: boolean;
  bearFreeze: boolean;
  allowTrend10: boolean;
  allowTrend20: boolean;
  allowOwnTrend: boolean;
  allowIceB1: boolean;
  weightMultiplier: number;
  pctAboveMa20: number | null;
  explodedRate: number | null;
  isProxyBreadth: boolean;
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
  exitTag?: AShareChanlunExitTag | null;
  entrySentimentState?: AShareV3SentimentState;
  holdDays: number;
  weight: number;
  returnPct: number;
  netPnlPct: number;
  stopPx: number;
  defensePx: number | null;
  maxFavorablePct: number;
  maxAdversePct: number;
  isOpen: boolean;
  stampDutyRate: number;
  deferredExitDays: number;
  deferredExtraGapLossPct: number;
};

export type AShareChanlunBlockedEvent = {
  idx: number;
  date: string;
  kind:
    | 'limit_up_block'
    | 'limit_down_defer'
    | 'stop_too_wide'
    | 'breadth_throttle'
    | 'climax_trap'
    | 'gene_filter'
    | 'hygiene_filter';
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
  v2Tier: AShareV2RegimeTier;
  v3State: AShareV3SentimentState;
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
  limitDownDeferredExits: number;
  limitDownExtraGapLossPct: number;
  limitUpLockHoldDays: number;
  breadthThrottledCount: number;
  stopTooWideCount: number;
  climaxTrapBlockedCount: number;
  geneFilteredCount: number;
  hygieneFilteredCount: number;
  zombieExitCount: number;
  stampDutyPreCutoverTrades: number;
  stampDutyPostCutoverTrades: number;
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
  boardTag: AShareBoardTag;
  config: AShareChanlunBacktestConfig;
  evalStartIdx: number;
  evalStartDate: string | null;
  evalEndDate: string | null;
  tradingDays: number;
  latestV2Regime: AShareV2RegimeEvaluation;
  latestV3Sentiment: AShareV3SentimentEvaluation;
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
  stockName?: string;
  preListed?: boolean;
};

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

type IndexTrendSample = {
  date: string;
  close: number;
  ret1: number;
  ma20: number;
  dist20: number;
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
    const prevC = i > 0 ? parsed[i - 1]!.close : c;
    const ret1 = prevC > 0 ? c / prevC - 1 : 0;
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
        close: c,
        ret1,
        ma20: m20,
        dist20: m20 > 0 ? (c - m20) / m20 : 0,
        above20: c >= m20,
        above50: m50 !== null ? c >= m50 : c >= m20,
        ma20Rising: m20Prev5 !== null ? m20 >= m20Prev5 : c >= m20,
      });
    }
  }

  return map;
}

/**
 * Compute strictly causal historical market-breadth series from benchmark indices
 * (CSI300 / ChiNext / CSI1000) and optional cross-sectional breadth / live Dragon-Head snapshot.
 * At each trading date `d`, only data <= `d` is used (zero lookahead).
 */
export function computeCausalBreadthSeries(input: {
  csi300Bars?: readonly ChanlunBarInput[];
  chinextBars?: readonly ChanlunBarInput[];
  csi1000Bars?: readonly ChanlunBarInput[];
  crossSectionalBreadth?: readonly AShareCrossSectionalBreadthInput[];
  liveBreadthSnapshot?: AShareLiveBreadthSnapshot | null;
}): AShareBreadthPoint[] {
  const m300 = extractIndexTrendByDate(input.csi300Bars);
  const mCy = extractIndexTrendByDate(input.chinextBars);
  const m1000 = extractIndexTrendByDate(input.csi1000Bars);

  const csMap = new Map<string, AShareCrossSectionalBreadthInput>();
  for (const row of input.crossSectionalBreadth ?? []) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(row.date)) {
      csMap.set(row.date, row);
    }
  }

  const dateSet = new Set<string>([
    ...m300.keys(),
    ...mCy.keys(),
    ...m1000.keys(),
    ...csMap.keys(),
  ]);
  const dates = Array.from(dateSet).sort();

  const out: AShareBreadthPoint[] = [];
  let last300: IndexTrendSample | null = null;
  let lastCy: IndexTrendSample | null = null;
  let last1000: IndexTrendSample | null = null;
  const recentPctAb20: number[] = [];
  const premHistory: Array<{ n: number; sumPrem: number }> = [];
  const blastHistory: Array<{ hit: number; exp: number }> = [];

  for (const date of dates) {
    if (m300.has(date)) last300 = m300.get(date)!;
    if (mCy.has(date)) lastCy = mCy.get(date)!;
    if (m1000.has(date)) last1000 = m1000.get(date)!;

    // Legacy G3 pillars (preserved bit-exact for g3_breadth compatibility)
    const csi300Ok = last300
      ? last300.above20 || (last300.above50 && last300.ma20Rising)
      : null;
    const smallGrowthOk =
      lastCy || last1000 ? Boolean(lastCy?.above20 || last1000?.above20) : null;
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

    // V2/V3 Dual-Index + Cross-Sectional Breadth & Sentiment (with strictly causal index-derived proxy fallback)
    const cs = csMap.get(date);
    const liveSnap =
      input.liveBreadthSnapshot && input.liveBreadthSnapshot.asOf === date
        ? input.liveBreadthSnapshot
        : null;

    const samples = [last300, lastCy, last1000].filter(
      (s): s is IndexTrendSample => s !== null,
    );
    const avgDist20 =
      samples.length > 0
        ? samples.reduce((sum, s) => sum + s.dist20, 0) / samples.length
        : 0;
    const avgRet1 =
      samples.length > 0
        ? samples.reduce((sum, s) => sum + s.ret1, 0) / samples.length
        : 0;

    let pctAboveMa20: number;
    let limitUpCount: number;
    let limitDownCount: number;
    let explodedCount: number;
    let explodedRate: number;
    let isProxyBreadth = false;

    if (cs) {
      pctAboveMa20 = clamp(cs.pctAboveMa20, 0, 1);
      limitUpCount = Math.max(0, Math.round(cs.limitUpCount));
      limitDownCount = Math.max(0, Math.round(cs.limitDownCount));
      explodedRate = clamp(cs.explodedRate, 0, 1);
      if (cs.explodedCount !== undefined && Number.isFinite(cs.explodedCount)) {
        explodedCount = Math.max(0, Math.round(cs.explodedCount));
      } else {
        explodedCount =
          explodedRate >= 0.999
            ? Math.max(1, limitUpCount)
            : Math.round((limitUpCount * explodedRate) / Math.max(0.001, 1 - explodedRate));
      }
    } else if (liveSnap && liveSnap.pctAboveMa20 !== null && Number.isFinite(liveSnap.pctAboveMa20)) {
      pctAboveMa20 = clamp(
        liveSnap.pctAboveMa20 > 1 ? liveSnap.pctAboveMa20 / 100 : liveSnap.pctAboveMa20,
        0,
        1,
      );
      limitUpCount = Math.max(0, Math.round(liveSnap.limitUpCount));
      limitDownCount = Math.max(0, Math.round(liveSnap.limitDownCount));
      explodedRate = clamp(
        liveSnap.explodedRate > 1 ? liveSnap.explodedRate / 100 : liveSnap.explodedRate,
        0,
        1,
      );
      explodedCount =
        liveSnap.explodedCount !== undefined && Number.isFinite(liveSnap.explodedCount)
          ? Math.max(0, Math.round(liveSnap.explodedCount))
          : explodedRate >= 0.999
            ? Math.max(1, limitUpCount)
            : Math.round((limitUpCount * explodedRate) / Math.max(0.001, 1 - explodedRate));
    } else {
      isProxyBreadth = true;
      if (samples.length > 0) {
        const above20Share =
          samples.filter((s) => s.above20).length / samples.length;
        pctAboveMa20 = round4(
          clamp(0.45 + avgDist20 * 5.2 + (above20Share - 0.5) * 0.22, 0.05, 0.95),
        );
        const risingShare =
          samples.filter((s) => s.ma20Rising || s.dist20 > -0.01).length / samples.length;
        limitUpCount = liveSnap ? Math.max(0, Math.round(liveSnap.limitUpCount)) : Math.round(15 + pctAboveMa20 * 75);
        limitDownCount = liveSnap
          ? Math.max(0, Math.round(liveSnap.limitDownCount))
          : Math.round((1 - pctAboveMa20) * (1 - risingShare * 0.5) * 45);
        explodedRate = liveSnap
          ? clamp(
              liveSnap.explodedRate > 1 ? liveSnap.explodedRate / 100 : liveSnap.explodedRate,
              0,
              1,
            )
          : round4(clamp(0.28 + Math.max(0, -avgDist20 * 4), 0.15, 0.6));
        explodedCount =
          liveSnap && liveSnap.explodedCount !== undefined && Number.isFinite(liveSnap.explodedCount)
            ? Math.max(0, Math.round(liveSnap.explodedCount))
            : Math.round((limitUpCount * explodedRate) / Math.max(0.05, 1 - explodedRate));
      } else {
        pctAboveMa20 = 0.5;
        limitUpCount = 40;
        limitDownCount = 10;
        explodedRate = 0.28;
        explodedCount = 16;
      }
    }

    const curIdx = recentPctAb20.length;
    const prevPctAboveMa20 = curIdx > 0 ? recentPctAb20[curIdx - 1]! : null;
    const prev5Slice = recentPctAb20.slice(-5);
    const minPrev5PctAboveMa20 =
      prev5Slice.length > 0 ? Math.min(...prev5Slice) : null;
    const brPrev3 = curIdx >= 3 ? recentPctAb20[curIdx - 3]! : pctAboveMa20;
    const brPrev5 = curIdx >= 5 ? recentPctAb20[curIdx - 5]! : pctAboveMa20;
    const dBreadth3 = round4(pctAboveMa20 - brPrev3);
    const dBreadth5 = round4(pctAboveMa20 - brPrev5);

    const isIceRecovery =
      minPrev5PctAboveMa20 !== null &&
      prevPctAboveMa20 !== null &&
      minPrev5PctAboveMa20 < 0.22 &&
      pctAboveMa20 > prevPctAboveMa20 + 0.02 &&
      limitUpCount >= limitDownCount &&
      pctAboveMa20 < 0.32;

    recentPctAb20.push(pctAboveMa20);

    // Strictly causal V3 relay premium & blast rate telemetry
    const hitLu = limitUpCount + explodedCount;
    const computedBlast1d =
      cs?.blastRate1d != null && Number.isFinite(cs.blastRate1d)
        ? clamp(cs.blastRate1d, 0, 1)
        : liveSnap?.blastRate1d != null && Number.isFinite(liveSnap.blastRate1d)
          ? clamp(liveSnap.blastRate1d > 1 ? liveSnap.blastRate1d / 100 : liveSnap.blastRate1d, 0, 1)
          : cs?.explodedCount !== undefined || liveSnap?.explodedCount !== undefined
            ? hitLu >= 3
              ? explodedCount / hitLu
              : hitLu > 0
                ? explodedCount / (hitLu + 2)
                : 0
            : explodedRate;
    const blastRate1d = round4(clamp(computedBlast1d, 0, 1));

    const hasRealPrem =
      (cs?.yestLuPrem1d != null && Number.isFinite(cs.yestLuPrem1d)) ||
      (liveSnap?.yestLuPrem1d != null && Number.isFinite(liveSnap.yestLuPrem1d));
    const isProxySentiment = !hasRealPrem && !cs?.yestLuPrem3d && !liveSnap?.yestLuPrem3d;

    const yestLuPrem1dRaw =
      cs?.yestLuPrem1d != null && Number.isFinite(cs.yestLuPrem1d)
        ? cs.yestLuPrem1d
        : liveSnap?.yestLuPrem1d != null && Number.isFinite(liveSnap.yestLuPrem1d)
          ? liveSnap.yestLuPrem1d
          : clamp(avgRet1 * 0.9 + avgDist20 * 0.18 + dBreadth5 * 0.04, -0.05, 0.05);
    const yestLuPrem1d = round4(yestLuPrem1dRaw);

    const premSampleN =
      cs?.yestLuN !== undefined && Number.isFinite(cs.yestLuN)
        ? Math.max(0, Math.round(cs.yestLuN))
        : Math.max(3, limitUpCount);

    premHistory.push({ n: premSampleN, sumPrem: premSampleN * yestLuPrem1d });
    blastHistory.push({ hit: hitLu, exp: explodedCount });

    let wN = 0;
    let wPrem = 0;
    let wHit = 0;
    let wExp = 0;
    const histIdx = premHistory.length - 1;
    for (let k = Math.max(0, histIdx - 2); k <= histIdx; k += 1) {
      wN += premHistory[k]!.n;
      wPrem += premHistory[k]!.sumPrem;
      wHit += blastHistory[k]!.hit;
      wExp += blastHistory[k]!.exp;
    }

    const yestLuPrem3d =
      cs?.yestLuPrem3d != null && Number.isFinite(cs.yestLuPrem3d)
        ? round4(cs.yestLuPrem3d)
        : liveSnap?.yestLuPrem3d != null && Number.isFinite(liveSnap.yestLuPrem3d)
          ? round4(liveSnap.yestLuPrem3d)
          : round4(wN >= 3 ? wPrem / wN : wN > 0 ? wPrem / (wN + 2) : 0);

    const blastRate3d =
      cs?.blastRate3d != null && Number.isFinite(cs.blastRate3d)
        ? round4(clamp(cs.blastRate3d, 0, 1))
        : liveSnap?.blastRate3d != null && Number.isFinite(liveSnap.blastRate3d)
          ? round4(
              clamp(
                liveSnap.blastRate3d > 1 ? liveSnap.blastRate3d / 100 : liveSnap.blastRate3d,
                0,
                1,
              ),
            )
          : round4(
              clamp(wHit >= 5 ? wExp / wHit : wHit > 0 ? wExp / (wHit + 3) : 0, 0, 1),
            );

    const maxHeight =
      cs?.maxHeight != null && Number.isFinite(cs.maxHeight)
        ? Math.max(0, Math.round(cs.maxHeight))
        : liveSnap?.maxHeight != null && Number.isFinite(liveSnap.maxHeight)
          ? Math.max(0, Math.round(liveSnap.maxHeight))
          : limitUpCount === 0
            ? 0
            : Math.max(
                1,
                Math.min(
                  9,
                  Math.round(1 + pctAboveMa20 * 5 + Math.max(0, yestLuPrem1d * 80)),
                ),
              );

    out.push({
      date,
      regime,
      budgetMultiplier,
      pillarsPassed,
      pillarsEvaluated,
      csi300Above20: last300 ? last300.above20 : null,
      csi300Above50: last300 ? last300.above50 : null,
      chinextAbove20: lastCy ? lastCy.above20 : null,
      chinextAbove50: lastCy ? lastCy.above50 : null,
      csi1000Above20: last1000 ? last1000.above20 : null,
      csi1000Above50: last1000 ? last1000.above50 : null,
      pctAboveMa20: round4(pctAboveMa20),
      minPrev5PctAboveMa20:
        minPrev5PctAboveMa20 !== null ? round4(minPrev5PctAboveMa20) : null,
      prevPctAboveMa20: prevPctAboveMa20 !== null ? round4(prevPctAboveMa20) : null,
      dBreadth3,
      dBreadth5,
      limitUpCount,
      limitDownCount,
      explodedCount,
      explodedRate: round4(explodedRate),
      blastRate1d,
      blastRate3d,
      yestLuPrem1d,
      yestLuPrem3d,
      maxHeight,
      isIceRecovery,
      isProxyBreadth,
      isProxySentiment,
    });
  }

  return out;
}

/**
 * Evaluate exact Module C Dual-Index Board Routing & 4-Tier Market Breadth Regime Gate.
 * Strictly causal at bar `t` close.
 */
export function evaluateAShareV2Regime(
  pt: AShareBreadthPoint | null,
  boardTag: AShareBoardTag,
): AShareV2RegimeEvaluation {
  if (!pt) {
    return {
      tier: 'ATTACK',
      tierCn: '进攻',
      mainBull: true,
      smallBull: true,
      ownBoardBull: true,
      expPanic: false,
      isIce: false,
      bearFreeze: false,
      allowTrend10: true,
      allowTrend20: true,
      allowOwnTrend: true,
      allowIceB1: true,
      weightMultiplier: 1,
      pctAboveMa20: null,
      explodedRate: null,
      isProxyBreadth: true,
    };
  }

  const mainBull = Boolean(pt.csi300Above20 && pt.csi300Above50);
  const smallBull = Boolean(
    (pt.chinextAbove20 && pt.chinextAbove50) || (pt.csi1000Above20 && pt.csi1000Above50),
  );
  const br = pt.pctAboveMa20 ?? 0.5;
  const expRate = pt.explodedRate ?? 0;
  const lu = pt.limitUpCount ?? 1;
  const ld = pt.limitDownCount ?? 0;
  const expPanic = expRate >= 0.65 && ld >= lu;

  const isIceRecoveryFlag =
    pt.isIceRecovery !== undefined
      ? pt.isIceRecovery
      : pt.minPrev5PctAboveMa20 != null &&
        pt.prevPctAboveMa20 != null &&
        pt.minPrev5PctAboveMa20 < 0.22 &&
        br > pt.prevPctAboveMa20 + 0.02 &&
        lu >= ld &&
        br < 0.32;
  const isIce = br < 0.2 || (isIceRecoveryFlag && br < 0.32);

  const trendBreadthOk = !expPanic && br >= 0.38;
  const allowTrend10 = mainBull && trendBreadthOk;
  const allowTrend20 = smallBull && trendBreadthOk;
  const anyTrend = allowTrend10 || allowTrend20;
  const bothBull = (mainBull && smallBull) || (anyTrend && br >= 0.65);

  let tier: AShareV2RegimeTier = 'FREEZE';
  let weightMultiplier = 0;
  if (bothBull && trendBreadthOk) {
    tier = 'ATTACK';
    weightMultiplier = 1;
  } else if (anyTrend) {
    tier = 'SELECTIVE';
    weightMultiplier = 0.5;
  }
  if (isIce) {
    weightMultiplier = Math.max(weightMultiplier, 0.67);
    if (tier === 'FREEZE') {
      tier = 'ICE_RECOVERY';
    }
  }

  const tierCn: AShareV2RegimeEvaluation['tierCn'] =
    tier === 'ATTACK'
      ? '进攻'
      : tier === 'SELECTIVE'
        ? '精选'
        : tier === 'ICE_RECOVERY'
          ? '冰点修复'
          : '冻结空仓';

  const bearFreeze =
    !pt.csi300Above20 && !pt.chinextAbove20 && !pt.csi1000Above20 && br < 0.3;
  const ownBoardBull = boardTag === '10cm' ? mainBull : smallBull;
  const allowOwnTrend = boardTag === '10cm' ? allowTrend10 : allowTrend20;

  return {
    tier,
    tierCn,
    mainBull,
    smallBull,
    ownBoardBull,
    expPanic,
    isIce,
    bearFreeze,
    allowTrend10,
    allowTrend20,
    allowOwnTrend,
    allowIceB1: isIce,
    weightMultiplier,
    pctAboveMa20: pt.pctAboveMa20 ?? null,
    explodedRate: pt.explodedRate ?? null,
    isProxyBreadth: Boolean(pt.isProxyBreadth),
  };
}

export function formatV3SentimentStateCn(
  state: AShareV3SentimentState,
): AShareV3SentimentStateCn {
  switch (state) {
    case 'MAIN_UP':
      return '主升';
    case 'LAUNCH':
      return '启动';
    case 'ICE_REBOUND':
      return '冰点修复';
    case 'HIGH_DIVERGENCE':
      return '高位分歧';
    case 'FREEZE_EBB':
    default:
      return '退潮冰封';
  }
}

/**
 * Evaluate exact V3_Balanced_AC 5-State A-Share Sentiment Cycle (strictly causal T-1 close).
 * Matches `evalRegimeV3` from `run_v3_full_ablation_and_audits.mjs` bit-for-bit.
 */
export function evaluateAShareV3Regime(
  pt: AShareBreadthPoint | null,
  boardTag: AShareBoardTag = '10cm',
  thresholds: AShareV3RegimeThresholds = {},
): AShareV3SentimentEvaluation {
  const recommendedMaxSlots = Math.max(1, Math.round(thresholds.recommendedMaxSlots ?? 8));

  if (!pt) {
    return {
      date: null,
      state: 'MAIN_UP',
      stateCn: '主升',
      mainBull: true,
      smallBull: true,
      ownBoardBull: true,
      allow10: true,
      allow20: true,
      allowOwnTrend: true,
      allowIceB1: true,
      bearFreeze: false,
      highDiv: false,
      slotMult: 1,
      budget: 1,
      regimeBudgetPct: 100,
      recommendedMaxSlots,
      recommendedSlots: recommendedMaxSlots,
      pctAboveMa20: null,
      dBreadth5: 0,
      limitUpCount: 0,
      limitDownCount: 0,
      explodedCount: 0,
      blastRate1d: 0,
      blastRate3d: 0,
      yestLuPrem1d: 0,
      yestLuPrem3d: 0,
      maxHeight: 0,
      isProxyTelemetry: true,
    };
  }

  const br = pt.pctAboveMa20 ?? 0.5;
  const dBr5 = pt.dBreadth5 ?? 0;
  const lu = pt.limitUpCount ?? 1;
  const ld = pt.limitDownCount ?? 0;
  const expRate = pt.explodedRate ?? 0;
  const expCnt =
    pt.explodedCount ??
    (expRate >= 0.999
      ? Math.max(1, lu)
      : Math.round((lu * expRate) / Math.max(0.05, 1 - expRate)));
  const blast1 = pt.blastRate1d ?? expRate;
  const blast3 = pt.blastRate3d ?? blast1;
  const prem1 = pt.yestLuPrem1d ?? 0;
  const prem3 = pt.yestLuPrem3d ?? prem1;
  const maxHeight = pt.maxHeight ?? 0;

  const mainAb20 = Boolean(pt.csi300Above20);
  const mainBull = Boolean(pt.csi300Above20 && pt.csi300Above50);
  const smallAb20 = Boolean(pt.chinextAbove20 || pt.csi1000Above20);
  const smallBull = Boolean(
    (pt.chinextAbove20 && pt.chinextAbove50) || (pt.csi1000Above20 && pt.csi1000Above50),
  );
  const anyBull = mainBull || smallBull;
  const bothBull = (mainBull && smallBull) || (anyBull && br >= 0.65);

  const v2ExpPanic = expRate >= 0.65 && ld >= lu;
  const isIceRecoveryFlag =
    pt.isIceRecovery !== undefined
      ? pt.isIceRecovery
      : pt.minPrev5PctAboveMa20 != null &&
        pt.prevPctAboveMa20 != null &&
        pt.minPrev5PctAboveMa20 < 0.22 &&
        br > pt.prevPctAboveMa20 + 0.02 &&
        lu >= ld &&
        br < 0.32;
  const isIce = br < 0.2 || (isIceRecoveryFlag && br < 0.32);
  const baseBearFreeze = !mainAb20 && !smallAb20 && br < 0.3;

  const buildOut = (params: {
    state: AShareV3SentimentState;
    allow10: boolean;
    allow20: boolean;
    allowIceB1: boolean;
    slotMult: number;
    budget: number;
    bearFreeze: boolean;
    highDiv: boolean;
  }): AShareV3SentimentEvaluation => {
    const recommendedSlots =
      params.slotMult <= 0
        ? 0
        : Math.max(
            1,
            Math.min(recommendedMaxSlots, Math.round(recommendedMaxSlots * params.slotMult)),
          );
    const ownBoardBull = boardTag === '10cm' ? mainBull : smallBull;
    const allowOwnTrend = boardTag === '10cm' ? params.allow10 : params.allow20;

    return {
      date: pt.date,
      state: params.state,
      stateCn: formatV3SentimentStateCn(params.state),
      mainBull,
      smallBull,
      ownBoardBull,
      allow10: params.allow10,
      allow20: params.allow20,
      allowOwnTrend,
      allowIceB1: params.allowIceB1,
      bearFreeze: params.bearFreeze,
      highDiv: params.highDiv,
      slotMult: round4(params.slotMult),
      budget: round4(params.budget),
      regimeBudgetPct: Math.round(params.budget * 100),
      recommendedMaxSlots,
      recommendedSlots,
      pctAboveMa20: pt.pctAboveMa20 ?? null,
      dBreadth5: round4(dBr5),
      limitUpCount: lu,
      limitDownCount: ld,
      explodedCount: expCnt,
      blastRate1d: round4(blast1),
      blastRate3d: round4(blast3),
      yestLuPrem1d: round4(prem1),
      yestLuPrem3d: round4(prem3),
      maxHeight,
      isProxyTelemetry: Boolean(pt.isProxyBreadth || pt.isProxySentiment),
    };
  };

  // State 2: ICE_REBOUND (冰点修复)
  if (isIce) {
    return buildOut({
      state: 'ICE_REBOUND',
      allow10: false,
      allow20: false,
      allowIceB1: true,
      slotMult: thresholds.iceSlots ?? 0.67,
      budget: thresholds.iceBudget ?? 0.8,
      bearFreeze: baseBearFreeze,
      highDiv: false,
    });
  }

  // State 1: FREEZE_EBB (退潮冰封)
  const ldPanic = (ld >= 5 && ld > lu) || v2ExpPanic;
  const negRelayEbb =
    prem3 < (thresholds.ebbPrem ?? -0.002) && (dBr5 < 0 || br < 0.5);
  const trendBreadthOk = !ldPanic && !negRelayEbb && br >= 0.38;

  const allow10 = mainBull && trendBreadthOk;
  const allow20 = smallBull && trendBreadthOk;

  if (!allow10 && !allow20) {
    return buildOut({
      state: 'FREEZE_EBB',
      allow10: false,
      allow20: false,
      allowIceB1: false,
      slotMult: 0,
      budget: 0,
      bearFreeze: baseBearFreeze || (ld >= 8 && ld > lu * 2 && br < 0.38),
      highDiv: false,
    });
  }

  // State 5: HIGH_DIVERGENCE (高位分歧) — true high-zone blast spike + fading relay
  const trueHighDiv =
    br >= 0.58 &&
    blast3 >= (thresholds.divBlast ?? 0.45) &&
    prem3 < (thresholds.divPrem ?? 0.01);
  if (trueHighDiv) {
    return buildOut({
      state: 'HIGH_DIVERGENCE',
      allow10,
      allow20,
      allowIceB1: false,
      slotMult: 0.5,
      budget: 0.5,
      bearFreeze: false,
      highDiv: true,
    });
  }

  // State 4: MAIN_UP (主升主潮) — broad bull tide OR strong relay ecosystem
  const strongRelayMain =
    anyBull &&
    br >= 0.45 &&
    prem3 >= (thresholds.mainRelayPrem ?? 0.018) &&
    blast3 < 0.35;
  if ((bothBull && trendBreadthOk) || strongRelayMain) {
    return buildOut({
      state: 'MAIN_UP',
      allow10: allow10 || (strongRelayMain && mainAb20 && br >= 0.5),
      allow20: allow20 || (strongRelayMain && smallAb20 && br >= 0.5),
      allowIceB1: false,
      slotMult: 1.0,
      budget: 1.0,
      bearFreeze: false,
      highDiv: false,
    });
  }

  // State 3: LAUNCH (启动发酵) — structural launch & breadth fermentation
  const launchStrong = dBr5 >= 0.02 && prem3 >= 0.008 && blast3 < 0.38;
  return buildOut({
    state: 'LAUNCH',
    allow10,
    allow20,
    allowIceB1: false,
    slotMult: launchStrong ? 0.84 : 0.67,
    budget: launchStrong ? 0.9 : 0.72,
    bearFreeze: false,
    highDiv: false,
  });
}

/**
 * Derive a live V3 5-state sentiment evaluation from a Dragon-Head V2 snapshot
 * (used by /stock-pool and cross-workbench regime badges).
 */
export function evaluateV3SentimentFromDragonSnapshot(
  snapshot: Pick<DragonHeadV2Snapshot, 'asOf' | 'sentiment' | 'marketBreadthThrottle'>,
  boardTag: AShareBoardTag = '10cm',
): AShareV3SentimentEvaluation {
  const pillars = snapshot.marketBreadthThrottle?.pillars;
  const rawMa20 = pillars?.ma20BreadthPct;
  const pctAboveMa20 =
    rawMa20 != null && Number.isFinite(rawMa20)
      ? clamp(rawMa20 > 1 ? rawMa20 / 100 : rawMa20, 0, 1)
      : clamp((snapshot.sentiment?.temp ?? 50) / 100, 0.05, 0.95);
  const rawZb = Number(snapshot.sentiment?.zbRate ?? 0);
  const blastRate = Number.isFinite(rawZb) ? clamp(rawZb > 1 ? rawZb / 100 : rawZb, 0, 1) : 0;
  const premDec =
    snapshot.sentiment?.prem != null && Number.isFinite(snapshot.sentiment.prem)
      ? round4(snapshot.sentiment.prem / 100)
      : 0;

  const mainOk = pillars?.csi300Ok ?? snapshot.marketBreadthThrottle?.regime === 'RISK_ON';
  const smallOk =
    pillars?.smallGrowthOk ?? snapshot.marketBreadthThrottle?.regime !== 'RISK_OFF';

  const syntheticPt: AShareBreadthPoint = {
    date: snapshot.asOf,
    regime: snapshot.marketBreadthThrottle?.regime ?? 'CAUTION',
    budgetMultiplier: snapshot.marketBreadthThrottle?.budgetMultiplier ?? 0.5,
    pillarsPassed: pillars?.pillarsPassed ?? 1,
    pillarsEvaluated: pillars?.pillarsEvaluated ?? 3,
    csi300Above20: Boolean(mainOk),
    csi300Above50: Boolean(mainOk),
    chinextAbove20: Boolean(smallOk),
    chinextAbove50: Boolean(smallOk),
    csi1000Above20: Boolean(smallOk),
    csi1000Above50: Boolean(smallOk),
    pctAboveMa20: round4(pctAboveMa20),
    dBreadth5: 0,
    limitUpCount: Number(snapshot.sentiment?.ztN ?? 0),
    limitDownCount: Number(snapshot.sentiment?.dtN ?? 0),
    explodedCount: Number(snapshot.sentiment?.zbN ?? 0),
    explodedRate: round4(blastRate),
    blastRate1d: round4(blastRate),
    blastRate3d: round4(blastRate),
    yestLuPrem1d: premDec,
    yestLuPrem3d: premDec,
    maxHeight: Number(snapshot.sentiment?.maxLb ?? 0),
    isIceRecovery: snapshot.sentiment?.phase === 'bing',
    isProxyBreadth: rawMa20 == null,
    isProxySentiment: snapshot.sentiment?.prem == null,
  };

  return evaluateAShareV3Regime(syntheticPt, boardTag);
}

/**
 * Module G: Causal `TightGene` composite ranking score.
 */
export function computeAShareV2TightGeneScore(input: {
  kind: AShareChanlunSignalKind;
  close: number;
  stopWidthPct: number;
  rs60: number | null;
  luCount20: number;
  strongGeneCount20: number;
  lastGeneMid: number | null;
  pullbackVolToGene: number | null;
  avgAmt20: number | null;
}): number {
  const {
    kind,
    close,
    stopWidthPct,
    rs60,
    luCount20,
    strongGeneCount20,
    lastGeneMid,
    pullbackVolToGene,
    avgAmt20,
  } = input;
  const isB1 = kind === '1' || kind === '1p';
  if (isB1) {
    const rsBonus = rs60 !== null ? clamp(-rs60 * 3.0, 0, 2.0) : 0;
    return round4(10.0 + (kind === '1p' ? 0.8 : 0.3) + rsBonus);
  }

  const luB = luCount20 >= 1 ? 1.2 : strongGeneCount20 >= 1 ? 0.6 : 0;
  const midB = lastGeneMid !== null && lastGeneMid > 0 && close >= lastGeneMid ? 0.6 : 0;
  const shrinkB =
    pullbackVolToGene !== null && pullbackVolToGene >= 0.3 && pullbackVolToGene <= 0.78
      ? 0.4
      : 0;
  const tightB = Math.max(0, (14 - stopWidthPct) * 0.08);
  const modRs =
    rs60 === null ? 0 : rs60 >= 0 && rs60 <= 0.35 ? 0.7 : rs60 > 0.35 ? 0.2 : -0.3;
  const midCapB = avgAmt20 !== null && avgAmt20 > 0 && avgAmt20 <= 5e8 ? 0.5 : 0;
  const kindB = kind === 'donchian_20d' ? 0.4 : 0.2;
  return round4(luB + midB + shrinkB + tightB + modRs + midCapB + kindB);
}

/**
 * Module G: Strictly causal 60-day Pearson return correlation between two aligned daily return arrays.
 */
export function computeCausalReturnCorrelation60(
  returnsA: readonly number[],
  returnsB: readonly number[],
  window = 60,
  minOverlap = 25,
): number {
  const len = Math.min(returnsA.length, returnsB.length);
  if (len < minOverlap) return 0;
  const start = Math.max(0, len - window);
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = start; i < len; i += 1) {
    const x = returnsA[i]!;
    const y = returnsB[i]!;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    n += 1;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  if (n < minOverlap) return 0;
  const num = n * sxy - sx * sy;
  const den = Math.sqrt(Math.max(0, (n * sxx - sx * sx) * (n * syy - sy * sy)));
  return den > 1e-12 ? round4(num / den) : 0;
}

export type V2PortfolioCandidate = {
  code: string;
  score: number;
  trailingReturns: readonly number[];
};

/**
 * Module G: Rank candidates by TightGene score and enforce causal corr60 <= 0.72 up to maxSlots = 6.
 */
export function selectV2PortfolioCandidates<T extends V2PortfolioCandidate>(
  candidates: readonly T[],
  heldPositions: readonly Pick<V2PortfolioCandidate, 'code' | 'trailingReturns'>[],
  options: { maxSlots?: number; maxCorr60?: number } = {},
): { selected: T[]; rejectedForCorrelation: T[] } {
  const maxSlots = options.maxSlots ?? 6;
  const maxCorr60 = options.maxCorr60 ?? 0.72;
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const selected: T[] = [];
  const rejectedForCorrelation: T[] = [];
  const existingCodes = new Set(heldPositions.map((h) => h.code));
  const poolReturns: Array<readonly number[]> = heldPositions.map((h) => h.trailingReturns);

  for (const cand of sorted) {
    if (heldPositions.length + selected.length >= maxSlots) break;
    if (existingCodes.has(cand.code)) continue;

    let tooCorrelated = false;
    for (const refRet of poolReturns) {
      if (computeCausalReturnCorrelation60(cand.trailingReturns, refRet) > maxCorr60) {
        tooCorrelated = true;
        break;
      }
    }
    if (tooCorrelated) {
      rejectedForCorrelation.push(cand);
      continue;
    }

    selected.push(cand);
    existingCodes.add(cand.code);
    poolReturns.push(cand.trailingReturns);
  }

  return { selected, rejectedForCorrelation };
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
      return buyTypes.b3a ?? buyTypes.b3;
    case '3b':
      return buyTypes.b3b ?? buyTypes.b3;
    case 'first_yin_pullback':
      return buyTypes.firstYin;
    case 'zg_breakout':
      return buyTypes.zgBreakout ?? buyTypes.breakout;
    case 'donchian_20d':
      return buyTypes.donchian20d ?? buyTypes.breakout;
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

  const resolvedGateMode: AShareChanlunRegimeGateMode =
    configInput.sentimentGateMode ??
    configInput.regimeGateMode ??
    baseCfg.sentimentGateMode ??
    baseCfg.regimeGateMode ??
    'g3_legacy';

  const config: AShareChanlunBacktestConfig = {
    ...baseCfg,
    ...configInput,
    regimeGateMode: resolvedGateMode,
    sentimentGateMode: resolvedGateMode,
    buyTypes: {
      ...baseCfg.buyTypes,
      ...(configInput.buyTypes ?? {}),
    },
  };

  const series =
    options.precomputedSeries ??
    analyzeAShareChanlunSeries(rawBars, code, { stockName: options.stockName });
  const { bars, dailyStates } = series;
  const n = bars.length;
  const limitPct = getAShareLimitPct(code);
  const boardTag = getAShareBoardTag(code);
  const is20cm = limitPct >= 20;
  const isST = series.isST || isAShareStName(options.stockName);

  const effectiveRegimeMode: AShareChanlunRegimeGateMode = !config.enableBreadthGate
    ? 'none'
    : resolvedGateMode;
  const useV2Execution =
    config.exitMode === 'ashare_swing_v2' ||
    config.stopLossMode === 'board_adaptive' ||
    effectiveRegimeMode === 'v2_dual_breadth' ||
    effectiveRegimeMode === 'v3_5state';
  const useHistoricalStampDuty = config.useHistoricalStampDuty ?? true;
  const recommendedMaxSlots = config.recommendedMaxSlots ?? 8;

  const sortedBreadth =
    options.breadthSeries && options.breadthSeries.length > 0
      ? [...options.breadthSeries].sort((a, b) => a.date.localeCompare(b.date))
      : [];

  const latestBreadthPt =
    n > 0 ? lookupCausalBreadth(sortedBreadth, bars[n - 1]!.tradeDate) : null;
  const latestV2Regime = evaluateAShareV2Regime(latestBreadthPt, boardTag);
  const latestV3Sentiment = evaluateAShareV3Regime(latestBreadthPt, boardTag, {
    recommendedMaxSlots,
  });

  if (n < 25) {
    return {
      code,
      limitPct,
      boardTag,
      config,
      evalStartIdx: 0,
      evalStartDate: bars[0]?.tradeDate ?? null,
      evalEndDate: bars[n - 1]?.tradeDate ?? null,
      tradingDays: 0,
      latestV2Regime,
      latestV3Sentiment,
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
        limitDownDeferredExits: 0,
        limitDownExtraGapLossPct: 0,
        limitUpLockHoldDays: 0,
        breadthThrottledCount: 0,
        stopTooWideCount: 0,
        climaxTrapBlockedCount: 0,
        geneFilteredCount: 0,
        hygieneFilteredCount: 0,
        zombieExitCount: 0,
        stampDutyPreCutoverTrades: 0,
        stampDutyPostCutoverTrades: 0,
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

  const buyFriction = 1 + config.commissionRate + config.slippageRate;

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
    entrySentimentState: AShareV3SentimentState;
    isB1: boolean;
    reclaimedMa20: boolean;
    stopPx: number;
    defensePx: number | null;
    maxPrice: number;
    minPrice: number;
  };

  type PendingEntry = {
    signalIdx: number;
    reason: string;
    kind: AShareChanlunSignalKind;
    entrySentimentState: AShareV3SentimentState;
    isB1: boolean;
    stopPx: number;
    defensePx: number | null;
    weight: number;
  };

  type PendingExit = {
    reason: string;
    exitTag: AShareChanlunExitTag | null;
    queuedIdx: number;
    deferDays: number;
    firstDeferredOpenPx: number | null;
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
  let limitDownDeferredExits = 0;
  let limitDownExtraGapLossPct = 0;
  let limitUpLockHoldDays = 0;
  let breadthThrottledCount = 0;
  let stopTooWideCount = 0;
  let climaxTrapBlockedCount = 0;
  let geneFilteredCount = 0;
  let hygieneFilteredCount = 0;
  let zombieExitCount = 0;
  let stampDutyPreCutoverTrades = 0;
  let stampDutyPostCutoverTrades = 0;

  for (let t = evalStartIdx; t < n; t += 1) {
    const bar = bars[t]!;
    const prevBar = bars[t - 1]!;
    const state = dailyStates[t]!;
    const prevState = dailyStates[t - 1]!;

    const breadthPt =
      effectiveRegimeMode !== 'none'
        ? lookupCausalBreadth(sortedBreadth, bar.tradeDate)
        : null;
    const regime: MarketBreadthRegime = breadthPt?.regime ?? 'RISK_ON';
    const regimeMult: 1 | 0.5 | 0.3 = breadthPt?.budgetMultiplier ?? 1;
    const v2Regime = evaluateAShareV2Regime(breadthPt, boardTag);
    const v3Regime = evaluateAShareV3Regime(breadthPt, boardTag, {
      recommendedMaxSlots,
    });

    // ===== 1. Execute T+1 Open Orders =====
    if (pendingExit && position && t > position.entryIdx) {
      const lockedLimitDown = bar.isLockedLimitDown;

      if (lockedLimitDown) {
        limitDownDeferredCount += 1;
        if (pendingExit.deferDays === 0) {
          pendingExit.firstDeferredOpenPx = bar.open;
        }
        pendingExit.deferDays += 1;
        blockedEvents.push({
          idx: t,
          date: bar.tradeDate,
          kind: 'limit_down_defer',
          detail: `${bar.tradeDate} 一字跌停封死（开 ${bar.open.toFixed(2)}），卖出顺延至次日`,
        });
      } else {
        const stampDutyRate = getAShareStampDutyRate(
          bar.tradeDate,
          config.stampDutyRate,
          useHistoricalStampDuty,
        );
        if (useHistoricalStampDuty && bar.tradeDate < STAMP_DUTY_CUTOVER_DATE) {
          stampDutyPreCutoverTrades += 1;
        } else {
          stampDutyPostCutoverTrades += 1;
        }
        const sellFriction = 1 - config.commissionRate - stampDutyRate - config.slippageRate;
        const effectiveSellPx = bar.open * sellFriction;
        const proceeds = position.shares * effectiveSellPx;
        cash += proceeds;

        const returnPct = round2(((effectiveSellPx / position.effectiveBuyPx) - 1) * 100);
        const netPnlPct = round2(returnPct * position.weight);
        const maxFav = round2(
          ((Math.max(position.maxPrice, bar.open) / position.entryPx) - 1) * 100,
        );
        const maxAdv = round2(
          ((Math.min(position.minPrice, bar.open) / position.entryPx) - 1) * 100,
        );
        const extraGapPct =
          pendingExit.deferDays > 0 &&
          pendingExit.firstDeferredOpenPx !== null &&
          pendingExit.firstDeferredOpenPx > 0
            ? round2(((bar.open / pendingExit.firstDeferredOpenPx) - 1) * 100)
            : 0;
        if (pendingExit.deferDays > 0) {
          limitDownDeferredExits += 1;
          limitDownExtraGapLossPct = round2(limitDownExtraGapLossPct + extraGapPct);
        }

        if (pendingExit.exitTag === 'ZOMBIE_DRY') {
          zombieExitCount += 1;
        }

        trades.push({
          id: tradeIdSeq++,
          entryIdx: position.entryIdx,
          entryDate: position.entryDate,
          entryPx: position.entryPx,
          entryReason: position.entryReason,
          entryKind: position.entryKind,
          entrySentimentState: position.entrySentimentState,
          exitIdx: t,
          exitDate: bar.tradeDate,
          exitPx: round2(bar.open),
          exitReason: pendingExit.reason,
          ...(pendingExit.exitTag ? { exitTag: pendingExit.exitTag } : {}),
          holdDays: t - position.entryIdx,
          weight: position.weight,
          returnPct,
          netPnlPct,
          stopPx: position.stopPx,
          defensePx: position.defensePx,
          maxFavorablePct: maxFav,
          maxAdversePct: maxAdv,
          isOpen: false,
          stampDutyRate,
          deferredExitDays: pendingExit.deferDays,
          deferredExtraGapLossPct: extraGapPct,
        });

        position = null;
        pendingExit = null;
      }
    }

    if (pendingEntry && !position) {
      const blockedByLimitUp = useV2Execution
        ? bar.isLimitUpOpen
        : bar.isLimitUpOpen && (bar.isLockedLimitUp || prevBar.isLimitUp);

      if (blockedByLimitUp) {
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

        const fallbackMult =
          config.stopLossMode === 'board_adaptive' ? (is20cm ? 0.86 : 0.91) : 0.92;
        const adjustedStop =
          pendingEntry.stopPx < bar.open
            ? pendingEntry.stopPx
            : round2(bar.open * fallbackMult);

        position = {
          entryIdx: t,
          entryDate: bar.tradeDate,
          entryPx: round2(bar.open),
          effectiveBuyPx,
          shares,
          weight: pendingEntry.weight,
          entryReason: pendingEntry.reason,
          entryKind: pendingEntry.kind,
          entrySentimentState: pendingEntry.entrySentimentState,
          isB1: pendingEntry.isB1,
          reclaimedMa20: state.ma20 !== null && state.ma20 > 0 && bar.open >= state.ma20,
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
      v2Tier: v2Regime.tier,
      v3State: v3Regime.state,
    });

    // ===== 3. Causal Close Decisions (Queue for T+1 Open) =====
    if (position) {
      position.maxPrice = Math.max(position.maxPrice, bar.high);
      position.minPrice = Math.min(position.minPrice, bar.low);
      if (state.ma20 !== null && state.ma20 > 0 && bar.close >= state.ma20) {
        position.reclaimedMa20 = true;
      }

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
        const holdDays = t - position.entryIdx;
        const unrealPct = ((bar.close / position.entryPx) - 1) * 100;

        if (hardStopHit) {
          pendingExit = {
            reason:
              config.stopLossMode === 'structural'
                ? '结构止损离场'
                : '笔底实损止损',
            exitTag: null,
            queuedIdx: t,
            deferDays: 0,
            firstDeferredOpenPx: null,
          };
        } else if (lockedLimitUpHold) {
          limitUpLockHoldDays += 1;
        } else if (config.exitMode === 'ashare_swing_v2') {
          if (position.isB1) {
            // Module F: Dedicated 1/1p bottom-divergence rebound lifecycle (fixes twoBelowMa20 whipsaw!)
            const tpPct = is20cm ? 16 : 11;
            const b1MaxDays = config.b1MaxDays ?? 15;
            if (
              holdDays >= 2 &&
              unrealPct >= tpPct &&
              (state.isBearish || (state.ma5 !== null && bar.close < state.ma5))
            ) {
              pendingExit = {
                reason: '一买反弹止盈',
                exitTag: null,
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            } else if (
              position.reclaimedMa20 &&
              holdDays >= 4 &&
              unrealPct >= 5 &&
              state.ma10 !== null &&
              bar.close < state.ma10
            ) {
              pendingExit = {
                reason: '一买收复MA10锁盈',
                exitTag: null,
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            } else if (
              position.reclaimedMa20 &&
              holdDays >= 4 &&
              state.ma20 !== null &&
              bar.close < state.ma20
            ) {
              pendingExit = {
                reason: '一买失守MA20',
                exitTag: null,
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            } else if (holdDays >= b1MaxDays) {
              pendingExit = {
                reason: '一买波段期满',
                exitTag: null,
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            }
          } else {
            // Module F: Trend / Pullback Swing-Cycle Lifecycle + V3 Pillar 3 Volume-Dry Zombie Time-Stop
            const swingWindow = config.swingWindowDays ?? 10;
            const swingMaxDays = config.swingMaxDays ?? swingWindow + 15;
            const activeBearFreeze =
              effectiveRegimeMode === 'v3_5state' ? v3Regime.bearFreeze : v2Regime.bearFreeze;

            if (holdDays >= swingWindow) {
              if (state.ma5 !== null && bar.close < state.ma5) {
                pendingExit = {
                  reason: '波段破MA5止盈',
                  exitTag: null,
                  queuedIdx: t,
                  deferDays: 0,
                  firstDeferredOpenPx: null,
                };
              } else if (holdDays >= swingMaxDays) {
                pendingExit = {
                  reason: '波段满期轮换',
                  exitTag: null,
                  queuedIdx: t,
                  deferDays: 0,
                  firstDeferredOpenPx: null,
                };
              }
            }
            if (
              !pendingExit &&
              holdDays >= 3 &&
              activeBearFreeze &&
              state.ma20 !== null &&
              bar.close < state.ma20
            ) {
              pendingExit = {
                reason: '熊市冰点破MA20熔断',
                exitTag: null,
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            }
            if (
              !pendingExit &&
              config.zombieExitEnabled &&
              holdDays >= Math.max(1, config.zombieMinHoldDays ?? 7) &&
              unrealPct < (config.zombieMaxRetPct ?? 2.0) &&
              state.ma10 !== null &&
              state.ma10 > 0 &&
              bar.close < state.ma10 &&
              state.volRatio20 !== null &&
              state.volRatio20 < (config.zombieMaxVolRatio ?? 0.85)
            ) {
              pendingExit = {
                reason: '缩量僵尸止损',
                exitTag: 'ZOMBIE_DRY',
                queuedIdx: t,
                deferDays: 0,
                firstDeferredOpenPx: null,
              };
            }
          }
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
              exitTag: null,
              queuedIdx: t,
              deferDays: 0,
              firstDeferredOpenPx: null,
            };
          } else if (twoBelowMa20) {
            pendingExit = {
              reason: '连破MA20趋势防守',
              exitTag: null,
              queuedIdx: t,
              deferDays: 0,
              firstDeferredOpenPx: null,
            };
          } else if (brokeDefense && t > position.entryIdx) {
            pendingExit = {
              reason: '跌破趋势防守位',
              exitTag: null,
              queuedIdx: t,
              deferDays: 0,
              firstDeferredOpenPx: null,
            };
          } else if (
            !position.isB1 &&
            config.zombieExitEnabled &&
            holdDays >= Math.max(1, config.zombieMinHoldDays ?? 7) &&
            unrealPct < (config.zombieMaxRetPct ?? 2.0) &&
            state.ma10 !== null &&
            state.ma10 > 0 &&
            bar.close < state.ma10 &&
            state.volRatio20 !== null &&
            state.volRatio20 < (config.zombieMaxVolRatio ?? 0.85)
          ) {
            pendingExit = {
              reason: '缩量僵尸止损',
              exitTag: 'ZOMBIE_DRY',
              queuedIdx: t,
              deferDays: 0,
              firstDeferredOpenPx: null,
            };
          }
        } else if (state.sellSignals.length > 0) {
          pendingExit = {
            reason: `缠论卖点(${state.sellSignals[0]!.label})`,
            exitTag: null,
            queuedIdx: t,
            deferDays: 0,
            firstDeferredOpenPx: null,
          };
        } else if (
          !position.isB1 &&
          config.zombieExitEnabled &&
          holdDays >= Math.max(1, config.zombieMinHoldDays ?? 7) &&
          unrealPct < (config.zombieMaxRetPct ?? 2.0) &&
          state.ma10 !== null &&
          state.ma10 > 0 &&
          bar.close < state.ma10 &&
          state.volRatio20 !== null &&
          state.volRatio20 < (config.zombieMaxVolRatio ?? 0.85)
        ) {
          pendingExit = {
            reason: '缩量僵尸止损',
            exitTag: 'ZOMBIE_DRY',
            queuedIdx: t,
            deferDays: 0,
            firstDeferredOpenPx: null,
          };
        }
      }
    } else if (!pendingEntry) {
      const enabledBuys = state.buySignals.filter((sig) =>
        isSignalEnabled(sig.kind, config.buyTypes),
      );
      if (enabledBuys.length > 0) {
        // Module B: Universe Hygiene (bar-level gates)
        let hygieneFailedReason: string | null = null;
        if (config.enableHygieneFilter) {
          const effectiveAge = options.preListed ? t + 250 : t + 1;
          if (isST) {
            hygieneFailedReason = `${bar.tradeDate} ST/退市风险标的过滤`;
          } else if (effectiveAge < 60) {
            hygieneFailedReason = `${bar.tradeDate} 上市未满60交易日过滤（第${effectiveAge}日）`;
          } else if (state.avgAmt20 !== null && state.avgAmt20 < 1e8) {
            hygieneFailedReason = `${bar.tradeDate} 20日均成交额 ${(state.avgAmt20 / 1e8).toFixed(2)}亿 < 1亿元流动性过滤`;
          }
        }

        if (hygieneFailedReason) {
          hygieneFilteredCount += 1;
          blockedEvents.push({
            idx: t,
            date: bar.tradeDate,
            kind: 'hygiene_filter',
            detail: hygieneFailedReason,
          });
        } else if (
          effectiveRegimeMode === 'v3_5state' &&
          v3Regime.budget <= 0
        ) {
          breadthThrottledCount += 1;
          blockedEvents.push({
            idx: t,
            date: bar.tradeDate,
            kind: 'breadth_throttle',
            detail: `${bar.tradeDate} V3 退潮冰封(FREEZE_EBB)禁止新开仓`,
          });
        } else if (
          effectiveRegimeMode === 'v2_dual_breadth' &&
          v2Regime.weightMultiplier <= 0
        ) {
          breadthThrottledCount += 1;
          blockedEvents.push({
            idx: t,
            date: bar.tradeDate,
            kind: 'breadth_throttle',
            detail: `${bar.tradeDate} V2 冻结期(FREEZE)禁止新开仓`,
          });
        } else {
          type EvaluatedCandidate = {
            sig: AShareChanlunSignal;
            isB1: boolean;
            stopPx: number;
            stopWidthPct: number;
            weight: number;
            score: number;
          };

          const validCandidates: EvaluatedCandidate[] = [];
          let blockedClimaxDetail: string | null = null;
          let blockedGeneDetail: string | null = null;
          let blockedHygieneDetail: string | null = null;
          let blockedBreadthDetail: string | null = null;
          let blockedStopDetail: string | null = null;

          for (const sig of enabledBuys) {
            const isB1 = sig.kind === '1' || sig.kind === '1p';
            const isBreakoutChase =
              sig.kind === 'zg_breakout' || sig.kind === 'donchian_20d';
            const isPullbackSetup =
              sig.kind === 'first_yin_pullback' || sig.kind === '2';

            // 1. Regime gating per signal
            let weight = 1;
            if (effectiveRegimeMode === 'v3_5state') {
              if (isB1) {
                if (!v3Regime.allowIceB1) {
                  blockedBreadthDetail = `${bar.tradeDate} V3 ${v3Regime.stateCn}(${v3Regime.state}) 非冰点修复期不启用一买(${sig.label})`;
                  continue;
                }
                if (sortedBreadth.length > 0 && state.ret5 !== null && state.ret5 > 0.1) {
                  blockedBreadthDetail = `${bar.tradeDate} V3 冰点一买要求5日涨幅≤10%（当前 ${(state.ret5 * 100).toFixed(1)}%）`;
                  continue;
                }
                weight = v3Regime.budget;
              } else {
                if (!v3Regime.allowOwnTrend) {
                  blockedBreadthDetail = `${bar.tradeDate} V3 ${v3Regime.stateCn}(${v3Regime.state}) 本板块(${boardTag})趋势未放行拦截(${sig.label})`;
                  continue;
                }
                if (
                  sortedBreadth.length > 0 &&
                  state.ma20 !== null &&
                  state.ma20 > 0 &&
                  bar.close < state.ma20
                ) {
                  blockedBreadthDetail = `${bar.tradeDate} V3 趋势买点要求收盘≥MA20拦截(${sig.label})`;
                  continue;
                }
                weight = v3Regime.budget;
              }
            } else if (effectiveRegimeMode === 'v2_dual_breadth') {
              if (isB1) {
                if (!v2Regime.allowIceB1) {
                  blockedBreadthDetail = `${bar.tradeDate} V2 ${v2Regime.tier} 非冰点期不启用一买(${sig.label})`;
                  continue;
                }
                if (sortedBreadth.length > 0 && state.ret5 !== null && state.ret5 > 0.1) {
                  blockedBreadthDetail = `${bar.tradeDate} V2 冰点一买要求5日涨幅≤10%（当前 ${(state.ret5 * 100).toFixed(1)}%）`;
                  continue;
                }
                weight = v2Regime.tier === 'ICE_RECOVERY' ? 0.67 : v2Regime.weightMultiplier;
              } else {
                if (!v2Regime.allowOwnTrend) {
                  blockedBreadthDetail = `${bar.tradeDate} V2 ${v2Regime.tier} 本板块指数(${boardTag})未转多拦截(${sig.label})`;
                  continue;
                }
                if (
                  sortedBreadth.length > 0 &&
                  state.ma20 !== null &&
                  state.ma20 > 0 &&
                  bar.close < state.ma20
                ) {
                  blockedBreadthDetail = `${bar.tradeDate} V2 趋势买点要求收盘≥MA20拦截(${sig.label})`;
                  continue;
                }
                weight = v2Regime.weightMultiplier;
              }
            } else if (effectiveRegimeMode === 'g3_legacy') {
              if (regime === 'RISK_OFF' && isBreakoutChase) {
                blockedBreadthDetail = `${bar.tradeDate} G3 防守期(RISK_OFF)拦截追高突破(${sig.label})`;
                continue;
              }
              weight = regimeMult;
            }

            // 2. Non-zombie turnover floor (trend setups only, exempts 1/1p)
            if (
              config.enableHygieneFilter &&
              !isB1 &&
              state.turnoverRate !== null &&
              state.turnoverRate < 1.5
            ) {
              blockedHygieneDetail = `${bar.tradeDate} ${sig.label} 换手率 ${state.turnoverRate.toFixed(2)}% < 1.5% 僵尸股过滤`;
              continue;
            }

            // 3. Module D: High-Zone Climax / Exploded-Board Trap Guard (entry-only, exempts 1/1p!)
            if (config.enableClimaxGuard && !isB1 && state.climaxTrap) {
              blockedClimaxDetail = `${bar.tradeDate} ${sig.label} 触发${state.climaxTrapReason ?? '高位派发陷阱'}拦截`;
              continue;
            }

            // 4. Module E: 20-Day Limit-Up / Strong-Surge Gene + Midpoint Support (exempts 1/1p!)
            if (config.enableGeneFilter && !isB1) {
              if (state.strongGeneCount20 < 1) {
                blockedGeneDetail = `${bar.tradeDate} ${sig.label} 近20日无涨停/大阳基因过滤`;
                continue;
              }
              if (isPullbackSetup && !state.holdsGeneMid) {
                blockedGeneDetail = `${bar.tradeDate} ${sig.label} 跌破近期基因柱半位支撑过滤`;
                continue;
              }
            }

            // 5. Board-adaptive vs legacy stop calculation & cap
            let stopPx: number;
            let stopWidthPct: number;
            let effectiveMaxStopLossPct: number | null;

            if (config.stopLossMode === 'board_adaptive') {
              const adaptive = computeBoardAdaptiveStopPx({
                close: bar.close,
                atr14: state.atr14,
                limitPct,
                pivotStopPx: sig.pivotStopPx,
                structuralStopPx: sig.structuralStopPx,
                pivotPrice: sig.price,
                isB1,
              });
              stopPx = adaptive.stopPx;
              stopWidthPct = adaptive.stopWidthPct;
              effectiveMaxStopLossPct =
                config.maxStopLossPct === 'board_adaptive'
                  ? adaptive.maxStopLossPct
                  : config.maxStopLossPct;
            } else {
              const rawStopPx =
                config.stopLossMode === 'pivot_bottom'
                  ? (sig.pivotStopPx ?? sig.structuralStopPx)
                  : (sig.structuralStopPx ?? sig.pivotStopPx);
              stopPx =
                rawStopPx !== null && rawStopPx > 0 && rawStopPx < bar.close
                  ? rawStopPx
                  : round2(bar.close * 0.92);
              stopWidthPct = ((bar.close - stopPx) / bar.close) * 100;
              effectiveMaxStopLossPct =
                config.maxStopLossPct === 'board_adaptive'
                  ? is20cm
                    ? 20
                    : 14
                  : config.maxStopLossPct;
            }

            if (
              effectiveMaxStopLossPct !== null &&
              stopWidthPct > effectiveMaxStopLossPct
            ) {
              blockedStopDetail = `${bar.tradeDate} ${sig.label} 止损宽度 ${stopWidthPct.toFixed(1)}% > ${effectiveMaxStopLossPct}% 放弃`;
              continue;
            }

            const score = useV2Execution
              ? computeAShareV2TightGeneScore({
                  kind: sig.kind,
                  close: bar.close,
                  stopWidthPct,
                  rs60: state.rs60,
                  luCount20: state.luCount20,
                  strongGeneCount20: state.strongGeneCount20,
                  lastGeneMid: state.lastGeneMid,
                  pullbackVolToGene: state.pullbackVolToGene,
                  avgAmt20: state.avgAmt20,
                })
              : buySignalPriority(sig.kind);

            // V3 HIGH_DIVERGENCE selectivity floor: non-B1 setups must score >= 4.0
            if (
              effectiveRegimeMode === 'v3_5state' &&
              v3Regime.highDiv &&
              !isB1 &&
              score < 4.0
            ) {
              blockedBreadthDetail = `${bar.tradeDate} V3 高位分歧(HIGH_DIVERGENCE)要求TightGene≥4.0拦截(${sig.label}, 得分 ${score.toFixed(2)})`;
              continue;
            }

            validCandidates.push({
              sig,
              isB1,
              stopPx,
              stopWidthPct,
              weight,
              score,
            });
          }

          if (validCandidates.length > 0) {
            const chosen = validCandidates.sort((a, b) => b.score - a.score)[0]!;
            if (effectiveRegimeMode !== 'none' && chosen.weight < 1) {
              breadthThrottledCount += 1;
              blockedEvents.push({
                idx: t,
                date: bar.tradeDate,
                kind: 'breadth_throttle',
                detail:
                  effectiveRegimeMode === 'v3_5state'
                    ? `${bar.tradeDate} V3 ${v3Regime.stateCn}(${v3Regime.state}) 仓位预算 ${Math.round(chosen.weight * 100)}%`
                    : effectiveRegimeMode === 'v2_dual_breadth'
                      ? `${bar.tradeDate} V2 ${v2Regime.tier} 仓位配额 ${Math.round(chosen.weight * 100)}%`
                      : `${bar.tradeDate} G3 ${regime} 仓位降档至 ${Math.round(chosen.weight * 100)}%`,
              });
            }

            pendingEntry = {
              signalIdx: t,
              reason: chosen.sig.label,
              kind: chosen.sig.kind,
              entrySentimentState: v3Regime.state,
              isB1: chosen.isB1,
              stopPx: chosen.stopPx,
              defensePx: chosen.sig.trendDefensePx ?? state.trendDefensePx,
              weight: chosen.weight,
            };
          } else if (blockedStopDetail) {
            stopTooWideCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'stop_too_wide',
              detail: blockedStopDetail,
            });
          } else if (blockedClimaxDetail) {
            climaxTrapBlockedCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'climax_trap',
              detail: blockedClimaxDetail,
            });
          } else if (blockedGeneDetail) {
            geneFilteredCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'gene_filter',
              detail: blockedGeneDetail,
            });
          } else if (blockedHygieneDetail) {
            hygieneFilteredCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'hygiene_filter',
              detail: blockedHygieneDetail,
            });
          } else if (blockedBreadthDetail) {
            breadthThrottledCount += 1;
            blockedEvents.push({
              idx: t,
              date: bar.tradeDate,
              kind: 'breadth_throttle',
              detail: blockedBreadthDetail,
            });
          }
        }
      }
    }
  }

  // Record open position if still held on final bar
  let currentPosition: AShareChanlunBacktestKpis['currentPosition'] = null;
  if (position) {
    const lastBar = bars[n - 1]!;
    const lastStampRate = getAShareStampDutyRate(
      lastBar.tradeDate,
      config.stampDutyRate,
      useHistoricalStampDuty,
    );
    const lastSellFriction =
      1 - config.commissionRate - lastStampRate - config.slippageRate;
    const effectiveNowPx = lastBar.close * lastSellFriction;
    const unrealizedPct = round2(((effectiveNowPx / position.effectiveBuyPx) - 1) * 100);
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
      entrySentimentState: position.entrySentimentState,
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
      stampDutyRate: lastStampRate,
      deferredExitDays: 0,
      deferredExtraGapLossPct: 0,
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
    grossLoss > 0 ? round2(grossWin / grossLoss) : grossWin > 0 ? 99.99 : null;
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
    boardTag,
    config,
    evalStartIdx,
    evalStartDate: bars[evalStartIdx]?.tradeDate ?? null,
    evalEndDate: bars[n - 1]?.tradeDate ?? null,
    tradingDays,
    latestV2Regime,
    latestV3Sentiment,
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
      limitDownDeferredExits,
      limitDownExtraGapLossPct,
      limitUpLockHoldDays,
      breadthThrottledCount,
      stopTooWideCount,
      climaxTrapBlockedCount,
      geneFilteredCount,
      hygieneFilteredCount,
      zombieExitCount,
      stampDutyPreCutoverTrades,
      stampDutyPostCutoverTrades,
      currentPosition,
    },
    equityCurve,
    trades,
    blockedEvents,
  };
}
