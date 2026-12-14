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
