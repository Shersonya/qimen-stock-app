/** @jest-environment node */

import {
  calculateStrengthScore,
  detectTrendSwitch,
  evaluateCircuitBreaker,
  getDragonHeadCandidates,
  getDragonHeadMonitor,
  positionAllocation,
} from '@/lib/services/dragon-head';
import { createDefaultWorkspaceSettings } from '@/lib/workspace-settings';

describe('dragon-head service helpers', () => {
  const settings = createDefaultWorkspaceSettings().dragonHead;

  it('rejects unknown runtime modes instead of falling through to executable demo data', async () => {
    await expect(
      getDragonHeadMonitor({ mode: 'garbage' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      getDragonHeadCandidates({ mode: 'garbage' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('calculates weighted strength scores with normalized factors', () => {
    const result = calculateStrengthScore({
      weights: settings.weights,
      rawFactors: {
        volumeRatio: 3,
        speed10m: 0.08,
        driveRatio: 2,
        sealRatio: 0.12,
        breakoutFreq: 5,
      },
      sourceStatus: [],
    });

    expect(result.score).toBe(100);
    expect(result.confidence).toBe(1);
    expect(result.missingFactors).toEqual([]);
  });

  it('drops confidence and marks missing factors when realtime fields are unavailable', () => {
    const result = calculateStrengthScore({
      weights: settings.weights,
      rawFactors: {
        volumeRatio: 2.4,
        speed10m: null,
        driveRatio: 1.6,
        sealRatio: null,
        breakoutFreq: null,
      },
      sourceStatus: [],
    });

    expect(result.missingFactors).toEqual(['speed10m', 'sealRatio', 'breakoutFreq']);
    expect(result.confidence).toBeLessThan(1);
    expect(result.score).toBeGreaterThan(0);
  });

  it('normalizes negative and extreme weights inside the score producer', () => {
    const result = calculateStrengthScore({
      weights: {
        volumeRatio: -500,
        speed10m: Number.POSITIVE_INFINITY,
        driveRatio: 1e308,
        sealRatio: -1,
        breakoutFreq: 0,
      },
      rawFactors: {
        volumeRatio: 3,
        speed10m: 0.08,
        driveRatio: 2,
        sealRatio: 0.12,
        breakoutFreq: 5,
      },
      sourceStatus: [],
    });

    expect(
      result.factorBreakdown.every(
        (factor) =>
          Number.isFinite(factor.weight) &&
          factor.weight >= 0 &&
          Number.isFinite(factor.contribution) &&
          factor.contribution >= 0,
      ),
    ).toBe(true);
    expect(
      result.factorBreakdown.reduce((total, factor) => total + factor.weight, 0),
    ).toBeCloseTo(100, 6);
    expect(result.score).toBe(100);
  });

  it('treats non-finite factors as missing and bounds every produced score', () => {
    const result = calculateStrengthScore({
      weights: {
        volumeRatio: 1e308,
        speed10m: 1e308,
        driveRatio: 1e308,
        sealRatio: 1e308,
        breakoutFreq: 1e308,
      },
      rawFactors: {
        volumeRatio: Number.POSITIVE_INFINITY,
        speed10m: Number.NaN,
        driveRatio: 20_000,
        sealRatio: -20_000,
        breakoutFreq: 20_000,
      },
      sourceStatus: [],
    });

    expect(result.missingFactors).toEqual(['volumeRatio', 'speed10m']);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(Number.isFinite(result.score)).toBe(true);
  });

  it('returns the planned position allocation truth table', () => {
    expect(
      positionAllocation({
        newStrength: 91,
        oldStrength: 83,
        topStrength: 90,
      }),
    ).toMatchObject({
      newLeaderPercent: 50,
      oldCorePercent: 30,
      topBoardPercent: 20,
      forcedFlat: false,
    });

    expect(
      positionAllocation({
        newStrength: 75,
        oldStrength: 86,
        topStrength: 88,
      }),
    ).toMatchObject({
      newLeaderPercent: 30,
      oldCorePercent: 50,
      topBoardPercent: 20,
      forcedFlat: false,
    });

    expect(
      positionAllocation({
        newStrength: 72,
        oldStrength: 79,
        topStrength: 96,
      }),
    ).toMatchObject({
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 100,
      forcedFlat: false,
    });

    expect(
      positionAllocation({
        newStrength: 70,
        oldStrength: 70,
        topStrength: 80,
      }),
    ).toMatchObject({
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 0,
      forcedFlat: true,
    });
  });

  it('uses workspace thresholds instead of hard-coded allocation cutoffs', () => {
    const customThresholds = {
      ...settings.thresholds,
      newLeaderStrong: 72,
      oldCoreStrong: 68,
      weakLine: 60,
      topBoardStrong: 75,
    };

    expect(
      positionAllocation({
        newStrength: 73,
        oldStrength: 40,
        topStrength: 50,
        thresholds: customThresholds,
        decisionDataAvailable: true,
      }),
    ).toMatchObject({
      newLeaderPercent: 50,
      oldCorePercent: 30,
      topBoardPercent: 20,
      forcedFlat: false,
    });

    expect(
      positionAllocation({
        newStrength: 61,
        oldStrength: 69,
        topStrength: 50,
        thresholds: customThresholds,
        decisionDataAvailable: true,
      }),
    ).toMatchObject({
      newLeaderPercent: 30,
      oldCorePercent: 50,
      topBoardPercent: 20,
      forcedFlat: false,
    });
  });

  it('fails safe when decision data required for allocation is unavailable', () => {
    expect(
      positionAllocation({
        newStrength: 99,
        oldStrength: 99,
        topStrength: null,
        thresholds: settings.thresholds,
        decisionDataAvailable: false,
      }),
    ).toMatchObject({
      newLeaderPercent: 0,
      oldCorePercent: 0,
      topBoardPercent: 0,
      forcedFlat: true,
    });
  });

  it('detects trend-switch instructions from threshold combinations', () => {
    expect(
      detectTrendSwitch({
        newThemeFirstBoardCount: 3,
        newThemeAverageStrength: 88,
        oldLeaderStrength: 65,
        oldLeaderWeakDays: 2,
        topBoardStrength: 80,
        themeTurnoverGrowthPct: 320,
        thresholds: settings.thresholds,
      }).instruction,
    ).toBe('SWITCH_OLD');

    expect(
      detectTrendSwitch({
        newThemeFirstBoardCount: 3,
        newThemeAverageStrength: 88,
        oldLeaderStrength: 78,
        oldLeaderWeakDays: 1,
        topBoardStrength: 83,
        themeTurnoverGrowthPct: 200,
        thresholds: settings.thresholds,
      }).instruction,
    ).toBe('HOLD_NEW');

    expect(
      detectTrendSwitch({
        newThemeFirstBoardCount: 1,
        newThemeAverageStrength: 75,
        oldLeaderStrength: 76,
        oldLeaderWeakDays: 2,
        topBoardStrength: 96,
        themeTurnoverGrowthPct: 100,
        thresholds: settings.thresholds,
      }).instruction,
    ).toBe('TOP_ONLY');

    expect(
      detectTrendSwitch({
        newThemeFirstBoardCount: 1,
        newThemeAverageStrength: 70,
        oldLeaderStrength: 82,
        oldLeaderWeakDays: 0,
        topBoardStrength: 84,
        themeTurnoverGrowthPct: 100,
        thresholds: settings.thresholds,
      }).instruction,
    ).toBe('STAY');
  });

  it('triggers circuit breaker when any disaster threshold is hit', () => {
    const result = evaluateCircuitBreaker({
      config: settings.circuitBreaker,
      metrics: {
        limitDownCount: 60,
        yesterdayLimitUpAvgReturn: -6,
        maxBoardHeight: 3,
      },
    });

    expect(result.triggered).toBe(true);
    expect(result.reasons).toEqual([
      '两市跌停≥50家',
      '昨日涨停今均幅≤-5%',
      '空间板高度≤3板',
    ]);
  });

  it('does not treat missing circuit-breaker metrics as zero or as a clear market', () => {
    const result = evaluateCircuitBreaker({
      config: settings.circuitBreaker,
      metrics: {
        limitDownCount: null,
        yesterdayLimitUpAvgReturn: null,
        maxBoardHeight: null,
      },
    });

    expect(result.triggered).toBe(false);
    expect(result.evaluable).toBe(false);
    expect(result.missingMetrics).toEqual([
      'limitDownCount',
      'yesterdayLimitUpAvgReturn',
      'maxBoardHeight',
    ]);
  });

  it('returns an unavailable trend instruction when switch evidence is missing', () => {
    const result = detectTrendSwitch({
      newThemeFirstBoardCount: null,
      newThemeAverageStrength: 95,
      oldLeaderStrength: 60,
      oldLeaderWeakDays: null,
      topBoardStrength: null,
      themeTurnoverGrowthPct: null,
      thresholds: settings.thresholds,
    });

    expect(result.instruction).toBe('UNAVAILABLE');
    expect(result.evaluable).toBe(false);
    expect(result.missingMetrics).toEqual(
      expect.arrayContaining([
        'newThemeFirstBoardCount',
        'oldLeaderWeakDays',
        'topBoardStrength',
        'themeTurnoverGrowthPct',
      ]),
    );
  });
});
