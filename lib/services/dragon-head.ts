import type {
  DragonHeadCandidate,
  DragonHeadCandidatesRequest,
  DragonHeadCandidatesResponse,
  DragonHeadCircuitBreakerStatus,
  DragonHeadDecisionMetricKey,
  DragonHeadFactorBreakdown,
  DragonHeadFactorKey,
  DragonHeadMonitorRequest,
  DragonHeadMonitorResponse,
  DragonHeadProviderStatus,
  DragonHeadSettings,
  PositionAllocationResult,
  StrengthScoreResult,
  TrendSwitchInstruction,
  TrendSwitchState,
} from '@/lib/contracts/dragon-head';
import { MAX_DRAGON_HEAD_STRENGTH_SCORE } from '@/lib/contracts/strategy';
import {
  getDemoDragonHeadCandidatesResponse,
  getDemoDragonHeadMonitorResponse,
} from '@/lib/demo-fixtures';
import {
  createDragonHeadMarketProvider,
  type DragonHeadCandidateInput,
} from '@/lib/services/dragon-head-provider';
import {
  createDefaultWorkspaceSettings,
  normalizeDragonHeadWeights,
  sanitizeDragonHeadThresholds,
  sanitizeWorkspaceSettings,
} from '@/lib/workspace-settings';
import { parseDragonHeadMode } from '@/lib/utils/dragon-head-mode';

const FORMULA_VERSION = 'dragon-head-v1';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function roundNumber(value: number, digits = 2) {
  return Number(value.toFixed(digits));
}

function normalizeStrengthValue(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }

  return clamp(value, 0, MAX_DRAGON_HEAD_STRENGTH_SCORE);
}

function resolveDragonHeadSettings(value?: DragonHeadSettings): DragonHeadSettings {
  const defaults = createDefaultWorkspaceSettings();

  if (!value) {
    return defaults.dragonHead;
  }

  return sanitizeWorkspaceSettings({
    ...defaults,
    dragonHead: value,
  }).dragonHead;
}

function normalizeFactorValue(
  key: DragonHeadFactorKey,
  rawValue: number | null,
): number {
  if (rawValue === null) {
    return 0;
  }

  switch (key) {
    case 'volumeRatio':
      return clamp((rawValue - 1) / 2, 0, 1);
    case 'speed10m':
      return clamp(rawValue / 0.08, 0, 1);
    case 'driveRatio':
      return clamp(rawValue / 2, 0, 1);
    case 'sealRatio':
      return clamp(rawValue / 0.12, 0, 1);
    case 'breakoutFreq':
      return clamp(rawValue / 5, 0, 1);
    default:
      return 0;
  }
}

function factorLabel(key: DragonHeadFactorKey) {
  switch (key) {
    case 'volumeRatio':
      return '量比';
    case 'speed10m':
      return '10分钟涨速';
    case 'driveRatio':
      return '板块带动比';
    case 'sealRatio':
      return '封单金额比';
    case 'breakoutFreq':
      return '5分钟突破频次';
    default:
      return key;
  }
}

export function calculateStrengthScore(args: {
  weights: DragonHeadSettings['weights'];
  rawFactors: Record<DragonHeadFactorKey, number | null>;
  availability?: Partial<Record<DragonHeadFactorKey, boolean>>;
  proxyNotes?: Partial<Record<DragonHeadFactorKey, string>>;
  sourceStatus: DragonHeadProviderStatus[];
}): StrengthScoreResult {
  const defaultWeights = createDefaultWorkspaceSettings().dragonHead.weights;
  const weights = normalizeDragonHeadWeights(args.weights, defaultWeights);
  const factorBreakdown = (
    Object.entries(weights) as Array<[DragonHeadFactorKey, number]>
  ).map(([key, weight]) => {
    const candidateRawValue = args.rawFactors[key];
    const rawValue =
      candidateRawValue !== null && Number.isFinite(candidateRawValue)
        ? candidateRawValue
        : null;
    const available =
      (args.availability?.[key] ?? rawValue !== null) && rawValue !== null;
    const normalized = available ? normalizeFactorValue(key, rawValue) : 0;
    const contribution = roundNumber(normalized * weight);

    return {
      key,
      label: factorLabel(key),
      weight,
      rawValue,
      normalized: roundNumber(normalized, 4),
      contribution,
      available,
      proxy: Boolean(args.proxyNotes?.[key]),
      note: args.proxyNotes?.[key],
    } satisfies DragonHeadFactorBreakdown;
  });

  const missingFactors = factorBreakdown
    .filter((factor) => !factor.available || factor.rawValue === null)
    .map((factor) => factor.key);
  const score = clamp(
    roundNumber(
      factorBreakdown.reduce(
        (total, factor) => total + factor.contribution,
        0,
      ),
    ),
    0,
    MAX_DRAGON_HEAD_STRENGTH_SCORE,
  );
  const confidence = roundNumber(clamp(1 - missingFactors.length * 0.18, 0.2, 1));

  return {
    score,
    formulaVersion: FORMULA_VERSION,
    factorBreakdown,
    missingFactors,
    confidence,
    sourceStatus: args.sourceStatus,
  };
}

export function positionAllocation(args: {
  newStrength: number | null;
  oldStrength: number | null;
  topStrength: number | null;
  thresholds?: DragonHeadSettings['thresholds'];
  decisionDataAvailable?: boolean;
  circuitBreakerTriggered?: boolean;
}): PositionAllocationResult {
  const defaultThresholds = createDefaultWorkspaceSettings().dragonHead.thresholds;
  const thresholds = sanitizeDragonHeadThresholds(
    args.thresholds,
    defaultThresholds,
  );
  const newStrength = normalizeStrengthValue(args.newStrength);
  const oldStrength = normalizeStrengthValue(args.oldStrength);
  const topStrength = normalizeStrengthValue(args.topStrength);

  if (args.circuitBreakerTriggered) {
    return {
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 0,
      forcedFlat: true,
      dataComplete: true,
      reason: '灾难规避条件已触发，强制空仓并停止 AI 建议。',
    };
  }

  if (
    args.decisionDataAvailable === false ||
    newStrength === null ||
    oldStrength === null ||
    topStrength === null
  ) {
    return {
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 0,
      forcedFlat: true,
      dataComplete: false,
      reason: '关键决策数据不完整，当前仅展示观察候选，不生成可执行仓位建议。',
    };
  }

  if (newStrength >= thresholds.newLeaderStrong) {
    return {
      newLeaderPercent: 50,
      oldCorePercent: 30,
      topBoardPercent: 20,
      forcedFlat: false,
      dataComplete: true,
      reason: `新主线强度达到配置阈值 ${thresholds.newLeaderStrong} 分，优先配置新主线龙头。`,
    };
  }

  if (
    newStrength < thresholds.newLeaderStrong &&
    oldStrength >= thresholds.oldCoreStrong
  ) {
    return {
      newLeaderPercent: 30,
      oldCorePercent: 50,
      topBoardPercent: 20,
      forcedFlat: false,
      dataComplete: true,
      reason: `新主线尚未达到 ${thresholds.newLeaderStrong} 分，老核心达到 ${thresholds.oldCoreStrong} 分，保留老核心主仓。`,
    };
  }

  if (
    newStrength < thresholds.weakLine &&
    oldStrength < thresholds.weakLine &&
    topStrength >= thresholds.topBoardStrong
  ) {
    return {
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 100,
      forcedFlat: false,
      dataComplete: true,
      reason: `新老双主线均低于 ${thresholds.weakLine} 分，且最高标达到 ${thresholds.topBoardStrong} 分，只保留最高标观察价值。`,
    };
  }

  return {
    newLeaderPercent: 0,
    oldCorePercent: 0,
    topBoardPercent: 0,
    forcedFlat: true,
    dataComplete: true,
    reason: '当前强度未达可执行阈值，维持空仓观望。',
  };
}

export function detectTrendSwitch(args: {
  newThemeFirstBoardCount: number | null;
  newThemeAverageStrength: number | null;
  oldLeaderStrength: number | null;
  oldLeaderWeakDays: number | null;
  topBoardStrength: number | null;
  themeTurnoverGrowthPct: number | null;
  thresholds: DragonHeadSettings['thresholds'];
}): TrendSwitchState {
  const {
    newThemeFirstBoardCount,
    newThemeAverageStrength,
    oldLeaderStrength,
    oldLeaderWeakDays,
    topBoardStrength,
    themeTurnoverGrowthPct,
    thresholds,
  } = args;

  const missingMetrics: DragonHeadDecisionMetricKey[] = [
    newThemeFirstBoardCount === null ? 'newThemeFirstBoardCount' : null,
    newThemeAverageStrength === null
      ? 'newThemeAverageStrength'
      : null,
    oldLeaderStrength === null
      ? 'oldLeaderStrength'
      : null,
    oldLeaderWeakDays === null ? 'oldLeaderWeakDays' : null,
    topBoardStrength === null ? 'topBoardStrength' : null,
    themeTurnoverGrowthPct === null ? 'themeTurnoverGrowthPct' : null,
  ].filter((item): item is DragonHeadDecisionMetricKey => item !== null);

  if (
    newThemeFirstBoardCount === null ||
    newThemeAverageStrength === null ||
    oldLeaderStrength === null ||
    oldLeaderWeakDays === null ||
    topBoardStrength === null ||
    themeTurnoverGrowthPct === null
  ) {
    return {
      instruction: 'UNAVAILABLE',
      newThemeFirstBoardCount,
      newThemeAverageStrength,
      oldLeaderStrength,
      oldLeaderWeakDays,
      topBoardStrength,
      themeTurnoverGrowthPct,
      evaluable: false,
      missingMetrics,
      summary:
        '首板、连板、题材资金或老主线连续弱化数据不完整，当前暂停主线切换指令。',
    };
  }

  let instruction: TrendSwitchInstruction = 'STAY';
  let summary = '暂无足够证据确认主线切换，维持观察。';

  if (
    newThemeFirstBoardCount >= thresholds.minFirstBoardCount &&
    newThemeAverageStrength > thresholds.newThemeAverageStrong &&
    oldLeaderStrength < thresholds.oldLeaderWeakThreshold &&
    oldLeaderWeakDays >= 2 &&
    themeTurnoverGrowthPct > thresholds.themeTurnoverGrowthPct
  ) {
    instruction = 'SWITCH_OLD';
    summary = '新题材首板数量、平均强度和资金增速同时满足条件，老主线已进入连续弱化阶段。';
  } else if (
    newThemeFirstBoardCount >= thresholds.minFirstBoardCount &&
    newThemeAverageStrength > thresholds.newThemeAverageStrong
  ) {
    instruction = 'HOLD_NEW';
    summary = '新题材已有成型迹象，但老主线尚未明确连续失效，先以持有新线观察为主。';
  } else if (
    newThemeAverageStrength < thresholds.weakLine &&
    oldLeaderStrength < thresholds.weakLine &&
    topBoardStrength >= thresholds.topBoardStrong
  ) {
    instruction = 'TOP_ONLY';
    summary = '新老双主线均弱，当前只保留最高标观察价值。';
  }

  return {
    instruction,
    newThemeFirstBoardCount,
    newThemeAverageStrength,
    oldLeaderStrength,
    oldLeaderWeakDays,
    topBoardStrength,
    themeTurnoverGrowthPct,
    evaluable: true,
    missingMetrics: [],
    summary,
  };
}

export function evaluateCircuitBreaker(args: {
  metrics: DragonHeadCircuitBreakerStatus['metrics'];
  config: DragonHeadSettings['circuitBreaker'];
}): DragonHeadCircuitBreakerStatus {
  const reasons: string[] = [];
  const missingMetrics: DragonHeadDecisionMetricKey[] = [
    args.metrics.limitDownCount === null ? 'limitDownCount' : null,
    args.metrics.yesterdayLimitUpAvgReturn === null
      ? 'yesterdayLimitUpAvgReturn'
      : null,
    args.metrics.maxBoardHeight === null ? 'maxBoardHeight' : null,
  ].filter((item): item is DragonHeadDecisionMetricKey => item !== null);

  if (
    args.config.enabled &&
    args.metrics.limitDownCount !== null &&
    args.metrics.limitDownCount >= args.config.limitDownCount
  ) {
    reasons.push(`两市跌停≥${args.config.limitDownCount}家`);
  }

  if (
    args.config.enabled &&
    args.metrics.yesterdayLimitUpAvgReturn !== null &&
    args.metrics.yesterdayLimitUpAvgReturn <= args.config.yesterdayLimitUpAvgReturn
  ) {
    reasons.push(
      `昨日涨停今均幅≤${args.config.yesterdayLimitUpAvgReturn}%`,
    );
  }

  if (
    args.config.enabled &&
    args.metrics.maxBoardHeight !== null &&
    args.metrics.maxBoardHeight <= args.config.maxBoardHeight
  ) {
    reasons.push(`空间板高度≤${args.config.maxBoardHeight}板`);
  }

  return {
    triggered: args.config.enabled && reasons.length > 0,
    reasons,
    metrics: args.metrics,
    evaluable: !args.config.enabled || missingMetrics.length === 0,
    missingMetrics,
  };
}

function createCandidateFromInput(
  input: DragonHeadCandidateInput,
  strength: StrengthScoreResult,
): DragonHeadCandidate {
  return {
    stockCode: input.stockCode,
    stockName: input.stockName,
    market: input.market,
    sector: input.sector,
    latestPrice: input.latestPrice,
    latestChangePct: input.latestChangePct,
    boardChangePct: input.boardChangePct,
    limitUpCount: input.limitUpCount,
    signalTags: input.signalTags,
    isNewThemeLeader: false,
    isOldCoreLeader: false,
    isTopBoard: false,
    canAddToPool: strength.score >= 35,
    reviewFlags: [
      ...input.reviewFlags,
      '题材新旧与首板/连板身份数据不可用，不做龙头身份判定。',
    ],
    strength,
  };
}

async function buildLiveSnapshot(
  config: DragonHeadSettings,
): Promise<{ monitor: DragonHeadMonitorResponse; candidates: DragonHeadCandidatesResponse }> {
  const provider = createDragonHeadMarketProvider();
  const providerSnapshot = await provider.getSnapshot(config);
  const newThemeLabel = '新题材数据不可用';
  const oldThemeLabel = '老主线历史不可用';

  const candidateItems = providerSnapshot.candidates.map((item) => {
    const driveRatio =
      item.latestChangePct !== null && item.boardChangePct !== null
        ? item.latestChangePct / Math.max(item.boardChangePct, 0.01)
        : null;
    const strength = calculateStrengthScore({
      weights: config.weights,
      rawFactors: {
        volumeRatio: item.volumeRatio,
        speed10m: item.speed10m,
        driveRatio,
        sealRatio: item.sealRatio,
        breakoutFreq: item.breakoutFreq,
      },
      availability: {
        volumeRatio: item.volumeRatio !== null,
        speed10m: item.speed10m !== null,
        driveRatio: driveRatio !== null,
        sealRatio: item.sealRatio !== null,
        breakoutFreq: item.breakoutFreq !== null,
      } as Partial<Record<DragonHeadFactorKey, boolean>>,
      proxyNotes: {
        volumeRatio: item.volumeRatio !== null ? '量比来自日线代理数据。' : undefined,
        driveRatio: driveRatio !== null ? '板块带动比使用板块日线代理均值。' : undefined,
      },
      sourceStatus: providerSnapshot.sourceStatus,
    });

    return createCandidateFromInput(item, strength);
  }).sort((left, right) => right.strength.score - left.strength.score);

  const newThemeAverageStrength = null;
  const newThemeFirstBoardCount = null;
  const oldLeaderStrength = null;
  const oldLeaderWeakDays = null;
  const themeTurnoverGrowthPct = null;
  const circuitBreaker = evaluateCircuitBreaker({
    metrics: {
      limitDownCount: null,
      yesterdayLimitUpAvgReturn: null,
      maxBoardHeight: null,
    },
    config: config.circuitBreaker,
  });
  const trendSwitch = detectTrendSwitch({
    newThemeFirstBoardCount,
    newThemeAverageStrength,
    oldLeaderStrength,
    oldLeaderWeakDays,
    topBoardStrength: null,
    themeTurnoverGrowthPct,
    thresholds: config.thresholds,
  });
  const allocation = positionAllocation({
    newStrength: newThemeAverageStrength,
    oldStrength: oldLeaderStrength,
    topStrength: null,
    thresholds: config.thresholds,
    decisionDataAvailable:
      circuitBreaker.evaluable === true && trendSwitch.evaluable === true,
    circuitBreakerTriggered: circuitBreaker.triggered,
  });
  const decisionDataAvailable =
    circuitBreaker.evaluable === true && trendSwitch.evaluable === true;
  const aiAdviceEnabled =
    decisionDataAvailable && !circuitBreaker.triggered && !allocation.forcedFlat;
  const summary = circuitBreaker.triggered
    ? '灾难规避条件已触发，当前只保留观察列表，暂停 AI 入池建议。'
    : !decisionDataAvailable
      ? '关键决策数据不足：连板高度、跌停家数、题材资金和老主线弱化历史不完整。候选仅供观察，不可执行 AI 入池或仓位建议。'
      : allocation.forcedFlat
        ? '关键数据已齐备，但强度未达用户配置阈值，当前维持观察。'
        : '关键决策数据已齐备，当前仓位建议可用，仍需人工复核。';

  return {
    monitor: {
      asOf: providerSnapshot.asOf,
      aiAdviceEnabled,
      summary,
      trendSwitch,
      positionAllocation: allocation,
      circuitBreaker,
      newTheme: {
        label: newThemeLabel,
        averageStrength: null,
        firstBoardCount: newThemeFirstBoardCount,
      },
      oldTheme: {
        label: oldThemeLabel,
        leaderStrength: oldLeaderStrength,
        weakDays: oldLeaderWeakDays,
      },
      topBoard: {
        label: '连续板数据不可用',
        strength: null,
      },
      sourceStatus: providerSnapshot.sourceStatus,
      decisionMetricStatus: providerSnapshot.decisionMetricStatus,
      manualReviewChecklist: config.manual.manualReviewChecklist,
    },
    candidates: {
      asOf: providerSnapshot.asOf,
      total: candidateItems.length,
      aiAdviceEnabled,
      summary,
      items: candidateItems.map((item) =>
        aiAdviceEnabled
          ? item
          : {
              ...item,
              canAddToPool: false,
              reviewFlags: [
                ...item.reviewFlags,
                circuitBreaker.triggered
                  ? '熔断生效，暂停 AI 入池建议'
                  : '关键决策数据不足，仅供观察，暂停 AI 入池建议',
              ],
            },
      ),
      sourceStatus: providerSnapshot.sourceStatus,
      decisionMetricStatus: providerSnapshot.decisionMetricStatus,
      manualReviewChecklist: config.manual.manualReviewChecklist,
    },
  };
}

type Snapshot = Awaited<ReturnType<typeof buildLiveSnapshot>>;
const snapshots=new Map<string,{expires:number;promise:Promise<Snapshot>}>();
export function resetDragonHeadSnapshotCacheForTests(){snapshots.clear();}
export async function getDragonHeadSnapshot(request:DragonHeadMonitorRequest={}):Promise<Snapshot>{
  const mode=parseDragonHeadMode(request.mode,{allowMock:true});
  if(mode!=='live')return {monitor:getDemoDragonHeadMonitorResponse(mode),candidates:getDemoDragonHeadCandidatesResponse(mode)};
  const config=resolveDragonHeadSettings(request.dragonHeadConfigOverride);
  const key=JSON.stringify(config);
  const hit=snapshots.get(key);
  if(hit && Date.now()<hit.expires)return hit.promise;
  for(const [k,entry] of snapshots)if(entry.expires<=Date.now())snapshots.delete(k);
  if(snapshots.size>=16)snapshots.delete(snapshots.keys().next().value!);
  const promise=buildLiveSnapshot(config).catch(error=>{
    if(snapshots.get(key)?.promise===promise)snapshots.delete(key);
    throw error;
  });
  snapshots.set(key,{expires:Date.now()+15_000,promise});
  return promise;
}

export async function getDragonHeadMonitor(
  request: DragonHeadMonitorRequest = {},
): Promise<DragonHeadMonitorResponse> {
  return (await getDragonHeadSnapshot(request)).monitor;
}

export async function getDragonHeadCandidates(
  request: DragonHeadCandidatesRequest = {},
): Promise<DragonHeadCandidatesResponse> {
  return (await getDragonHeadSnapshot(request)).candidates;
}
