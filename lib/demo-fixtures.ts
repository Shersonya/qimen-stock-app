import type {
  BacktestApiSuccessResponse,
  MarketDashboardResponse,
  MarketScreenResultItem,
  MarketScreenSuccessResponse,
  QimenApiSuccessResponse,
} from '@/lib/contracts/qimen';
import type {
  DragonHeadCandidatesResponse,
  DragonHeadMode,
  DragonHeadMonitorResponse,
  StrengthScoreResult,
} from '@/lib/contracts/dragon-head';
import type { DragonHeadV2Snapshot } from '@/lib/contracts/dragon-head-v2';
import { BACKTEST_REFERENCE, auditPolicy } from '@/lib/dragon-head-v2/core';
import type {
  ComparisonTableData,
  LimitUpFilterResponse,
  PoolStockDiagnosis,
  StockPool,
  TdxScanRequest,
  TdxScanResponse,
} from '@/lib/contracts/strategy';
import generatedDemoQimenFixtures from '@/data/demo-qimen.generated.json';
import { runBacktest, type BacktestSample } from '@/lib/backtest';

type GeneratedDemoPayload = {
  response: QimenApiSuccessResponse;
  marketScreenItem: MarketScreenResultItem;
};

const generatedDemoPayloads = generatedDemoQimenFixtures.fixtures as unknown as Record<
  '600519' | '000001',
  GeneratedDemoPayload
>;

const demoQimenPayload = generatedDemoPayloads['600519'].response;
const demoAltQimenPayload = generatedDemoPayloads['000001'].response;

const demoMarketScreenPayload: MarketScreenSuccessResponse = {
  total: 1,
  page: 1,
  pageSize: 50,
  items: [generatedDemoPayloads['000001'].marketScreenItem],
};

const demoBacktestDates = [
  '2026-03-02',
  '2026-03-03',
  '2026-03-04',
  '2026-03-05',
  '2026-03-06',
  '2026-03-09',
  '2026-03-10',
  '2026-03-11',
  '2026-03-12',
  '2026-03-13',
  '2026-03-16',
] as const;
const demoBacktestReturns = [
  0.01,
  0.02,
  0.015,
  0.005,
  0.02,
  0.01,
  -0.01,
  -0.02,
  -0.005,
  -0.005,
] as const;
const demoBacktestSignals = new Map<string, '涨' | '观望'>(
  demoBacktestDates.slice(0, -1).map((date, index) => [
    date,
    index < 6 ? '涨' : '观望',
  ]),
);

export function evaluateDemoBacktestSignal(
  sample: Pick<BacktestSample, 'observedAt'>,
) {
  return {
    direction: demoBacktestSignals.get(sample.observedAt ?? '') ?? '观望',
    score: 0.72,
    note: '演示历史时点独立信号。',
  } as const;
}

const demoBacktestSamples: BacktestSample[] = demoBacktestReturns.map(
  (actualReturn, index): BacktestSample => ({
    sampleId: `demo-000001-${demoBacktestDates[index]}`,
    stockId: '000001',
    stockName: '平安银行',
    strategyId: '当前筛选策略',
    actualDirection: actualReturn > 0 ? '涨' : '跌',
    observedAt: demoBacktestDates[index],
    targetAt: demoBacktestDates[index + 1],
    actualReturn,
    context: {
      signalAt: `${demoBacktestDates[index]}T09:30:00+08:00`,
      outcome: '下一交易日收盘相对观察日收盘',
    },
  }),
);
const demoBacktestRun = runBacktest(
  demoBacktestSamples,
  evaluateDemoBacktestSignal,
);

const demoBacktestPayload: BacktestApiSuccessResponse = {
  ...demoBacktestRun,
  generatedAt: '2026-03-18T10:00:00.000Z',
  lookbackDays: 60,
  range: {
    from: demoBacktestRun.results[0]?.observedAt ?? demoBacktestDates[0],
    to:
      demoBacktestRun.results.at(-1)?.targetAt ??
      demoBacktestDates.at(-1)!,
  },
  strategyLabel: '当前筛选策略',
  predictionRule: '逐个历史交易日 09:30 独立起局，不复用当前页面预测。',
  methodology: {
    signalTiming: '观察交易日 09:30（Asia/Shanghai）。',
    outcomeWindow: '下一交易日的已完成收盘相对观察日收盘。',
    returnPolicy: '涨信号持有一日，跌/观望按现金。',
    benchmark: '相同样本的全持有一日收益均值。',
    caveats: [
      '演示数据；未计手续费、滑点与成交可得性。',
      '上海时间 15:30 前不纳入当日尚未确认完成的日线。',
    ],
  },
  includedStocks: 1,
  requestedStocks: 1,
  acceptedStocks: 1,
  truncatedStocks: 0,
  skippedStocks: [],
};

const demoMarketDashboardPayload: MarketDashboardResponse = {
  marketSignal: {
    hasBAboveGE: true,
    statusLabel: '有吉气',
    summary: '当前市场局出现 A 级与复合吉格，适合在筛选结果中优先关注高分标的。',
    referenceRating: 'A',
    referencePatterns: ['青龙返首', '真诈格'],
  },
  patternHeat: {
    COMPOSITE: 18,
    A: 36,
    B: 94,
    C: 212,
  },
  topSectors: [
    { label: '银行', count: 12 },
    { label: '白酒', count: 9 },
    { label: '电力设备', count: 8 },
    { label: '半导体', count: 6 },
    { label: '医药生物', count: 5 },
  ],
  topStocks: [
    { code: '000001', name: '平安银行', sector: '银行', rating: 'S', totalScore: 36 },
    { code: '600519', name: '贵州茅台', sector: '白酒', rating: 'A', totalScore: 25 },
    { code: '300750', name: '宁德时代', sector: '电力设备', rating: 'A', totalScore: 24 },
    { code: '600036', name: '招商银行', sector: '银行', rating: 'A', totalScore: 23 },
    { code: '000858', name: '五粮液', sector: '白酒', rating: 'B', totalScore: 18 },
  ],
  updatedAt: '2026-03-18T10:00:00.000Z',
  universeSize: 1324,
  cache: {
    cached: true,
    expiresAt: '2026-03-18T10:30:00.000Z',
  },
  dragonHead: {
    aiAdviceEnabled: true,
    summary: '新主线候选开始抬升，AI 建议可用，但仍需人工复核政策与席位异动。',
    trendSwitch: {
      instruction: 'HOLD_NEW',
      newThemeFirstBoardCount: 3,
      newThemeAverageStrength: 86,
      oldLeaderStrength: 86,
      oldLeaderWeakDays: 1,
      topBoardStrength: 92,
      themeTurnoverGrowthPct: 245,
      summary: '新题材已形成三只首板共振，但老主线尚未连续两日失效，更适合先持有新线观察。',
    },
    circuitBreaker: {
      triggered: false,
      reasons: [],
      metrics: {
        limitDownCount: 12,
        yesterdayLimitUpAvgReturn: 2.4,
        maxBoardHeight: 6,
      },
    },
    positionAllocation: {
      newLeaderPercent: 30,
      oldCorePercent: 50,
      topBoardPercent: 20,
      forcedFlat: false,
      dataComplete: true,
      reason: '新主线未达到 90 分，但老核心保持 85 分以上，维持老核心主仓。',
    },
    sourceStatus: [
      {
        provider: 'intradayQuote',
        asOf: '2026-03-21T10:18:00+08:00',
        source: 'mock_complete',
        available: true,
      },
      {
        provider: 'orderBook',
        asOf: '2026-03-21T10:18:00+08:00',
        source: 'mock_complete',
        available: true,
      },
      {
        provider: 'sectorBreadth',
        asOf: '2026-03-21T10:18:00+08:00',
        source: 'mock_complete',
        available: true,
      },
      {
        provider: 'themeFlow',
        asOf: '2026-03-21T10:18:00+08:00',
        source: 'mock_complete',
        available: true,
      },
    ],
  },
};

const demoDragonHeadMonitorPayload: DragonHeadMonitorResponse = {
  asOf: '2026-03-21T10:18:00+08:00',
  aiAdviceEnabled: true,
  summary: '新主线开始形成接力，当前允许使用 AI 建议，但必须人工复核监管与情绪周期。',
  trendSwitch: {
    instruction: 'HOLD_NEW',
    newThemeFirstBoardCount: 3,
    newThemeAverageStrength: 86,
    oldLeaderStrength: 86,
    oldLeaderWeakDays: 1,
    topBoardStrength: 92,
    themeTurnoverGrowthPct: 245,
    summary: '新题材已有三只首板强度超过 80，但老主线尚未连续两日转弱，维持新线观察而非完全切换。',
  },
  positionAllocation: {
    newLeaderPercent: 30,
    oldCorePercent: 50,
    topBoardPercent: 20,
    forcedFlat: false,
    dataComplete: true,
    reason: '新主线未达到 90 分，但老核心强度仍在 85 以上，优先保留老核心主仓。',
  },
  circuitBreaker: {
    triggered: false,
    reasons: [],
    metrics: {
      limitDownCount: 12,
      yesterdayLimitUpAvgReturn: 2.4,
      maxBoardHeight: 6,
    },
  },
  newTheme: {
    label: '低空经济',
    averageStrength: 86,
    firstBoardCount: 3,
  },
  oldTheme: {
    label: '机器人',
    leaderStrength: 86,
    weakDays: 1,
  },
  topBoard: {
    label: '空间板',
    strength: 92,
  },
  sourceStatus: demoMarketDashboardPayload.dragonHead.sourceStatus,
  manualReviewChecklist: [
    '政策突发利空需人工复核',
    '量化资金集体踩踏需人工复核',
    '龙虎榜席位异动需人工复核',
    '情绪周期定位需人工复核',
    '龙头气质识别需人工复核',
  ],
};

function withCalculatedDemoStrengthScore(
  strength: StrengthScoreResult,
): StrengthScoreResult {
  return {
    ...strength,
    score: Number(
      strength.factorBreakdown
        .reduce((total, factor) => total + factor.contribution, 0)
        .toFixed(4),
    ),
  };
}

const rawDemoDragonHeadCandidatesPayload: DragonHeadCandidatesResponse = {
  asOf: '2026-03-21T10:18:00+08:00',
  total: 3,
  aiAdviceEnabled: true,
  summary: '当前共识度最高的龙头候选共有 3 只，强度已按固定 100 分公式汇总。',
  sourceStatus: demoMarketDashboardPayload.dragonHead.sourceStatus,
  manualReviewChecklist: demoDragonHeadMonitorPayload.manualReviewChecklist,
  items: [
    {
      stockCode: '000625',
      stockName: '长安汽车',
      market: 'SZ',
      sector: '低空经济',
      latestPrice: 18.36,
      latestChangePct: 7.9,
      boardChangePct: 3.1,
      limitUpCount: 1,
      signalTags: ['新题材首板', '板块联动'],
      isNewThemeLeader: true,
      isOldCoreLeader: false,
      isTopBoard: false,
      canAddToPool: true,
      reviewFlags: ['需人工复核政策面'],
      strength: {
        score: 88.8,
        formulaVersion: 'dragon-head-v1',
        confidence: 1,
        missingFactors: [],
        sourceStatus: demoMarketDashboardPayload.dragonHead.sourceStatus,
        factorBreakdown: [
          { key: 'volumeRatio', label: '量比', weight: 30, rawValue: 2.8, normalized: 0.9, contribution: 27, available: true },
          { key: 'speed10m', label: '10分钟涨速', weight: 30, rawValue: 0.064, normalized: 0.8, contribution: 24, available: true },
          { key: 'driveRatio', label: '板块带动比', weight: 25, rawValue: 2.5, normalized: 1, contribution: 25, available: true },
          { key: 'sealRatio', label: '封单金额比', weight: 10, rawValue: 0.084, normalized: 0.7, contribution: 7, available: true },
          { key: 'breakoutFreq', label: '5分钟突破频次', weight: 5, rawValue: 6, normalized: 1, contribution: 5, available: true },
        ],
      },
    },
    {
      stockCode: '300418',
      stockName: '昆仑万维',
      market: 'CYB',
      sector: '低空经济',
      latestPrice: 37.24,
      latestChangePct: 6.2,
      boardChangePct: 3.1,
      limitUpCount: 1,
      signalTags: ['新题材首板'],
      isNewThemeLeader: true,
      isOldCoreLeader: false,
      isTopBoard: false,
      canAddToPool: true,
      reviewFlags: ['需人工复核盘口承接'],
      strength: {
        score: 84,
        formulaVersion: 'dragon-head-v1',
        confidence: 1,
        missingFactors: [],
        sourceStatus: demoMarketDashboardPayload.dragonHead.sourceStatus,
        factorBreakdown: [
          { key: 'volumeRatio', label: '量比', weight: 30, rawValue: 2.5, normalized: 0.75, contribution: 22.5, available: true },
          { key: 'speed10m', label: '10分钟涨速', weight: 30, rawValue: 0.056, normalized: 0.7, contribution: 21, available: true },
          { key: 'driveRatio', label: '板块带动比', weight: 25, rawValue: 2.1, normalized: 1, contribution: 25, available: true },
          { key: 'sealRatio', label: '封单金额比', weight: 10, rawValue: 0.06, normalized: 0.5, contribution: 5, available: true },
          { key: 'breakoutFreq', label: '5分钟突破频次', weight: 5, rawValue: 5, normalized: 1, contribution: 5, available: true },
        ],
      },
    },
    {
      stockCode: '600487',
      stockName: '亨通光电',
      market: 'SH',
      sector: '机器人',
      latestPrice: 19.84,
      latestChangePct: 3.4,
      boardChangePct: 2.9,
      limitUpCount: 3,
      signalTags: ['老主线核心', '空间板'],
      isNewThemeLeader: false,
      isOldCoreLeader: true,
      isTopBoard: true,
      canAddToPool: true,
      reviewFlags: ['需人工复核龙虎榜席位'],
      strength: {
        score: 92,
        formulaVersion: 'dragon-head-v1',
        confidence: 1,
        missingFactors: [],
        sourceStatus: demoMarketDashboardPayload.dragonHead.sourceStatus,
        factorBreakdown: [
          { key: 'volumeRatio', label: '量比', weight: 30, rawValue: 3, normalized: 1, contribution: 30, available: true },
          { key: 'speed10m', label: '10分钟涨速', weight: 30, rawValue: 0.072, normalized: 0.9, contribution: 27, available: true },
          { key: 'driveRatio', label: '板块带动比', weight: 25, rawValue: 2.4, normalized: 1, contribution: 25, available: true },
          { key: 'sealRatio', label: '封单金额比', weight: 10, rawValue: 0.072, normalized: 0.6, contribution: 6, available: true },
          { key: 'breakoutFreq', label: '5分钟突破频次', weight: 5, rawValue: 4, normalized: 0.8, contribution: 4, available: true },
        ],
      },
    },
  ],
};

const demoDragonHeadCandidatesPayload: DragonHeadCandidatesResponse = {
  ...rawDemoDragonHeadCandidatesPayload,
  items: rawDemoDragonHeadCandidatesPayload.items.map((item) => ({
    ...item,
    strength: withCalculatedDemoStrengthScore(item.strength),
  })),
};

const demoUnavailableDecisionMetricStatus = [
  { key: 'newThemeFirstBoardCount' as const, label: '新题材首板数', value: null, available: false, source: 'unavailable', degradedReason: '首板身份数据未接入。' },
  { key: 'newThemeAverageStrength' as const, label: '新题材平均强度', value: null, available: false, source: 'unavailable', degradedReason: '新题材身份数据未接入。' },
  { key: 'oldLeaderStrength' as const, label: '老主线龙头强度', value: null, available: false, source: 'unavailable', degradedReason: '老主线龙头身份数据未接入。' },
  { key: 'oldLeaderWeakDays' as const, label: '老主线弱化天数', value: null, available: false, source: 'unavailable', degradedReason: '老主线历史数据未接入。' },
  { key: 'topBoardStrength' as const, label: '空间板强度', value: null, available: false, source: 'unavailable', degradedReason: '连板高度数据未接入。' },
  { key: 'themeTurnoverGrowthPct' as const, label: '题材成交额增速', value: null, available: false, source: 'unavailable', degradedReason: '题材资金流数据未接入。' },
  { key: 'limitDownCount' as const, label: '跌停家数', value: null, available: false, source: 'unavailable', degradedReason: '全市场跌停统计未接入。' },
  { key: 'yesterdayLimitUpAvgReturn' as const, label: '昨日涨停今均幅', value: null, available: false, source: 'unavailable', degradedReason: '昨日涨停股次日表现未接入。' },
  { key: 'maxBoardHeight' as const, label: '市场最高连板', value: null, available: false, source: 'limit_up_30d_activity_only', degradedReason: '近 30 日累计涨停次数不等于连续板高度。' },
];

const demoDragonHeadDegradedMonitorPayload: DragonHeadMonitorResponse = {
  ...demoDragonHeadMonitorPayload,
  aiAdviceEnabled: false,
  summary: '关键决策数据不足，候选仅供观察，不生成可执行入池或仓位建议。',
  trendSwitch: {
    ...demoDragonHeadMonitorPayload.trendSwitch,
    instruction: 'UNAVAILABLE',
    newThemeFirstBoardCount: null,
    newThemeAverageStrength: null,
    oldLeaderStrength: null,
    oldLeaderWeakDays: null,
    topBoardStrength: null,
    themeTurnoverGrowthPct: null,
    evaluable: false,
    missingMetrics: [
      'newThemeFirstBoardCount',
      'newThemeAverageStrength',
      'oldLeaderStrength',
      'oldLeaderWeakDays',
      'topBoardStrength',
      'themeTurnoverGrowthPct',
    ],
    summary: '新旧主线与空间板关键指标不完整，不评估切换。',
  },
  positionAllocation: {
    newLeaderPercent: 0,
    oldCorePercent: 0,
    topBoardPercent: 0,
    forcedFlat: true,
    dataComplete: false,
    reason: '关键决策数据不完整，当前仅展示观察候选。',
  },
  circuitBreaker: {
    triggered: false,
    reasons: [],
    evaluable: false,
    missingMetrics: [
      'limitDownCount',
      'yesterdayLimitUpAvgReturn',
      'maxBoardHeight',
    ],
    metrics: {
      limitDownCount: null,
      yesterdayLimitUpAvgReturn: null,
      maxBoardHeight: null,
    },
  },
  newTheme: {
    label: '新题材数据不可用',
    averageStrength: null,
    firstBoardCount: null,
  },
  oldTheme: {
    label: '老主线历史不可用',
    leaderStrength: null,
    weakDays: null,
  },
  topBoard: {
    label: '连板数据不可用',
    strength: null,
  },
  sourceStatus: [
    {
      provider: 'intradayQuote',
      asOf: '2026-03-21T10:18:00+08:00',
      source: 'daily_proxy',
      available: true,
      degradedReason: '仅使用日线量比代理，盘中 10 分钟涨速缺失。',
    },
    {
      provider: 'orderBook',
      asOf: '2026-03-21T10:18:00+08:00',
      source: 'unavailable',
      available: false,
      degradedReason: '盘口买一金额数据尚未接入。',
    },
    {
      provider: 'sectorBreadth',
      asOf: '2026-03-21T10:18:00+08:00',
      source: 'daily_proxy',
      available: true,
      degradedReason: '板块带动比使用日线代理。',
    },
    {
      provider: 'themeFlow',
      asOf: '2026-03-21T10:18:00+08:00',
      source: 'unavailable',
      available: false,
      degradedReason: '题材成交额增速尚未接入实时源。',
    },
  ],
  decisionMetricStatus: demoUnavailableDecisionMetricStatus,
};

const demoDragonHeadDegradedCandidatesPayload: DragonHeadCandidatesResponse = {
  ...demoDragonHeadCandidatesPayload,
  aiAdviceEnabled: false,
  summary: '当前为降级评分，关键决策数据不足，所有候选仅供观察。',
  sourceStatus: demoDragonHeadDegradedMonitorPayload.sourceStatus,
  decisionMetricStatus: demoUnavailableDecisionMetricStatus,
  items: demoDragonHeadCandidatesPayload.items.map((item) => {
    const factorBreakdown = item.strength.factorBreakdown.map((factor) =>
      factor.key === 'volumeRatio' || factor.key === 'driveRatio'
        ? { ...factor, proxy: true, note: '使用日线代理数据计算。' }
        : {
            ...factor,
            rawValue: null,
            normalized: 0,
            contribution: 0,
            available: false,
            note: '实时数据缺失，当前按 0 分处理。',
          },
    );

    return {
      ...item,
      isNewThemeLeader: false,
      isOldCoreLeader: false,
      isTopBoard: false,
      canAddToPool: false,
      reviewFlags: [
        ...item.reviewFlags,
        '当前为降级评分',
        '关键决策数据不足，仅供观察，暂停 AI 入池建议',
      ],
      strength: withCalculatedDemoStrengthScore({
        ...item.strength,
        confidence: 0.45,
        sourceStatus: demoDragonHeadDegradedMonitorPayload.sourceStatus,
        missingFactors: ['speed10m', 'sealRatio', 'breakoutFreq'],
        factorBreakdown,
      }),
    };
  }),
};

const demoDragonHeadBreakerMonitorPayload: DragonHeadMonitorResponse = {
  ...demoDragonHeadMonitorPayload,
  aiAdviceEnabled: false,
  summary: '两市风险指标触发熔断，AI 建议已停止，请改为纯人工观察。',
  positionAllocation: {
    newLeaderPercent: 0,
    oldCorePercent: 0,
    topBoardPercent: 0,
    forcedFlat: true,
    dataComplete: true,
    reason: '跌停家数、昨日涨停今均幅和空间板高度共同触发熔断。',
  },
  circuitBreaker: {
    triggered: true,
    reasons: ['两市跌停≥50家', '昨日涨停今均幅≤-5%', '空间板高度≤3板'],
    metrics: {
      limitDownCount: 63,
      yesterdayLimitUpAvgReturn: -6.3,
      maxBoardHeight: 3,
    },
  },
  trendSwitch: {
    ...demoDragonHeadMonitorPayload.trendSwitch,
    instruction: 'STAY',
    summary: '熔断已生效，主线切换信号暂停使用。',
  },
};

const demoTdxScanPayload: TdxScanResponse = {
  total: 3,
  page: 1,
  pageSize: 50,
  scanDate: '2026-03-21',
  meta: {
    cached: false,
    universeSource: 'market_pool',
    universeSize: 1324,
  },
  items: [
    {
      stockCode: '300750',
      stockName: '宁德时代',
      market: 'CYB',
      signalDate: '2026-03-20',
      closePrice: 228.5,
      volume: 1285400,
      meiZhu: false,
      meiYangYang: true,
      meiZhuDate: '2026-03-18',
      signalStrength: 5.2,
      trueCGain: 4.6,
      maUp: true,
      fiveLinesBull: true,
      biasRate: 8.4,
      volumeRatio: 2.1,
      recentLimitUpCount30d: 2,
      lastLimitUpDate30d: '2026-03-18',
    },
    {
      stockCode: '002594',
      stockName: '比亚迪',
      market: 'SZ',
      signalDate: '2026-03-20',
      closePrice: 241.3,
      volume: 965400,
      meiZhu: true,
      meiYangYang: false,
      signalStrength: 3.8,
      trueCGain: 3.1,
      maUp: true,
      fiveLinesBull: false,
      biasRate: 7.2,
      volumeRatio: 1.8,
      recentLimitUpCount30d: 0,
    },
    {
      stockCode: '600036',
      stockName: '招商银行',
      market: 'SH',
      signalDate: '2026-03-20',
      closePrice: 42.18,
      volume: 684500,
      meiZhu: true,
      meiYangYang: true,
      meiZhuDate: '2026-03-19',
      signalStrength: 4.1,
      trueCGain: 2.7,
      maUp: true,
      fiveLinesBull: true,
      biasRate: 5.9,
      volumeRatio: 1.5,
      recentLimitUpCount30d: 1,
      lastLimitUpDate30d: '2026-03-12',
    },
  ],
};

const demoLimitUpPayload: LimitUpFilterResponse = {
  total: 3,
  page: 1,
  pageSize: 50,
  filterDate: '2026-03-21',
  lookbackDays: 30,
  items: [
    {
      stockCode: '000625',
      stockName: '长安汽车',
      market: 'SZ',
      limitUpDates: ['2026-03-04', '2026-03-12'],
      limitUpCount: 2,
      firstLimitUpDate: '2026-03-04',
      lastLimitUpDate: '2026-03-12',
      latestClose: 18.36,
      latestVolume: 2315400,
      sector: '汽车整车',
    },
    {
      stockCode: '300418',
      stockName: '昆仑万维',
      market: 'CYB',
      limitUpDates: ['2026-03-07'],
      limitUpCount: 1,
      firstLimitUpDate: '2026-03-07',
      lastLimitUpDate: '2026-03-07',
      latestClose: 37.24,
      latestVolume: 1542200,
      sector: '互联网服务',
    },
    {
      stockCode: '600487',
      stockName: '亨通光电',
      market: 'SH',
      limitUpDates: ['2026-03-03', '2026-03-05', '2026-03-18'],
      limitUpCount: 3,
      firstLimitUpDate: '2026-03-03',
      lastLimitUpDate: '2026-03-18',
      latestClose: 19.84,
      latestVolume: 1824300,
      sector: '通信设备',
    },
  ],
};

const demoBatchDiagnosisResults: PoolStockDiagnosis[] = [
  {
    stockCode: '300750',
    stockName: '宁德时代',
    diagnosisTime: '2026-03-21T10:08:00+08:00',
    rating: 'S',
    totalScore: 42,
    riskLevel: '低',
    action: 'BUY',
    actionLabel: '结构偏多 / 需行情确认',
    successProbability: 85,
    confidenceBasis: 'heuristic_rule_score',
    actionBasis: 'structural_research_label',
    summary: '吉格与趋势共振，适合纳入核心观察序列。',
  },
  {
    stockCode: '002594',
    stockName: '比亚迪',
    diagnosisTime: '2026-03-21T10:11:00+08:00',
    rating: 'A',
    totalScore: 28,
    riskLevel: '中',
    action: 'WATCH',
    actionLabel: '中性观察 / 等待独立确认',
    successProbability: 72,
    confidenceBasis: 'heuristic_rule_score',
    actionBasis: 'structural_research_label',
    summary: '结构偏强，但更适合等待缩量回踩后的确认。',
  },
];

const demoStockPools: StockPool[] = [
  {
    id: 'pool_20260321_100000',
    name: '核心观察池',
    createdAt: '2026-03-21T10:00:00+08:00',
    updatedAt: '2026-03-21T10:12:00+08:00',
    stocks: [
      {
        stockCode: '300750',
        stockName: '宁德时代',
        market: 'CYB',
        addReason: 'tdx_signal',
        addDate: '2026-03-21',
        addSource: '美阳阳扫描',
        tdxSignalType: 'meiYangYang',
        diagnosisResult: demoBatchDiagnosisResults[0],
      },
      {
        stockCode: '002594',
        stockName: '比亚迪',
        market: 'SZ',
        addReason: 'tdx_signal',
        addDate: '2026-03-21',
        addSource: '美柱扫描',
        tdxSignalType: 'meiZhu',
        diagnosisResult: demoBatchDiagnosisResults[1],
      },
      {
        stockCode: '600487',
        stockName: '亨通光电',
        market: 'SH',
        addReason: 'limit_up',
        addDate: '2026-03-21',
        addSource: '近30日涨停 3 次',
        limitUpCount: 3,
      },
    ],
    removedStocks: [
      {
        stockCode: '300418',
        stockName: '昆仑万维',
        removeDate: '2026-03-21',
        removeReason: 'manual',
      },
    ],
  },
];

const demoComparisonTableData: ComparisonTableData = {
  generatedAt: '2026-03-21',
  sortBy: 'totalScore',
  items: demoBatchDiagnosisResults.map((item) => ({
    stockCode: item.stockCode,
    stockName: demoStockPools[0]?.stocks.find((stock) => stock.stockCode === item.stockCode)
      ?.stockName ?? item.stockCode,
    rating: item.rating,
    totalScore: item.totalScore,
    riskLevel: item.riskLevel,
    action: item.action,
    actionLabel: item.actionLabel,
    successProbability: item.successProbability,
    confidenceBasis: item.confidenceBasis,
    actionBasis: item.actionBasis,
    summary: item.summary,
    diagnosisTime: item.diagnosisTime,
    stale: false,
  })),
};

export function isDemoMode() {
  if (typeof window === 'undefined') {
    return false;
  }

  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export function isDemoAutoplay() {
  if (typeof window === 'undefined') {
    return false;
  }

  const searchParams = new URLSearchParams(window.location.search);

  return searchParams.get('demo') === '1' && searchParams.get('autoplay') === '1';
}

export function getDemoQimenResponse(stockCode: string): QimenApiSuccessResponse {
  return stockCode.trim() === '000001' ? demoAltQimenPayload : demoQimenPayload;
}

export function getDemoMarketScreenResponse(): MarketScreenSuccessResponse {
  return demoMarketScreenPayload;
}

export function getDemoBacktestResponse(): BacktestApiSuccessResponse {
  return demoBacktestPayload;
}

export function getDemoMarketDashboardResponse(): MarketDashboardResponse {
  return demoMarketDashboardPayload;
}

export function getDemoTdxScanResponse(
  request?: TdxScanRequest,
): TdxScanResponse {
  if (!request) {
    return demoTdxScanPayload;
  }

  const signalType = request.signalType ?? 'both';
  const maxBiasRate =
    Number.isFinite(request.maxBiasRate) && request.maxBiasRate !== undefined
      ? Number(request.maxBiasRate)
      : Number.POSITIVE_INFINITY;
  const minSignalStrength =
    Number.isFinite(request.minSignalStrength) && request.minSignalStrength !== undefined
      ? Number(request.minSignalStrength)
      : 0;
  const page =
    Number.isFinite(request.page) && request.page && request.page >= 1
      ? Math.floor(request.page)
      : 1;
  const pageSize =
    Number.isFinite(request.pageSize) && request.pageSize && request.pageSize >= 1
      ? Math.floor(request.pageSize)
      : demoTdxScanPayload.pageSize;

  const filtered = demoTdxScanPayload.items.filter((item) => {
    const matchesSignal =
      signalType === 'meiZhu'
        ? item.meiZhu
        : signalType === 'meiYangYang'
          ? item.meiYangYang
          : item.meiZhu || item.meiYangYang;

    if (!matchesSignal) {
      return false;
    }

    if (request.requireMaUp && !item.maUp) {
      return false;
    }

    if (request.requireFiveLinesBull && !item.fiveLinesBull) {
      return false;
    }

    if (request.requireRecentLimitUp30d && !(item.recentLimitUpCount30d && item.recentLimitUpCount30d > 0)) {
      return false;
    }

    if (item.biasRate > maxBiasRate) {
      return false;
    }

    return item.signalStrength >= minSignalStrength;
  });

  const startIndex = (page - 1) * pageSize;

  return {
    ...demoTdxScanPayload,
    total: filtered.length,
    page,
    pageSize,
    items: filtered.slice(startIndex, startIndex + pageSize),
  };
}

export function getDemoLimitUpResponse(): LimitUpFilterResponse {
  return demoLimitUpPayload;
}

export function getDemoBatchDiagnosisResults(): PoolStockDiagnosis[] {
  return demoBatchDiagnosisResults;
}

export function getDemoStockPools(): StockPool[] {
  return demoStockPools;
}

export function getDemoComparisonTableData(): ComparisonTableData {
  return demoComparisonTableData;
}

export function getDemoDragonHeadMonitorResponse(
  mode?: DragonHeadMode,
): DragonHeadMonitorResponse {
  if (mode === 'mock_degraded') {
    return demoDragonHeadDegradedMonitorPayload;
  }

  if (mode === 'mock_breaker') {
    return demoDragonHeadBreakerMonitorPayload;
  }

  return demoDragonHeadMonitorPayload;
}

export function getDemoDragonHeadCandidatesResponse(
  mode?: DragonHeadMode,
): DragonHeadCandidatesResponse {
  if (mode === 'mock_degraded') {
    return demoDragonHeadDegradedCandidatesPayload;
  }

  if (mode === 'mock_breaker') {
    return {
      ...demoDragonHeadCandidatesPayload,
      aiAdviceEnabled: false,
      summary: '当前熔断生效，候选列表只展示观察样本，不建议入池。',
      sourceStatus: demoDragonHeadBreakerMonitorPayload.sourceStatus,
      decisionMetricStatus:
        demoDragonHeadBreakerMonitorPayload.decisionMetricStatus,
      items: demoDragonHeadCandidatesPayload.items.map((item) => ({
        ...item,
        canAddToPool: false,
        reviewFlags: [...item.reviewFlags, '熔断生效，暂停 AI 入池建议'],
      })),
    };
  }

  return demoDragonHeadCandidatesPayload;
}

export function getDemoDragonHeadV2Snapshot(
  mode: 'auto' | 'live' | 't1' = 'auto',
): DragonHeadV2Snapshot {
  const isT1 = mode === 't1';
  const prePool: DragonHeadV2Snapshot['prePool'] = [
    {
      code: '300308',
      name: '中际旭创',
      market: 'CYB',
      price: 128.5,
      prevClose: 117.0,
      open: 119.2,
      high: 130.0,
      low: 118.6,
      pct: 9.83,
      entityPct: 7.8,
      turnoverRate: 6.8,
      volumeRatio: 2.45,
      amountYi: 26.4,
      mvYi: 1420,
      mainNetInYi: 4.1,
      industry: '通信设备',
      subIndustry: '光模块',
      concepts: 'CPO,光模块,算力',
      rankH: 1,
      rankR: 1,
      nameH: '通信设备',
      nameR: '通信设备',
      sigLabel: '双冠',
      sigSortKey: 33,
      sigN: 2,
      geneScore: 95,
      geneSignalPart: 50,
      geneTechPart: 45,
      gateGap: 22,
      pLb: 2.88,
      tier: '种子',
      tierLabel: '妖者恒妖',
      inPrePool: true,
      lbc: 2,
      ztKind: 'zt',
      dailyFeat: {
        lb: 2,
        vr20: 2.35,
        vr5: 1.9,
        pos60: 0.72,
        ret20: 54.2,
        ret60: 68.1,
        range60: 42.5,
        flat60: 0.25,
        nh60: false,
        ma5: 118.2,
        ma10: 112.4,
        ma20: 105.0,
        ma60: 96.5,
        hh60: 135.0,
        gs: 85.4,
        ts: 82.1,
        dualStrong: true,
        s20: true,
        amp: 9.7,
        lt20: 2,
        zb5: 0,
        yz: false,
        prob6: { has1: 0.24, has2: 0.08, has3: 0.02 },
        kangdie: 0.86,
        stage: { k: 'up', t: '拉升途中', w: 5, tip: '20日涨54%且不在最高位' },
      },
      chanlunGraft: {
        latestBuyType: '3a',
        latestBuyDate: '2026-03-18',
        signalAgeDays: 3,
        pivotStopPx: 118.4,
        stopWidthPct: 7.86,
        trendDefensePx: 114.8,
        limitUpLocked: false,
        firstYinPullback: false,
        zgBreakout: true,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '三买(3a)',
      },
    },
    {
      code: '002281',
      name: '光迅科技',
      market: 'SZ',
      price: 49.5,
      prevClose: 45.0,
      open: 45.8,
      high: 49.5,
      low: 45.6,
      pct: 10.0,
      entityPct: 8.08,
      turnoverRate: 7.5,
      volumeRatio: 2.8,
      amountYi: 19.2,
      mvYi: 380,
      mainNetInYi: 2.6,
      industry: '通信设备',
      subIndustry: '光通信',
      concepts: '光模块,CPO,算力网',
      rankH: 2,
      rankR: 1,
      nameH: '通信设备',
      nameR: '光通信',
      sigLabel: '龙一',
      sigSortKey: 23,
      sigN: 2,
      geneScore: 91,
      geneSignalPart: 45,
      geneTechPart: 46,
      gateGap: 18,
      pLb: 2.09,
      tier: '强',
      tierLabel: '强者恒强',
      inPrePool: true,
      lbc: 1,
      ztKind: 'zt',
      dailyFeat: {
        lb: 1,
        vr20: 2.2,
        vr5: 1.7,
        pos60: 0.65,
        ret20: 28.4,
        ret60: 36.2,
        range60: 34.0,
        flat60: 0.3,
        nh60: false,
        ma5: 44.8,
        ma10: 43.0,
        ma20: 41.2,
        ma60: 38.5,
        hh60: 52.0,
        gs: 81.2,
        ts: 76.5,
        dualStrong: false,
        s20: true,
        amp: 8.7,
        lt20: 1,
        zb5: 0,
        yz: false,
        prob6: { has1: 0.19, has2: 0.05, has3: 0.01 },
        kangdie: 0.68,
        stage: { k: 'test', t: '试盘放量', w: 4, tip: '当日量2.2×MA20且不在最高位' },
      },
      chanlunGraft: {
        latestBuyType: '2s',
        latestBuyDate: '2026-03-17',
        signalAgeDays: 4,
        pivotStopPx: 45.2,
        stopWidthPct: 8.69,
        trendDefensePx: 43.1,
        limitUpLocked: true,
        firstYinPullback: true,
        zgBreakout: false,
        graftVerdict: 'ACTIONABLE',
        summaryTag: '缩量首阴',
      },
    },
  ];

  const auctionPool: DragonHeadV2Snapshot['auctionPool'] = [
    {
      code: '300308',
      name: '中际旭创',
      market: 'CYB',
      price: 128.5,
      open: 119.2,
      prevClose: 117.0,
      pct: 9.83,
      gapPct: 1.88,
      mvYi: 1420,
      industry: '通信设备',
      subIndustry: '光模块',
      tier: '种子',
      tierLabel: '妖者恒妖',
      sigLabel: '双冠',
      lbc: 2,
      ztKind: 'zt',
      M: 0.72,
      T: 0.7,
      P: 0.67,
      R: 0.8,
      net: 2,
      sPct: 1,
      gapOver: false,
      sectorRank: 1,
      sectorCount: 2,
      grade: 'dragon',
      gradeCn: '真龙',
      action: '追板',
      tradable: true,
      types: ['竞价抢筹+2'],
      reasons: ['竞价抢筹+2'],
      snapBasis: isT1 ? 't1_open_reconstructed' : '925_frozen',
      snapBasisLabel: isT1 ? 'T-1 开盘价还原（盘前参考）' : '9:25 竞价定格',
      dailyFeat: prePool[0]!.dailyFeat,
    },
    {
      code: '002281',
      name: '光迅科技',
      market: 'SZ',
      price: 49.5,
      open: 45.8,
      prevClose: 45.0,
      pct: 10.0,
      gapPct: 1.78,
      mvYi: 380,
      industry: '通信设备',
      subIndustry: '光通信',
      tier: '强',
      tierLabel: '强者恒强',
      sigLabel: '龙一',
      lbc: 1,
      ztKind: 'zt',
      M: 0.54,
      T: 0.5,
      P: 0.5,
      R: 0.64,
      net: 0,
      sPct: 1,
      gapOver: false,
      sectorRank: 2,
      sectorCount: 2,
      grade: 'watch',
      gradeCn: '待定',
      action: '观察',
      tradable: true,
      types: [],
      reasons: [],
      snapBasis: isT1 ? 't1_open_reconstructed' : '925_frozen',
      snapBasisLabel: isT1 ? 'T-1 开盘价还原（盘前参考）' : '9:25 竞价定格',
      dailyFeat: prePool[1]!.dailyFeat,
    },
  ];

  const intradayPool: DragonHeadV2Snapshot['intradayPool'] = [
    {
      code: '300308',
      name: '中际旭创',
      market: 'CYB',
      price: 128.5,
      open: 119.2,
      high: 130.0,
      low: 118.6,
      pct: 9.83,
      openPct: 7.8,
      dropFromHighPct: 1.15,
      volumeRatio: 2.45,
      turnoverRate: 6.8,
      amountYi: 26.4,
      mvYi: 1420,
      industry: '通信设备',
      subIndustry: '光模块',
      tier: '种子',
      tierLabel: '妖者恒妖',
      sigLabel: '双冠',
      lbc: 2,
      ztKind: 'zt',
      q: 0.55,
      qR: 1,
      qG: 0.49,
      qP: 0.2,
      qBonus: 0,
      qOk: true,
      zone6: 4,
      zone6Label: '4区·双强加速',
      events: ['E1 拉升', 'E2 放量'],
      action: '追龙',
      why: '满足 E1/E2 且 Q=0.55≥0.40（禁止弱转强/回封）',
      isLimit: false,
      stopLossHit: false,
      dailyFeat: prePool[0]!.dailyFeat,
    },
  ];

  const finalPool: DragonHeadV2Snapshot['finalPool'] = [
    {
      code: '300308',
      name: '中际旭创',
      market: 'CYB',
      price: 128.5,
      pct: 9.83,
      entityPct: 7.8,
      mvYi: 1420,
      industry: '通信设备',
      subIndustry: '光模块',
      tier: '种子',
      tierLabel: '妖者恒妖',
      sigLabel: '双冠',
      grade: 'dragon',
      gradeCn: '真龙',
      pzAction: '追龙',
      sourcePath: '③+④',
      confirmed: true,
      lbc: 2,
      ztKind: 'zt',
      stage: prePool[0]!.dailyFeat!.stage,
      strictGate: {
        passed: 5,
        total: 5,
        items: [
          { key: 'dragon', label: '龙头地位', status: 'ok', detail: '行业/细分双冠' },
          { key: 'stage', label: '✓拉升途中', status: 'ok', detail: '20日涨54%' },
          { key: 'vr20', label: '量×2.35', status: 'ok', detail: '放量达标' },
          { key: 'pos60', label: '位72%', status: 'ok', detail: '位置安全' },
          { key: 'dualStrong', label: '双强✓', status: 'ok', detail: '双强>80' },
        ],
      },
      scoreBreakdown: {
        sBH: 9.6,
        sSEC: 20,
        secW: 8,
        sG: 35,
        sSTG: 20,
        sT: 2.5,
        total: 75.1,
        full: 79.5,
      },
      secParts: { nm: '通信设备', zt: 6, seal: 0.85, rank: 1, idx: 1, cnt: 6, score: 20 },
      positionPct: 20,
      rawPositionPct: 20,
      cutReason: '单票上限',
      holdTrackDays: 6,
      stopRefPrice: 122.08,
      prob6: prePool[0]!.dailyFeat!.prob6,
      kangdie: 0.86,
      dailyFeat: prePool[0]!.dailyFeat,
      chanlunGraft: prePool[0]!.chanlunGraft,
    },
  ];

  return {
    version: 'v2',
    snapshotMode: isT1 ? 't1_frozen' : 'post_close',
    degraded: false,
    modeLabel: isT1 ? 'T-1 收盘定格 · 盘前可用' : '盘后实时收盘',
    modeDescription: isT1
      ? '演示模式：T-1 全站共享收盘定格叠加实时消息评级。'
      : '演示模式：盘后全市场聚合与五级龙头漏斗。',
    asOf: '2026-03-21',
    generatedAt: '2026-03-21T07:10:00.000Z',
    shanghaiTime: '2026-03-21 15:10:00',
    quoteDateCn: '2026-03-21',
    quoteDateUs: '2026-03-20',
    policyAudit: auditPolicy(),
    sentiment: {
      date: '2026-03-21',
      prevDate: '2026-03-20',
      source: isT1 ? 't1_frozen' : 'eastmoney_pool',
      sourceLabel: isT1 ? '全站共享收盘定格' : '东财涨停池实测',
      ztN: 68,
      zbN: 16,
      dtN: 6,
      lbN: 14,
      maxLb: 5,
      promo: 0.32,
      zbRate: 0.19,
      prem: 3.6,
      premSampleN: 52,
      temp: 71,
      phase: 'ferm',
      phaseCn: '发酵',
      phaseRange: '6–8 成',
      phaseDesc: '主线明确、连板梯队完整：正常仓位做主线龙头',
      adviceMaxPos: 0.7,
      components: {
        ztBreadthScore: 25.5,
        spaceHeightScore: 15.71,
        ladderScore: 18,
        premiumScore: 18,
        zbPenaltyScore: 7.6,
      },
      secRank: [
        { name: '通信设备', zt: 6, zb: 1, maxLb: 2, fund: 1.5e8, seal: 0.857, rank: 1, codes: [] },
      ],
    },
    marketBreadthThrottle: {
      regime: 'RISK_ON',
      regimeCn: '进攻',
      budgetMultiplier: 1,
      breadthScore: 88,
      reason: '沪深300多头 · 小盘/创指站上MA20 · MA20宽度 70.0%（3/3 支柱达标），预算系数 100%',
      qimenPolicyNote: '真奇门转盘拆补仅保留观象文化与结构辅助视角，不作资金硬拦截总闸',
      pillars: {
        csi300Ok: true,
        smallGrowthOk: true,
        breadthOk: true,
        ma20BreadthPct: 70,
        pillarsPassed: 3,
        pillarsEvaluated: 3,
      },
    },
    indices: [
      { code: 'sh000001', name: '上证指数', group: 'cn', price: 3420.5, prevClose: 3400.0, changePct: 0.6, tradeDate: '2026-03-21' },
      { code: 'sz399001', name: '深证成指', group: 'cn', price: 10980.2, prevClose: 10890.0, changePct: 0.83, tradeDate: '2026-03-21' },
      { code: 'sz399006', name: '创业板指', group: 'cn', price: 2245.1, prevClose: 2212.0, changePct: 1.5, tradeDate: '2026-03-21' },
      { code: 'usIXIC', name: '纳指', group: 'us', price: 18240.3, prevClose: 18020.0, changePct: 1.22, tradeDate: '2026-03-20' },
      { code: 'usINX', name: '标普500', group: 'us', price: 5760.1, prevClose: 5710.0, changePct: 0.88, tradeDate: '2026-03-20' },
      { code: 'usDJI', name: '道指', group: 'us', price: 42110.0, prevClose: 41950.0, changePct: 0.38, tradeDate: '2026-03-20' },
    ],
    funnelStats: {
      scannedTotal: 5380,
      activeTradedTotal: 5120,
      flyCount: 2,
      geneGate: 73,
      preCount: 2,
      seedCount: 1,
      strongCount: 1,
      startCount: 0,
      auctionEvaluatedCount: 2,
      auctionDragonCount: 1,
      auctionWatchCount: 1,
      auctionOutCount: 0,
      intradayTrackCount: 1,
      intradayChaseCount: 1,
      intradayDropCount: 0,
      finalCount: 1,
      finalConfirmedCount: 1,
      finalPositionUsedPct: 20,
      finalPositionCapPct: 70,
      dailyFeatCoveredCount: 2,
      chanlunGraftCoveredCount: 2,
    },
    flyPool: prePool,
    prePool,
    auctionPool,
    intradayPool,
    finalPool,
    newsRating: {
      updatedAt: '2026-03-21T07:10:00.000Z',
      totalNewsCount: 2,
      sources: [
        { id: 'sina724', name: '新浪7×24', ok: true, count: 1 },
        { id: 'cctv', name: '央视要闻', ok: true, count: 1 },
      ],
      directions: [
        {
          key: 'cpo',
          name: '光模块/CPO',
          bk: 'BK0448',
          level: 's',
          levelCn: 'S 强',
          levelDesc: '消息面有量级 + 外盘同向 + 资金广度共振，三重共振',
          score: 68,
          factors: { msg: 32, us: 24, bk: 16, neg: 0 },
          reasons: [
            { k: '消息面', v: '+32' },
            { k: '关联美股', v: '+4.85%' },
            { k: '板块资金', v: '+14.20亿' },
          ],
          usStocks: [{ code: 'usCOHR', name: 'Coherent', pct: 4.85 }],
          sectorFlow: {
            src: 'flow',
            code: 'BK0448',
            name: '通信设备',
            flowYuan: 1.42e9,
            ratioPct: 4.6,
            pct: 3.2,
            up: 88,
            down: 12,
            score: 16,
          },
          refStocks: [{ code: '300308', name: '中际旭创', pct: 9.83 }],
          matchedDragons: [
            {
              code: '300308',
              name: '中际旭创',
              market: 'CYB',
              price: 128.5,
              pct: 9.83,
              industry: '通信设备',
              poolBadges: ['⑤飞龙在天', '②妖者恒妖'],
              geneScore: 95,
              finalScore: 75.1,
            },
          ],
          posNewsCount: 1,
          negNewsCount: 0,
          news: [
            {
              id: 'demo-news-1',
              date: '2026-03-21',
              time: '08:30',
              title: '国家发改委印发算力网与光模块 1.6T 协同建设方案，首批项目正式落地',
              digest: '多地智算集群加速采购 800G/1.6T 硅光光模块。',
              dirs: ['cpo'],
              neg: false,
              src: '央视要闻',
              srcId: 'cctv',
              url: '',
              weight: 10,
              tags: ['政策', '里程碑', '有数据'],
              score: 28.4,
            },
          ],
        },
      ],
    },
    backtestReference: BACKTEST_REFERENCE,
    upstreamStatus: {
      marketQuotes: { ok: true, source: 'demo', count: 5380 },
      limitPools: { ok: true, source: 'demo', ztCount: 68 },
      dailyFeatures: { ok: true, source: 'demo', count: 2 },
      indices: { ok: true, source: 'demo', count: 6 },
      sectorFlows: { ok: true, source: 'demo', count: 1 },
      t1Freeze: { available: true, asOf: '2026-03-21', source: 'demo' },
    },
    warnings: [],
  };
}
