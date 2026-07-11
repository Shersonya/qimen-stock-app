/** @jest-environment node */

import {
  createBacktestDemoEvaluator,
  createBacktestDemoSamples,
  runBacktest,
} from '@/lib/backtest';
import type { BacktestSample } from '@/lib/backtest';

describe('backtest core', () => {
  it('aggregates hit rate and group summaries from an injected evaluator', () => {
    const samples: BacktestSample[] = [
      {
        sampleId: 's1',
        stockId: '600519',
        stockName: '贵州茅台',
        strategyId: 'strategy-a',
        actualDirection: '涨',
      },
      {
        sampleId: 's2',
        stockId: '600519',
        stockName: '贵州茅台',
        strategyId: 'strategy-a',
        actualDirection: '跌',
      },
      {
        sampleId: 's3',
        stockId: '000001',
        stockName: '平安银行',
        strategyId: 'strategy-b',
        actualDirection: '观望',
      },
    ];

    const result = runBacktest(samples, (sample) => {
      if (sample.sampleId === 's1') {
        return {
          direction: '涨',
          score: 0.9,
          note: 'trend aligned',
        };
      }

      if (sample.sampleId === 's2') {
        return '涨';
      }

      return {
        direction: '观望',
        note: 'wait',
      };
    });

    expect(result.summary).toMatchObject({
      label: 'overall',
      totalSamples: 3,
      evaluatedSamples: 3,
      hitSamples: 2,
      missSamples: 1,
      predictedDirectionCounts: {
        涨: 2,
        跌: 0,
        观望: 1,
      },
      actualDirectionCounts: {
        涨: 1,
        跌: 1,
        观望: 1,
      },
    });
    expect(result.summary.hitRate).toBeCloseTo(2 / 3);
    expect(result.byStock['600519']).toMatchObject({
      label: '600519 贵州茅台',
      totalSamples: 2,
      hitSamples: 1,
      missSamples: 1,
    });
    expect(result.byStrategy['strategy-a']).toMatchObject({
      label: 'strategy-a',
      totalSamples: 2,
      hitSamples: 1,
      missSamples: 1,
    });
    expect(result.results[0]).toMatchObject({
      sampleId: 's1',
      predictedDirection: '涨',
      isHit: true,
      score: 0.9,
      note: 'trend aligned',
    });
  });

  it('reports long-or-cash returns against the same-sample long benchmark', () => {
    const samples: BacktestSample[] = [
      {
        sampleId: 'up-signal',
        stockId: '000001',
        stockName: '平安银行',
        strategyId: 'historical-signal',
        actualDirection: '涨',
        actualReturn: 0.1,
      },
      {
        sampleId: 'cash-signal',
        stockId: '000001',
        stockName: '平安银行',
        strategyId: 'historical-signal',
        actualDirection: '跌',
        actualReturn: -0.04,
      },
    ];

    const result = runBacktest(samples, (sample) =>
      sample.sampleId === 'up-signal' ? '涨' : '观望',
    );

    expect(result.results).toEqual([
      expect.objectContaining({
        sampleId: 'up-signal',
        strategyReturn: 0.1,
        benchmarkReturn: 0.1,
        excessReturn: 0,
      }),
      expect.objectContaining({
        sampleId: 'cash-signal',
        strategyReturn: 0,
        benchmarkReturn: -0.04,
        excessReturn: 0.04,
      }),
    ]);
    expect(result.summary.returnStats).toEqual({
      evaluatedReturnSamples: 2,
      averageStrategyReturn: 0.05,
      averageBenchmarkReturn: 0.03,
      averageExcessReturn: 0.02,
      positiveStrategySamples: 1,
      negativeStrategySamples: 0,
      flatStrategySamples: 1,
    });
  });

  it('returns zeroed summaries for empty input', () => {
    const result = runBacktest([], createBacktestDemoEvaluator());

    expect(result.summary).toMatchObject({
      label: 'overall',
      totalSamples: 0,
      evaluatedSamples: 0,
      hitSamples: 0,
      missSamples: 0,
      hitRate: 0,
    });
    expect(result.byStock).toEqual({});
    expect(result.byStrategy).toEqual({});
    expect(result.results).toEqual([]);
  });

  it('ships with a runnable demo fixture that stays deterministic', () => {
    const result = runBacktest(
      createBacktestDemoSamples(),
      createBacktestDemoEvaluator(),
    );

    expect(result.summary.totalSamples).toBe(3);
    expect(result.summary.hitSamples).toBe(2);
    expect(result.summary.returnStats.evaluatedReturnSamples).toBe(3);
    expect(result.summary.returnStats.averageStrategyReturn).toBeCloseTo(
      0.0033333333,
    );
    expect(result.byStrategy['strategy-momentum']?.totalSamples).toBe(2);
  });
});
