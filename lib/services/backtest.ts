import { dailySnapshot } from '@/lib/services/snapshot';
import {
  runBacktest,
  type BacktestDirection,
  type BacktestEvaluation,
  type BacktestSample,
} from '@/lib/backtest';
import {
  MAX_BACKTEST_ITEMS,
  type BacktestApiSuccessResponse,
  type BacktestRequest,
  type BacktestRequestItem,
  type MarketScreenStock,
  type QimenPatternConfigOverride,
  type QimenRiskConfigOverride,
} from '@/lib/contracts/qimen';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { buildMarketPatternSummary } from '@/lib/qimen/pattern-report';
import {
  getStockDailyHistory,
  type StockHistoryPoint,
} from '@/lib/services/stock-history';

const DEFAULT_LOOKBACK_DAYS = 60;
const MAX_LOOKBACK_DAYS = 240;
const DEFAULT_STRATEGY_LABEL = '当前股票池的历史信号验证';
const HISTORICAL_SIGNAL_TIME = '09:30:00+08:00';
const COMPLETED_DAILY_BAR_CUTOFF_MINUTES = 15 * 60 + 30;
const CHINA_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const CHINA_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

type NormalizedBacktestRequest = {
  items: BacktestRequestItem[];
  requestedStocks: number;
  truncatedStocks: number;
  lookbackDays: number;
  strategyLabel: string;
  patternConfigOverride?: QimenPatternConfigOverride;
  riskConfigOverride?: QimenRiskConfigOverride;
};

export type HistoricalSignalInput = {
  stock: MarketScreenStock;
  observedTradeDate: string;
  patternConfigOverride?: QimenPatternConfigOverride;
  riskConfigOverride?: QimenRiskConfigOverride;
};

export type HistoricalSignalEvaluator = (
  input: HistoricalSignalInput,
) => BacktestEvaluation | Promise<BacktestEvaluation>;

export type BacktestServiceDependencies = {
  getHistory: typeof getStockDailyHistory;
  evaluateSignal: HistoricalSignalEvaluator;
  now: () => Date;
};

type PreparedBacktestSample = {
  sample: BacktestSample;
  evaluation: BacktestEvaluation;
};

function normalizeLookbackDays(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 5) {
    return DEFAULT_LOOKBACK_DAYS;
  }

  return Math.min(Math.floor(value), MAX_LOOKBACK_DAYS);
}

function normalizeStrategyLabel(value: unknown) {
  const normalized = typeof value === 'string' ? value.trim() : '';

  return normalized || DEFAULT_STRATEGY_LABEL;
}

function isBacktestRequestItem(value: unknown): value is BacktestRequestItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const stock = (value as { stock?: unknown }).stock;
  if (!stock || typeof stock !== 'object' || Array.isArray(stock)) {
    return false;
  }

  const candidate = stock as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    /^\d{6}$/.test(candidate.code) &&
    typeof candidate.name === 'string' &&
    candidate.name.trim().length > 0 &&
    ['SH', 'SZ', 'CYB', 'STAR', 'BJ'].includes(String(candidate.market)) &&
    typeof candidate.listingDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(candidate.listingDate)
  );
}

function normalizeOverride<T>(value: unknown): T | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as T)
    : undefined;
}

function normalizeRequest(request: BacktestRequest): NormalizedBacktestRequest {
  const validItems = (Array.isArray(request.items) ? request.items : []).filter(
    isBacktestRequestItem,
  );

  return {
    items: validItems.slice(0, MAX_BACKTEST_ITEMS),
    requestedStocks: validItems.length,
    truncatedStocks: Math.max(0, validItems.length - MAX_BACKTEST_ITEMS),
    lookbackDays: normalizeLookbackDays(request.lookbackDays),
    strategyLabel: normalizeStrategyLabel(request.strategyLabel),
    patternConfigOverride: normalizeOverride<QimenPatternConfigOverride>(
      request.patternConfigOverride,
    ),
    riskConfigOverride: normalizeOverride<QimenRiskConfigOverride>(
      request.riskConfigOverride,
    ),
  };
}

function toChinaDateLabel(date: Date) {
  return CHINA_DATE_FORMATTER.format(date);
}

function shiftChinaDateLabel(dateLabel: string, offsetDays: number) {
  const chinaMidday = new Date(`${dateLabel}T12:00:00+08:00`);

  return toChinaDateLabel(
    new Date(chinaMidday.getTime() + offsetDays * 24 * 60 * 60 * 1000),
  );
}

export function resolveLastCompletedChinaDate(now: Date) {
  const timeParts = Object.fromEntries(
    CHINA_TIME_FORMATTER.formatToParts(now).map((part) => [
      part.type,
      part.value,
    ]),
  );
  const minutes = Number(timeParts.hour) * 60 + Number(timeParts.minute);
  const today = toChinaDateLabel(now);

  return minutes >= COMPLETED_DAILY_BAR_CUTOFF_MINUTES
    ? today
    : shiftChinaDateLabel(today, -1);
}

function resolveHistoryRange(lookbackDays: number, now: Date) {
  // Leave extra calendar days for weekends and exchange holidays. The final
  // sample selection is still capped to `lookbackDays` adjacent trading days.
  const calendarLookback = Math.max(lookbackDays * 2, lookbackDays + 14);
  // Daily bars are not treated as final until the Shanghai close has had a
  // short publication buffer. This is deliberately conservative and avoids
  // evaluating an in-progress bar as if it were the next day's close.
  const end = resolveLastCompletedChinaDate(now);
  const start = shiftChinaDateLabel(end, -calendarLookback);

  return {
    beg: start.replaceAll('-', ''),
    end: end.replaceAll('-', ''),
    from: start,
    to: end,
  };
}

function resolveActualDirection(
  observedClose: number,
  targetClose: number,
): BacktestDirection {
  if (targetClose > observedClose) {
    return '涨';
  }

  if (targetClose < observedClose) {
    return '跌';
  }

  return '观望';
}

function roundReturn(value: number) {
  return Number(value.toFixed(10));
}

function createHistoricalPredictionNote(
  observedTradeDate: string,
  summary: ReturnType<typeof buildMarketPatternSummary>,
) {
  const patterns = summary.matchedPatternNames.slice(0, 3).join('、');
  const basis = patterns ? `历史吉格 ${patterns}` : '历史时干用神';

  return `${observedTradeDate} ${basis}，当日独立预测为 ${summary.predictedDirection}。`;
}

/**
 * Builds a signal from the historical observation timestamp only. The current
 * screen result and all price rows are deliberately absent from this interface.
 */
export function evaluateHistoricalSignal(
  input: HistoricalSignalInput,
): BacktestEvaluation {
  const analysisDatetime = new Date(
    `${input.observedTradeDate}T${HISTORICAL_SIGNAL_TIME}`,
  );
  const snapshot = analyzeStockForMarketScreen(input.stock, analysisDatetime);
  const patternEvaluation = evaluateQimenAuspiciousPatterns(
    snapshot.patternInput,
    input.patternConfigOverride,
  );
  const summary = buildMarketPatternSummary(
    snapshot,
    patternEvaluation,
    input.riskConfigOverride,
  );

  return {
    direction: summary.predictedDirection,
    note: createHistoricalPredictionNote(input.observedTradeDate, summary),
    score: summary.totalScore / 50,
  };
}

export const getResearchHistory: typeof getStockDailyHistory = async (
  code,
  market,
  options,
) => {
  const edition = await dailySnapshot();
  const bars = edition?.history?.[code];
  if (
    bars &&
    edition &&
    edition.market.some(
      (i) => i.stock.code === code && i.stock.market === market,
    )
  ) {
    const selected = bars.filter(
      (b) =>
        b.tradeDate.replaceAll('-', '') >= (options?.beg ?? '') &&
        b.tradeDate.replaceAll('-', '') <= (options?.end ?? '99991231'),
    );
    if (
      selected.length >= 2 &&
      selected.at(-1)?.tradeDate === edition.asOf &&
      shiftChinaDateLabel(edition.asOf, 3).replaceAll('-', '') >=
        (options?.end ?? '')
    )
      return selected;
  }
  return getStockDailyHistory(code, market, options);
};

const DEFAULT_DEPENDENCIES: BacktestServiceDependencies = {
  getHistory: getResearchHistory,
  evaluateSignal: evaluateHistoricalSignal,
  now: () => new Date(),
};

function selectEvaluationRows(
  historyRows: StockHistoryPoint[],
  lookbackDays: number,
) {
  const rowsByDate = new Map<string, StockHistoryPoint>();

  for (const row of historyRows) {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(row.tradeDate) &&
      Number.isFinite(row.close) &&
      row.close > 0
    ) {
      rowsByDate.set(row.tradeDate, row);
    }
  }

  return Array.from(rowsByDate.values())
    .sort((left, right) => left.tradeDate.localeCompare(right.tradeDate))
    .slice(-(lookbackDays + 1));
}

async function buildSamplesForItem(
  item: BacktestRequestItem,
  historyRows: StockHistoryPoint[],
  normalized: NormalizedBacktestRequest,
  evaluateSignal: HistoricalSignalEvaluator,
): Promise<PreparedBacktestSample[]> {
  const rows = selectEvaluationRows(historyRows, normalized.lookbackDays);
  const samples: PreparedBacktestSample[] = [];

  for (let index = 0; index < rows.length - 1; index += 1) {
    const observed = rows[index];
    const target = rows[index + 1];

    if (!observed || !target) {
      continue;
    }

    // The evaluator receives only t, never the target row t+1. This boundary is
    // the mechanical guard against future-price leakage.
    const evaluation = await evaluateSignal({
      stock: item.stock,
      observedTradeDate: observed.tradeDate,
      patternConfigOverride: normalized.patternConfigOverride,
      riskConfigOverride: normalized.riskConfigOverride,
    });
    const actualReturn = roundReturn(
      (target.close - observed.close) / observed.close,
    );

    samples.push({
      sample: {
        sampleId: `${item.stock.code}-${observed.tradeDate}-${target.tradeDate}`,
        stockId: item.stock.code,
        stockName: item.stock.name,
        strategyId: normalized.strategyLabel,
        actualDirection: resolveActualDirection(observed.close, target.close),
        observedAt: observed.tradeDate,
        targetAt: target.tradeDate,
        actualReturn,
        context: {
          signalAt: `${observed.tradeDate}T${HISTORICAL_SIGNAL_TIME}`,
          observedClose: observed.close,
          targetClose: target.close,
          outcome: '下一交易日收盘相对观察日收盘',
        },
      },
      evaluation,
    });
  }

  return samples;
}

function resolveEvaluatedRange(
  samples: BacktestSample[],
  fallback: { from: string; to: string },
) {
  const observedDates = samples
    .map((sample) => sample.observedAt)
    .filter((value): value is string => Boolean(value));
  const targetDates = samples
    .map((sample) => sample.targetAt)
    .filter((value): value is string => Boolean(value));

  return {
    from: observedDates.sort()[0] ?? fallback.from,
    to: targetDates.sort().at(-1) ?? fallback.to,
  };
}

export async function runMarketScreenBacktest(
  request: BacktestRequest,
  dependencyOverrides: Partial<BacktestServiceDependencies> = {},
): Promise<BacktestApiSuccessResponse> {
  const dependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...dependencyOverrides,
  };
  const normalized = normalizeRequest(request);
  const now = dependencies.now();
  const requestedRange = resolveHistoryRange(normalized.lookbackDays, now);
  const stockRuns = await Promise.all(
    normalized.items.map(async (item) => {
      let historyRows: StockHistoryPoint[];

      try {
        historyRows = await dependencies.getHistory(
          item.stock.code,
          item.stock.market,
          {
            beg: requestedRange.beg,
            end: requestedRange.end,
          },
        );
        // Do not trust an upstream provider to honor the requested end date.
        historyRows = historyRows.filter(
          (row) => row.tradeDate <= requestedRange.to,
        );
      } catch {
        return {
          samples: [] as PreparedBacktestSample[],
          skippedReason: `${item.stock.code} 数据拉取失败`,
        };
      }

      if (historyRows.length < 2) {
        return {
          samples: [] as PreparedBacktestSample[],
          skippedReason: `${item.stock.code} 数据不足`,
        };
      }

      try {
        const samples = await buildSamplesForItem(
          item,
          historyRows,
          normalized,
          dependencies.evaluateSignal,
        );

        if (samples.length === 0) {
          return {
            samples,
            skippedReason: `${item.stock.code} 无可验证相邻交易日`,
          };
        }

        return { samples, skippedReason: null };
      } catch {
        return {
          samples: [] as PreparedBacktestSample[],
          skippedReason: `${item.stock.code} 历史信号生成失败`,
        };
      }
    }),
  );
  const preparedSamples = stockRuns.flatMap((run) => run.samples);
  const samples = preparedSamples.map((item) => item.sample);
  const evaluationsBySample = new Map(
    preparedSamples.map((item) => [item.sample.sampleId, item.evaluation]),
  );
  const result = runBacktest(
    samples,
    (sample) =>
      evaluationsBySample.get(sample.sampleId) ?? { direction: '观望' },
  );
  const skippedStocks = stockRuns
    .map((run) => run.skippedReason)
    .filter((value): value is string => Boolean(value));

  if (normalized.truncatedStocks > 0) {
    skippedStocks.push(
      `超过单次 ${MAX_BACKTEST_ITEMS} 只上限，另有 ${normalized.truncatedStocks} 只未执行`,
    );
  }

  return {
    ...result,
    generatedAt: now.toISOString(),
    lookbackDays: normalized.lookbackDays,
    range: resolveEvaluatedRange(samples, requestedRange),
    strategyLabel: normalized.strategyLabel,
    predictionRule:
      '逐个历史交易日 09:30 独立起局，同一时刻共用市场盘。各股分别验证次日涨跌，不复用当前页面预测。',
    methodology: {
      signalTiming: '观察交易日 09:30（Asia/Shanghai），每个样本重新计算信号。',
      outcomeWindow: '下一交易日的已完成收盘相对观察日收盘的方向与收益。',
      returnPolicy:
        '涨信号按观察日收盘持有至下一交易日收盘；跌/观望信号按现金 0% 收益。',
      benchmark: '相同股票、相同样本日的全持有一日收益均值。',
      caveats: [
        '未计手续费、滑点、涨跌停与成交可得性。',
        '上海时间 15:30 前不纳入当日尚未确认完成的日线。',
        '股票来自当前请求列表，未重建历史全市场股票池，因此是历史信号验证，不是完整选股策略收益回测。',
      ],
    },
    includedStocks: stockRuns.filter((run) => run.samples.length > 0).length,
    requestedStocks: normalized.requestedStocks,
    acceptedStocks: normalized.items.length,
    truncatedStocks: normalized.truncatedStocks,
    skippedStocks,
  };
}
