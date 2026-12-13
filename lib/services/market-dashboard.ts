import { dailySnapshot } from '@/lib/services/snapshot';
import type {
  MarketDashboardRequest,
  MarketDashboardResponse,
  QimenResult,
} from '@/lib/contracts/qimen';
import { ERROR_CODES } from '@/lib/contracts/qimen';
import { AppError } from '@/lib/errors';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { generateQimenChart } from '@/lib/qimen/engine';
import {
  getMarketStockPool,
  getMarketStockPoolCacheMeta,
} from '@/lib/services/market-screen';
import { getDragonHeadMonitor } from '@/lib/services/dragon-head';

const PALACE_WUXING_MAP: Record<number, string> = {
  1: '水',
  2: '土',
  3: '木',
  4: '木',
  5: '土',
  6: '金',
  7: '金',
  8: '土',
  9: '火',
};

type PatternHeat = MarketDashboardResponse['patternHeat'];

function countEntries(values: string[]) {
  const counts = new Map<string, number>();

  values.forEach((value) => {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  });

  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => {
      if (right.count !== left.count) {
        return right.count - left.count;
      }

      return left.label.localeCompare(right.label, 'zh-Hans-CN');
    });
}

function toPatternInput(qimen: QimenResult) {
  return {
    stock_id: 'MARKET',
    stock_name: '全市场',
    qimen_data: {
      天盘干: qimen.palaces.map((palace) => palace.skyGan ?? ''),
      地盘干: qimen.palaces.map((palace) => palace.groundGan ?? ''),
      门盘: qimen.palaces.map((palace) => palace.door ?? '--'),
      神盘: qimen.palaces.map((palace) => palace.god ?? '--'),
      宫位信息: qimen.palaces.map((palace) => ({
        id: palace.position,
        五行: palace.wuxing ?? PALACE_WUXING_MAP[palace.position] ?? '',
        八卦: palace.name,
      })),
      值使门: qimen.valueDoor,
      全局时间: {
        日干支: qimen.meta?.dayGanzhi ?? '',
        时干支: qimen.meta?.hourGanzhi ?? '',
        是否伏吟: qimen.meta?.isFuyin ?? false,
      },
    },
  };
}

function createEmptyPatternHeat(): PatternHeat {
  return {
    COMPOSITE: 0,
    A: 0,
    B: 0,
    C: 0,
  };
}

export function marketClock(
  config?: MarketDashboardRequest['patternConfigOverride'],
  at = new Date(),
) {
  const currentBoard = generateQimenChart(at);
  const currentBoardEvaluation = evaluateQimenAuspiciousPatterns(
    toPatternInput(currentBoard),
    config,
  );
  const { COMPOSITE, A, B } = currentBoardEvaluation.counts;
  return {
    currentBoard,
    currentBoardEvaluation,
    hasBAboveGE: COMPOSITE + A + B > 0,
  };
}

export async function getMarketDashboard(
  request: MarketDashboardRequest = {},
): Promise<MarketDashboardResponse> {
  const { currentBoard, currentBoardEvaluation, hasBAboveGE } = marketClock(
    request.patternConfigOverride,
  );
  const edition = await dailySnapshot();
  const dragon = getDragonHeadMonitor({
    dragonHeadConfigOverride: request.dragonHeadConfigOverride,
  });
  let items: Awaited<ReturnType<typeof getMarketStockPool>> = [];
  let cacheMeta = getMarketStockPoolCacheMeta();
  let degradedByDataSource = false;

  try {
    items = await getMarketStockPool({
      patternConfigOverride: request.patternConfigOverride,
      riskConfigOverride: request.riskConfigOverride,
    });
    cacheMeta = getMarketStockPoolCacheMeta();
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== ERROR_CODES.DATA_SOURCE_ERROR
    ) {
      throw error;
    }

    degradedByDataSource = true;
    cacheMeta = getMarketStockPoolCacheMeta();
  }

  const ratingCounts = { S: 0, A: 0, B: 0, C: 0 };
  for (const item of items) ratingCounts[item.patternSummary.rating]++;
  const patternHeat = items.reduce((acc, item) => {
    acc.COMPOSITE += item.patternSummary.counts.COMPOSITE;
    acc.A += item.patternSummary.counts.A;
    acc.B += item.patternSummary.counts.B;
    acc.C += item.patternSummary.counts.C;
    return acc;
  }, createEmptyPatternHeat());
  const topSectors = countEntries(
    items.flatMap((item) =>
      item.stock.sector && item.stock.sector !== '-' ? [item.stock.sector] : [],
    ),
  ).slice(0, 5);
  const summary = hasBAboveGE
    ? `当前市场局评为 ${currentBoardEvaluation.rating} 级，${currentBoardEvaluation.corePatternsLabel || currentBoardEvaluation.summary}`
    : '当前市场局未见 B 级以上吉格，建议控制仓位并等待更清晰的共振信号。';
  const sourceNotice =
    cacheMeta.source === 'daily_snapshot'
      ? cacheMeta.notice
      : cacheMeta.source === 'bundled_limit_up_snapshot'
        ? (cacheMeta.notice ??
          '当前全市场主样本源不可用，已切换到内置涨停活跃股样本。')
        : null;
  const dragonHead = await dragon;
  return {
    chart: currentBoard,
    indices: edition?.indices,
    tradingDate: edition?.asOf,
    ratingCounts,
    marketSignal: {
      hasBAboveGE,
      statusLabel: hasBAboveGE ? '有吉气' : '建议观望',
      summary: degradedByDataSource
        ? sourceNotice
          ? `${summary} ${sourceNotice}`
          : `${summary} 当前全市场样本源暂时不可用，板块热度与高分标的已降级为空。`
        : sourceNotice
          ? `${summary} ${sourceNotice}`
          : summary,
      referenceRating: currentBoardEvaluation.rating,
      referencePatterns: currentBoardEvaluation.activeMatches.map(
        (item) => item.name,
      ),
    },
    patternHeat,
    topSectors,
    topStocks: items.slice(0, 5).map((item) => ({
      code: item.stock.code,
      name: item.stock.name,
      sector: item.stock.sector,
      rating: item.patternSummary.rating,
      totalScore: item.patternSummary.totalScore,
    })),
    updatedAt: cacheMeta.updatedAt ?? new Date().toISOString(),
    universeSize: items.length,
    cache: {
      cached: cacheMeta.cached,
      expiresAt: cacheMeta.expiresAt,
      source: cacheMeta.source,
      notice: sourceNotice ?? undefined,
    },
    dragonHead: {
      aiAdviceEnabled: dragonHead.aiAdviceEnabled,
      summary: dragonHead.summary,
      trendSwitch: dragonHead.trendSwitch,
      circuitBreaker: dragonHead.circuitBreaker,
      positionAllocation: dragonHead.positionAllocation,
      sourceStatus: dragonHead.sourceStatus,
    },
  };
}
