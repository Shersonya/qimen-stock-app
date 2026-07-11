/** @jest-environment node */

import {
  evaluateHistoricalSignal,
  runMarketScreenBacktest,
} from '@/lib/services/backtest';
import type { HistoricalSignalInput } from '@/lib/services/backtest';
import type { BacktestRequestItem } from '@/lib/contracts/qimen';
import { getStockDailyHistory } from '@/lib/services/stock-history';

jest.mock('@/lib/services/stock-history');

const mockedGetStockDailyHistory = jest.mocked(getStockDailyHistory);

function createRequestItem(
  predictedDirection: '涨' | '跌' | '观望' = '涨',
): BacktestRequestItem {
  return {
    stock: {
      code: '000001',
      name: '平安银行',
      market: 'SZ',
      listingDate: '1991-04-03',
      sector: '银行',
    },
    patternSummary: {
      totalScore: 36,
      rating: 'S',
      energyLabel: '顶级机会(资金驱动)',
      summary: '当前页面信号仅用于选定验证股票池。',
      corePatternsLabel: '[A]青龙返首(坎1宫)',
      matchedPatternNames: ['青龙返首'],
      hourPatternNames: ['青龙返首'],
      counts: {
        COMPOSITE: 0,
        A: 1,
        B: 0,
        C: 0,
      },
      bullishSignal: predictedDirection === '涨',
      predictedDirection,
      isEligible: true,
      exclusionReason: null,
      palacePositions: [1],
      matches: [],
      invalidPalaces: [],
    },
  };
}

const HISTORY_ROWS = [
  {
    tradeDate: '2026-03-02',
    open: 10,
    close: 10,
    high: 10.2,
    low: 9.8,
    volume: 1000,
    amount: 10000,
  },
  {
    tradeDate: '2026-03-03',
    open: 10.1,
    close: 10.6,
    high: 10.8,
    low: 10,
    volume: 1200,
    amount: 13000,
  },
  {
    tradeDate: '2026-03-04',
    open: 10.6,
    close: 10.4,
    high: 10.7,
    low: 10.2,
    volume: 900,
    amount: 9900,
  },
];

describe('market-screen backtest service', () => {
  beforeEach(() => {
    mockedGetStockDailyHistory.mockReset();
  });

  it('changes the real signal when the historical observation timestamp changes', () => {
    const stock = createRequestItem().stock;
    const marchSecond = evaluateHistoricalSignal({
      stock,
      observedTradeDate: '2026-03-02',
    });
    const marchThird = evaluateHistoricalSignal({
      stock,
      observedTradeDate: '2026-03-03',
    });

    expect(marchSecond.direction).toBe('涨');
    expect(marchThird.direction).toBe('观望');
    expect(marchSecond.direction).not.toBe(marchThird.direction);
  });

  it('converts screened stocks into historical backtest samples', async () => {
    mockedGetStockDailyHistory.mockResolvedValue(HISTORY_ROWS);
    const evaluateSignal = jest.fn((input: HistoricalSignalInput) => ({
      direction: input.observedTradeDate === '2026-03-02' ? ('涨' as const) : ('观望' as const),
      note: `历史信号 ${input.observedTradeDate}`,
    }));

    const result = await runMarketScreenBacktest(
      {
        items: [createRequestItem('涨')],
        lookbackDays: 20,
        strategyLabel: '吉格筛选',
      },
      { evaluateSignal },
    );

    expect(result.summary.totalSamples).toBe(2);
    expect(result.summary.hitSamples).toBe(1);
    expect(result.summary.hitRate).toBeCloseTo(0.5);
    expect(result.byStock['000001']?.totalSamples).toBe(2);
    expect(result.byStrategy['吉格筛选']?.totalSamples).toBe(2);
    expect(evaluateSignal).toHaveBeenCalledTimes(2);
    expect(evaluateSignal.mock.calls.map(([input]) => input.observedTradeDate)).toEqual([
      '2026-03-02',
      '2026-03-03',
    ]);
    expect(result.results).toEqual([
      expect.objectContaining({
        observedAt: '2026-03-02',
        targetAt: '2026-03-03',
        predictedDirection: '涨',
        actualDirection: '涨',
        actualReturn: 0.06,
      }),
      expect.objectContaining({
        observedAt: '2026-03-03',
        targetAt: '2026-03-04',
        predictedDirection: '观望',
        actualDirection: '跌',
      }),
    ]);
    expect(result.predictionRule).toContain('逐个历史交易日');
    expect(result.methodology.outcomeWindow).toContain('下一交易日');

    for (const [input] of evaluateSignal.mock.calls) {
      expect(input).not.toHaveProperty('patternSummary');
      expect(input).not.toHaveProperty('historyRows');
      expect(input).not.toHaveProperty('targetRow');
    }
  });

  it('does not reuse the current screen prediction across historical samples', async () => {
    mockedGetStockDailyHistory.mockResolvedValue(HISTORY_ROWS);
    const evaluateSignal = jest.fn((input: HistoricalSignalInput) => ({
      direction: input.observedTradeDate === '2026-03-02' ? ('跌' as const) : ('涨' as const),
    }));

    const bullishCurrentResult = await runMarketScreenBacktest(
      { items: [createRequestItem('涨')], lookbackDays: 20 },
      { evaluateSignal },
    );
    const waitingCurrentResult = await runMarketScreenBacktest(
      { items: [{ stock: createRequestItem('观望').stock }], lookbackDays: 20 },
      { evaluateSignal },
    );

    expect(bullishCurrentResult.results.map((item) => item.predictedDirection)).toEqual([
      '跌',
      '涨',
    ]);
    expect(waitingCurrentResult.results.map((item) => item.predictedDirection)).toEqual([
      '跌',
      '涨',
    ]);
  });

  it('skips stocks that fail to load historical data', async () => {
    mockedGetStockDailyHistory.mockRejectedValue(new Error('upstream down'));

    const result = await runMarketScreenBacktest({
      items: [
        {
          stock: {
            code: '600519',
            name: '贵州茅台',
            market: 'SH',
            listingDate: '2001-08-27',
          },
          patternSummary: {
            totalScore: 12,
            rating: 'B',
            energyLabel: '高强度(趋势共振)',
            summary: '看多待确认。',
            corePatternsLabel: '[B]天显时格(离9宫)',
            matchedPatternNames: ['天显时格'],
            hourPatternNames: ['天显时格'],
            counts: {
              COMPOSITE: 0,
              A: 0,
              B: 1,
              C: 0,
            },
            bullishSignal: false,
            predictedDirection: '观望',
            isEligible: true,
            exclusionReason: null,
            palacePositions: [9],
            matches: [],
            invalidPalaces: [],
          },
        },
      ],
    });

    expect(result.summary.totalSamples).toBe(0);
    expect(result.skippedStocks).toEqual(['600519 数据拉取失败']);
  });

  it('ignores malformed runtime items without touching the history provider', async () => {
    const result = await runMarketScreenBacktest({
      items: [
        null,
        { stock: { code: 'not-a-code' } },
      ] as unknown as BacktestRequestItem[],
      strategyLabel: 123 as unknown as string,
      patternConfigOverride: [] as unknown as never,
    });

    expect(result.summary.totalSamples).toBe(0);
    expect(result.strategyLabel).toBe('当前股票池的历史信号验证');
    expect(mockedGetStockDailyHistory).not.toHaveBeenCalled();
  });

  it('uses the previous Shanghai date before the completed-bar cutoff', async () => {
    const result = await runMarketScreenBacktest(
      { items: [], lookbackDays: 5 },
      { now: () => new Date('2026-07-11T16:30:00.000Z') },
    );

    expect(result.range).toEqual({
      from: '2026-06-22',
      to: '2026-07-11',
    });
  });

  it('keeps the current Shanghai date after the completed-bar cutoff', async () => {
    const result = await runMarketScreenBacktest(
      { items: [], lookbackDays: 5 },
      { now: () => new Date('2026-07-11T08:00:00.000Z') },
    );

    expect(result.range).toEqual({
      from: '2026-06-22',
      to: '2026-07-11',
    });
  });

  it('filters an in-progress Shanghai daily bar even when the provider returns it', async () => {
    mockedGetStockDailyHistory.mockResolvedValue([
      {
        tradeDate: '2026-07-08',
        open: 10,
        close: 10,
        high: 10,
        low: 10,
        volume: 100,
        amount: 1000,
      },
      {
        tradeDate: '2026-07-09',
        open: 10,
        close: 11,
        high: 11,
        low: 10,
        volume: 100,
        amount: 1100,
      },
      {
        tradeDate: '2026-07-10',
        open: 11,
        close: 12,
        high: 12,
        low: 11,
        volume: 100,
        amount: 1200,
      },
    ]);
    const evaluateSignal = jest.fn(() => ({ direction: '涨' as const }));

    const result = await runMarketScreenBacktest(
      { items: [createRequestItem()], lookbackDays: 5 },
      {
        now: () => new Date('2026-07-10T02:00:00.000Z'),
        evaluateSignal,
      },
    );

    expect(mockedGetStockDailyHistory).toHaveBeenCalledWith(
      '000001',
      'SZ',
      expect.objectContaining({ end: '20260709' }),
    );
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({
      observedAt: '2026-07-08',
      targetAt: '2026-07-09',
      actualReturn: 0.1,
    });
    expect(evaluateSignal).toHaveBeenCalledTimes(1);
  });

  it('reports every stock omitted by the explicit single-run cap', async () => {
    mockedGetStockDailyHistory.mockResolvedValue(HISTORY_ROWS);
    const items = Array.from({ length: 25 }, (_unused, index) => ({
      stock: {
        code: String(index + 1).padStart(6, '0'),
        name: `样本${index + 1}`,
        market: 'SZ' as const,
        listingDate: '2000-01-01',
      },
    }));

    const result = await runMarketScreenBacktest(
      { items, lookbackDays: 5 },
      { evaluateSignal: () => ({ direction: '观望' }) },
    );

    expect(mockedGetStockDailyHistory).toHaveBeenCalledTimes(20);
    expect(result).toMatchObject({
      requestedStocks: 25,
      acceptedStocks: 20,
      truncatedStocks: 5,
    });
    expect(result.skippedStocks).toContain(
      '超过单次 20 只上限，另有 5 只未执行',
    );
  });
});
