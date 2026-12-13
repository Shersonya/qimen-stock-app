/** @jest-environment node */

import { analyzeStockForMarketScreen } from '@/lib/qimen/analysis';
import {
  evaluateQimenAuspiciousPatterns,
  normalizeQimenPatternConfig,
} from '@/lib/qimen/auspicious-patterns';

describe('qimen pattern overrides', () => {
  const patternInput = analyzeStockForMarketScreen({
    code: '000001',
    name: '平安银行',
    market: 'SZ',
    listingDate: '1991-04-03',
  }).patternInput;

  it('applies per-pattern weight and level overrides', () => {
    const baseline = evaluateQimenAuspiciousPatterns(patternInput);
    const result = evaluateQimenAuspiciousPatterns(patternInput, {
      patternOverrides: {
        青龙返首: {
          enabled: true,
          level: 'COMPOSITE',
          weight: 18,
        },
      },
    });
    const overriddenMatch = result.activeMatches.find((item) => item.name === '青龙返首');

    expect(overriddenMatch).toMatchObject({
      name: '青龙返首',
      level: 'COMPOSITE',
      weight: 18,
    });
    expect(result.counts.COMPOSITE).toBeGreaterThan(0);
    expect(result.totalScore).toBe(baseline.totalScore + 8);
  });

  it('disables overridden patterns without affecting the rest of the result set', () => {
    const baseline = evaluateQimenAuspiciousPatterns(patternInput);
    const disabled = evaluateQimenAuspiciousPatterns(patternInput, {
      patternOverrides: {
        青龙返首: {
          enabled: false,
        },
      },
    });

    expect(baseline.activeMatches.some((item) => item.name === '青龙返首')).toBe(true);
    expect(disabled.activeMatches.some((item) => item.name === '青龙返首')).toBe(false);
    expect(disabled.totalScore).toBeLessThan(baseline.totalScore);
  });

  it('normalizes weights and ordered rating thresholds inside the evaluator', () => {
    const normalized = normalizeQimenPatternConfig({
      weights: {
        A: Number.POSITIVE_INFINITY,
        B: -100,
        C: 1e308,
        COMPOSITE: Number.NaN,
      },
      thresholds: {
        S: -10,
        A: 9_999,
        B: -20,
      },
      patternOverrides: {
        青龙返首: {
          enabled: true,
          level: 'A',
          weight: -400,
        },
      },
    });

    expect(normalized.weights).toEqual({
      A: 10,
      B: 0,
      C: 50,
      COMPOSITE: 15,
    });
    expect(normalized.thresholds).toEqual({ S: 50, A: 49, B: 0 });
    expect(normalized.patternOverrides.青龙返首?.weight).toBe(0);

    const result = evaluateQimenAuspiciousPatterns(patternInput, {
      weights: {
        A: -500,
        B: -500,
        C: -500,
        COMPOSITE: -500,
      },
      patternOverrides: {
        青龙返首: { weight: -500 },
      },
    });

    expect(result.activeMatches.every((match) => match.weight >= 0)).toBe(true);
    expect(result.baseScore).toBe(0);
    expect(result.totalScore).toBe(0);
  });

  it('caps extreme positive weights and always emits a finite 0..50 total', () => {
    const result = evaluateQimenAuspiciousPatterns(patternInput, {
      weights: {
        A: 1e308,
        B: 1e308,
        C: 1e308,
        COMPOSITE: 1e308,
      },
      patternOverrides: {
        青龙返首: { weight: 1e308 },
      },
    });

    expect(
      result.activeMatches.every(
        (match) => Number.isFinite(match.weight) && match.weight >= 0 && match.weight <= 50,
      ),
    ).toBe(true);
    expect(Number.isFinite(result.baseScore)).toBe(true);
    expect(result.totalScore).toBe(50);
  });
});
