import type {
  DragonHeadCircuitBreakerConfig,
  DragonHeadFactorKey,
  DragonHeadSettings,
  DragonHeadStrategyTemplate,
  DragonHeadThresholds,
  DragonHeadWeights,
} from '@/lib/contracts/dragon-head';
import {
  PALACE_FLAG_OPTIONS,
  QIMEN_PATTERN_LIBRARY,
  QIMEN_TOP_EVIL_PATTERN_OPTIONS,
  type PalaceFlag,
  type QimenAuspiciousPatternName,
  type QimenPatternConfigOverride,
  type QimenPatternLevel,
  type QimenPatternThresholds,
  type QimenRiskConfigOverride,
  type QimenStockRating,
  type QimenTopEvilPattern,
} from '@/lib/contracts/qimen';
import {
  MAX_DRAGON_HEAD_STRENGTH_SCORE,
  MAX_QIMEN_PATTERN_SCORE,
} from '@/lib/contracts/strategy';

export const WORKSPACE_SETTINGS_STORAGE_KEY = 'qimen-workbench-settings-v1';

export type WorkspacePatternSetting = {
  enabled: boolean;
  level: QimenPatternLevel;
  weight: number;
};

export type WorkspaceRiskSettings = {
  marketEnvironmentRequired: boolean;
  minRatingDefault: QimenStockRating | 'ALL';
  onlyEligibleDefault: boolean;
  excludeInvalidCorePalaces: boolean;
  excludeTopEvilPatterns: boolean;
  invalidatingStates: PalaceFlag[];
  topEvilPatterns: QimenTopEvilPattern[];
  bullishUseShen: string[];
};

export type WorkspaceVisualSettings = {
  ratingColors: Record<QimenStockRating, string>;
  boardAccentColor: string;
  boardStyle: 'focused' | 'dense' | 'minimal';
};

export type WorkspaceSettings = {
  patternMap: Record<QimenAuspiciousPatternName, WorkspacePatternSetting>;
  thresholds: QimenPatternThresholds;
  risk: WorkspaceRiskSettings;
  visual: WorkspaceVisualSettings;
  dragonHead: DragonHeadSettings;
};

export const WORKSPACE_VISUAL_PRESETS: Array<{
  id: 'classic-gold' | 'calm-teal' | 'high-contrast';
  label: string;
  visual: WorkspaceVisualSettings;
}> = [
  {
    id: 'classic-gold',
    label: '经典暗金',
    visual: {
      ratingColors: {
        S: 'linear-gradient(135deg, rgba(211, 176, 92, 0.36), rgba(113, 85, 26, 0.16))',
        A: 'linear-gradient(135deg, rgba(74, 168, 132, 0.28), rgba(20, 67, 55, 0.14))',
        B: 'linear-gradient(135deg, rgba(91, 145, 214, 0.28), rgba(23, 51, 89, 0.14))',
        C: 'transparent',
      },
      boardAccentColor: '#d8b35a',
      boardStyle: 'focused',
    },
  },
  {
    id: 'calm-teal',
    label: '冷静蓝绿',
    visual: {
      ratingColors: {
        S: 'linear-gradient(135deg, rgba(64, 143, 181, 0.4), rgba(23, 67, 91, 0.18))',
        A: 'linear-gradient(135deg, rgba(51, 167, 139, 0.34), rgba(17, 70, 60, 0.16))',
        B: 'linear-gradient(135deg, rgba(92, 124, 196, 0.3), rgba(33, 48, 91, 0.16))',
        C: 'linear-gradient(135deg, rgba(68, 83, 105, 0.22), rgba(25, 34, 48, 0.12))',
      },
      boardAccentColor: '#5fc8b5',
      boardStyle: 'minimal',
    },
  },
  {
    id: 'high-contrast',
    label: '高对比',
    visual: {
      ratingColors: {
        S: 'linear-gradient(135deg, #493915, #1d2631)',
        A: 'linear-gradient(135deg, #174438, #15262b)',
        B: 'linear-gradient(135deg, #1a3c5c, #151f2b)',
        C: 'linear-gradient(135deg, #242d3b, #131922)',
      },
      boardAccentColor: '#ffd978',
      boardStyle: 'dense',
    },
  },
];

function createDefaultPatternMap(): Record<
  QimenAuspiciousPatternName,
  WorkspacePatternSetting
> {
  return QIMEN_PATTERN_LIBRARY.reduce(
    (acc, item) => {
      acc[item.name] = {
        enabled: true,
        level: item.defaultLevel,
        weight: item.defaultWeight,
      };

      return acc;
    },
    {} as Record<QimenAuspiciousPatternName, WorkspacePatternSetting>,
  );
}

function createDefaultDragonHeadWeights(): DragonHeadWeights {
  return {
    volumeRatio: 30,
    speed10m: 30,
    driveRatio: 25,
    sealRatio: 10,
    breakoutFreq: 5,
  };
}

function createDefaultDragonHeadThresholds(): DragonHeadThresholds {
  return {
    newLeaderStrong: 90,
    oldCoreStrong: 85,
    weakLine: 80,
    topBoardStrong: 95,
    newThemeAverageStrong: 80,
    oldLeaderWeakThreshold: 70,
    themeTurnoverGrowthPct: 300,
    minFirstBoardCount: 3,
  };
}

function createDefaultDragonHeadCircuitBreaker(): DragonHeadCircuitBreakerConfig {
  return {
    enabled: true,
    limitDownCount: 50,
    yesterdayLimitUpAvgReturn: -5,
    maxBoardHeight: 3,
  };
}

function createDefaultDragonHeadStrategyTemplate(): DragonHeadStrategyTemplate {
  return {
    deathTrapFilter: {
      midCapTraits: [
        '涨幅>7%但非板块前二',
        '跟风涨停且封单<主力1/10',
        '板块强度>80但个股强度<65',
      ],
    },
    panicIndexFormula: '(跌停家数×0.3 + 炸板率×0.5 + 沪指跌幅×20) / 3',
    antiHumanTrainingProtocol: [
      '连续3笔盈利后强制冷却24h',
      '单标持仓盈利≥30%时启动阶梯止盈',
      '连续两次违背系统信号时暂停当日AI建议',
    ],
  };
}

function createDefaultDragonHeadSettings(): DragonHeadSettings {
  return {
    weights: createDefaultDragonHeadWeights(),
    thresholds: createDefaultDragonHeadThresholds(),
    circuitBreaker: createDefaultDragonHeadCircuitBreaker(),
    manual: {
      keywordLibrary: ['低空经济', '机器人', '算力', '卫星互联网'],
      blacklist: ['被监管个股'],
      weeklyTasks: [
        '更新强度计算公式权重',
        '更新新题材关键词库',
        '更新黑名单制度',
      ],
      manualReviewChecklist: [
        '政策突发利空需人工复核',
        '量化资金集体踩踏需人工复核',
        '龙虎榜席位异动需人工复核',
        '情绪周期定位需人工复核',
        '龙头气质识别需人工复核',
      ],
    },
    strategyTemplate: createDefaultDragonHeadStrategyTemplate(),
  };
}

export function createDefaultWorkspaceSettings(): WorkspaceSettings {
  const defaultVisual = WORKSPACE_VISUAL_PRESETS[0]!.visual;

  return {
    patternMap: createDefaultPatternMap(),
    thresholds: {
      S: 30,
      A: 20,
      B: 10,
    },
    risk: {
      marketEnvironmentRequired: true,
      minRatingDefault: 'ALL',
      onlyEligibleDefault: true,
      excludeInvalidCorePalaces: true,
      excludeTopEvilPatterns: true,
      invalidatingStates: [...PALACE_FLAG_OPTIONS],
      topEvilPatterns: [...QIMEN_TOP_EVIL_PATTERN_OPTIONS],
      bullishUseShen: ['生门', '值符'],
    },
    visual: {
      ...defaultVisual,
      ratingColors: { ...defaultVisual.ratingColors },
    },
    dragonHead: createDefaultDragonHeadSettings(),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function toNumber(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function toBoundedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return clamp(toNumber(value, fallback), min, max);
}

function toBoundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return Math.round(toBoundedNumber(value, fallback, min, max));
}

function sanitizeQimenThresholds(
  value: unknown,
  defaults: QimenPatternThresholds,
): QimenPatternThresholds {
  const raw = isObject(value) ? value : {};
  const B = toBoundedInteger(
    raw.B,
    defaults.B,
    0,
    MAX_QIMEN_PATTERN_SCORE - 2,
  );
  const A = clamp(
    toBoundedInteger(
      raw.A,
      defaults.A,
      0,
      MAX_QIMEN_PATTERN_SCORE - 1,
    ),
    B + 1,
    MAX_QIMEN_PATTERN_SCORE - 1,
  );
  const S = clamp(
    toBoundedInteger(
      raw.S,
      defaults.S,
      0,
      MAX_QIMEN_PATTERN_SCORE,
    ),
    A + 1,
    MAX_QIMEN_PATTERN_SCORE,
  );

  return { S, A, B };
}

function toString(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function sanitizeRatingBackground(
  value: unknown,
  rating: QimenStockRating,
  fallback: string,
) {
  return typeof value === 'string' &&
    WORKSPACE_VISUAL_PRESETS.some((preset) => preset.visual.ratingColors[rating] === value)
    ? value
    : fallback;
}

function sanitizeHexColor(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim())
    ? value.trim().toLowerCase()
    : fallback;
}

function sanitizeStringArray(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  );
}

export function normalizeDragonHeadWeights(
  value: unknown,
  defaults: DragonHeadWeights,
): DragonHeadWeights {
  const raw = isObject(value) ? value : {};
  const keys = Object.keys(defaults) as DragonHeadFactorKey[];
  let values = keys.map((key) => Math.max(0, toNumber(raw[key], defaults[key])));
  let maxWeight = Math.max(...values);

  if (maxWeight <= 0) {
    values = keys.map((key) => Math.max(0, defaults[key]));
    maxWeight = Math.max(...values);
  }

  const scaledTotal = values.reduce(
    (total, weight) => total + weight / maxWeight,
    0,
  );
  const normalized = values.map((weight) =>
    Number(
      (
        (weight / maxWeight / scaledTotal) *
        MAX_DRAGON_HEAD_STRENGTH_SCORE
      ).toFixed(4),
    ),
  );
  const largestIndex = values.indexOf(maxWeight);
  const roundedTotal = normalized.reduce((total, weight) => total + weight, 0);
  normalized[largestIndex] = Number(
    (
      normalized[largestIndex] +
      (MAX_DRAGON_HEAD_STRENGTH_SCORE - roundedTotal)
    ).toFixed(4),
  );

  return keys.reduce((acc, key, index) => {
    acc[key] = normalized[index];
    return acc;
  }, { ...defaults });
}

export function sanitizeDragonHeadThresholds(
  value: unknown,
  defaults: DragonHeadThresholds,
): DragonHeadThresholds {
  const raw = isObject(value) ? value : {};

  return {
    newLeaderStrong: toBoundedNumber(
      raw.newLeaderStrong,
      defaults.newLeaderStrong,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    oldCoreStrong: toBoundedNumber(
      raw.oldCoreStrong,
      defaults.oldCoreStrong,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    weakLine: toBoundedNumber(
      raw.weakLine,
      defaults.weakLine,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    topBoardStrong: toBoundedNumber(
      raw.topBoardStrong,
      defaults.topBoardStrong,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    newThemeAverageStrong: toBoundedNumber(
      raw.newThemeAverageStrong,
      defaults.newThemeAverageStrong,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    oldLeaderWeakThreshold: toBoundedNumber(
      raw.oldLeaderWeakThreshold,
      defaults.oldLeaderWeakThreshold,
      0,
      MAX_DRAGON_HEAD_STRENGTH_SCORE,
    ),
    themeTurnoverGrowthPct: toBoundedNumber(
      raw.themeTurnoverGrowthPct,
      defaults.themeTurnoverGrowthPct,
      0,
      10_000,
    ),
    minFirstBoardCount: toBoundedInteger(
      raw.minFirstBoardCount,
      defaults.minFirstBoardCount,
      1,
      100,
    ),
  };
}

function sanitizeDragonHeadStrategyTemplate(
  value: unknown,
  defaults: DragonHeadStrategyTemplate,
): DragonHeadStrategyTemplate {
  const raw = isObject(value) ? value : {};
  const rawDeathTrap = isObject(raw.deathTrapFilter) ? raw.deathTrapFilter : {};

  return {
    deathTrapFilter: {
      midCapTraits: sanitizeStringArray(
        rawDeathTrap.midCapTraits,
        defaults.deathTrapFilter.midCapTraits,
      ),
    },
    panicIndexFormula: toString(raw.panicIndexFormula, defaults.panicIndexFormula),
    antiHumanTrainingProtocol: sanitizeStringArray(
      raw.antiHumanTrainingProtocol,
      defaults.antiHumanTrainingProtocol,
    ),
  };
}

export function sanitizeWorkspaceSettings(value: unknown): WorkspaceSettings {
  const defaults = createDefaultWorkspaceSettings();

  if (!isObject(value)) {
    return defaults;
  }

  const patternMap = { ...defaults.patternMap };
  const rawPatternMap = isObject(value.patternMap) ? value.patternMap : {};

  QIMEN_PATTERN_LIBRARY.forEach((item) => {
    const rawItem = rawPatternMap[item.name];

    if (!isObject(rawItem)) {
      return;
    }

    patternMap[item.name] = {
      enabled: toBoolean(rawItem.enabled, defaults.patternMap[item.name].enabled),
      level:
        rawItem.level === 'COMPOSITE' ||
        rawItem.level === 'A' ||
        rawItem.level === 'B' ||
        rawItem.level === 'C'
          ? rawItem.level
          : defaults.patternMap[item.name].level,
      weight: toBoundedNumber(
        rawItem.weight,
        defaults.patternMap[item.name].weight,
        0,
        MAX_QIMEN_PATTERN_SCORE,
      ),
    };
  });

  const risk = isObject(value.risk) ? value.risk : {};
  const visual = isObject(value.visual) ? value.visual : {};
  const rawRatingColors = isObject(visual.ratingColors) ? visual.ratingColors : {};
  const dragonHead = isObject(value.dragonHead) ? value.dragonHead : {};
  const defaultDragonHead = defaults.dragonHead;
  const rawManual = isObject(dragonHead.manual) ? dragonHead.manual : {};

  return {
    patternMap,
    thresholds: sanitizeQimenThresholds(value.thresholds, defaults.thresholds),
    risk: {
      marketEnvironmentRequired: toBoolean(
        risk.marketEnvironmentRequired,
        defaults.risk.marketEnvironmentRequired,
      ),
      minRatingDefault:
        risk.minRatingDefault === 'ALL' ||
        risk.minRatingDefault === 'S' ||
        risk.minRatingDefault === 'A' ||
        risk.minRatingDefault === 'B' ||
        risk.minRatingDefault === 'C'
          ? risk.minRatingDefault
          : defaults.risk.minRatingDefault,
      onlyEligibleDefault: toBoolean(
        risk.onlyEligibleDefault,
        defaults.risk.onlyEligibleDefault,
      ),
      excludeInvalidCorePalaces: toBoolean(
        risk.excludeInvalidCorePalaces,
        defaults.risk.excludeInvalidCorePalaces,
      ),
      excludeTopEvilPatterns: toBoolean(
        risk.excludeTopEvilPatterns,
        defaults.risk.excludeTopEvilPatterns,
      ),
      invalidatingStates: sanitizeStringArray(
        risk.invalidatingStates,
        defaults.risk.invalidatingStates,
      ).filter((item): item is PalaceFlag =>
        PALACE_FLAG_OPTIONS.includes(item as PalaceFlag),
      ),
      topEvilPatterns: sanitizeStringArray(
        risk.topEvilPatterns,
        defaults.risk.topEvilPatterns,
      ).filter((item): item is QimenTopEvilPattern =>
        QIMEN_TOP_EVIL_PATTERN_OPTIONS.includes(item as QimenTopEvilPattern),
      ),
      bullishUseShen: sanitizeStringArray(
        risk.bullishUseShen,
        defaults.risk.bullishUseShen,
      ),
    },
    visual: {
      ratingColors: {
        S: sanitizeRatingBackground(rawRatingColors.S, 'S', defaults.visual.ratingColors.S),
        A: sanitizeRatingBackground(rawRatingColors.A, 'A', defaults.visual.ratingColors.A),
        B: sanitizeRatingBackground(rawRatingColors.B, 'B', defaults.visual.ratingColors.B),
        C: sanitizeRatingBackground(rawRatingColors.C, 'C', defaults.visual.ratingColors.C),
      },
      boardAccentColor: sanitizeHexColor(
        visual.boardAccentColor,
        defaults.visual.boardAccentColor,
      ),
      boardStyle:
        visual.boardStyle === 'focused' ||
        visual.boardStyle === 'dense' ||
        visual.boardStyle === 'minimal'
          ? visual.boardStyle
          : defaults.visual.boardStyle,
    },
    dragonHead: {
      weights: normalizeDragonHeadWeights(
        dragonHead.weights,
        defaultDragonHead.weights,
      ),
      thresholds: sanitizeDragonHeadThresholds(
        dragonHead.thresholds,
        defaultDragonHead.thresholds,
      ),
      circuitBreaker: {
        enabled: toBoolean(
          isObject(dragonHead.circuitBreaker) ? dragonHead.circuitBreaker.enabled : undefined,
          defaultDragonHead.circuitBreaker.enabled,
        ),
        limitDownCount: toBoundedInteger(
          isObject(dragonHead.circuitBreaker)
            ? dragonHead.circuitBreaker.limitDownCount
            : undefined,
          defaultDragonHead.circuitBreaker.limitDownCount,
          1,
          10_000,
        ),
        yesterdayLimitUpAvgReturn: toBoundedNumber(
          isObject(dragonHead.circuitBreaker)
            ? dragonHead.circuitBreaker.yesterdayLimitUpAvgReturn
            : undefined,
          defaultDragonHead.circuitBreaker.yesterdayLimitUpAvgReturn,
          -100,
          100,
        ),
        maxBoardHeight: toBoundedInteger(
          isObject(dragonHead.circuitBreaker)
            ? dragonHead.circuitBreaker.maxBoardHeight
            : undefined,
          defaultDragonHead.circuitBreaker.maxBoardHeight,
          0,
          100,
        ),
      },
      manual: {
        keywordLibrary: sanitizeStringArray(
          rawManual.keywordLibrary,
          defaultDragonHead.manual.keywordLibrary,
        ),
        blacklist: sanitizeStringArray(rawManual.blacklist, defaultDragonHead.manual.blacklist),
        weeklyTasks: sanitizeStringArray(
          rawManual.weeklyTasks,
          defaultDragonHead.manual.weeklyTasks,
        ),
        manualReviewChecklist: sanitizeStringArray(
          rawManual.manualReviewChecklist,
          defaultDragonHead.manual.manualReviewChecklist,
        ),
      },
      strategyTemplate: sanitizeDragonHeadStrategyTemplate(
        dragonHead.strategyTemplate,
        defaultDragonHead.strategyTemplate,
      ),
    },
  };
}

export function serializeWorkspaceSettings(settings: WorkspaceSettings) {
  return JSON.stringify(settings, null, 2);
}

export function buildPatternConfigOverride(
  settings: WorkspaceSettings,
): QimenPatternConfigOverride {
  const patternOverrides: NonNullable<QimenPatternConfigOverride['patternOverrides']> = {};

  (
    Object.entries(settings.patternMap) as Array<
      [QimenAuspiciousPatternName, WorkspacePatternSetting]
    >
  ).forEach(([name, item]) => {
    patternOverrides[name] = {
      enabled: item.enabled,
      level: item.level,
      weight: item.weight,
    };
  });

  return {
    thresholds: settings.thresholds,
    patternOverrides,
    invalidatingStates: settings.risk.invalidatingStates,
    topEvilPatterns: settings.risk.topEvilPatterns,
    bullishUseShen: settings.risk.bullishUseShen,
  };
}

export function buildRiskConfigOverride(
  settings: WorkspaceSettings,
): QimenRiskConfigOverride {
  return {
    excludeInvalidCorePalaces: settings.risk.excludeInvalidCorePalaces,
    excludeTopEvilPatterns: settings.risk.excludeTopEvilPatterns,
  };
}

export function buildDragonHeadConfigOverride(settings: WorkspaceSettings): DragonHeadSettings {
  return settings.dragonHead;
}
