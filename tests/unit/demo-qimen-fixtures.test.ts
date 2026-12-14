/** @jest-environment node */

import {
  evaluateDemoBacktestSignal,
  getDemoBacktestResponse,
  getDemoDragonHeadCandidatesResponse,
  getDemoDragonHeadMonitorResponse,
  getDemoMarketScreenResponse,
  getDemoQimenResponse,
  getDemoTdxScanResponse,
} from '@/lib/demo-fixtures';
import { generatePlumAnalysisFromOpenPrice } from '@/lib/plum/engine';
import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import { evaluateQimenAuspiciousPatterns } from '@/lib/qimen/auspicious-patterns';
import { buildDeepDiagnosisReport } from '@/lib/qimen/deep-diagnosis';
import { generateQimenChart } from '@/lib/qimen/engine';
import {
  buildMarketPatternSummary,
  buildQimenPatternAnalysis,
} from '@/lib/qimen/pattern-report';
import { positionAllocation } from '@/lib/services/dragon-head';
import { createDefaultWorkspaceSettings } from '@/lib/workspace-settings';

describe('generated Qimen demo fixtures', () => {
  it.each([
    ['600519', '1468.00'],
    ['000001', '10.00'],
  ])('keeps %s aligned with the production engine and analysis pipeline', (code, openPrice) => {
    const fixture = getDemoQimenResponse(code);
    const datetime = new Date(
      `${fixture.stock.listingDate}T${fixture.stock.listingTime}:00+08:00`,
    );
    const qimen = generateQimenChart(datetime);
    const snapshot = analyzeStockForMarketScreen(fixture.stock, datetime, qimen);
    const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput);
    const deepDiagnosis = buildDeepDiagnosisReport(fixture.stock, qimen, {
      chartBasis: 'listing_time',
    });

    deepDiagnosis.basis.generatedAt = fixture.deepDiagnosis?.basis.generatedAt;

    expect(fixture.qimen).toEqual(qimen);
    expect(fixture.patternAnalysis).toEqual(
      buildQimenPatternAnalysis(qimen, evaluation),
    );
    expect(fixture.deepDiagnosis).toEqual(deepDiagnosis);
    expect(fixture.plum).toEqual(generatePlumAnalysisFromOpenPrice(openPrice));
    expect(fixture.deepDiagnosis?.basis.stockCode).toBe(fixture.stock.code);
  });

  it('uses the generated 000001 analysis for the demo market-screen row', () => {
    const fixture = getDemoQimenResponse('000001');
    const marketItem = getDemoMarketScreenResponse().items[0]!;
    const datetime = new Date(
      `${fixture.stock.listingDate}T${fixture.stock.listingTime}:00+08:00`,
    );
    const snapshot = analyzeStockForMarketScreen(
      fixture.stock,
      datetime,
      fixture.qimen,
    );
    const evaluation = evaluateQimenAuspiciousPatterns(snapshot.patternInput);

    expect(marketItem).toMatchObject({
      hourWindow: snapshot.hourWindow,
      dayWindow: snapshot.dayWindow,
      monthWindow: snapshot.monthWindow,
      patternSummary: buildMarketPatternSummary(snapshot, evaluation),
    });
  });

  it('keeps the demo backtest summary, groups, and result rows consistent', () => {
    const fixture = getDemoBacktestResponse();
    const stockSummary = fixture.byStock['000001'];
    const strategySummary = fixture.byStrategy['当前筛选策略'];

    expect(fixture.results).toHaveLength(fixture.summary.totalSamples);
    expect(fixture.summary.evaluatedSamples).toBe(fixture.results.length);
    expect(stockSummary?.totalSamples).toBe(fixture.results.length);
    expect(strategySummary?.totalSamples).toBe(fixture.results.length);
    expect(fixture.range).toEqual({
      from: fixture.results[0]?.observedAt,
      to: fixture.results.at(-1)?.targetAt,
    });
    expect(fixture.summary.returnStats).toMatchObject({
      evaluatedReturnSamples: 10,
      averageStrategyReturn: 0.008,
      averageBenchmarkReturn: 0.004,
      averageExcessReturn: 0.004,
      positiveStrategySamples: 6,
      negativeStrategySamples: 0,
      flatStrategySamples: 4,
    });
  });

  it('derives the demo prediction from the observation timestamp, not the outcome', () => {
    const oppositeOutcomes = [
      { observedAt: '2026-03-02', actualReturn: 0.5 },
      { observedAt: '2026-03-02', actualReturn: -0.5 },
    ];

    expect(
      oppositeOutcomes.map(
        (sample) => evaluateDemoBacktestSignal(sample).direction,
      ),
    ).toEqual(['涨', '涨']);
    expect(
      evaluateDemoBacktestSignal({ observedAt: '2026-03-12' }).direction,
    ).toBe('观望');
  });

  it.each(['mock_complete', 'mock_degraded', 'mock_breaker'] as const)(
    'keeps %s dragon-head monitor, candidates, and factor scores consistent',
    (mode) => {
      const monitor = getDemoDragonHeadMonitorResponse(mode);
      const candidates = getDemoDragonHeadCandidatesResponse(mode);

      expect(candidates.sourceStatus).toEqual(monitor.sourceStatus);
      expect(candidates.decisionMetricStatus).toEqual(
        monitor.decisionMetricStatus,
      );
      const expectedAllocation = positionAllocation({
        newStrength: monitor.trendSwitch.newThemeAverageStrength,
        oldStrength: monitor.trendSwitch.oldLeaderStrength,
        topStrength: monitor.trendSwitch.topBoardStrength,
        thresholds: createDefaultWorkspaceSettings().dragonHead.thresholds,
        decisionDataAvailable:
          monitor.trendSwitch.evaluable !== false &&
          monitor.circuitBreaker.evaluable !== false,
        circuitBreakerTriggered: monitor.circuitBreaker.triggered,
      });

      expect(monitor.positionAllocation).toMatchObject({
        newLeaderPercent: expectedAllocation.newLeaderPercent,
        oldCorePercent: expectedAllocation.oldCorePercent,
        topBoardPercent: expectedAllocation.topBoardPercent,
        forcedFlat: expectedAllocation.forcedFlat,
        dataComplete: expectedAllocation.dataComplete,
      });
      if (monitor.trendSwitch.evaluable === false) {
        const reportedMetricKeys = new Set(
          monitor.decisionMetricStatus?.map((item) => item.key),
        );

        for (const missingMetric of monitor.trendSwitch.missingMetrics ?? []) {
          expect(reportedMetricKeys.has(missingMetric)).toBe(true);
        }
      }
      for (const item of candidates.items) {
        const contributionTotal = item.strength.factorBreakdown.reduce(
          (total, factor) => total + factor.contribution,
          0,
        );

        expect(item.strength.score).toBeCloseTo(contributionTotal, 8);
      }

      if (mode === 'mock_breaker') {
        expect(candidates.aiAdviceEnabled).toBe(false);
        expect(candidates.items.every((item) => !item.canAddToPool)).toBe(true);
        expect(
          candidates.items.every(
            (item) => item.strength.missingFactors.length === 0,
          ),
        ).toBe(true);
        expect(
          candidates.sourceStatus.every(
            (status) => status.source === 'mock_complete',
          ),
        ).toBe(true);
      }
    },
  );

  it('filters demo TDX scan results by signal and 30-day limit-up close condition', () => {
    const unfiltered = getDemoTdxScanResponse({
      signalType: 'both',
      requireRecentLimitUp30d: false,
      page: 1,
      pageSize: 10,
    });
    const limitUpOnly = getDemoTdxScanResponse({
      signalType: 'both',
      requireRecentLimitUp30d: true,
      page: 1,
      pageSize: 10,
    });

    expect(unfiltered.total).toBe(3);
    expect(limitUpOnly.total).toBe(2);
    expect(limitUpOnly.items.map((item) => item.stockCode)).toEqual([
      '300750',
      '600036',
    ]);
  });
});
